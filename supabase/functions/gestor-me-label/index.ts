import { createClient } from "npm:@supabase/supabase-js@2";
import { ME_BASE, getValidAccessToken, refreshConnection, userAgent } from "../_shared/melhorenvio.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const str = (v: unknown) => String(v ?? "").trim();
const pos = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

type Vol = { weight: number; length: number; width: number; height: number };

class MeApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function meMessage(data: any, status: number): string {
  const parts: string[] = [];
  if (data?.message) parts.push(String(data.message));
  if (data?.error) parts.push(String(data.error));
  if (data?.errors && typeof data.errors === "object") {
    for (const v of Object.values(data.errors)) parts.push(...(Array.isArray(v) ? v : [v]).map(String));
  }
  return parts.join(" | ") || `Melhor Envio respondeu ${status}.`;
}

// Chave da NF-e: 44 digitos + digito verificador (modulo 11)
function validNfeKey(k: string): boolean {
  if (!/^\d{44}$/.test(k)) return false;
  let w = 2, s = 0;
  for (let i = 42; i >= 0; i--) {
    s += Number(k[i]) * w;
    w = w === 9 ? 2 : w + 1;
  }
  const r = s % 11;
  return (r < 2 ? 0 : 11 - r) === Number(k[43]);
}

const parseVol = (v: any): Vol | null => {
  const o = { weight: Number(v?.weight), length: Number(v?.length), width: Number(v?.width), height: Number(v?.height) };
  if (!Object.values(o).every((n) => Number.isFinite(n) && n > 0 && n < 1000)) return null;
  return { weight: round(o.weight, 3), length: round(o.length, 1), width: round(o.width, 1), height: round(o.height, 1) };
};

