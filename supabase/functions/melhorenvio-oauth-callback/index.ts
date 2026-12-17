import { createClient } from "npm:@supabase/supabase-js@2";
import { verifyState } from "../_shared/oauth-state.ts";
import { currentEnv, redirectUri, requestToken, saveTokens } from "../_shared/melhorenvio.ts";

const APP_URL = Deno.env.get("APP_URL") ?? "https://app.sllhub.com.br";
const RETURN_PATH = Deno.env.get("ME_RETURN_PATH") ?? "/dashboard/modules/gestor/config-logistica";

const back = (params: Record<string, string>) => {
  const url = new URL(RETURN_PATH, APP_URL);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return Response.redirect(url.toString(), 302);
};

Deno.serve(async (req) => {
  try {
    const url = new URL(req.url);
    const oauthError = url.searchParams.get("error");
    if (oauthError) {
      return back({ melhorenvio: "error", message: url.searchParams.get("error_description") || oauthError });
    }

    const code = url.searchParams.get("code");
    const stateParam = url.searchParams.get("state");
    if (!code || !stateParam) throw new Error("Parâmetros ausentes: code ou state.");

    const stateSecret = Deno.env.get("ME_STATE_SECRET");
    if (!stateSecret) throw new Error("Melhor Envio não configurado no servidor.");

    const state = await verifyState(stateParam, stateSecret);
    const storeId = state.s;

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: store } = await admin
      .from("stores").select("id").eq("id", storeId).eq("owner_user_id", state.u).maybeSingle();
    if (!store) throw new Error("Loja não pertence ao usuário que iniciou a conexão.");

    const env = currentEnv();
    const tk = await requestToken(env, {
      grant_type: "authorization_code",
      redirect_uri: redirectUri(),
      code,
    });

    const { error: cErr } = await admin.from("melhorenvio_connections").upsert({
      store_id: storeId,
      env,
      status: "active",
      connected_by: state.u,
      connected_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    if (cErr) throw cErr;

    await saveTokens(admin, storeId, tk, null);
    return back({ melhorenvio: "connected" });
  } catch (e) {
    console.error("melhorenvio-oauth-callback:", e);
    return back({ melhorenvio: "error", message: (e as Error).message });
  }
});