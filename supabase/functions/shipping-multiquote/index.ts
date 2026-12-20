import { createClient } from "npm:@supabase/supabase-js@2";
import { ME_BASE, getValidAccessToken, refreshConnection, userAgent } from "../_shared/melhorenvio.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const str = (v: unknown) => String(v ?? "").trim();
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

const PROVIDER_TIMEOUT_MS = 12000;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos

export interface QuoteInput {
  from_zip: string;
  to_zip: string;
  weight_kg: number;
  length_cm: number;
  width_cm: number;
  height_cm: number;
  insurance_value: number;
}

export interface NormalizedQuote {
  provider: "melhor_envio" | "superfrete" | "frenet" | "freterapido" | "intelipost" | "smartenvios" | "mandae" | "conectenvios" | "custom_contract";
  provider_label: string;
  carrier: string;
  service_code: string;
  service_name: string;
  price: number;
  original_price: number | null;
  is_promotional: boolean;
  promo_condition: string | null;
  delivery_days: number;
  days_min: number;
  days_max: number;
  drop_off_location: string;
  recommended: boolean;
  baseline_provider: string | null;
  baseline_service_name: string | null;
  baseline_price: number | null;
  savings_amount: number | null;
  savings_min_amount?: number | null;
  savings_max_amount?: number | null;
  expires_at: string;
}

interface ProviderError {
  provider: string;
  provider_label: string;
  message: string;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = PROVIDER_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

function buildCacheKey(storeId: string, q: QuoteInput, activeProviders: string[]): string {
  const parts = [
    storeId,
    q.from_zip,
    q.to_zip,
    round(q.weight_kg, 3),
    round(q.length_cm, 1),
    round(q.width_cm, 1),
    round(q.height_cm, 1),
    round(q.insurance_value, 2),
    activeProviders.sort().join(","),
  ];
  return parts.join("|");
}

function inferDropOff(carrier: string): string {
  const c = carrier.toLowerCase();
  if (c.includes("correios")) return "Agência Correios";
  if (c.includes("jadlog")) return "Ponto Jadlog";
  if (c.includes("loggi")) return "Ponto Loggi";
  if (c.includes("azul")) return "Ponto Azul Cargo";
  if (c.includes("latam")) return "Ponto LATAM Cargo";
  if (c.includes("buslog")) return "Unidade Buslog";
  if (c.includes("j&t") || c.includes("jt")) return "Ponto J&T";
  return "Ponto da transportadora";
}

function normText(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

async function quoteMelhorEnvio(
  admin: any,
  storeId: string,
  input: QuoteInput,
  expiresAt: string,
): Promise<NormalizedQuote[]> {
  let { token, env } = await getValidAccessToken(admin, storeId);
  const base = (ME_BASE as Record<string, string>)[env];

  const payload = {
    from: { postal_code: input.from_zip },
    to: { postal_code: input.to_zip },
    package: {
      weight: input.weight_kg,
      length: input.length_cm,
      width: input.width_cm,
      height: input.height_cm,
    },
    options: {
      insurance_value: input.insurance_value,
      receipt: false,
      own_hand: false,
    },
  };

  const doCall = (t: string) =>
    fetchWithTimeout(`${base}/api/v2/me/shipment/calculate`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${t}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": userAgent(),
      },
      body: JSON.stringify(payload),
    });

  let res = await doCall(token);
  if (res.status === 401) {
    token = await refreshConnection(admin, storeId);
    res = await doCall(token);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.message || `Melhor Envio respondeu ${res.status}.`);
  }

  const list = Array.isArray(data) ? data : data && typeof data === "object" ? [data] : [];
  return list
    .filter((s: any) => !s?.error && (s?.custom_price ?? s?.price) != null)
    .map((s: any): NormalizedQuote => {
      const basePrice = Number(s.price);
      const customPrice = Number(s.custom_price ?? s.price);
      const discount = Number(s.discount ?? 0);
      const price = round(Number.isFinite(customPrice) ? customPrice : basePrice, 2);
      const hasPromo =
        (Number.isFinite(discount) && discount > 0) ||
        (Number.isFinite(basePrice) && Number.isFinite(customPrice) && customPrice < basePrice - 0.01);

      const carrier = str(s.company?.name) || "Transportadora";
      const serviceName = str(s.name) || "Serviço";
      const daysMin = Number(s.delivery_range?.min ?? s.custom_delivery_time ?? s.delivery_time ?? 0);
      const daysMax = Number(s.delivery_range?.max ?? s.custom_delivery_time ?? s.delivery_time ?? daysMin);

      return {
        provider: "melhor_envio",
        provider_label: "Melhor Envio",
        carrier,
        service_code: String(s.id ?? ""),
        service_name: serviceName,
        price,
        original_price: hasPromo && Number.isFinite(basePrice) ? round(basePrice, 2) : null,
        is_promotional: hasPromo,
        promo_condition: hasPromo ? "preço promocional — confira condições" : null,
        delivery_days: Math.max(1, daysMax || daysMin || 1),
        days_min: Math.max(1, daysMin || daysMax || 1),
        days_max: Math.max(1, daysMax || daysMin || 1),
        drop_off_location: inferDropOff(carrier),
        recommended: false,
        baseline_provider: null,
        baseline_service_name: null,
        baseline_price: null,
        savings_amount: null,
        expires_at: expiresAt,
      };
    })
    .filter((q) => Number.isFinite(q.price) && q.price > 0);
}

