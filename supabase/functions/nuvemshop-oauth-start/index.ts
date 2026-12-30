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
const enc = new TextEncoder();

function toB64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signState(payloadB64: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(payloadB64)));
  return toB64Url(sig);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    const auth = req.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Não autenticado." }, 401);

    const supaUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const appId = Deno.env.get("NUVEMSHOP_APP_ID") ?? "60223";
    const stateSecret = Deno.env.get("NUVEMSHOP_STATE_SECRET") || Deno.env.get("NUVEMSHOP_CLIENT_SECRET") || "";
    if (!stateSecret) return json({ error: "Configuração OAuth da Nuvemshop incompleta no servidor." }, 500);

    const userClient = createClient(supaUrl, anonKey, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Sessão inválida." }, 401);

    const body = await req.json().catch(() => ({}));
    const storeId = String(body?.store_id ?? "").trim();
    if (!UUID.test(storeId)) return json({ error: "store_id inválido." }, 400);

    const { data: st } = await userClient.from("stores").select("id").eq("id", storeId).maybeSingle();
    if (!st) return json({ error: "Sem acesso a esta loja." }, 403);

    const payload = JSON.stringify({
      store_id: storeId,
      user_id: user.id,
      ts: Date.now(),
      nonce: crypto.randomUUID(),
    });
    const payloadB64 = toB64Url(enc.encode(payload));
    const sig = await signState(payloadB64, stateSecret);
    const state = `${payloadB64}.${sig}`;
    const authorizeUrl = `https://www.nuvemshop.com.br/apps/${encodeURIComponent(appId)}/authorize?state=${encodeURIComponent(state)}`;

    return json({ url: authorizeUrl });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});