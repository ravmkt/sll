import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-linkedstore-hmac-sha256",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: cors });

  try {
    const payload = await req.json().catch(() => ({}));
    const event = String(payload?.event ?? "");
    const nsStoreId = payload?.store_id != null ? String(payload.store_id) : "";

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    if (event === "app/uninstalled" && nsStoreId) {
      await admin
        .from("nuvemshop_connections")
        .update({ status: "disconnected", script_id: null, updated_at: new Date().toISOString() })
        .eq("nuvemshop_store_id", nsStoreId);
    }

    // LGPD (store/redact, customers/redact, customers/data_request) e demais eventos
    return new Response(JSON.stringify({ ok: true, event }), {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("nuvemshop-webhooks error:", e);
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});