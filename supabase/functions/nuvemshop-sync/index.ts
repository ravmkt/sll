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

async function nsFetch(nsStoreId: string, token: string, path: string) {
  const res = await fetch(`https://api.nuvemshop.com.br/v1/${nsStoreId}${path}`, {
    headers: {
      Authentication: `bearer ${token}`,
      "User-Agent": "SLL Hub (contato@sllhub.com.br)",
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    const txt = (await res.text().catch(() => "")).slice(0, 250);
    throw new Error(`Erro ${res.status} na API da Nuvemshop (${path}): ${txt}`);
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

    const nsId = String(conn.nuvemshop_store_id);
    const token = String(conn.access_token);

    // Consulta produtos e pedidos reais (até 50 recentes por chamada inicial)
    const [products, orders] = await Promise.all([
      nsFetch(nsId, token, "/products?per_page=50").catch(() => []),
      nsFetch(nsId, token, "/orders?per_page=50&status=any").catch(() => []),
    ]);

    const productsCount = Array.isArray(products) ? products.length : 0;
    const ordersCount = Array.isArray(orders) ? orders.length : 0;
    const syncedAt = new Date().toISOString();

    await admin
      .from("nuvemshop_connections")
      .update({ updated_at: syncedAt })
      .eq("store_id", storeId);

    return json({
      ok: true,
      synced_at: syncedAt,
      store_name: conn.store_name,
      products_count: productsCount,
      orders_count: ordersCount,
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});