async function getDecryptedCredentials(
  admin: any,
  integrationId: string,
  storeId: string,
): Promise<Record<string, any>> {
  const key = Deno.env.get("SHIPPING_SECRETS_KEY") ?? "";
  if (key.length < 16) {
    throw new Error("SHIPPING_SECRETS_KEY não configurada nas Edge Functions.");
  }
  const { data, error } = await admin.rpc("shipping_secret_get", {
    p_integration_id: integrationId,
    p_store_id: storeId,
    p_key: key,
  });
  if (error) throw new Error(error.message || "Falha ao ler credenciais criptografadas.");
  if (!data || typeof data !== "object") {
    throw new Error("Credenciais não encontradas para esta integradora.");
  }
  return data as Record<string, any>;
}

async function quoteSuperFrete(
  admin: any,
  integ: any,
  storeId: string,
  input: QuoteInput,
  expiresAt: string,
): Promise<NormalizedQuote[]> {
  const creds = await getDecryptedCredentials(admin, String(integ.id), storeId);
  const token = str(creds.token);
  if (!token) throw new Error("Token da SuperFrete ausente.");

  const base = integ.environment === "sandbox"
    ? "https://sandbox.superfrete.com"
    : "https://api.superfrete.com";

  const payload = {
    from: { postal_code: input.from_zip },
    to: { postal_code: input.to_zip },
    services: "1,2,17,3,31",
    options: {
      own_hand: false,
      receipt: false,
      insurance_value: input.insurance_value,
      use_insurance_value: input.insurance_value > 0,
    },
    package: {
      height: input.height_cm,
      width: input.width_cm,
      length: input.length_cm,
      weight: input.weight_kg,
    },
  };

  const res = await fetchWithTimeout(`${base}/api/v0/calculator`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": userAgent(),
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.message || `SuperFrete respondeu ${res.status}.`);
  }

  const list = Array.isArray(data) ? data : data && typeof data === "object" ? [data] : [];
  return list
    .filter((s: any) => !s?.has_error && !s?.error && s?.price != null)
    .map((s: any): NormalizedQuote => {
      const price = round(Number(s.price), 2);
      const original = s.discount && Number(s.discount) > 0
        ? round(price + Number(s.discount), 2)
        : null;
      const hasPromo = original != null && original > price + 0.01;
      const carrier = str(s.company?.name) || "Correios";
      const serviceName = str(s.name) || "Serviço";
      const daysMin = Number(s.delivery_range?.min ?? s.delivery_time ?? 1);
      const daysMax = Number(s.delivery_range?.max ?? s.delivery_time ?? daysMin);

      return {
        provider: "superfrete",
        provider_label: "SuperFrete",
        carrier,
        service_code: String(s.id ?? ""),
        service_name: serviceName,
        price,
        original_price: hasPromo ? original : null,
        is_promotional: hasPromo,
        promo_condition: hasPromo ? "preço promocional — confira condições" : null,
        delivery_days: Math.max(1, daysMax || daysMin || 1),
        days_min: Math.max(1, daysMin || daysMax || 1),
        days_max: Math.max(1, daysMax || daysMin || 1),
        drop_off_location: inferDropOff(carrier),
        recommended: false,
        baseline_provider: null,
        baseline_service_name: null,
        baseline_price: null,
        savings_amount: null,
        expires_at: expiresAt,
      };
    })
    .filter((q) => Number.isFinite(q.price) && q.price > 0);
}

