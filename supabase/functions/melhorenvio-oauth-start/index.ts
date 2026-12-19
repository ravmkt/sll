import { createClient } from "npm:@supabase/supabase-js@2";
import { createState } from "../_shared/oauth-state.ts";
import { ME_BASE, currentEnv, redirectUri } from "../_shared/melhorenvio.ts";

// Escopos: vao so na URL de autorizacao (nao existem no cadastro do app).
// Mudar esta lista exige nova autorizacao do lojista.
const SCOPES = [
  "shipping-calculate",
  "shipping-companies",
  "shipping-checkout",
  "shipping-generate",
  "shipping-print",
  "shipping-tracking",
  "shipping-cancel",
  "shipping-preview",
  "cart-read",
  "cart-write",
  "users-read",
  "transactions-read",
];

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    const auth = req.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Não autenticado." }, 401);

    const supaUrl = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(supaUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Sessão inválida. Entre novamente." }, 401);

    const body = await req.json().catch(() => ({}));
    const storeId = String(body?.store_id ?? "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(storeId)) {
      return json({ error: "Loja inválida." }, 400);
    }

    // O callback exige que quem conecta seja o dono da loja; valida o mesmo aqui.
    const admin = createClient(supaUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: store } = await admin
      .from("stores").select("id").eq("id", storeId).eq("owner_user_id", user.id).maybeSingle();
    if (!store) return json({ error: "Apenas o dono da loja pode conectar o Melhor Envio." }, 403);

    const stateSecret = Deno.env.get("ME_STATE_SECRET");
    if (!stateSecret) return json({ error: "Melhor Envio não configurado no servidor." }, 500);

    const env = currentEnv();
    const clientId = Deno.env.get(env === "production" ? "ME_CLIENT_ID_PROD" : "ME_CLIENT_ID_SANDBOX");
    if (!clientId) return json({ error: `Client ID do Melhor Envio (${env}) não configurado.` }, 500);

    const state = await createState(storeId, user.id, stateSecret);
    const q = [
      `client_id=${encodeURIComponent(clientId)}`,
      `redirect_uri=${encodeURIComponent(redirectUri())}`,
      "response_type=code",
      `scope=${SCOPES.map(encodeURIComponent).join("%20")}`,
      `state=${encodeURIComponent(state)}`,
    ].join("&");

    return json({ url: `${ME_BASE[env]}/oauth/authorize?${q}`, env });
  } catch (e) {
    console.error("melhorenvio-oauth-start:", e);
    return json({ error: (e as Error).message || "Erro ao iniciar a conexão." }, 500);
  }
});
