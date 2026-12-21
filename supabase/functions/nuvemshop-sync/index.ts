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

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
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

  // 1. Campo estruturado presente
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
    // Valor estruturado desconhecido -> fila de revisão (nunca chuta pelo texto)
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

  // 2. Pedido legado sem payment_details e sem payment_name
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

  // 3. Fallback: regra da loja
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

  // 4. Fallback: dicionário global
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

async function nsFetch(nsStoreId: string, token: string, path: string, init?: RequestInit) {
  const headers: Record<string, string> = {
    Authentication: `bearer ${token}`,
    "User-Agent": "SLL Hub (contato@sllhub.com.br)",
    Accept: "application/json",
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  if (init?.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  let res: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    res = await fetch(`https://api.nuvemshop.com.br/v1/${nsStoreId}${path}`, {
      ...init,
      headers,
    });
    if (res.status !== 429 || attempt === 1) break;
    const retryAfter = Number(res.headers.get("retry-after") ?? 0);
    const waitMs = retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : 3000;
    await new Promise((r) => setTimeout(r, waitMs));
  }
  if (!res || !res.ok) {
    const status = res?.status ?? 0;
    const txt = (await res?.text().catch(() => "") ?? "").slice(0, 250);
    throw new Error(`Erro ${status} na API da Nuvemshop (${path}): ${txt}`);
  }
  return res.json();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const body = await req.json().catch(() => ({}));
    const storeId = String(body?.store_id ?? "").trim();
    if (!storeId) return json({ error: "store_id é obrigatório." }, 400);

    const { data: conn, error: connErr } = await admin
      .from("nuvemshop_connections")
      .select("store_id, nuvemshop_store_id, access_token, store_name, status")
      .eq("store_id", storeId)
      .maybeSingle();

    if (connErr) return json({ error: connErr.message }, 500);
    if (!conn || conn.status !== "connected" || !conn.access_token) {
      return json({ error: "Loja Nuvemshop não conectada." }, 400);
    }

    // Carrega regras customizadas da loja (mapeadas pela fila de revisão)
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

      // Buscar e-mails ja existentes apenas no modo conferencia (dry_run)
      // Na exportacao real, evita estourar o rate limit (429) com GET repetido em cada lote
      const existingEmails = new Set<string>();
      if (dryRunCust) for (let page = 1; page <= 5; page++) {
        const pageData = await nsFetch(nsId, token, `/customers?per_page=200&page=${page}`).catch(() => []);
        if (!Array.isArray(pageData) || pageData.length === 0) break;
        for (const ec of pageData as any[]) {
          if (ec?.email) existingEmails.add(String(ec.email).trim().toLowerCase());
        }
        if (pageData.length < 200) break;
      }

      let wouldCreate = 0;
      let created = 0;
      let skippedExisting = 0;
      let skippedNoEmail = 0;
      const errors: Array<{ customer_id: string; message: string }> = [];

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
              message: msg,
            });
          }
        }
      }

      return json({
        ok: true,
        action: "export_customers",
        dry_run: dryRunCust,
        total_customers_in_store: Number(totalCustomersInStore ?? 0),
        total_scanned: (custs ?? []).length,
        would_create: wouldCreate,
        created_count: created,
        skipped_existing: skippedExisting,
        skipped_no_email: skippedNoEmail,
        errors_count: errors.length,
        errors: errors.slice(0, 10),
        offset,
        next_offset: offset + (custs ?? []).length,
        has_more: (custs ?? []).length === limit,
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
        .select("id, name, sku, short_description, description, price, image_url, images")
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
          .select("id, product_id, sku, price, sale_price, stock, weight_g, width_cm, height_cm, length_cm, image_url")
          .eq("store_id", storeId)
          .in("product_id", prodIds);
        for (const v of (vars ?? []) as any[]) {
          const list = varsByProd.get(v.product_id) ?? [];
          list.push(v);
          varsByProd.set(v.product_id, list);
        }
      }

      // Buscar produtos ja existentes na Nuvemshop para evitar duplicar SKU
      const existingNs = await nsFetch(nsId, token, "/products?per_page=200").catch(() => []);
      const existingSkus = new Set<string>();
      const existingProdBySku = new Map<string, number>();
      for (const ep of (Array.isArray(existingNs) ? existingNs : []) as any[]) {
        for (const ev of (ep?.variants ?? []) as any[]) {
          if (ev?.sku) {
            const k = String(ev.sku).trim().toLowerCase();
            existingSkus.add(k);
            if (ep?.id) existingProdBySku.set(k, Number(ep.id));
          }
        }
      }

      let wouldCreate = 0;
      let created = 0;
      let skipped = 0;
      const errors: Array<{ product_id: string; name?: string; sku?: string; message: string }> = [];

      for (const p of (prods ?? []) as any[]) {
        const pVars = varsByProd.get(p.id) ?? [];
        const matchedVar = pVars.find(
          (v) => v?.sku && existingSkus.has(String(v.sku).trim().toLowerCase()),
        );
        const existingNsProdId = matchedVar
          ? existingProdBySku.get(String(matchedVar.sku).trim().toLowerCase())
          : undefined;
        const hasExistingSku = Boolean(matchedVar);

        if (hasExistingSku && !updateExisting) {
          skipped++;
          continue;
        }
        if (!hasExistingSku && !createNew) {
          skipped++;
          continue;
        }

        if (dryRunExport) {
          wouldCreate++;
          continue;
        }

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
        const payload: Record<string, any> = {
          name: { pt: String(p.name ?? "").trim() || "Produto sem nome" },
          description: { pt: String(p.description ?? p.short_description ?? "").trim() },
          published: true,
          ...(imgUrls.length > 0 ? { images: imgUrls.map((src) => ({ src })) } : {}),
          ...(hasMultipleVars ? { attributes: [{ pt: "Variação" }] } : {}),
          variants:
            pVars.length > 0
              ? pVars.map((v, idx) => {
                  let valLabel = String(v.sku ?? "").trim() || `Opção ${idx + 1}`;
                  if (usedValues.has(valLabel.toLowerCase())) {
                    valLabel = `${valLabel}-${idx + 1}`;
                  }
                  usedValues.add(valLabel.toLowerCase());

                  return {
                    sku: v.sku ? String(v.sku).trim() : undefined,
                    price: Number(v.sale_price ?? v.price ?? p.price ?? 0).toFixed(2),
                    ...(sendStock
                      ? {
                          stock: Math.max(0, Math.floor(Number(v.stock ?? 0))),
                          stock_management: true,
                        }
                      : {}),
                    weight: v.weight_g ? (Number(v.weight_g) / 1000).toFixed(3) : undefined,
                    width: v.width_cm ? Number(v.width_cm).toFixed(2) : undefined,
                    height: v.height_cm ? Number(v.height_cm).toFixed(2) : undefined,
                    depth: v.length_cm ? Number(v.length_cm).toFixed(2) : undefined,
                    ...(hasMultipleVars ? { values: [{ pt: valLabel }] } : {}),
                  };
                })
              : [
                  {
                    price: Number(p.price ?? 0).toFixed(2),
                    ...(sendStock ? { stock: 0, stock_management: true } : {}),
                  },
                ],
        };

        try {
          if (hasExistingSku && existingNsProdId && updateExisting) {
            await nsFetch(nsId, token, `/products/${existingNsProdId}`, {
              method: "PUT",
              body: JSON.stringify({
                name: payload.name,
                description: payload.description,
                ...(payload.images ? { images: payload.images } : {}),
              }),
            });
          } else {
            await nsFetch(nsId, token, "/products", {
              method: "POST",
              body: JSON.stringify(payload),
            });
          }
          for (const v of pVars) {
            if (v?.sku) existingSkus.add(String(v.sku).trim().toLowerCase());
          }
          created++;
          await new Promise((r) => setTimeout(r, 150));
        } catch (err) {
          errors.push({
            product_id: String(p.id),
            name: String(p.name ?? ""),
            sku: String(p.sku ?? pVars[0]?.sku ?? ""),
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }

      return json({
        ok: true,
        action: "export_products",
        dry_run: dryRunExport,
        total_scanned: (prods ?? []).length,
        would_create: wouldCreate,
        created_count: created,
        skipped_existing_sku: skipped,
        errors_count: errors.length,
        errors: errors.slice(0, 10),
        offset,
        next_offset: offset + (prods ?? []).length,
        total_products_in_store: Number(totalProductsInStore ?? 0),
        has_more: (prods ?? []).length === limit,
      });
    }

    const [products, orders, carriers] = await Promise.all([
      nsFetch(nsId, token, "/products?per_page=50").catch(() => []),
      nsFetch(nsId, token, "/orders?per_page=50&status=any").catch(() => []),
      nsFetch(nsId, token, "/shipping_carriers").catch(() => null),
    ]);
    const carriersList = Array.isArray(carriers) ? carriers : [];

    const dryRun = body?.dry_run !== false; // padrão = modo conferência (nada gravado)
    const batchId = dryRun ? null : crypto.randomUUID();
    const productsList = Array.isArray(products) ? products : [];
    const ordersList = Array.isArray(orders) ? orders : [];

    // Consulta quais external_ids já existem para o resumo do modo conferência
    const extIds = ordersList.map((o: any) => String(o?.id ?? "")).filter(Boolean);
    const existingSet = new Set<string>();
    if (extIds.length > 0) {
      const { data: ex } = await admin
        .from("orders")
        .select("external_id")
        .eq("store_id", storeId)
        .eq("channel", "nuvemshop")
        .in("external_id", extIds);
      for (const row of (ex ?? []) as Array<{ external_id: string | null }>) {
        if (row.external_id) existingSet.add(row.external_id);
      }
    }

    const reviewAgg = new Map<string, { raw_payment_name: string; structured_method: string | null; gateway_name: string | null; count: number }>();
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
      payments_normalized: paymentsNormalized,
      payments_review_queued: reviewAgg.size,
      legacy_missing_details: legacyMissingDetails,
      orders_with_tracking: ordersWithTracking,
      shipping_cost_owner_total: Number(shippingCostOwnerTotal.toFixed(2)),
      shipping_carriers_count: carriersList.length,
      shipping_carriers_ok: Array.isArray(carriers),
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});