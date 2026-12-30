import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-linkedstore-hmac-sha256",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const enc = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verifyHmacHex(raw: string, secret: string, headerSig: string | null): Promise<boolean> {
  if (!headerSig) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = toHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(raw))));
  return timingSafeEqualStr(headerSig.trim().toLowerCase(), digest);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: cors });

  try {
    const secret = Deno.env.get("NUVEMSHOP_CLIENT_SECRET") ?? "";
    if (!secret) {
      console.error("nuvemshop-webhooks: NUVEMSHOP_CLIENT_SECRET ausente");
      return json({ error: "webhook secret unavailable" }, 500);
    }

    const raw = await req.text();
    const hdrSig = req.headers.get("x-linkedstore-hmac-sha256");
    const valid = await verifyHmacHex(raw, secret, hdrSig);
    if (!valid) {
      console.warn("nuvemshop-webhooks: assinatura HMAC invalida");
      return json({ error: "invalid signature" }, 401);
    }

    let payload: any = null;
    try {
      payload = raw ? JSON.parse(raw) : {};
    } catch {
      return json({ error: "invalid json" }, 400);
    }

    const event = String(payload?.event ?? "").trim() || "unknown";
    const nsStoreId = payload?.store_id != null ? String(payload.store_id).trim() : "";

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    let conn: { store_id: string; gestor_master?: boolean | null; sync_hold_until?: string | null } | null = null;
    if (nsStoreId) {
      const { data, error: cErr } = await admin
        .from("nuvemshop_connections")
        .select("store_id, gestor_master, sync_hold_until")
        .eq("nuvemshop_store_id", nsStoreId)
        .maybeSingle();
      if (cErr) throw cErr;
      conn = data;
    }

    if (
      conn?.store_id &&
      event !== "app/uninstalled" &&
      conn.sync_hold_until &&
      new Date(conn.sync_hold_until).getTime() > Date.now()
    ) {
      return json({ ok: true, event, skipped: "sync_hold", gestor_master: Boolean(conn.gestor_master) }, 200);
    }

    if (conn?.store_id) {
      const { error: logErr } = await admin.rpc("gestor_log_webhook", {
        p_store: conn.store_id,
        p_source: "nuvemshop",
        p_event: event,
        p_payload: payload,
      });
      if (logErr) console.error("nuvemshop-webhooks: erro ao gravar webhook_events", logErr.message);
    }

    if (event === "app/uninstalled" && nsStoreId) {
      const { error: uErr } = await admin
        .from("nuvemshop_connections")
        .update({ status: "disconnected", script_id: null, updated_at: new Date().toISOString() })
        .eq("nuvemshop_store_id", nsStoreId);
      if (uErr) throw uErr;

      if (
      conn?.store_id &&
      event !== "app/uninstalled" &&
      conn.sync_hold_until &&
      new Date(conn.sync_hold_until).getTime() > Date.now()
    ) {
      return json({ ok: true, event, skipped: "sync_hold", gestor_master: Boolean(conn.gestor_master) }, 200);
    }

    if (conn?.store_id) {
        await admin
          .from("gestor_channels")
          .update({ active: false })
          .eq("store_id", conn.store_id)
          .eq("channel", "nuvemshop");
      }
    }

    return json({ ok: true, event }, 200);
  } catch (e) {
    console.error("nuvemshop-webhooks error:", e instanceof Error ? e.message : String(e));
    return json({ error: "internal error" }, 500);
  }
});