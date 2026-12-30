import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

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
const str = (v: unknown) => String(v ?? "").trim();

async function pushNuvemshop(
  admin: any,
  storeId: string,
  externalOrderId: string,
  trackingCode: string,
  trackingUrl: string | null,
  shippingProvider: string | null,
) {
  const { data: conn } = await admin
    .from("nuvemshop_connections")
    .select("nuvemshop_store_id, access_token")
    .eq("store_id", storeId)
    .maybeSingle();

  if (!conn?.nuvemshop_store_id || !conn?.access_token) {
    return { status: "skipped" as const, error: "Loja Nuvemshop não conectada.", payload: null };
  }

  const base = `https://api.nuvemshop.com.br/v1/${conn.nuvemshop_store_id}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let res: Response;
  let text = "";
  try {
    res = await fetch(`${base}/orders/${encodeURIComponent(externalOrderId)}/fulfill`, {
      method: "POST",
      signal: ctrl.signal,
      headers: {
        Authentication: `bearer ${conn.access_token}`,
        "User-Agent": "SLLHub (suporte@sllhub.com.br)",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        shipping_tracking_number: trackingCode,
        ...(trackingUrl ? { shipping_tracking_url: trackingUrl } : {}),
        ...(shippingProvider ? { shipping_carrier_name: shippingProvider } : {}),
        notify_customer: true,
      }),
    });
    text = await res.text();
  } catch (e) {
    return {
      status: "failed" as const,
      error: (e as { name?: string })?.name === "AbortError" ? "Tempo esgotado (timeout) ao enviar rastreio para Nuvemshop." : String(e),
      payload: null,
    };
  } finally {
    clearTimeout(timer);
  }

  let parsed: any = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = { raw: text.slice(0, 500) }; }

  if (!res.ok) {
    const isRate = res.status === 429 || /\b1015\b|rate.?limit/i.test(text);
    return {
      status: "failed" as const,
      error: isRate ? `Limite de requisições da Nuvemshop (429 / 1015).` : (parsed?.description || parsed?.message || `Nuvemshop HTTP ${res.status}`),
      payload: parsed,
    };
  }
  return { status: "sent" as const, error: null, payload: parsed };
}

async function pushYampi(
  admin: any,
  storeId: string,
  externalOrderId: string,
  trackingCode: string,
  trackingUrl: string | null,
  shippingProvider: string | null,
) {
  const { data: conn } = await admin
    .from("yampi_connections")
    .select("alias, user_token, user_secret")
    .eq("store_id", storeId)
    .maybeSingle();

  if (!conn?.alias || !conn?.user_token || !conn?.user_secret) {
    return { status: "skipped" as const, error: "Loja Yampi não conectada.", payload: null };
  }

  const url = `https://api.dooki.com.br/v2/${encodeURIComponent(conn.alias)}/orders/${encodeURIComponent(externalOrderId)}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let res: Response;
  let text = "";
  try {
    res = await fetch(url, {
      method: "PUT",
      signal: ctrl.signal,
      headers: {
        "User-Token": conn.user_token,
        "User-Secret-Key": conn.user_secret,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        track_code: trackingCode,
        ...(trackingUrl ? { track_url: trackingUrl } : {}),
        ...(shippingProvider ? { shipment_service: shippingProvider } : {}),
      }),
    });
    text = await res.text();
  } catch (e) {
    return {
      status: "failed" as const,
      error: (e as { name?: string })?.name === "AbortError" ? "Tempo esgotado (timeout) ao enviar rastreio para Yampi." : String(e),
      payload: null,
    };
  } finally {
    clearTimeout(timer);
  }

  let parsed: any = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = { raw: text.slice(0, 500) }; }

  if (!res.ok) {
    const isRate = res.status === 429 || /\b1015\b|rate.?limit/i.test(text);
    return {
      status: "failed" as const,
      error: isRate ? `Limite de requisições da Yampi (429 / 1015).` : (parsed?.message || parsed?.error || `Yampi HTTP ${res.status}`),
      payload: parsed,
    };
  }
  return { status: "sent" as const, error: null, payload: parsed };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const supaUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const authHeader = req.headers.get("Authorization") ?? "";

  if (!authHeader.startsWith("Bearer ")) return json({ error: "Não autenticado." }, 401);

  try {
    const userClient = createClient(supaUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: u } = await userClient.auth.getUser();
    if (!u?.user) return json({ error: "Sessão inválida." }, 401);

    const body = await req.json().catch(() => ({}));
    const storeId = str(body?.store_id);
    const orderId = str(body?.order_id);
    if (!UUID.test(storeId) || !UUID.test(orderId)) {
      return json({ error: "store_id ou order_id inválido." }, 400);
    }

    const { data: st } = await userClient.from("stores").select("id").eq("id", storeId).maybeSingle();
    if (!st) return json({ error: "Sem acesso a esta loja." }, 403);

    const admin = createClient(supaUrl, serviceKey);
    const { data: order } = await admin
      .from("orders")
      .select("id, channel, external_id, tracking_code, tracking_url, shipping_provider")
      .eq("id", orderId)
      .eq("store_id", storeId)
      .maybeSingle();

    if (!order) return json({ error: "Pedido não encontrado." }, 404);

    const channel = str(order.channel).toLowerCase();
    const extId = str(order.external_id);
    const trackingCode = str(body?.tracking_code || order.tracking_code);
    const trackingUrl = str(body?.tracking_url || order.tracking_url) || null;
    const provider = str(body?.shipping_provider || order.shipping_provider) || null;

    if (!trackingCode) return json({ error: "Pedido sem código de rastreio." }, 400);

    const { data: prevLog } = await admin
      .from("gestor_channel_tracking_logs")
      .select("attempts, status")
      .eq("store_id", storeId)
      .eq("order_id", orderId)
      .eq("tracking_code", trackingCode)
      .maybeSingle();

    if (prevLog?.status === "sent" && body?.force !== true) {
      return json({ ok: true, status: "skipped", already_sent: true, error: null, payload: null });
    }

    let result: { status: "sent" | "failed" | "skipped"; error: string | null; payload: any };
    if (!extId || (channel !== "nuvemshop" && channel !== "yampi")) {
      result = {
        status: "skipped",
        error: `Canal ${channel || "local"} não requer retorno externo.`,
        payload: null,
      };
    } else if (channel === "nuvemshop") {
      result = await pushNuvemshop(admin, storeId, extId, trackingCode, trackingUrl, provider);
    } else {
      result = await pushYampi(admin, storeId, extId, trackingCode, trackingUrl, provider);
    }

    const nowIso = new Date().toISOString();
    const { error: logErr } = await admin.from("gestor_channel_tracking_logs").upsert(
      {
        store_id: storeId,
        order_id: orderId,
        channel,
        external_order_id: extId || null,
        tracking_code: trackingCode,
        tracking_url: trackingUrl,
        shipping_provider: provider,
        status: result.status,
        attempts: Number(prevLog?.attempts ?? 0) + 1,
        last_error: result.error,
        response_payload: result.payload,
        sent_at: result.status === "sent" ? nowIso : null,
        updated_at: nowIso,
      },
      { onConflict: "store_id,order_id,tracking_code" },
    );
    if (logErr) console.error("tracking-log upsert erro:", logErr.message);

    if (result.status === "sent") {
      const { error: savErr } = await admin
        .from("shipping_savings_events")
        .update({ posted_confirmed: true, posted_at: nowIso })
        .eq("store_id", storeId)
        .eq("order_id", orderId);
      if (savErr) console.error("shipping_savings_events update erro:", savErr.message);
    }

    return json({ ok: result.status === "sent" || result.status === "skipped", ...result });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});