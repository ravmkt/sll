import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export type MeEnv = "sandbox" | "production";

export const DAY = 86_400_000;
export const REFRESH_VALID_DAYS = 45; // validade do refresh_token (documentacao do Melhor Envio)

export const ME_BASE: Record<MeEnv, string> = {
  sandbox: "https://sandbox.melhorenvio.com.br",
  production: "https://melhorenvio.com.br",
};

export class MeHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const currentEnv = (): MeEnv => (Deno.env.get("ME_ENV") === "production" ? "production" : "sandbox");

export const userAgent = () => `SLL Hub (${Deno.env.get("ME_CONTACT_EMAIL") ?? ""})`;

export const redirectUri = () =>
  Deno.env.get("ME_REDIRECT_URI") ?? `${Deno.env.get("SUPABASE_URL")}/functions/v1/melhorenvio-oauth-callback`;

function credentials(env: MeEnv) {
  const sfx = env === "production" ? "PROD" : "SANDBOX";
  const id = Deno.env.get(`ME_CLIENT_ID_${sfx}`);
  const secret = Deno.env.get(`ME_CLIENT_SECRET_${sfx}`);
  if (!id || !secret) throw new Error(`Credenciais do Melhor Envio (${env}) não configuradas.`);
  return { id, secret };
}

export type MeTokenResponse = {
  token_type: string;
  expires_in: number;
  access_token: string;
  refresh_token?: string;
};

// POST {base}/oauth/token (authorization_code ou refresh_token)
export async function requestToken(env: MeEnv, params: Record<string, string>): Promise<MeTokenResponse> {
  const c = credentials(env);
  const resp = await fetch(`${ME_BASE[env]}/oauth/token`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": userAgent(),
    },
    body: new URLSearchParams({ ...params, client_id: c.id, client_secret: c.secret }),
  });
  const tk = await resp.json().catch(() => ({}));
  if (!resp.ok || !tk.access_token) {
    throw new MeHttpError(String(tk.error_description || tk.message || tk.error || `HTTP ${resp.status}`), resp.status);
  }
  return tk as MeTokenResponse;
}

async function save(admin: SupabaseClient, storeId: string, tk: MeTokenResponse, previousRefresh: string | null) {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const exp = new Date(now + Number(tk.expires_in ?? 0) * 1000).toISOString();
  const refreshExp = new Date(now + REFRESH_VALID_DAYS * DAY).toISOString();

  const { error: e1 } = await admin.from("melhorenvio_tokens").upsert({
    store_id: storeId,
    access_token: tk.access_token,
    refresh_token: tk.refresh_token ?? previousRefresh,
    updated_at: nowIso,
  });
  if (e1) throw e1;

  const { error: e2 } = await admin.from("melhorenvio_connections").update({
    status: "active",
    token_expires_at: exp,
    refresh_expires_at: refreshExp,
    last_refresh_at: nowIso,
    last_error: null,
    updated_at: nowIso,
  }).eq("store_id", storeId);
  if (e2) throw e2;
  return { exp, refreshExp };
}

export { save as saveTokens };

// Renova com o refresh_token. Erro 400/401 = sessao perdida: marca como expirada.
export async function refreshConnection(admin: SupabaseClient, storeId: string): Promise<string> {
  const { data: conn } = await admin.from("melhorenvio_connections")
    .select("store_id, env, status").eq("store_id", storeId).maybeSingle();
  if (!conn || conn.status === "revoked") throw new Error("Melhor Envio não conectado nesta loja.");

  const { data: sec } = await admin.from("melhorenvio_tokens")
    .select("access_token, refresh_token").eq("store_id", storeId).maybeSingle();

  const markExpired = async (msg: string) => {
    await admin.from("melhorenvio_connections")
      .update({ status: "expired", last_error: msg, updated_at: new Date().toISOString() }).eq("store_id", storeId);
  };

  if (!sec?.refresh_token) {
    await markExpired("Sem refresh_token.");
    throw new Error("Sessão do Melhor Envio expirada. Reconecte a conta.");
  }

  try {
    const tk = await requestToken(conn.env as MeEnv, { grant_type: "refresh_token", refresh_token: sec.refresh_token });
    await save(admin, storeId, tk, sec.refresh_token);
    return tk.access_token;
  } catch (e) {
    const status = (e as MeHttpError).status ?? 0;
    const msg = (e as Error).message;
    if (status === 400 || status === 401) {
      await markExpired(msg);
      throw new Error("Sessão do Melhor Envio expirada. Reconecte a conta.");
    }
    await admin.from("melhorenvio_connections")
      .update({ last_error: msg, updated_at: new Date().toISOString() }).eq("store_id", storeId);
    throw e;
  }
}

// Usada pelas proximas funcoes (cotacao, carrinho etc.)
export async function getValidAccessToken(admin: SupabaseClient, storeId: string): Promise<{ token: string; env: MeEnv }> {
  const { data: conn } = await admin.from("melhorenvio_connections")
    .select("env, status, token_expires_at").eq("store_id", storeId).maybeSingle();
  if (!conn || conn.status === "revoked") throw new Error("Melhor Envio não conectado nesta loja.");
  if (conn.status === "expired") throw new Error("Sessão do Melhor Envio expirada. Reconecte a conta.");

  const { data: sec } = await admin.from("melhorenvio_tokens")
    .select("access_token").eq("store_id", storeId).maybeSingle();
  if (!sec?.access_token) throw new Error("Token do Melhor Envio não encontrado. Reconecte a conta.");

  const exp = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : 0;
  if (exp - Date.now() > 60_000) return { token: sec.access_token, env: conn.env as MeEnv };
  return { token: await refreshConnection(admin, storeId), env: conn.env as MeEnv };
}