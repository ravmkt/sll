import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NS_API = "https://api.nuvemshop.com.br/2025-03";
const USER_AGENT = "SLL Hub ERP (suporte@sllhub.com.br)";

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
    if (!user) return json({ error: "Sessão inválida." }, 401);

    const admin = createClient(supaUrl, serviceKey);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action ?? "status").trim();
    const storeId = String(body?.store_id ?? "").trim();

    if (!UUID.test(storeId)) return json({ error: "store_id inválido." }, 400);

    if (action === "status") {
      const { data } = await admin
        .from("nuvemshop_connections")
        .select("nuvemshop_store_id, store_name, store_domain, script_id, script_updated_at, status, connected_at, updated_at")
        .eq("store_id", storeId)
        .maybeSingle();
      return json({ connection: data ?? null });
    }

    if (action === "connect_token") {
      const nsStoreId = String(body?.nuvemshop_store_id ?? "").replace(/\D/g, "");
      const accessToken = String(body?.access_token ?? "").trim();

      if (!nsStoreId) return json({ error: "Informe o ID da loja na Nuvemshop (somente números)." }, 400);
      if (accessToken.length < 10) return json({ error: "Informe um Access Token válido." }, 400);

      const res = await fetch(`${NS_API}/${nsStoreId}/store`, {
        method: "GET",
        headers: {
          Authentication: `bearer ${accessToken}`,
          "User-Agent": USER_AGENT,
          Accept: "application/json",
        },
      });

      const info = await res.json().catch(() => null);
      if (!res.ok) {
        return json(
          { error: info?.message || `Nuvemshop recusou a credencial (HTTP ${res.status}).` },
          400,
        );
      }

      const storeName =
        typeof info?.name === "string"
          ? info.name
          : info?.name?.pt || info?.name?.es || info?.name?.en || null;
      const storeDomain = info?.original_domain || info?.domains?.[0] || null;

      const { error: upErr } = await admin
        .from("nuvemshop_connections")
        .upsert(
          {
            store_id: storeId,
            nuvemshop_store_id: nsStoreId,
            access_token: accessToken,
            store_name: storeName,
            store_domain: storeDomain,
            status: "connected",
            last_error: null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "store_id" },
        );

      if (upErr) return json({ error: upErr.message }, 500);
      return json({
        connected: true,
        nuvemshop_store_id: nsStoreId,
        store_name: storeName,
        store_domain: storeDomain,
      });
    }

    if (action === "disconnect") {
      const { error } = await admin
        .from("nuvemshop_connections")
        .delete()
        .eq("store_id", storeId);
      if (error) return json({ error: error.message }, 500);
      return json({ disconnected: true });
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});