async function makeMe(admin: any, storeId: string) {
  let { token, env } = await getValidAccessToken(admin, storeId);
  const base = (ME_BASE as Record<string, string>)[env];
  const call = async (path: string, method: string, body?: unknown) => {
    const doFetch = (t: string) =>
      fetch(`${base}/api/v2/me${path}`, {
        method,
        headers: { Authorization: `Bearer ${t}`, Accept: "application/json", "Content-Type": "application/json", "User-Agent": userAgent() },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    let res = await doFetch(token);
    if (res.status === 401) {
      token = await refreshConnection(admin, storeId);
      res = await doFetch(token);
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      console.error("gestor-me-label:", method, path, res.status, JSON.stringify(data)?.slice(0, 600));
      throw new MeApiError(meMessage(data, res.status), res.status);
    }
    return data;
  };
  return { call, env: env as string };
}

// Peso somado, maior comprimento/largura, altura empilhada (1 volume por pedido)
async function computeVolume(admin: any, storeId: string, items: any[]) {
  const { data: pd } = await admin.from("gestor_shipping_package_defaults")
    .select("length_cm, width_cm, height_cm, weight_kg").eq("store_id", storeId).maybeSingle();
  const def = {
    length: Number(pd?.length_cm ?? 16), width: Number(pd?.width_cm ?? 11),
    height: Number(pd?.height_cm ?? 2), weight: Number(pd?.weight_kg ?? 0.3),
  };
  const pids = [...new Set(items.map((i) => i.product_id).filter(Boolean))] as string[];
  const vids = [...new Set(items.map((i) => i.variant_id).filter(Boolean))] as string[];
  const pMap = new Map<string, any>();
  const vMap = new Map<string, any>();
  if (pids.length) {
    const { data } = await admin.from("products").select("id, gross_weight_kg, width_cm, height_cm, depth_cm").eq("store_id", storeId).in("id", pids);
    for (const p of data ?? []) pMap.set(p.id, p);
  }
  if (vids.length) {
    const { data } = await admin.from("product_variants").select("id, weight_g, height_cm, width_cm, length_cm").in("id", vids);
    for (const v of data ?? []) vMap.set(v.id, v);
  }
  let weight = 0, length = 0, width = 0, height = 0, estimated = 0;
  for (const it of items) {
    const qty = Math.max(1, Number(it.qty) || 1);
    const p = it.product_id ? pMap.get(it.product_id) : undefined;
    const v = it.variant_id ? vMap.get(it.variant_id) : undefined;
    const vw = pos(v?.weight_g);
    const w = vw != null ? vw / 1000 : pos(p?.gross_weight_kg);
    const wd = pos(v?.width_cm) ?? pos(p?.width_cm);
    const h = pos(v?.height_cm) ?? pos(p?.height_cm);
    const l = pos(v?.length_cm) ?? pos(p?.depth_cm);
    if (w == null || wd == null || h == null || l == null) estimated++;
    weight += (w ?? def.weight) * qty;
    length = Math.max(length, l ?? def.length);
    width = Math.max(width, wd ?? def.width);
    height += (h ?? def.height) * qty;
  }
  if (!items.length) return { volume: { weight: def.weight, length: def.length, width: def.width, height: def.height }, estimated: 1 };
  return {
    volume: { weight: round(Math.max(weight, 0.01), 3), length: round(length, 1), width: round(width, 1), height: round(height, 1) },
    estimated,
  };
}

function buildParties(company: any, customer: any, order: any, docMode: string) {
  const missing: string[] = [];
  const c = company ?? {};
  const cnpj = digits(c.cnpj);
  const from = {
    name: str(c.trade_name) || str(c.legal_name),
    phone: digits(c.phone),
    email: str(c.email),
    company_document: cnpj,
    state_register: c.ie_exempt ? undefined : digits(c.ie) || undefined,
    address: str(c.street),
    complement: str(c.complement) || undefined,
    number: str(c.number),
    district: str(c.district),
    city: str(c.city),
    state_abbr: str(c.state).toUpperCase().slice(0, 2),
    country_id: "BR",
    postal_code: digits(c.zip),
  };
  if (!from.name) missing.push("Empresa: nome");
  if (cnpj.length !== 14) missing.push("Empresa: CNPJ");
  if (from.phone.length < 10) missing.push("Empresa: telefone");
  if (!from.email) missing.push("Empresa: e-mail");
  if (from.postal_code.length !== 8) missing.push("Empresa: CEP");
  if (!from.address) missing.push("Empresa: rua");
  if (!from.number) missing.push("Empresa: número");
  if (!from.district) missing.push("Empresa: bairro");
  if (!from.city) missing.push("Empresa: cidade");
  if (from.state_abbr.length !== 2) missing.push("Empresa: UF");

  const a = (order?.shipping_address && typeof order.shipping_address === "object" ? order.shipping_address : {}) as Record<string, any>;
  const cu = customer ?? {};
  const rawState = str(a.uf) || (str(a.state).length === 2 ? str(a.state) : "") || str(cu.state);
  const doc = digits(cu.document);
  const to = {
    name: str(a.receiver) || str(cu.name),
    phone: digits(cu.phone),
    email: str(cu.email) || str(c.email),
    document: doc.length === 11 ? doc : undefined,
    company_document: doc.length === 14 ? doc : undefined,
    address: str(a.street) || str(cu.street),
    complement: str(a.complement) || str(cu.complement) || undefined,
    number: str(a.number) || str(cu.number) || "S/N",
    district: str(a.neighborhood) || str(cu.district),
    city: str(a.city) || str(cu.city),
    state_abbr: rawState.toUpperCase().slice(0, 2),
    country_id: "BR",
    postal_code: digits(a.zip_code) || digits(a.zipcode) || digits(cu.zip),
    note: str(a.reference) || undefined,
  };
  if (!to.name) missing.push("Cliente: nome");
  if (to.postal_code.length !== 8) missing.push("Cliente: CEP");
  if (!to.address) missing.push("Cliente: rua");
  if (!to.district) missing.push("Cliente: bairro");
  if (!to.city) missing.push("Cliente: cidade");
  if (to.state_abbr.length !== 2) missing.push("Cliente: UF");
  if (docMode === "declaration" && !to.document && !to.company_document) missing.push("Cliente: CPF/CNPJ (exigido na declaração de conteúdo)");
  return { from, to, missing };
}

const toList = (data: any): any[] => (Array.isArray(data) ? data : data && typeof data === "object" ? [data] : []);

const mapOptions = (data: any) =>
  toList(data)
    .filter((s: any) => !s.error && (s.custom_price ?? s.price) != null)
    .map((s: any) => ({
      service_id: Number(s.id),
      name: String(s.name ?? ""),
      company: String(s.company?.name ?? ""),
      price: Number(s.custom_price ?? s.price),
      days_min: s.delivery_range?.min ?? s.custom_delivery_time ?? s.delivery_time ?? null,
      days_max: s.delivery_range?.max ?? s.custom_delivery_time ?? s.delivery_time ?? null,
    }))
    .filter((o: any) => Number.isFinite(o.price))
    .sort((a: any, b: any) => a.price - b.price);

const LABEL_COLS = "id, provider_order_id, service_id, service_name, price, status, tracking_code, label_url, purchased_at, printed_at, error_message";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    const auth = req.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Não autenticado." }, 401);
    const supaUrl = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(supaUrl, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Sessão inválida. Entre novamente." }, 401);

    const body = await req.json().catch(() => ({}));
    const action = str(body?.action);
    const storeId = str(body?.store_id);
    const orderId = str(body?.order_id);
    if (!["quote", "buy", "print", "balance", "topup", "clear_cart", "list_cart", "remove_cart_item", "checkout_cart"].includes(action)) return json({ error: "Ação inválida." }, 400);
    const CART_NO_ORDER = ["balance", "topup", "clear_cart", "list_cart", "remove_cart_item", "checkout_cart"]; if (!UUID.test(storeId) || (!CART_NO_ORDER.includes(action) && !UUID.test(orderId))) return json({ error: "Loja ou pedido inválido." }, 400);

    const admin = createClient(supaUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Acesso: dono ou membro ativo; vendedor so cota
    const { data: store } = await admin.from("stores").select("id, owner_user_id").eq("id", storeId).maybeSingle();
    if (!store) return json({ error: "Loja não encontrada." }, 404);
    let role = store.owner_user_id === user.id ? "owner" : "";
    if (!role) {
      const { data: m } = await admin.from("store_members").select("role, active").eq("store_id", storeId).eq("user_id", user.id).maybeSingle();
      if (m && m.active !== false) role = String(m.role ?? "member");
    }
    if (!role) return json({ error: "Sem acesso a esta loja." }, 403);
    if (action !== "quote" && role === "vendedor") return json({ error: "Seu perfil não pode comprar etiquetas." }, 403);

    const needsOrder = !["balance", "topup", "clear_cart", "list_cart", "remove_cart_item", "checkout_cart"].includes(action);
    const order = needsOrder
      ? (await admin.from("orders")
          .select("id, number, customer_id, subtotal, total, shipping_address, shipping_service_id, tracking_code, invoice_key")
          .eq("id", orderId).eq("store_id", storeId).maybeSingle()).data
      : null;
    if (needsOrder && !order) {
      return json({ error: "Pedido não encontrado nesta loja." }, 404);
    }

    const latestLabel = async (status?: string) => {
      let q = admin.from("gestor_shipment_labels").select(LABEL_COLS).eq("store_id", storeId).eq("order_id", orderId);
      if (status) q = q.eq("status", status);
      const { data } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle();
      return data;
    };

    const me = await makeMe(admin, storeId);

    // ---------------- LIST_CART ----------------
    if (action === "list_cart") {
      const cartRes = await me.call("/cart", "GET");
      const raw = Array.isArray(cartRes?.data) ? cartRes.data : (Array.isArray(cartRes) ? cartRes : []);
      const items = raw.map((it: any) => ({
        id: str(it?.id),
        protocol: str(it?.protocol),
        service_id: Number(it?.service_id ?? it?.service?.id ?? 0),
        service_name: [
          str(it?.service?.company?.name ?? it?.company?.name),
          str(it?.service?.name ?? it?.service_name),
        ].filter(Boolean).join(" ") || "Serviço",
        recipient_name: str(it?.to?.name) || "Destinatário",
        recipient_city: [str(it?.to?.city), str(it?.to?.state_abbr)].filter(Boolean).join("/"),
        invoice_key: digits(it?.invoice?.key ?? it?.options?.invoice?.key),
        price: Number(it?.price ?? it?.final_price ?? 0),
        status: str(it?.status) || "pending",
        created_at: str(it?.created_at),
      })).filter((x: any) => x.id);
      const total = items.reduce((s: number, x: any) => s + (Number.isFinite(x.price) ? x.price : 0), 0);
      return json({ items, total: round(total, 2), env: me.env });
    }

    // ---------------- REMOVE_CART_ITEM ----------------
    if (action === "remove_cart_item") {
      const itemId = str(body?.item_id);
      if (!itemId) return json({ error: "item_id inválido." }, 400);
      await me.call(`/cart/${itemId}`, "DELETE");
      return json({ ok: true, removed: itemId });
    }

    // ---------------- CHECKOUT_CART ----------------
    if (action === "checkout_cart") {
      const ids = Array.isArray(body?.item_ids)
        ? body.item_ids.map((x: any) => str(x)).filter(Boolean)
        : [];
      if (ids.length === 0) return json({ error: "Selecione ao menos uma etiqueta para pagar." }, 400);
      const checkout = await me.call("/shipment/checkout", "POST", { orders: ids });
      const generated = await me.call("/shipment/generate", "POST", { orders: ids }).catch(() => null);
      return json({ ok: true, orders: ids, checkout, generated });
    }

    // ---------------- CLEAR_CART (remove itens presos/duplicados no carrinho do Melhor Envio) ----------------
    if (action === "clear_cart") {
      const targetKey = digits(body?.invoice_key);
      const removeAll = Boolean(body?.all);
      const cartRes = await me.call("/cart", "GET");
      const list = Array.isArray(cartRes?.data) ? cartRes.data : (Array.isArray(cartRes) ? cartRes : []);
      let removed = 0;
      const errors: string[] = [];

      for (const item of list) {
        const id = str(item?.id);
        if (!id) continue;
        const itemKey = digits(item?.invoice?.key ?? item?.options?.invoice?.key);
        const matches = removeAll || (targetKey && itemKey === targetKey);
        if (!matches) continue;
        try {
          await me.call(`/cart/${id}`, "DELETE");
          removed++;
        } catch (e) {
          errors.push(`${id}: ${(e as Error).message}`);
        }
      }

      if (removed === 0 && !removeAll && targetKey && list.length > 0) {
        return json({ removed: 0, total: list.length, warning: "Não encontrei um item com essa chave exata no carrinho." });
      }
      return json({ removed, total: list.length, errors });
    }

    // ---------------- BALANCE (consulta saldo da carteira do lojista) ----------------
    if (action === "balance") {
      try {
        const bal = await me.call("/balance", "GET");
        return json({
          env: me.env,
          balance: Number(bal?.balance ?? 0),
          reserved: Number(bal?.reserved ?? 0),
          debts: Number(bal?.debts ?? 0),
        });
      } catch (e) {
        const status = (e as MeApiError).status ?? 500;
        return json({ error: (e as Error).message, code: status === 403 ? "missing_scope" : "balance_error" }, status === 403 ? 403 : 502);
      }
    }

    // ---------------- TOPUP (recarga Pix/boleto via Melhor Envio) ----------------
    if (action === "topup") {
      const value = round(Number(body?.value ?? 0), 2);
      const slug = body?.slug === "boleto" ? "boleto" : "pix";
      if (!Number.isFinite(value) || value < 1) {
        return json({ error: "Informe um valor de recarga válido (mínimo R$ 1,00)." }, 400);
      }
      try {
        const res = await me.call("/balance", "POST", {
          gateway: "yapay-transparente",
          slug,
          value,
        });
        return json({ env: me.env, slug, value, data: res });
      } catch (e) {
        const status = (e as MeApiError).status ?? 500;
        return json({ error: (e as Error).message, code: status === 403 ? "missing_scope" : "topup_error" }, status === 403 ? 403 : 502);
      }
    }

    // ---------------- PRINT ----------------
    if (action === "print") {
      const label = await latestLabel("purchased");
      if (!label?.provider_order_id) return json({ error: "Este pedido não tem etiqueta comprada." }, 404);

      const pr = await me.call("/shipment/print", "POST", { mode: "private", orders: [label.provider_order_id] });
      const url = str(pr?.url);
      if (!url) return json({ error: "O Melhor Envio não devolveu o link da etiqueta." }, 502);

      let tracking = label.tracking_code as string | null;
      let warning: string | null = null;
      if (!tracking) {
        const info = await me.call(`/orders/${label.provider_order_id}`, "GET").catch(() => null);
        tracking = str(info?.tracking) || null;
      }
      await admin.from("gestor_shipment_labels").update({
        label_url: url, printed_at: new Date().toISOString(), tracking_code: tracking, updated_at: new Date().toISOString(),
      }).eq("id", label.id);

      // Ao imprimir, o pedido passa para Enviado (mesma RPC do envio manual, com a permissao do usuario)
      if (tracking && !order.tracking_code) {
        const { error: dErr } = await userClient.rpc("gestor_expedicao_dispatch", {
          p_order: orderId,
          p_provider: "Melhor Envio",
          p_service: str(label.service_name),
          p_tracking: tracking,
          p_tracking_url: "",
        });
        if (dErr) warning = `Etiqueta pronta, mas não consegui atualizar o pedido: ${dErr.message}`;
      } else if (!tracking) {
        warning = "Etiqueta pronta. O código de rastreio ainda não foi liberado; imprima novamente em alguns minutos.";
      }
      if (tracking) {
        const fnUrl = `${Deno.env.get("SUPABASE_URL") ?? ""}/functions/v1/store-email-manage`;
        const authHdr = req.headers.get("Authorization") ?? "";
        void fetch(fnUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: authHdr },
          body: JSON.stringify({
            action: "send_tracking",
            store_id: storeId,
            order_id: orderId,
            tracking_code: tracking,
          }),
        }).catch(() => null);
      }
      return json({ url, tracking_code: tracking, warning });
    }

    // ---------------- QUOTE / BUY: dados comuns ----------------
    const docMode = body?.doc_mode === "invoice" ? "invoice" : "declaration";
    const [{ data: items }, { data: company }, custRes] = await Promise.all([
      admin.from("order_items").select("product_id, variant_id, sku, name, qty, unit_price, discount").eq("order_id", orderId).eq("store_id", storeId),
      admin.from("gestor_company").select("*").eq("store_id", storeId).maybeSingle(),
      order.customer_id
        ? admin.from("customers").select("name, email, phone, document, zip, street, number, complement, district, city, state").eq("id", order.customer_id).eq("store_id", storeId).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    const customer = (custRes as any).data;
    const parties = buildParties(company, customer, order, docMode);
    const computed = await computeVolume(admin, storeId, items ?? []);
    const volume = body?.volume ? parseVol(body.volume) : computed.volume;
    if (!volume) return json({ error: "Peso e medidas do volume devem ser maiores que zero." }, 400);

    const quoteOptionsWithErrors = async () => {
      const data = await me.call("/shipment/calculate", "POST", {
        from: { postal_code: parties.from.postal_code },
        to: { postal_code: parties.to.postal_code },
        package: volume,
        options: { receipt: false, own_hand: false, insurance_value: round(Number(order.subtotal ?? 0)) },
      });
      const options = mapOptions(data);
      const errors = toList(data)
        .filter((s: any) => s?.error)
        .map((s: any) => `${s.company?.name ?? ""} ${s.name ?? ""}: ${s.error}`.trim());
      return { options, errors };
    };
    const quoteOptions = async () => (await quoteOptionsWithErrors()).options;

    if (action === "quote") {
      let options: any[] = [];
      let quoteError: string | null = null;
      if (parties.from.postal_code.length === 8 && parties.to.postal_code.length === 8) {
        try {
          const res = await quoteOptionsWithErrors();
          options = res.options;
          if (options.length === 0 && res.errors.length > 0) {
            quoteError = [...new Set(res.errors)].slice(0, 4).join(" | ");
          } else if (options.length === 0) {
            quoteError = `Nenhum serviço retornado para ${parties.from.postal_code} → ${parties.to.postal_code}.`;
          }
        } catch (e) { quoteError = (e as Error).message; }
      } else {
        quoteError = `CEP de origem (${parties.from.postal_code || "vazio"}) ou destino (${parties.to.postal_code || "vazio"}) inválido.`;
      }
      const purchased = await latestLabel("purchased");
      return json({
        env: me.env,
        order_number: order.number,
        options,
        quote_error: quoteError,
        volume,
        estimated: computed.estimated > 0,
        invoice_key: order.invoice_key ?? null,
        service_id: order.shipping_service_id ?? null,
        label: purchased,
        missing: parties.missing,
      });
    }

    // ---------------- BUY ----------------
    if (parties.missing.length) {
      return json({ error: `Complete os dados antes de comprar: ${parties.missing.join("; ")}.`, code: "missing_data", missing: parties.missing }, 422);
    }
    const serviceId = Number(body?.service_id);
    if (!Number.isInteger(serviceId) || serviceId < 1) return json({ error: "Escolha o serviço de envio." }, 400);

    const invoiceXml = str(body?.invoice_xml);
    let invoiceKey = digits(body?.invoice_key);
    if (!invoiceKey && invoiceXml) {
      const mCh = invoiceXml.match(/<chNFe>\s*(\d{44})\s*<\/chNFe>/i) || invoiceXml.match(/Id="NFe(\d{44})"/i);
      if (mCh) invoiceKey = mCh[1];
    }
    if (docMode === "invoice" && !validNfeKey(invoiceKey)) {
      return json({ error: "Chave da NF-e inválida (44 dígitos com dígito verificador correto)." }, 422);
    }

    if (await latestLabel("purchased")) return json({ error: "Este pedido já tem etiqueta comprada." }, 409);

    const opts = await quoteOptions();
    const chosen = opts.find((o: any) => o.service_id === serviceId);
    if (!chosen) return json({ error: "Este serviço não está disponível para esta rota/volume. Recote e escolha outro." }, 422);

    const orderItems = items ?? [];
    const payload = {
      service: serviceId,
      from: parties.from,
      to: parties.to,
      products: orderItems.length
        ? orderItems.map((i: any) => {
            const qty = Math.max(1, Number(i.qty) || 1);
            const unit = Number(i.unit_price ?? 0) - Number(i.discount ?? 0) / qty;
            return { name: str(i.name).slice(0, 100) || "Produto", quantity: qty, unitary_value: Math.max(0.01, round(unit)) };
          })
        : [{ name: `Pedido ${order.number}`, quantity: 1, unitary_value: Math.max(0.01, round(Number(order.subtotal ?? 1))) }],
      volumes: [volume],
      options: {
        insurance_value: round(Number(order.subtotal ?? 0)),
        receipt: false,
        own_hand: false,
        reverse: false,
        non_commercial: docMode === "declaration",
        ...(docMode === "invoice" ? { invoice: { key: invoiceKey, ...(invoiceXml ? { xml_content: invoiceXml } : {}) } } : {}),
        platform: "SLL Hub",
        tags: [{ tag: `Pedido #${order.number}`, url: null }],
      },
    };

    await admin.from("gestor_shipment_labels").delete().eq("store_id", storeId).eq("order_id", orderId).eq("status", "error");

    let meId = "";
    try {
      const cart = await me.call("/cart", "POST", payload);
      meId = str(cart?.id);
      if (!meId) throw new Error("O Melhor Envio não devolveu o id do carrinho.");
      await me.call("/shipment/checkout", "POST", { orders: [meId] });
      await me.call("/shipment/generate", "POST", { orders: [meId] });
      const info = await me.call(`/orders/${meId}`, "GET").catch(() => null);

      const { data: saved, error: iErr } = await admin.from("gestor_shipment_labels").insert({
        store_id: storeId,
        order_id: orderId,
        provider: "melhorenvio",
        provider_order_id: meId,
        service_id: serviceId,
        service_name: `${chosen.company} ${chosen.name}`.trim(),
        price: chosen.price,
        status: "purchased",
        tracking_code: str(info?.tracking) || null,
        protocol: str(info?.protocol ?? cart?.protocol) || null,
        purchased_at: new Date().toISOString(),
        created_by: user.id,
      }).select(LABEL_COLS).single();
      if (iErr) throw iErr;

      if (docMode === "invoice") {
        await admin.from("orders").update({ invoice_key: invoiceKey }).eq("id", orderId).eq("store_id", storeId);
      }
      return json({ label: saved });
    } catch (e) {
      const msg = (e as Error).message;
      if (meId) {
        await me.call(`/cart/${meId}`, "DELETE").catch(() => null);
        await admin.from("gestor_shipment_labels").insert({
          store_id: storeId, order_id: orderId, provider: "melhorenvio", provider_order_id: meId,
          service_id: serviceId, status: "error", error_message: msg.slice(0, 500), created_by: user.id,
        });
      }
      throw e;
    }
  } catch (e) {
    const msg = (e as Error).message || "Erro ao processar a etiqueta.";
    console.error("gestor-me-label:", e);
    if (/Reconecte|não conectado|sem token/i.test(msg)) return json({ error: msg, code: "not_connected" }, 409);
    return json({ error: msg }, e instanceof MeApiError ? 502 : 500);
  }
});








