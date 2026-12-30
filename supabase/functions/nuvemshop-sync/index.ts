import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

type NormalizedMethod = "credit" | "debit" | "pix" | "boleto" | "cash" | "transfer" | "other";

function cleanPattern(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const STRUCTURED_MAP: Record<string, NormalizedMethod> = {
  credit_card: "credit",
  credit: "credit",
  debit_card: "debit",
  debit: "debit",
  pix: "pix",
  boleto: "boleto",
  ticket: "boleto",
  bank_slip: "boleto",
  bank_transfer: "transfer",
  wire_transfer: "transfer",
  cash: "cash",
};

const DICTIONARY_RULES: Array<{ test: RegExp; method: NormalizedMethod }> = [
  { test: /\bpix\b/, method: "pix" },
  { test: /\b(boleto|ticket|bank.?slip)\b/, method: "boleto" },
  { test: /\b(debito|debit)\b/, method: "debit" },
  { test: /\b(credito|credit|visa|mastercard|master|elo|hipercard|amex|american express|diners|cabal)\b/, method: "credit" },
  { test: /\b(transferencia|deposito bancario|ted|doc)\b/, method: "transfer" },
  { test: /\b(dinheiro|cash|especie)\b/, method: "cash" },
];

function parseInstallments(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 && Number.isInteger(n) ? n : null;
}

function normalizePayment(order: any, storeRules: Record<string, NormalizedMethod>) {
  const details = order?.payment_details && typeof order.payment_details === "object"
    ? order.payment_details
    : null;
  const structuredMethod = cleanPattern(String(details?.method ?? "")) || null;
  const cardBrand = details?.credit_card_company ? String(details.credit_card_company).trim() : null;
  const gatewayName = (order?.gateway_name ?? order?.gateway ?? null)
    ? String(order?.gateway_name ?? order?.gateway).trim()
    : null;
  const rawPaymentName =
    String(order?.payment_name ?? "").trim() ||
    [gatewayName, details?.method, cardBrand].filter(Boolean).join(" - ") ||
    "não informado";
  const rawPattern = cleanPattern(rawPaymentName);
  const installments = parseInstallments(details?.installments);

  if (structuredMethod) {
    if (STRUCTURED_MAP[structuredMethod]) {
      return {
        method: STRUCTURED_MAP[structuredMethod],
        structured_method: structuredMethod,
        raw_payment_name: rawPaymentName,
        raw_pattern: structuredMethod,
        gateway_name: gatewayName,
        card_brand: cardBrand,
        installments,
        source: "structured",
        needs_review: false,
      };
    }
    if (storeRules[structuredMethod]) {
      return {
        method: storeRules[structuredMethod],
        structured_method: structuredMethod,
        raw_payment_name: rawPaymentName,
        raw_pattern: structuredMethod,
        gateway_name: gatewayName,
        card_brand: cardBrand,
        installments,
        source: "store_rule",
        needs_review: false,
      };
    }
    return {
      method: "other" as NormalizedMethod,
      structured_method: structuredMethod,
      raw_payment_name: rawPaymentName,
      raw_pattern: structuredMethod,
      gateway_name: gatewayName,
      card_brand: cardBrand,
      installments,
      source: "unknown_structured_method",
      needs_review: true,
    };
  }

  if (!details && !String(order?.payment_name ?? "").trim()) {
    return {
      method: "other" as NormalizedMethod,
      structured_method: null,
      raw_payment_name: "não informado",
      raw_pattern: "nao informado",
      gateway_name: gatewayName,
      card_brand: null,
      installments: null,
      source: "legacy_missing_details",
      needs_review: false,
    };
  }

  if (rawPattern && storeRules[rawPattern]) {
    return {
      method: storeRules[rawPattern],
      structured_method: null,
      raw_payment_name: rawPaymentName,
      raw_pattern: rawPattern,
      gateway_name: gatewayName,
      card_brand: cardBrand,
      installments,
      source: "store_rule",
      needs_review: false,
    };
  }

  for (const rule of DICTIONARY_RULES) {
    if (rule.test.test(rawPattern)) {
      return {
        method: rule.method,
        structured_method: null,
        raw_payment_name: rawPaymentName,
        raw_pattern: rawPattern,
        gateway_name: gatewayName,
        card_brand: cardBrand,
        installments,
        source: "dictionary",
        needs_review: false,
      };
    }
  }

  return {
    method: "other" as NormalizedMethod,
    structured_method: null,
    raw_payment_name: rawPaymentName,
    raw_pattern: rawPattern,
    gateway_name: gatewayName,
    card_brand: cardBrand,
    installments,
    source: "fallback_other",
    needs_review: true,
  };
}

function isRateLimitErr(msg: string): boolean {
  return /\b429\b|\b1015\b|rate.?limit|too many requests|limite de requisi/i.test(msg);
}

function isEmptyPage404(msg: string): boolean {
  return /\b404\b/.test(msg) && /last page|not found/i.test(msg);
}

async function nsFetch(nsStoreId: string, token: string, path: string, init?: RequestInit) {
  const method = String(init?.method ?? "GET").toUpperCase();
  const maxAttempts = method === "GET" ? 2 : 1;
  const headers: Record<string, string> = {
    Authentication: `bearer ${token}`,
    "User-Agent": "SLL Hub ERP (suporte@sllhub.com.br)",
    Accept: "application/json",
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  if (init?.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const res = await fetch(`https://api.nuvemshop.com.br/v1/${encodeURIComponent(nsStoreId)}${path}`, {
        ...init,
        signal: ctrl.signal,
        headers,
      });
      if (res.ok) {
        if (res.status === 204) return null;
        const t = await res.text();
        return t ? JSON.parse(t) : null;
      }
      const txt = (await res.text().catch(() => "")).slice(0, 250);
      const isRate = res.status === 429 || /\b1015\b|rate.?limit|too many requests/i.test(txt);
      if (attempt < maxAttempts && (isRate || res.status === 502 || res.status === 503 || res.status === 504)) {
        const retryAfter = Number(res.headers.get("retry-after") ?? 0);
        const waitMs = retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : 2500;
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      if (isRate) {
        throw new Error(`Limite de requisições da Nuvemshop atingido (429 / 1015): ${txt}`);
      }
      throw new Error(`Erro ${res.status} na API da Nuvemshop (${path}): ${txt}`);
    } catch (e) {
      if ((e as { name?: string })?.name === "AbortError") {
        throw new Error(`Tempo esgotado (timeout) ao comunicar com a Nuvemshop (${path}).`);
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`Falha ao comunicar com a Nuvemshop (${path}).`);
}

async function fetchAllNsPages(nsId: string, token: string, basePath: string, perPage: number, maxPages: number): Promise<any[]> {
  const out: any[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const sep = basePath.includes("?") ? "&" : "?";
    try {
      const pageData = await nsFetch(nsId, token, `${basePath}${sep}per_page=${perPage}&page=${page}`);
      if (!Array.isArray(pageData) || pageData.length === 0) break;
      out.push(...pageData);
      if (pageData.length < perPage) break;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (isEmptyPage404(msg)) break;
      throw err;
    }
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    const auth = req.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Não autenticado." }, 401);

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Sessão inválida." }, 401);

    const body = await req.json().catch(() => ({}));
    const storeId = String(body?.store_id ?? "").trim();
    if (!UUID.test(storeId)) return json({ error: "store_id inválido." }, 400);

    const { data: st } = await userClient.from("stores").select("id").eq("id", storeId).maybeSingle();
    if (!st) return json({ error: "Sem acesso a esta loja." }, 403);

    const { data: conn, error: connErr } = await admin
      .from("nuvemshop_connections")
      .select("store_id, nuvemshop_store_id, access_token, store_name, status")
      .eq("store_id", storeId)
      .maybeSingle();

    if (connErr) return json({ error: connErr.message }, 500);
    if (!conn || conn.status !== "connected" || !conn.access_token) {
      return json({ error: "Loja Nuvemshop não conectada." }, 400);
    }

    const { data: rulesRows } = await admin
      .from("gestor_payment_normalization_rules")
      .select("raw_pattern, normalized_method")
      .eq("store_id", storeId)
      .in("channel", ["nuvemshop", "*"]);

    const storeRules: Record<string, NormalizedMethod> = {};
    for (const r of (rulesRows ?? []) as Array<{ raw_pattern: string; normalized_method: NormalizedMethod }>) {
      storeRules[cleanPattern(r.raw_pattern)] = r.normalized_method;
    }

    const nsId = String(conn.nuvemshop_store_id);
    const token = String(conn.access_token);

    if (body?.action === "export_customers") {
      const dryRunCust = body?.dry_run !== false;
      const offset = Math.max(Number(body?.offset ?? 0), 0);
      const limit = Math.min(Math.max(Number(body?.limit ?? (dryRunCust ? 100 : 10)), 1), 500);

      const { count: totalCustomersInStore } = await admin
        .from("customers")
        .select("id", { count: "exact", head: true })
        .eq("store_id", storeId);

      const onlyCustIds: string[] = Array.isArray(body?.customer_ids) ? body.customer_ids.map(String) : [];
      let custQuery = admin
        .from("customers")
        .select("id, name, email, phone, document, zip, street, number, complement, district, city, state, notes")
        .eq("store_id", storeId)
        .order("id")
        .range(offset, offset + limit - 1);
      if (onlyCustIds.length > 0) {
        custQuery = custQuery.in("id", onlyCustIds);
      }
      const { data: custs, error: cErr } = await custQuery;
      if (cErr) return json({ error: cErr.message }, 500);

      const existingEmails = new Set<string>();
      if (dryRunCust) {
        const pageData = await fetchAllNsPages(nsId, token, "/customers", 200, 15);
        for (const ec of pageData as any[]) {
          if (ec?.email) existingEmails.add(String(ec.email).trim().toLowerCase());
        }
      }

      let wouldCreate = 0;
      let created = 0;
      let skippedExisting = 0;
      let skippedNoEmail = 0;
      let rateLimited = false;
      const errors: Array<{ customer_id: string; name?: string; message: string }> = [];

      for (const c of (custs ?? []) as any[]) {
        const email = String(c.email ?? "").trim().toLowerCase();
        if (!email || !email.includes("@")) {
          skippedNoEmail++;
          continue;
        }
        if (existingEmails.has(email)) {
          skippedExisting++;
          continue;
        }

        if (dryRunCust) {
          wouldCreate++;
          continue;
        }

        const docDigits = String(c.document ?? "").replace(/\D/g, "");
        const hasAddress = Boolean(String(c.street ?? "").trim() || String(c.zip ?? "").trim());

        const payload: Record<string, any> = {
          name: String(c.name ?? "").trim() || email.split("@")[0],
          email,
          phone: c.phone ? String(c.phone).trim() : undefined,
          identification: docDigits || undefined,
          note: c.notes ? String(c.notes).trim() : undefined,
          send_email_invite: false,
          ...(hasAddress
            ? {
                addresses: [
                  {
                    address: String(c.street ?? "").trim(),
                    number: String(c.number ?? "").trim() || "S/N",
                    floor: c.complement ? String(c.complement).trim() : undefined,
                    locality: c.district ? String(c.district).trim() : undefined,
                    city: String(c.city ?? "").trim(),
                    province: String(c.state ?? "").trim(),
                    zipcode: String(c.zip ?? "").replace(/\D/g, ""),
                    country: "BR",
                  },
                ],
              }
            : {}),
        };

        try {
          await nsFetch(nsId, token, "/customers", {
            method: "POST",
            body: JSON.stringify(payload),
          });
          existingEmails.add(email);
          created++;
          await new Promise((r) => setTimeout(r, 1500));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (/422/.test(msg) && /already|taken|duplicate|exist|já|unique/i.test(msg)) {
            existingEmails.add(email);
            skippedExisting++;
          } else {
            errors.push({
              customer_id: String(c.id),
              name: c.name ? String(c.name) : undefined,
              message: msg,
            });
            if (isRateLimitErr(msg)) {
              rateLimited = true;
              break;
            }
          }
        }
      }

      return json({
        ok: true,
        action: "export_customers",
        dry_run: dryRunCust,
        rate_limited: rateLimited,
        total_customers_in_store: Number(totalCustomersInStore ?? 0),
        total_scanned: (custs ?? []).length,
        would_create: wouldCreate,
        created_count: created,
        skipped_existing: skippedExisting,
        skipped_no_email: skippedNoEmail,
        errors_count: errors.length,
        errors: errors.slice(0, 50),
        offset,
        next_offset: offset + (custs ?? []).length,
        has_more: !rateLimited && (custs ?? []).length === limit,
      });
    }

    if (body?.action === "export_products") {
      const dryRunExport = body?.dry_run !== false;
      const createNew = body?.create_new !== false;
      const updateExisting = body?.update_existing === true;
      const sendStock = body?.send_stock !== false;

      const { count: totalProductsInStore } = await admin
        .from("products")
        .select("id", { count: "exact", head: true })
        .eq("store_id", storeId);

      const offset = Math.max(Number(body?.offset ?? 0), 0);
      const limit = Math.min(Math.max(Number(body?.limit ?? (dryRunExport ? 100 : 10)), 1), 500);
      const onlyIds: string[] = Array.isArray(body?.product_ids) ? body.product_ids.map(String) : [];

      let prodQuery = admin
        .from("products")
        .select("id, name, sku, short_description, description, price, sale_price, active, image_url, images, gross_weight_kg, width_cm, height_cm, depth_cm")
        .eq("store_id", storeId)
        .order("id")
        .range(offset, offset + limit - 1);

      if (onlyIds.length > 0) {
        prodQuery = prodQuery.in("id", onlyIds);
      }

      const { data: prods, error: pErr } = await prodQuery;
      if (pErr) return json({ error: pErr.message }, 500);

      const prodIds = (prods ?? []).map((p: any) => p.id);
      const varsByProd = new Map<string, any[]>();
      if (prodIds.length > 0) {
        const { data: vars } = await admin
          .from("product_variants")
          .select("id, product_id, sku, option_name, option_value, price, sale_price, stock, weight_g, width_cm, height_cm, length_cm, image_url")
          .eq("store_id", storeId)
          .in("product_id", prodIds);
        for (const v of (vars ?? []) as any[]) {
          const list = varsByProd.get(v.product_id) ?? [];
          list.push(v);
          varsByProd.set(v.product_id, list);
        }
      }

      // Busca todas as paginas existentes para evitar duplicar SKU (aborta se falhar em vez de assumir vazio)
      const existingNs = await fetchAllNsPages(nsId, token, "/products", 200, 25);
      const existingSkus = new Set<string>();
      const existingProdBySku = new Map<string, number>();
      const existingVarBySku = new Map<string, { prodId: number; varId: number }>();
      for (const ep of existingNs as any[]) {
        for (const ev of (ep?.variants ?? []) as any[]) {
          if (ev?.sku) {
            const k = String(ev.sku).trim().toLowerCase();
            existingSkus.add(k);
            if (ep?.id) existingProdBySku.set(k, Number(ep.id));
            if (ep?.id && ev?.id) {
              existingVarBySku.set(k, { prodId: Number(ep.id), varId: Number(ev.id) });
            }
          }
        }
      }

      let wouldCreate = 0;
      let wouldUpdate = 0;
      let created = 0;
      let updated = 0;
      let skipped = 0;
      let rateLimited = false;
      const errors: Array<{ product_id: string; name?: string; sku?: string; message: string }> = [];
      const nowIso = new Date().toISOString();

      for (const p of (prods ?? []) as any[]) {
        const pVars = varsByProd.get(p.id) ?? [];
        const matchedVar = pVars.find(
          (v) => v?.sku && existingSkus.has(String(v.sku).trim().toLowerCase()),
        );
        const prodSkuKey = String(p.sku ?? "").trim().toLowerCase();
        const existingNsProdId = matchedVar
          ? existingProdBySku.get(String(matchedVar.sku).trim().toLowerCase())
          : (prodSkuKey ? existingProdBySku.get(prodSkuKey) : undefined);
        const hasExistingSku = Boolean(existingNsProdId);

        if (hasExistingSku && !updateExisting) {
          skipped++;
          continue;
        }
        if (!hasExistingSku && !createNew) {
          skipped++;
          continue;
        }

        if (dryRunExport) {
          if (hasExistingSku) wouldUpdate++;
          else wouldCreate++;
          continue;
        }

        try {
          const hasMultipleVars = pVars.length > 1;
          const usedValues = new Set<string>();
          const rawImgs: unknown[] = [];
          if (p.image_url) rawImgs.push(p.image_url);
          if (Array.isArray(p.images)) {
            for (const img of p.images) {
              if (typeof img === "string") rawImgs.push(img);
              else if (img && typeof img === "object") {
                rawImgs.push((img as any).url ?? (img as any).src ?? "");
              }
            }
          }
          for (const v of pVars) {
            if (v?.image_url) rawImgs.push(v.image_url);
          }
          const imgUrls = Array.from(
            new Set(
              rawImgs
                .map((u) => String(u ?? "").trim())
                .filter((u) => /^https?:\/\//i.test(u)),
            ),
          );

          const attrName = String(pVars.find((v) => v?.option_name)?.option_name ?? "").trim() || "Variação";

          const buildVariantPayload = (v: any, idx: number, forUpdate: boolean) => {
            const basePrice = Number(v.price ?? p.price ?? 0);
            if (!(basePrice > 0)) {
              throw new Error(`Preço zerado ou inválido no SKU ${v.sku || p.sku || "(sem SKU)"}. Defina um preço maior que R$ 0,00.`);
            }
            const rawSale = Number(v.sale_price ?? p.sale_price ?? 0);
            const hasPromo = rawSale > 0 && rawSale < basePrice;

            const weightKg = Number(v.weight_g) > 0
              ? Number(v.weight_g) / 1000
              : (Number(p.gross_weight_kg) > 0 ? Number(p.gross_weight_kg) : 0);
            const widthCm = Number(v.width_cm) > 0 ? Number(v.width_cm) : (Number(p.width_cm) > 0 ? Number(p.width_cm) : 0);
            const heightCm = Number(v.height_cm) > 0 ? Number(v.height_cm) : (Number(p.height_cm) > 0 ? Number(p.height_cm) : 0);
            const depthCm = Number(v.length_cm) > 0 ? Number(v.length_cm) : (Number(p.depth_cm) > 0 ? Number(p.depth_cm) : 0);

            const vp: Record<string, any> = {
              price: basePrice.toFixed(2),
              ...(hasPromo
                ? { promotional_price: rawSale.toFixed(2) }
                : (forUpdate ? { promotional_price: null } : {})),
              ...(sendStock
                ? {
                    stock: Math.max(0, Math.floor(Number(v.stock ?? 0))),
                    stock_management: true,
                  }
                : {}),
              ...(weightKg > 0 ? { weight: weightKg.toFixed(3) } : {}),
              ...(widthCm > 0 ? { width: widthCm.toFixed(2) } : {}),
              ...(heightCm > 0 ? { height: heightCm.toFixed(2) } : {}),
              ...(depthCm > 0 ? { depth: depthCm.toFixed(2) } : {}),
            };

            if (!forUpdate) {
              vp.sku = v.sku ? String(v.sku).trim() : undefined;
              if (hasMultipleVars) {
                let valLabel = String(v.option_value ?? v.sku ?? "").trim() || `Opção ${idx + 1}`;
                if (usedValues.has(valLabel.toLowerCase())) {
                  valLabel = `${valLabel}-${idx + 1}`;
                }
                usedValues.add(valLabel.toLowerCase());
                vp.values = [{ pt: valLabel }];
              }
            }
            return vp;
          };

          const sourceVars = pVars.length > 0
            ? pVars
            : [{
                sku: p.sku || undefined,
                price: p.price,
                sale_price: p.sale_price,
                stock: 0,
                weight_g: 0,
                width_cm: 0,
                height_cm: 0,
                length_cm: 0,
              }];

          if (hasExistingSku && existingNsProdId && updateExisting) {
            await nsFetch(nsId, token, `/products/${existingNsProdId}`, {
              method: "PUT",
              body: JSON.stringify({
                name: { pt: String(p.name ?? "").trim() || "Produto sem nome" },
                description: { pt: String(p.description ?? p.short_description ?? "").trim() },
                published: p.active !== false,
                ...(imgUrls.length > 0 ? { images: imgUrls.map((src) => ({ src })) } : {}),
              }),
            });

            for (let idx = 0; idx < sourceVars.length; idx++) {
              const v = sourceVars[idx];
              const k = String(v?.sku ?? "").trim().toLowerCase();
              const info = k ? existingVarBySku.get(k) : undefined;
              if (info && info.prodId === existingNsProdId) {
                await nsFetch(nsId, token, `/products/${existingNsProdId}/variants/${info.varId}`, {
                  method: "PUT",
                  body: JSON.stringify(buildVariantPayload(v, idx, true)),
                });
                await new Promise((r) => setTimeout(r, 250));
              }
            }
            updated++;
          } else {
            const payload: Record<string, any> = {
              name: { pt: String(p.name ?? "").trim() || "Produto sem nome" },
              description: { pt: String(p.description ?? p.short_description ?? "").trim() },
              published: p.active !== false,
              ...(imgUrls.length > 0 ? { images: imgUrls.map((src) => ({ src })) } : {}),
              ...(hasMultipleVars ? { attributes: [{ pt: attrName }] } : {}),
              variants: sourceVars.map((v, idx) => buildVariantPayload(v, idx, false)),
            };
            const createdProd = await nsFetch(nsId, token, "/products", {
              method: "POST",
              body: JSON.stringify(payload),
            });
            if (createdProd?.id) {
              for (const cv of (createdProd?.variants ?? []) as any[]) {
                if (cv?.sku) {
                  const k = String(cv.sku).trim().toLowerCase();
                  existingSkus.add(k);
                  existingProdBySku.set(k, Number(createdProd.id));
                  if (cv?.id) existingVarBySku.set(k, { prodId: Number(createdProd.id), varId: Number(cv.id) });
                }
              }
            }
            created++;
          }

          for (const v of sourceVars) {
            if (v?.sku) existingSkus.add(String(v.sku).trim().toLowerCase());
          }

          await admin
            .schema("erp")
            .from("product_channels")
            .upsert(
              { store_id: storeId, product_id: p.id, channel: "nuvemshop", status: "published", updated_at: nowIso },
              { onConflict: "store_id,product_id,channel" },
            );

          await new Promise((r) => setTimeout(r, 400));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push({
            product_id: String(p.id),
            name: String(p.name ?? ""),
            sku: String(p.sku ?? pVars[0]?.sku ?? ""),
            message: msg,
          });
          if (isRateLimitErr(msg)) {
            rateLimited = true;
            break;
          }
        }
      }

      if (!dryRunExport && (created > 0 || updated > 0)) {
        const holdUntil = new Date(Date.now() + 2 * 60 * 1000).toISOString();
        await admin
          .from("nuvemshop_connections")
          .update({ sync_hold_until: holdUntil, updated_at: new Date().toISOString() })
          .eq("store_id", storeId);
      }

      return json({
        ok: true,
        action: "export_products",
        dry_run: dryRunExport,
        rate_limited: rateLimited,
        total_scanned: (prods ?? []).length,
        would_create: wouldCreate,
        would_update: wouldUpdate,
        created_count: created,
        updated_count: updated,
        skipped_existing_sku: skipped,
        errors_count: errors.length,
        errors: errors.slice(0, 50),
        offset,
        next_offset: offset + (prods ?? []).length,
        total_products_in_store: Number(totalProductsInStore ?? 0),
        has_more: !rateLimited && (prods ?? []).length === limit,
      });
    }

    if (body?.action === "import_products") {
      const dryRunImp = body?.dry_run === true;
      const nsProducts = await fetchAllNsPages(nsId, token, "/products", 100, 20);
      const nowIso = new Date().toISOString();

      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      const errors: Array<{ nuvemshop_id: string; name?: string; message: string }> = [];

      for (const np of nsProducts as any[]) {
        const nsProdId = String(np?.id ?? "");
        const name = String(np?.name?.pt ?? np?.name?.es ?? np?.name?.en ?? np?.name ?? "").trim() || "Produto Nuvemshop";
        const desc = String(np?.description?.pt ?? np?.description?.es ?? np?.description?.en ?? np?.description ?? "").trim();
        const vars = Array.isArray(np?.variants) && np.variants.length > 0 ? np.variants : [];
        const firstVar = vars[0] ?? {};
        const mainSku = String(firstVar?.sku ?? "").trim() || null;
        const basePrice = Number(firstVar?.price ?? 0) || 0;
        const promoRaw = Number(firstVar?.promotional_price ?? 0) || 0;
        const salePrice = promoRaw > 0 && promoRaw < basePrice ? promoRaw : null;

        const imgs = Array.isArray(np?.images)
          ? np.images.map((im: any) => String(im?.src ?? im?.url ?? "").trim()).filter((u: string) => /^https?:\/\//i.test(u))
          : [];
        const mainImg = imgs[0] ?? null;

        if (dryRunImp) {
          createdCount++;
          continue;
        }

        try {
          let existingId: string | null = null;
          if (mainSku) {
            const { data: exBySku } = await admin
              .from("products")
              .select("id")
              .eq("store_id", storeId)
              .ilike("sku", mainSku)
              .maybeSingle();
            if (exBySku?.id) existingId = String(exBySku.id);
          }

          let productId = existingId;
          const prodPayload: Record<string, any> = {
            store_id: storeId,
            name,
            sku: mainSku,
            description: desc || null,
            price: basePrice,
            sale_price: salePrice,
            active: np?.published !== false,
            image_url: mainImg,
            images: imgs,
            gross_weight_kg: Number(firstVar?.weight ?? 0) > 0 ? Number(firstVar.weight) : null,
            width_cm: Number(firstVar?.width ?? 0) > 0 ? Number(firstVar.width) : null,
            height_cm: Number(firstVar?.height ?? 0) > 0 ? Number(firstVar.height) : null,
            depth_cm: Number(firstVar?.depth ?? 0) > 0 ? Number(firstVar.depth) : null,
            updated_at: nowIso,
          };

          if (productId) {
            const { error: uErr } = await admin
              .from("products")
              .update(prodPayload)
              .eq("id", productId)
              .eq("store_id", storeId);
            if (uErr) throw uErr;
            updatedCount++;
          } else {
            const { data: ins, error: iErr } = await admin
              .from("products")
              .insert(prodPayload)
              .select("id")
              .single();
            if (iErr) throw iErr;
            productId = String(ins.id);
            createdCount++;
          }

          for (let i = 0; i < vars.length; i++) {
            const v = vars[i];
            const vSku = String(v?.sku ?? "").trim() || null;
            const vPrice = Number(v?.price ?? basePrice) || 0;
            const vPromoRaw = Number(v?.promotional_price ?? 0) || 0;
            const vSalePrice = vPromoRaw > 0 && vPromoRaw < vPrice ? vPromoRaw : null;
            const vStock = Math.max(0, Math.floor(Number(v?.stock ?? 0)));
            const vWeightG = Number(v?.weight ?? 0) > 0 ? Math.round(Number(v.weight) * 1000) : null;
            const vOptionVal = Array.isArray(v?.values) && v.values[0]
              ? String(v.values[0]?.pt ?? v.values[0]?.es ?? v.values[0]?.en ?? "").trim()
              : null;

            const varPayload: Record<string, any> = {
              store_id: storeId,
              product_id: productId,
              sku: vSku,
              option_name: vOptionVal ? (String(np?.attributes?.[0]?.pt ?? "Variação").trim() || "Variação") : null,
              option_value: vOptionVal,
              price: vPrice,
              sale_price: vSalePrice,
              stock: vStock,
              weight_g: vWeightG,
              width_cm: Number(v?.width ?? 0) > 0 ? Number(v.width) : null,
              height_cm: Number(v?.height ?? 0) > 0 ? Number(v.height) : null,
              length_cm: Number(v?.depth ?? 0) > 0 ? Number(v.depth) : null,
              image_url: mainImg,
            };

            let exVarId: string | null = null;
            if (vSku) {
              const { data: ev } = await admin
                .from("product_variants")
                .select("id")
                .eq("store_id", storeId)
                .eq("product_id", productId)
                .ilike("sku", vSku)
                .maybeSingle();
              if (ev?.id) exVarId = String(ev.id);
            }

            if (exVarId) {
              await admin.from("product_variants").update(varPayload).eq("id", exVarId);
            } else {
              await admin.from("product_variants").insert(varPayload);
            }
          }

          await admin
            .schema("erp")
            .from("product_channels")
            .upsert(
              { store_id: storeId, product_id: productId, channel: "nuvemshop", status: "published", updated_at: nowIso },
              { onConflict: "store_id,product_id,channel" },
            );
        } catch (err) {
          errors.push({
            nuvemshop_id: nsProdId,
            name,
            message: err instanceof Error ? err.message : String(err),
          });
          skippedCount++;
        }
      }

      return json({
        ok: true,
        action: "import_products",
        dry_run: dryRunImp,
        total_scanned: nsProducts.length,
        created_count: createdCount,
        updated_count: updatedCount,
        skipped_count: skippedCount,
        errors_count: errors.length,
        errors: errors.slice(0, 30),
      });
    }

    // Default: sync de pedidos (conferencia ou gravacao real)
    const [productsList, ordersList, carriers] = await Promise.all([
      fetchAllNsPages(nsId, token, "/products", 50, 5),
      fetchAllNsPages(nsId, token, "/orders?status=any", 50, 10),
      nsFetch(nsId, token, "/shipping_carriers").catch(() => null),
    ]);
    const carriersList = Array.isArray(carriers) ? carriers : [];

    const dryRun = body?.dry_run !== false;
    const batchId = dryRun ? null : crypto.randomUUID();

    const extIds = ordersList.map((o: any) => String(o?.id ?? "")).filter(Boolean);
    const existingSet = new Set<string>();
    if (extIds.length > 0) {
      for (let i = 0; i < extIds.length; i += 200) {
        const { data: ex } = await admin
          .from("orders")
          .select("external_id")
          .eq("store_id", storeId)
          .eq("channel", "nuvemshop")
          .in("external_id", extIds.slice(i, i + 200));
        for (const row of (ex ?? []) as Array<{ external_id: string | null }>) {
          if (row.external_id) existingSet.add(row.external_id);
        }
      }
    }

    const reviewAgg = new Map<string, { raw_payment_name: string; structured_method: string | null; gateway_name: string | null; count: number }>();
    const syncErrors: Array<{ external_id: string; message: string }> = [];
    let paymentsNormalized = 0;
    let legacyMissingDetails = 0;
    let createdCount = 0;
    let updatedCount = 0;
    let errorsCount = 0;
    let ordersWithTracking = 0;
    let shippingCostOwnerTotal = 0;

    for (const o of ordersList) {
      const extId = String(o?.id ?? "");
      if (String(o?.shipping_tracking_number ?? "").trim()) ordersWithTracking++;
      shippingCostOwnerTotal += Number(o?.shipping_cost_owner ?? 0) || 0;
      const norm = normalizePayment(o, storeRules);
      paymentsNormalized++;
      if (norm.source === "legacy_missing_details") legacyMissingDetails++;

      if (norm.needs_review) {
        const key = norm.raw_pattern || "desconhecido";
        const prev = reviewAgg.get(key);
        if (prev) prev.count += 1;
        else {
          reviewAgg.set(key, {
            raw_payment_name: norm.raw_payment_name,
            structured_method: norm.structured_method,
            gateway_name: norm.gateway_name,
            count: 1,
          });
        }
      }

      if (dryRun) {
        if (existingSet.has(extId)) updatedCount++;
        else createdCount++;
      } else {
        const { data: ing, error: ingErr } = await admin.rpc("gestor_ingest_nuvemshop_order", {
          p_payload: {
            store_id: storeId,
            import_batch_id: batchId,
            order: o,
            payment_normalized: norm,
          },
        });
        if (ingErr || !ing?.ok) {
          errorsCount++;
          if (syncErrors.length < 20) {
            syncErrors.push({
              external_id: extId,
              message: ingErr?.message || String(ing?.error ?? "Falha ao gravar pedido"),
            });
          }
        } else if (ing?.existed) {
          updatedCount++;
        } else {
          createdCount++;
        }
      }
    }

    const nowIso = new Date().toISOString();
    if (!dryRun) {
      for (const [pattern, item] of reviewAgg.entries()) {
        await admin.from("gestor_payment_review_queue").upsert(
          {
            store_id: storeId,
            channel: "nuvemshop",
            raw_pattern: pattern,
            raw_payment_name: item.raw_payment_name,
            structured_method: item.structured_method,
            gateway_name: item.gateway_name,
            orders_count: item.count,
            resolved: false,
            last_seen_at: nowIso,
          },
          { onConflict: "store_id,channel,raw_pattern" },
        );
      }
      await admin
        .from("nuvemshop_connections")
        .update({ updated_at: nowIso })
        .eq("store_id", storeId);
    }

    return json({
      ok: true,
      dry_run: dryRun,
      batch_id: batchId,
      synced_at: nowIso,
      store_name: conn.store_name,
      products_count: productsList.length,
      orders_count: ordersList.length,
      would_create: dryRun ? createdCount : 0,
      would_update: dryRun ? updatedCount : 0,
      created_count: dryRun ? 0 : createdCount,
      updated_count: dryRun ? 0 : updatedCount,
      errors_count: errorsCount,
      errors: syncErrors,
      payments_normalized: paymentsNormalized,
      payments_review_queued: reviewAgg.size,
      legacy_missing_details: legacyMissingDetails,
      orders_with_tracking: ordersWithTracking,
      shipping_cost_owner_total: Number(shippingCostOwnerTotal.toFixed(2)),
      shipping_carriers_count: carriersList.length,
      shipping_carriers_ok: Array.isArray(carriers),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json({ error: msg }, isRateLimitErr(msg) ? 429 : 500);
  }
});