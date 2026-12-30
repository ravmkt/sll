import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const HUB = (Deno.env.get("HUB_ORIGIN") ?? "https://app.sllhub.com.br").replace(/\/$/, "");
const NS_API = "https://api.nuvemshop.com.br/2025-03";
const TOKEN_URL = "https://www.tiendanube.com/apps/authorize/token";
const USER_AGENT = "SLL Hub ERP (suporte@sllhub.com.br)";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATE_TTL_MS = 15 * 60 * 1000;
const enc = new TextEncoder();

const back = (status: "connected" | "error", msg?: string) => {
  const u = new URL(`${HUB}/dashboard/modules/gestor/integracoes`);
  u.searchParams.set("categoria", "plataformas");
  u.searchParams.set("nuvemshop", status);
  if (msg) u.searchParams.set("message", msg);
  return Response.redirect(u.toString(), 302);
};

function toB64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64Url(s: string): string {
  const padded = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  return atob(padded);
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verifyState(stateRaw: string, secret: string): Promise<{ store_id: string; user_id: string; ts: number } | null> {
  const parts = stateRaw.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [payloadB64, sigB64] = parts;
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = toB64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(payloadB64))));
  if (!timingSafeEqualStr(sigB64, expected)) return null;
  const parsed = JSON.parse(fromB64Url(payloadB64));
  const storeId = String(parsed?.store_id ?? "");
  const userId = String(parsed?.user_id ?? "");
  const ts = Number(parsed?.ts ?? 0);
  const age = Date.now() - ts;
  if (!UUID.test(storeId) || !UUID.test(userId) || !Number.isFinite(age) || age < -60000 || age > STATE_TTL_MS) {
    return null;
  }
  return { store_id: storeId, user_id: userId, ts };
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 20000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req) => {
  try {
    const url = new URL(req.url);
    const code = url.searchParams.get("code") ?? "";
    const stateRaw = url.searchParams.get("state") ?? "";

    if (!code) return back("error", "Código de autorização não recebido da Nuvemshop.");

    const appId = Deno.env.get("NUVEMSHOP_APP_ID") ?? "60223";
    const clientSecret = Deno.env.get("NUVEMSHOP_CLIENT_SECRET") ?? "";
    const stateSecret = Deno.env.get("NUVEMSHOP_STATE_SECRET") || clientSecret;
    if (!clientSecret || !stateSecret) {
      return back("error", "Configuração da Nuvemshop indisponível no servidor.");
    }

    let verified: { store_id: string; user_id: string; ts: number } | null = null;
    try {
      verified = await verifyState(stateRaw, stateSecret);
    } catch {
      verified = null;
    }
    if (!verified) {
      return back("error", "Sessão de autorização expirada ou inválida. Inicie novamente pelo SLL Hub.");
    }
    const storeId = verified.store_id;

    const tokRes = await fetchWithTimeout(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_id: appId,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        code,
      }),
    });

    const tok = await tokRes.json().catch(() => null);
    if (!tokRes.ok || !tok?.access_token || !tok?.user_id) {
      const isRate = tokRes.status === 429;
      return back(
        "error",
        isRate
          ? "A Nuvemshop limitou temporariamente as requisições. Aguarde alguns minutos e tente novamente."
          : "Não foi possível concluir a autorização com a Nuvemshop.",
      );
    }

    const nsStoreId = String(tok.user_id);
    const accessToken = String(tok.access_token);
    const scope = tok.scope ? String(tok.scope) : null;

    let storeName: string | null = null;
    let storeDomain: string | null = null;
    try {
      const infoRes = await fetchWithTimeout(`${NS_API}/${encodeURIComponent(nsStoreId)}/store`, {
        headers: {
          Authentication: `bearer ${accessToken}`,
          "User-Agent": USER_AGENT,
          Accept: "application/json",
        },
      });
      if (infoRes.ok) {
        const info = await infoRes.json().catch(() => null);
        storeName =
          typeof info?.name === "string"
            ? info.name
            : info?.name?.pt || info?.name?.es || info?.name?.en || null;
        storeDomain = info?.original_domain || info?.domains?.[0] || null;
      }
    } catch { /* segue sem nome/domínio se falhar */ }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: storeRow } = await admin.from("stores").select("id").eq("id", storeId).maybeSingle();
    if (!storeRow) return back("error", "Loja não encontrada no SLL Hub.");

    const { error: upErr } = await admin.from("nuvemshop_connections").upsert(
      {
        store_id: storeId,
        nuvemshop_store_id: nsStoreId,
        access_token: accessToken,
        scope,
        store_name: storeName,
        store_domain: storeDomain,
        status: "connected",
        last_error: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "store_id" },
    );

    if (upErr) {
      console.error("nuvemshop-oauth-callback upsert erro:", upErr.message);
      const isConflict = /unique|duplicate|23505/i.test(upErr.message);
      return back(
        "error",
        isConflict
          ? "Esta conta da Nuvemshop já está conectada a outra loja no SLL Hub."
          : "Não foi possível salvar a conexão com a Nuvemshop.",
      );
    }

    try {
      const { error: chErr } = await admin.from("gestor_channels").upsert(
        {
          store_id: storeId,
          channel: "nuvemshop",
          label: "Nuvemshop",
          kind: "ecommerce",
          active: true,
        },
        { onConflict: "store_id,channel" },
      );
      if (chErr) console.error("gestor_channels upsert:", chErr.message);
    } catch (e) {
      console.error("gestor_channels sync error:", e);
    }
    return back("connected");
  } catch (e) {
    console.error("nuvemshop-oauth-callback erro:", e instanceof Error ? e.message : String(e));
    return back("error", "Não foi possível concluir a conexão com a Nuvemshop.");
  }
});