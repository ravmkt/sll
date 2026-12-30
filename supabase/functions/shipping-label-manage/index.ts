import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const str = (v: unknown) => String(v ?? "").trim();
const round = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

const LABEL_COLS =
  "id, store_id, order_id, provider, provider_order_id, service_id, service_name, price, status, tracking_code, protocol, label_url, error_message, purchased_at, printed_at, baseline_provider, baseline_price, savings_amount, created_at";

async function sfFetch(baseUrl: string, token: string, path: string, method: string, body?: unknown) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "SLLHub/1.0 (suporte@sllhub.com.br)",
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text };
  }
  if (!res.ok) {
    const msg =
      parsed?.message ||
      parsed?.error ||
      (typeof parsed?.errors === "object" ? JSON.stringify(parsed.errors) : "") ||
      `SuperFrete HTTP ${res.status}`;
    throw new Error(msg);
  }
  return parsed;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const supaUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const secretsKey = Deno.env.get("SHIPPING_SECRETS_KEY") ?? "";
  const frenetPartnerToken = Deno.env.get("FRENET_PARTNER_TOKEN") ?? "";
  const authHeader = req.headers.get("Authorization") ?? "";

  if (!authHeader.startsWith("Bearer ")) {
    return json({ error: "Não autenticado." }, 401);
  }

  try {
    const userClient = createClient(supaUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: authData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !authData?.user) {
      return json({ error: "Sessão inválida ou expirada." }, 401);
    }
    const user = authData.user;

    const body = await req.json().catch(() => ({}));
    const action = str(body?.action);
    const storeId = str(body?.store_id);

    if (!UUID.test(storeId)) return json({ error: "store_id inválido." }, 400);

    const { data: permRow, error: permErr } = await userClient
      .from("stores")
      .select("id")
      .eq("id", storeId)
      .maybeSingle();
    if (permErr) {
      return json({ error: `Erro ao validar loja: ${permErr.message}` }, 500);
    }
    if (!permRow) {
      return json({ error: "Sem permissão para esta loja." }, 403);
    }

    const admin = createClient(supaUrl, serviceKey);
    const { data: storeRow } = await admin
      .from("stores")
      .select("*")
      .eq("id", storeId)
      .maybeSingle();

    // ---------------- LIST_LABELS (UNIFICADO: ME + SUPERFRETE + FRENET) ----------------
    if (action === "list_labels") {
      const limit = Math.min(200, Math.max(1, Number(body?.limit) || 100));
      const { data: labels, error: lErr } = await admin
        .from("gestor_shipment_labels")
        .select(LABEL_COLS)
        .eq("store_id", storeId)
        .in("status", ["purchased", "printed"])
        .order("purchased_at", { ascending: false, nullsFirst: false })
        .limit(limit);
      if (lErr) return json({ error: lErr.message }, 500);

      const orderIds = Array.from(new Set((labels ?? []).map((l: any) => l.order_id).filter(Boolean)));
      let orderMap = new Map<string, { number: string | number; customer_name: string }>();
      if (orderIds.length > 0) {
        const { data: orders } = await admin
          .from("orders")
          .select("id, number, customer_name")
          .eq("store_id", storeId)
          .in("id", orderIds);
        for (const o of orders ?? []) {
          orderMap.set(o.id, { number: o.number, customer_name: o.customer_name || "" });
        }
      }

      const enriched = (labels ?? []).map((l: any) => ({
        ...l,
        order_number: orderMap.get(l.order_id)?.number ?? null,
        customer_name: orderMap.get(l.order_id)?.customer_name ?? "",
      }));
      return json({ labels: enriched });
    }

    // ---------------- BATCH_PRINT (UNIFICADO) ----------------
    if (action === "batch_print") {
      const ids: string[] = Array.isArray(body?.label_ids)
        ? body.label_ids.map((x: unknown) => str(x)).filter((x: string) => UUID.test(x))
        : [];
      if (ids.length === 0) return json({ error: "Selecione ao menos uma etiqueta." }, 400);

      const { data: labels, error: lErr } = await admin
        .from("gestor_shipment_labels")
        .select(LABEL_COLS)
        .eq("store_id", storeId)
        .in("id", ids);
      if (lErr) return json({ error: lErr.message }, 500);

      const nowIso = new Date().toISOString();
      const urls: Array<{ id: string; provider: string; url: string | null; tracking_code: string | null; error?: string }> = [];

      for (const lbl of labels ?? []) {
        if (lbl.label_url) {
          urls.push({
            id: lbl.id,
            provider: lbl.provider,
            url: lbl.label_url,
            tracking_code: lbl.tracking_code ?? null,
          });
          await admin
            .from("gestor_shipment_labels")
            .update({ printed_at: lbl.printed_at || nowIso, updated_at: nowIso })
            .eq("id", lbl.id)
            .eq("store_id", storeId);
        } else {
          urls.push({
            id: lbl.id,
            provider: lbl.provider,
            url: null,
            tracking_code: lbl.tracking_code ?? null,
            error: "URL de impressão ainda não disponível para esta etiqueta.",
          });
        }
      }
      return json({ results: urls });
    }

    // ---------------- BUY_SUPERFRETE ----------------
    if (action === "buy_superfrete") {
      if (secretsKey.length < 16) {
        return json({ error: "SHIPPING_SECRETS_KEY não configurada no servidor." }, 500);
      }

      const orderId = str(body?.order_id);
      const serviceId = Number(body?.service_id);
      const serviceName = str(body?.service_name) || `SuperFrete #${serviceId}`;
      const quotedPrice = Number(body?.price) || 0;
      const docMode = body?.doc_mode === "invoice" ? "invoice" : "declaration";
      const invoiceKey = digits(body?.invoice_key);
      const vol = body?.volume ?? {};

      if (!UUID.test(orderId)) return json({ error: "order_id inválido." }, 400);
      if (!Number.isInteger(serviceId) || serviceId < 1) {
        return json({ error: "service_id da SuperFrete inválido." }, 400);
      }

      const { data: integ } = await admin
        .from("shipping_integrations")
        .select("id, environment, status")
        .eq("store_id", storeId)
        .eq("provider", "superfrete")
        .eq("status", "connected")
        .maybeSingle();
      if (!integ?.id) {
        return json({ error: "SuperFrete não conectada nesta loja.", code: "not_connected" }, 409);
      }

      const { data: credData, error: credErr } = await admin.rpc("shipping_secret_get", {
        p_integration_id: integ.id,
        p_store_id: storeId,
        p_key: secretsKey,
      });
      const token = str(credData?.token ?? credData?.[0]?.token ?? "");
      if (credErr || !token) {
        return json({ error: "Não foi possível ler o token da SuperFrete no servidor." }, 500);
      }

      const baseUrl = integ.environment === "sandbox"
        ? "https://sandbox.superfrete.com"
        : "https://api.superfrete.com";

      const { data: order, error: oErr } = await admin
        .from("orders")
        .select("id, number, subtotal, customer_name, customer_email, customer_phone, customer_document, shipping_zip, shipping_street, shipping_number, shipping_complement, shipping_district, shipping_city, shipping_state")
        .eq("id", orderId)
        .eq("store_id", storeId)
        .maybeSingle();
      if (oErr || !order) return json({ error: "Pedido não encontrado." }, 404);

      const { data: items } = await admin
        .from("order_items")
        .select("name, qty, unit_price, discount")
        .eq("order_id", orderId);

      const fromZip = digits(storeRow.address_zip);
      const toZip = digits(order.shipping_zip);
      if (fromZip.length !== 8 || toZip.length !== 8) {
        return json({ error: "CEP de origem ou destino inválido." }, 422);
      }

      const products = (items && items.length > 0)
        ? items.map((i: any) => {
            const qty = Math.max(1, Number(i.qty) || 1);
            const unit = Math.max(0.01, round(Number(i.unit_price ?? 0) - Number(i.discount ?? 0) / qty));
            return { name: str(i.name).slice(0, 100) || "Produto", quantity: qty, unitary_value: unit };
          })
        : [{ name: `Pedido #${order.number}`, quantity: 1, unitary_value: Math.max(0.01, round(Number(order.subtotal ?? 1))) }];

      const cartPayload: Record<string, unknown> = {
        from: {
          name: str(storeRow.name) || "Loja",
          postal_code: fromZip,
          address: str(storeRow.address_street),
          number: str(storeRow.address_number) || "S/N",
          complement: str(storeRow.address_complement),
          district: str(storeRow.address_district),
          city: str(storeRow.address_city),
          state_abbr: str(storeRow.address_state).toUpperCase().slice(0, 2),
          document: digits(storeRow.document),
          email: str(storeRow.email),
          phone: digits(storeRow.phone),
        },
        to: {
          name: str(order.customer_name) || "Cliente",
          postal_code: toZip,
          address: str(order.shipping_street),
          number: str(order.shipping_number) || "S/N",
          complement: str(order.shipping_complement),
          district: str(order.shipping_district),
          city: str(order.shipping_city),
          state_abbr: str(order.shipping_state).toUpperCase().slice(0, 2),
          document: digits(order.customer_document),
          email: str(order.customer_email),
          phone: digits(order.customer_phone),
        },
        service: serviceId,
        products,
        volumes: {
          height: Math.max(1, Number(vol.height) || 2),
          width: Math.max(1, Number(vol.width) || 11),
          length: Math.max(1, Number(vol.length) || 16),
          weight: Math.max(0.05, Number(vol.weight) || 0.3),
        },
        options: {
          insurance_value: round(Number(order.subtotal ?? 0)),
          receipt: false,
          own_hand: false,
          non_commercial: docMode === "declaration",
          ...(docMode === "invoice" && invoiceKey.length === 44 ? { invoice: { key: invoiceKey } } : {}),
        },
        platform: "SLL Hub",
      };

      const cartRes = await sfFetch(baseUrl, token, "/api/v0/cart", "POST", cartPayload);
      const sfOrderId = str(cartRes?.id);
      if (!sfOrderId) {
        return json({ error: "A SuperFrete não retornou o ID da etiqueta." }, 502);
      }

      await sfFetch(baseUrl, token, "/api/v0/checkout", "POST", { orders: [sfOrderId] });
      const printRes = await sfFetch(baseUrl, token, "/api/v0/tag/print", "POST", { orders: [sfOrderId] }).catch(() => null);
      const labelUrl = str(printRes?.url) || null;
      const trackingCode = str(printRes?.tracking ?? cartRes?.tracking) || null;
      const finalPrice = Number(cartRes?.price) > 0 ? round(Number(cartRes.price)) : round(quotedPrice);

      const { data: saved, error: iErr } = await admin
        .from("gestor_shipment_labels")
        .insert({
          store_id: storeId,
          order_id: orderId,
          provider: "superfrete",
          provider_order_id: sfOrderId,
          service_id: serviceId,
          service_name: serviceName,
          price: finalPrice,
          status: "purchased",
          tracking_code: trackingCode,
          protocol: str(cartRes?.protocol) || null,
          label_url: labelUrl,
          purchased_at: new Date().toISOString(),
          baseline_provider: str(body?.baseline_provider) || null,
          baseline_price: Number(body?.baseline_price) > 0 ? round(Number(body.baseline_price)) : null,
          savings_amount: Number(body?.savings_amount) > 0 ? round(Number(body.savings_amount)) : null,
          savings_min_amount: Number(body?.savings_min_amount) >= 0 ? round(Number(body.savings_min_amount)) : null,
          savings_max_amount: Number(body?.savings_max_amount) >= 0 ? round(Number(body.savings_max_amount)) : null,
          created_by: user.id,
        })
        .select(LABEL_COLS)
        .single();
      if (iErr) return json({ error: iErr.message }, 500);

      const sfPaid = Number(body?.price ?? 0);
      const sfSavMax = Number(body?.savings_max_amount ?? body?.savings_amount ?? 0);
      const sfSavMin = Number(body?.savings_min_amount ?? sfSavMax ?? 0);
      await admin.from("shipping_savings_events").upsert(
        {
          store_id: storeId,
          order_id: orderId || null,
          order_number: str(body?.order_number) || null,
          provider: "SuperFrete",
          carrier: str(body?.carrier) || null,
          service_name: str(body?.service_name) || null,
          paid_price: sfPaid > 0 ? round(sfPaid) : 0,
          min_competitor_price: sfPaid > 0 && sfSavMin > 0 ? round(sfPaid + sfSavMin) : null,
          max_competitor_price: sfPaid > 0 && sfSavMax > 0 ? round(sfPaid + sfSavMax) : null,
          savings_min_amount: sfSavMin > 0 ? round(sfSavMin) : 0,
          savings_max_amount: sfSavMax > 0 ? round(sfSavMax) : 0,
          tracking_code: str(body?.tracking_code) || null,
          source: "label",
          dispatched_at: new Date().toISOString(),
        },
        { onConflict: "store_id,order_id" },
      ).then(() => null).catch(() => null);

      if (docMode === "invoice" && invoiceKey.length === 44) {
        await admin.from("orders").update({ invoice_key: invoiceKey }).eq("id", orderId).eq("store_id", storeId);
      }

      if (trackingCode) {
        await userClient.rpc("gestor_expedicao_dispatch", {
          p_order: orderId,
          p_provider: "SuperFrete",
          p_service: serviceName,
          p_tracking: trackingCode,
          p_tracking_url: "",
        });
      }
      if (trackingCode) {
        void fetch(`${supaUrl}/functions/v1/store-email-manage`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: authHeader },
          body: JSON.stringify({
            action: "send_tracking",
            store_id: storeId,
            order_id: orderId,
            tracking_code: trackingCode,
          }),
        }).catch(() => null);
      }

      return json({ label: saved });
    }

    // ---------------- FRENET_WALLET ----------------
    if (action === "frenet_wallet") {
      if (secretsKey.length < 16) {
        return json({ error: "SHIPPING_SECRETS_KEY não configurada no servidor." }, 500);
      }
      const { data: integ } = await admin
        .from("shipping_integrations")
        .select("id, status")
        .eq("store_id", storeId)
        .eq("provider", "frenet")
        .eq("status", "connected")
        .maybeSingle();
      if (!integ?.id) {
        return json({ error: "Frenet não conectada nesta loja.", code: "not_connected" }, 409);
      }
      const { data: credData, error: credErr } = await admin.rpc("shipping_secret_get", {
        p_integration_id: integ.id,
        p_store_id: storeId,
        p_key: secretsKey,
      });
      const lojistaToken = str(credData?.token ?? credData?.[0]?.token ?? "");
      if (credErr || !lojistaToken) {
        return json({ error: "Não foi possível ler o token da Frenet no servidor." }, 500);
      }
      try {
        const wallet = await frenetFetch(lojistaToken, frenetPartnerToken, "/v1/wallet/balance", "GET");
        const balance = round(Number(wallet?.Balance ?? wallet?.balance ?? 0));
        return json({ balance, currency: "BRL", raw_supported: true });
      } catch (err) {
        const status = (err as { status?: number })?.status;
        return json({
          balance: null,
          requires_release: status === 401 || status === 403 || status === 404,
          panel_url: "https://painel.frenet.com.br/",
          message:
            status === 401 || status === 403 || status === 404
              ? "A consulta de saldo via API (getwalletasync) ainda aguarda liberação na sua conta/parceria Frenet. Confira o saldo direto no painel da Frenet."
              : (err as Error)?.message || "Não foi possível consultar o saldo da Frenet.",
        });
      }
    }

    // ---------------- FRENET_TOPUP ----------------
    if (action === "frenet_topup") {
      const value = round(Number(body?.value ?? 0));
      return json({
        requires_manual: true,
        panel_url: "https://painel.frenet.com.br/",
        suggested_amount: value > 0 ? value : null,
        message:
          "A recarga automática via API não faz parte do modelo One-Click sem White Label. Recarregue o valor exato no painel da Frenet e volte aqui sem refazer sua cotação ou lote.",
      });
    }

        // ---------------- FRENET_TRACK (NÃO ASSUME ENDPOINT NÃO CONFIRMADO) ----------------
    if (action === "frenet_track") {
      const trackingCode = str(body?.tracking_code);
      if (!trackingCode) return json({ error: "tracking_code obrigatório." }, 400);
      return json({
        tracking_code: trackingCode,
        tracking_url: "https://www.frenet.com.br/rastreio/" + encodeURIComponent(trackingCode),
        api_polling_confirmed: false,
        requires_release: true,
        message: "Rastreio direto disponível no link da Frenet. Consulta automática via API One-Click aguardando confirmação final dos endpoints da parceria.",
      });
    }

    // ---------------- FRENET_REVERSE_STATUS (FEATURE FLAG) ----------------
    if (action === "frenet_reverse_status") {
      return json({
        supported: false,
        model: "one_click_no_white_label",
        message: "Logística reversa via Frenet One-Click ainda não está confirmada para o modelo sem White Label. Use o Melhor Envio ou gere manualmente no painel da Frenet.",
      });
    }

    // ---------------- BUY_FRENET (ONE-CLICK + IDEMPOTÊNCIA) ----------------
    if (action === "buy_frenet") {
      if (secretsKey.length < 16) {
        return json({ error: "SHIPPING_SECRETS_KEY não configurada no servidor." }, 500);
      }
      const orderId = str(body?.order_id);
      const serviceCode = str(body?.service_code ?? body?.service_id);
      const serviceName = str(body?.service_name) || `Frenet ${serviceCode}`;
      const quotedPrice = round(Number(body?.price) || 0);
      const docMode = body?.doc_mode === "invoice" ? "invoice" : "declaration";
      const invoiceKey = digits(body?.invoice_key);
      const vol = body?.volume ?? {};

      if (!UUID.test(orderId)) return json({ error: "order_id inválido." }, 400);

      // Idempotência: clique duplo / F5 nunca compra duas etiquetas
      const { data: existingLabel } = await admin
        .from("gestor_shipment_labels")
        .select(LABEL_COLS)
        .eq("store_id", storeId)
        .eq("order_id", orderId)
        .eq("provider", "frenet")
        .in("status", ["purchased", "printed"])
        .maybeSingle();
      if (existingLabel) {
        return json({ label: existingLabel, idempotent_replay: true });
      }

      const { data: integ } = await admin
        .from("shipping_integrations")
        .select("id, status")
        .eq("store_id", storeId)
        .eq("provider", "frenet")
        .eq("status", "connected")
        .maybeSingle();
      if (!integ?.id) {
        return json({ error: "Frenet não conectada nesta loja.", code: "not_connected" }, 409);
      }

      const { data: credData, error: credErr } = await admin.rpc("shipping_secret_get", {
        p_integration_id: integ.id,
        p_store_id: storeId,
        p_key: secretsKey,
      });
      const lojistaToken = str(credData?.token ?? credData?.[0]?.token ?? "");
      if (credErr || !lojistaToken) {
        return json({ error: "Não foi possível ler o token da Frenet no servidor." }, 500);
      }

      const { data: order, error: oErr } = await admin
        .from("orders")
        .select("id, number, subtotal, customer_name, customer_email, customer_phone, customer_document, shipping_zip, shipping_street, shipping_number, shipping_complement, shipping_district, shipping_city, shipping_state")
        .eq("id", orderId)
        .eq("store_id", storeId)
        .maybeSingle();
      if (oErr || !order) return json({ error: "Pedido não encontrado." }, 404);

      const fromZip = digits(storeRow?.address_zip);
      const toZip = digits(order.shipping_zip);
      if (fromZip.length !== 8 || toZip.length !== 8) {
        return json({ error: "CEP de origem ou destino inválido." }, 422);
      }

      const payload: Record<string, unknown> = {
        ServiceCode: serviceCode,
        SellerCEP: fromZip,
        RecipientCEP: toZip,
        RecipientName: str(order.customer_name) || "Cliente",
        RecipientEmail: str(order.customer_email),
        RecipientPhone: digits(order.customer_phone),
        RecipientDocument: digits(order.customer_document),
        RecipientAddress: str(order.shipping_street),
        RecipientNumber: str(order.shipping_number) || "S/N",
        RecipientComplement: str(order.shipping_complement),
        RecipientDistrict: str(order.shipping_district),
        RecipientCity: str(order.shipping_city),
        RecipientState: str(order.shipping_state).toUpperCase().slice(0, 2),
        ShipmentInvoiceValue: round(Number(order.subtotal ?? 0)),
        ...(docMode === "invoice" && invoiceKey.length === 44 ? { InvoiceKey: invoiceKey } : {}),
        ShippingItemArray: [
          {
            Height: Math.max(1, Number(vol.height) || 2),
            Width: Math.max(1, Number(vol.width) || 11),
            Length: Math.max(1, Number(vol.length) || 16),
            Weight: Math.max(0.05, Number(vol.weight) || 0.3),
            Quantity: 1,
          },
        ],
      };

      let apiRes: any;
      try {
        apiRes = await frenetFetch(lojistaToken, frenetPartnerToken, "/v1/orders/createshipmentoneclickasync", "POST", payload);
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 401 || status === 403 || status === 404) {
          return json({
            error: "Emissão interna via Frenet One-Click ainda aguarda liberação na parceria/conta. Finalize este pedido no painel da Frenet sem travar os demais.",
            code: "oneclick_not_enabled",
            panel_url: "https://painel.frenet.com.br/",
          }, 409);
        }
        return json({ error: (err as Error)?.message || "Erro ao emitir etiqueta na Frenet." }, 502);
      }

      const frenetOrderId = str(apiRes?.OrderId ?? apiRes?.orderId ?? apiRes?.id);
      const trackingCode = str(apiRes?.TrackingNumber ?? apiRes?.trackingCode ?? apiRes?.tracking) || null;
      const labelUrl = str(apiRes?.LabelUrl ?? apiRes?.labelUrl ?? apiRes?.url) || null;
      const finalPrice = Number(apiRes?.ShippingPrice ?? apiRes?.price) > 0
        ? round(Number(apiRes?.ShippingPrice ?? apiRes?.price))
        : quotedPrice;

      const { data: saved, error: iErr } = await admin
        .from("gestor_shipment_labels")
        .insert({
          store_id: storeId,
          order_id: orderId,
          provider: "frenet",
          provider_order_id: frenetOrderId || null,
          service_id: Number.isFinite(Number(serviceCode)) ? Number(serviceCode) : null,
          service_name: serviceName,
          price: finalPrice,
          status: "purchased",
          tracking_code: trackingCode,
          protocol: frenetOrderId || null,
          label_url: labelUrl,
          purchased_at: new Date().toISOString(),
          baseline_provider: str(body?.baseline_provider) || null,
          baseline_price: Number(body?.baseline_price) > 0 ? round(Number(body.baseline_price)) : null,
          savings_amount: Number(body?.savings_amount) > 0 ? round(Number(body.savings_amount)) : null,
          savings_min_amount: Number(body?.savings_min_amount) >= 0 ? round(Number(body.savings_min_amount)) : null,
          savings_max_amount: Number(body?.savings_max_amount) >= 0 ? round(Number(body.savings_max_amount)) : null,
          created_by: user.id,
        })
        .select(LABEL_COLS)
        .single();
      if (iErr) return json({ error: iErr.message }, 500);

      if (docMode === "invoice" && invoiceKey.length === 44) {
        await admin.from("orders").update({ invoice_key: invoiceKey }).eq("id", orderId).eq("store_id", storeId);
      }

      if (trackingCode) {
        await userClient.rpc("gestor_expedicao_dispatch", {
          p_order: orderId,
          p_provider: "Frenet",
          p_service: serviceName,
          p_tracking: trackingCode,
          p_tracking_url: `https://www.frenet.com.br/rastreio/${encodeURIComponent(trackingCode)}`,
        });
        void fetch(`${supaUrl}/functions/v1/store-email-manage`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: authHeader },
          body: JSON.stringify({
            action: "send_tracking",
            store_id: storeId,
            order_id: orderId,
            tracking_code: trackingCode,
          }),
        }).catch(() => null);
      }

      return json({ label: saved });
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (e) {
    console.error("shipping-label-manage:", e);
    return json({ error: (e as Error)?.message || "Erro interno." }, 500);
  }
});