async function quoteFrenet(
  admin: any,
  integ: any,
  storeId: string,
  input: QuoteInput,
  expiresAt: string,
): Promise<NormalizedQuote[]> {
  const creds = await getDecryptedCredentials(admin, String(integ.id), storeId);
  const token = str(creds.token);
  if (!token) throw new Error("Token da Frenet ausente.");

  const payload = {
    SellerCEP: input.from_zip,
    RecipientCEP: input.to_zip,
    ShipmentInvoiceValue: input.insurance_value,
    ShippingServiceCode: null,
    ShippingItemArray: [
      {
        Height: input.height_cm,
        Length: input.length_cm,
        Quantity: 1,
        Weight: input.weight_kg,
        Width: input.width_cm,
      },
    ],
    RecipientCountry: "BR",
  };

  const res = await fetchWithTimeout("https://api.frenet.com.br/shipping/quote", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      token,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.Message || data?.message || `Frenet respondeu ${res.status}.`);
  }

  const list = Array.isArray(data?.ShippingSevicesArray) ? data.ShippingSevicesArray : [];
  return list
    .filter((s: any) => !s?.Error && s?.ShippingPrice != null)
    .map((s: any): NormalizedQuote => {
      const price = round(Number(String(s.ShippingPrice).replace(",", ".")), 2);
      const originalRaw = s.OriginalShippingPrice != null
        ? round(Number(String(s.OriginalShippingPrice).replace(",", ".")), 2)
        : null;
      const hasPromo = originalRaw != null && Number.isFinite(originalRaw) && originalRaw > price + 0.01;
      const carrier = str(s.Carrier) || "Transportadora";
      const serviceName = str(s.ServiceDescription) || str(s.ServiceCode) || "Serviço";
      const days = Math.max(1, Number(s.DeliveryTime ?? s.OriginalDeliveryTime ?? 1));

      return {
        provider: "frenet",
        provider_label: "Frenet",
        carrier,
        service_code: str(s.ServiceCode),
        service_name: serviceName,
        price,
        original_price: hasPromo ? originalRaw : null,
        is_promotional: hasPromo,
        promo_condition: hasPromo ? "preço promocional — confira condições" : null,
        delivery_days: days,
        days_min: days,
        days_max: days,
        drop_off_location: inferDropOff(carrier),
        recommended: false,
        baseline_provider: null,
        baseline_service_name: null,
        baseline_price: null,
        savings_amount: null,
        expires_at: expiresAt,
      };
    })
    .filter((q) => Number.isFinite(q.price) && q.price > 0);
}
async function quoteFreteRapido(
  admin: any,
  integ: any,
  storeId: string,
  input: QuoteInput,
  expiresAt: string,
): Promise<NormalizedQuote[]> {
  const creds = await getDecryptedCredentials(admin, String(integ.id), storeId);
  const token = str(creds.token);
  if (!token) throw new Error("Token da Frete Rápido ausente.");

  const { data: company } = await admin
    .from("gestor_company")
    .select("document")
    .eq("store_id", storeId)
    .maybeSingle();

  const cnpj = digits(str(creds.cnpj) || str(company?.document));
  const platformCode = str(creds.platform_code);

  const payload: Record<string, unknown> = {
    shipper: {
      registered_number: cnpj || undefined,
      ...(platformCode ? { platform_code: platformCode } : {}),
    },
    recipient: {
      type: 0,
      country: "BRA",
      zipcode: Number(input.to_zip),
    },
    dispatchers: [
      {
        registered_number: cnpj || undefined,
        zipcode: Number(input.from_zip),
        volumes: [
          {
            amount: 1,
            category: "7",
            height: input.height_cm / 100,
            width: input.width_cm / 100,
            length: input.length_cm / 100,
            weight: input.weight_kg,
            unitary_price: input.insurance_value > 0 ? input.insurance_value : 1,
          },
        ],
      },
    ],
    simulation_type: [0],
  };

  const res = await fetchWithTimeout("https://api.freterapido.com/quote/v3/simulate", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `Frete Rápido respondeu ${res.status}.`);
  }

  const dispatchers = Array.isArray(data?.dispatchers) ? data.dispatchers : [];
  const offers = dispatchers.flatMap((d: any) => (Array.isArray(d?.offers) ? d.offers : []));

  return offers
    .filter((o: any) => o?.final_price != null)
    .map((o: any): NormalizedQuote => {
      const price = round(Number(o.final_price), 2);
      const originalRaw = o?.cost_price != null ? round(Number(o.cost_price), 2) : null;
      const hasPromo = originalRaw != null && Number.isFinite(originalRaw) && originalRaw > price + 0.01;
      const carrier = str(o?.carrier?.name) || "Transportadora";
      const serviceName = str(o?.service) || str(o?.service_description) || "Serviço";
      const days = Math.max(1, Number(o?.delivery_time?.days ?? 1));

      return {
        provider: "freterapido",
        provider_label: "Frete Rápido",
        carrier,
        service_code: str(o?.carrier_reference || o?.service_code || serviceName),
        service_name: serviceName,
        price,
        original_price: hasPromo ? originalRaw : null,
        is_promotional: hasPromo,
        promo_condition: hasPromo ? "preço promocional — confira condições" : null,
        delivery_days: days,
        days_min: days,
        days_max: days,
        drop_off_location: inferDropOff(carrier),
        recommended: false,
        baseline_provider: null,
        baseline_service_name: null,
        baseline_price: null,
        savings_amount: null,
        expires_at: expiresAt,
      };
    })
    .filter((q) => Number.isFinite(q.price) && q.price > 0);
}
async function quoteIntelipost(
  admin: any,
  integ: any,
  storeId: string,
  input: QuoteInput,
  expiresAt: string,
): Promise<NormalizedQuote[]> {
  const creds = await getDecryptedCredentials(admin, String(integ.id), storeId);
  const apiKey = str(creds.token);
  if (!apiKey) throw new Error("API Key da Intelipost ausente.");

  const payload = {
    origin_zip_code: input.from_zip,
    destination_zip_code: input.to_zip,
    products: [
      {
        weight: input.weight_kg,
        cost_of_goods: input.insurance_value > 0 ? input.insurance_value : 1,
        width: input.width_cm,
        height: input.height_cm,
        length: input.length_cm,
        quantity: 1,
      },
    ],
  };

  const res = await fetchWithTimeout("https://api.intelipost.com.br/api/v1/quote_by_product", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const errMsg =
      data?.messages?.[0]?.text || data?.message || `Intelipost respondeu ${res.status}.`;
    throw new Error(errMsg);
  }

  const options = Array.isArray(data?.content?.delivery_options)
    ? data.content.delivery_options
    : [];

  return options
    .filter((o: any) => o?.final_shipping_cost != null)
    .map((o: any): NormalizedQuote => {
      const price = round(Number(o.final_shipping_cost), 2);
      const originalRaw =
        o?.provider_shipping_cost != null ? round(Number(o.provider_shipping_cost), 2) : null;
      const hasPromo =
        originalRaw != null && Number.isFinite(originalRaw) && originalRaw > price + 0.01;
      const carrier = str(o?.logistic_provider_name) || "Transportadora";
      const serviceName =
        str(o?.delivery_method_name) || str(o?.description) || "Serviço";
      const days = Math.max(1, Number(o?.delivery_estimate_business_days ?? 1));

      return {
        provider: "intelipost",
        provider_label: "Intelipost",
        carrier,
        service_code: str(o?.delivery_method_id || serviceName),
        service_name: serviceName,
        price,
        original_price: hasPromo ? originalRaw : null,
        is_promotional: hasPromo,
        promo_condition: hasPromo ? "preço promocional — confira condições" : null,
        delivery_days: days,
        days_min: days,
        days_max: days,
        drop_off_location: inferDropOff(carrier),
        recommended: false,
        baseline_provider: null,
        baseline_service_name: null,
        baseline_price: null,
        savings_amount: null,
        expires_at: expiresAt,
      };
    })
    .filter((q) => Number.isFinite(q.price) && q.price > 0);
}
async function quoteSmartEnvios(
  admin: any,
  integ: any,
  storeId: string,
  _input: QuoteInput,
  _expiresAt: string,
): Promise<NormalizedQuote[]> {
  const creds = await getDecryptedCredentials(admin, String(integ.id), storeId);
  const token = str(creds.token);
  if (!token) throw new Error("Token Embarcador da SmartEnvios ausente.");

  // Base oficial: https://api.smartenvios.com
  // Confirme a rota exata de cotação e o payload na documentação da sua conta SmartEnvios.
  throw new Error(
    "SmartEnvios conectado com sucesso, mas a rota exata de cotação precisa ser confirmada na documentação da API da sua conta SmartEnvios.",
  );
}
async function quoteMandae(
  admin: any,
  integ: any,
  storeId: string,
  _input: QuoteInput,
  _expiresAt: string,
): Promise<NormalizedQuote[]> {
  const creds = await getDecryptedCredentials(admin, String(integ.id), storeId);
  const token = str(creds.token);
  if (!token) throw new Error("Token da Mandaê ausente.");

  const base =
    integ.environment === "sandbox"
      ? "https://sandbox.api.mandae.com.br"
      : "https://api.mandae.com.br";

  // API v2 (coleções /orders, /trackings, /postalcodes) com header Authorization.
  // Confirme o endpoint/payload exato de cálculo de frete da sua conta antes de ativar em produção.
  throw new Error(
    `Mandaê conectado (${base}), mas a rota exata de cotação de fretes em /v2/postalcodes precisa ser confirmada na documentação da sua conta.`,
  );
}
function applyBaselineAndRecommendation(
  quotes: NormalizedQuote[],
  defaultProvider: string | null,
): NormalizedQuote[] {
  if (!quotes.length) return quotes;

  // Compara cada cotação com o maior preço da mesma categoria (mesma transportadora + serviço)
  for (const q of quotes) {
    const sameCategory = quotes.filter(
      (b) =>
        normText(b.carrier) === normText(q.carrier) &&
        normText(b.service_name) === normText(q.service_name),
    );

    if (sameCategory.length < 2) continue;

    const othersHigher = sameCategory
      .filter((b) => b.price > q.price)
      .sort((a, b) => a.price - b.price);

    if (othersHigher.length > 0) {
      const minHigher = othersHigher[0];
      const maxHigher = othersHigher[othersHigher.length - 1];
      q.baseline_provider = maxHigher.provider;
      q.baseline_service_name = `${maxHigher.carrier} ${maxHigher.service_name}`.trim();
      q.baseline_price = maxHigher.price;
      q.savings_min_amount = round(minHigher.price - q.price, 2);
      q.savings_max_amount = round(maxHigher.price - q.price, 2);
      q.savings_amount = q.savings_max_amount;
    } else {
      q.savings_min_amount = 0;
      q.savings_max_amount = 0;
    }
  }

  // Selo Recomendado: prefere opções não promocionais com melhor equilíbrio preço/prazo
  const nonPromo = quotes.filter((q) => !q.is_promotional);
  const candidates = nonPromo.length ? nonPromo : quotes;
  const best = [...candidates].sort((a, b) => {
    if (a.price !== b.price) return a.price - b.price;
    return a.delivery_days - b.delivery_days;
  })[0];

  if (best) best.recommended = true;
  return quotes.sort((a, b) => a.price - b.price || a.delivery_days - b.delivery_days);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    const auth = req.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Não autenticado." }, 401);

    const supaUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const userClient = createClient(supaUrl, anonKey, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Sessão inválida. Entre novamente." }, 401);

    const body = await req.json().catch(() => ({}));
    const storeId = str(body?.store_id);
    if (!UUID.test(storeId)) return json({ error: "store_id inválido." }, 400);

    const forceRefresh = Boolean(body?.force_refresh);
    const input: QuoteInput = {
      from_zip: digits(body?.from_zip),
      to_zip: digits(body?.to_zip),
      weight_kg: round(Number(body?.weight_kg), 3),
      length_cm: round(Number(body?.length_cm), 1),
      width_cm: round(Number(body?.width_cm), 1),
      height_cm: round(Number(body?.height_cm), 1),
      insurance_value: round(Math.max(0, Number(body?.insurance_value ?? 0)), 2),
    };

    const admin = createClient(supaUrl, serviceKey);

    const orderId = str(body?.order_id);
    if (orderId && UUID.test(orderId)) {
      const { data: ord } = await admin
        .from("orders")
        .select("subtotal")
        .eq("id", orderId)
        .eq("store_id", storeId)
        .maybeSingle();
      if (ord?.subtotal != null) {
        input.insurance_value = round(Math.max(0, Number(ord.subtotal)), 2);
      }
    }

    if (input.from_zip.length !== 8) {
      const { data: company } = await admin
        .from("gestor_company")
        .select("zip")
        .eq("store_id", storeId)
        .maybeSingle();
      input.from_zip = digits(company?.zip);
    }

    if (input.from_zip.length !== 8 || input.to_zip.length !== 8) {
      return json({ error: `CEP de origem (${input.from_zip || "vazio"}) ou destino (${input.to_zip || "vazio"}) inválido.` }, 400);
    }
    if (
      !Number.isFinite(input.weight_kg) || input.weight_kg <= 0 ||
      !Number.isFinite(input.length_cm) || input.length_cm <= 0 ||
      !Number.isFinite(input.width_cm) || input.width_cm <= 0 ||
      !Number.isFinite(input.height_cm) || input.height_cm <= 0
    ) {
      return json({ error: "Peso e dimensões devem ser maiores que zero." }, 400);
    }

    const { data: integrations, error: intErr } = await admin
      .from("shipping_integrations")
      .select("id, provider, label, environment, status, is_active, is_default, priority")
      .eq("store_id", storeId)
      .eq("is_active", true)
      .eq("status", "connected")
      .order("priority", { ascending: true });

    if (intErr) throw intErr;

    const active = integrations ?? [];
    if (!active.length) {
      return json({ quotes: [], errors: [], baseline_provider: null, cached: false, message: "Nenhuma integradora conectada." });
    }

    const defaultProvider = active.find((i: any) => i.is_default)?.provider ?? null;
    const providerList = active.map((i: any) => String(i.provider));
    const cacheKey = buildCacheKey(storeId, input, providerList);

    if (!forceRefresh) {
      const { data: cached } = await admin
        .from("shipping_quote_cache")
        .select("quotes, expires_at")
        .eq("store_id", storeId)
        .eq("cache_key", cacheKey)
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();

      if (cached && Array.isArray(cached.quotes)) {
        return json({
          quotes: cached.quotes,
          errors: [],
          baseline_provider: defaultProvider,
          cached: true,
          expires_at: cached.expires_at,
        });
      }
    }

    const expiresAt = new Date(Date.now() + CACHE_TTL_MS).toISOString();

    const tasks = active.map(async (integ: any) => {
      switch (integ.provider) {
        case "melhor_envio":
          return {
            provider: integ.provider,
            label: integ.label || "Melhor Envio",
            quotes: await quoteMelhorEnvio(admin, storeId, input, expiresAt),
          };
        case "superfrete":
          return {
            provider: integ.provider,
            label: integ.label || "SuperFrete",
            quotes: await quoteSuperFrete(admin, integ, storeId, input, expiresAt),
          };
        case "frenet":
          return {
            provider: integ.provider,
            label: integ.label || "Frenet",
            quotes: await quoteFrenet(admin, integ, storeId, input, expiresAt),
          };
        case "freterapido":
          return {
            provider: integ.provider,
            label: integ.label || "Frete Rápido",
            quotes: await quoteFreteRapido(admin, integ, storeId, input, expiresAt),
          };
        case "intelipost":
          return {
            provider: integ.provider,
            label: integ.label || "Intelipost",
            quotes: await quoteIntelipost(admin, integ, storeId, input, expiresAt),
          };
        case "smartenvios":
          return {
            provider: integ.provider,
            label: integ.label || "SmartEnvios",
            quotes: await quoteSmartEnvios(admin, integ, storeId, input, expiresAt),
          };
        case "mandae":
          return {
            provider: integ.provider,
            label: integ.label || "Mandaê",
            quotes: await quoteMandae(admin, integ, storeId, input, expiresAt),
          };
        default:
          throw new Error(`Adapter ${integ.provider} ainda não ativado nesta fase.`);
      }
    });

    const settled = await Promise.allSettled(tasks);
    const allQuotes: NormalizedQuote[] = [];
    const errors: ProviderError[] = [];

    settled.forEach((res, idx) => {
      const integ = active[idx];
      if (res.status === "fulfilled") {
        allQuotes.push(...res.value.quotes);
      } else {
        const msg =
          res.reason?.name === "AbortError"
            ? `Tempo limite excedido (${PROVIDER_TIMEOUT_MS}ms).`
            : String(res.reason?.message || "Falha ao cotar.");
        errors.push({
          provider: String(integ.provider),
          provider_label: String(integ.label || integ.provider),
          message: msg,
        });
      }
    });

    const normalized = applyBaselineAndRecommendation(allQuotes, defaultProvider);

    if (normalized.length) {
      await admin.from("shipping_quote_cache").upsert(
        {
          store_id: storeId,
          cache_key: cacheKey,
          request_payload: input,
          quotes: normalized,
          expires_at: expiresAt,
        },
        { onConflict: "store_id,cache_key" },
      );
    }

    return json({
      quotes: normalized,
      errors,
      baseline_provider: defaultProvider,
      cached: false,
      expires_at: expiresAt,
    });
  } catch (e) {
    console.error("shipping-multiquote:", e);
    return json({ error: (e as Error).message || "Erro na multi-cotação de frete." }, 500);
  }
});
