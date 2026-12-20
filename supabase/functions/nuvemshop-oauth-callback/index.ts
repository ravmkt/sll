import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const HUB = (Deno.env.get("HUB_ORIGIN") ?? "https://app.sllhub.com.br").replace(/\/$/, "");
const NS_API = "https://api.nuvemshop.com.br/2025-03";
const TOKEN_URL = "https://www.tiendanube.com/apps/authorize/token";
const USER_AGENT = "SLL Hub ERP (suporte@sllhub.com.br)";

const back = (status: "connected" | "error", msg?: string) => {
  const u = new URL(`${HUB}/dashboard/modules/gestor/integracoes`);
  u.searchParams.set("nuvemshop", status);
  if (msg) u.searchParams.set("message", msg);
  return Response.redirect(u.toString(), 302);
};

Deno.serve(async (req) => {
  try {
    const url = new URL(req.url);
    const code = url.searchParams.get("code") ?? "";
    const stateRaw = url.searchParams.get("state") ?? "";

    if (!code) return back("error", "Código de autorização não recebido da Nuvemshop.");

    let storeId = "";
    try {
      const parsed = JSON.parse(atob(stateRaw));
      storeId = String(parsed?.store_id ?? "");
    } catch {
      return back("error", "State inválido. Inicie a conexão pelo painel do SLL Hub.");
    }
    if (!storeId) return back("error", "store_id ausente no retorno da Nuvemshop.");

    const appId = Deno.env.get("NUVEMSHOP_APP_ID") ?? "60223";
    const clientSecret = Deno.env.get("NUVEMSHOP_CLIENT_SECRET") ?? "";
    if (!clientSecret) return back("error", "NUVEMSHOP_CLIENT_SECRET não configurado no servidor.");

    const tokRes = await fetch(TOKEN_URL, {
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
      return back("error", tok?.error_description || tok?.error || `Falha ao trocar token (HTTP ${tokRes.status}).`);
    }

    const nsStoreId = String(tok.user_id);
    const accessToken = String(tok.access_token);
    const scope = tok.scope ? String(tok.scope) : null;

    let storeName: string | null = null;
    let storeDomain: string | null = null;
    try {
      const infoRes = await fetch(`${NS_API}/${nsStoreId}/store`, {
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

    if (upErr) return back("error", upErr.message);

    // Garante que a Nuvemshop apareça em Gestor > Canais e como "Ativo" em Integrações
    try {
      const { error: chErr } = await admin.from("gestor_channels").upsert(
        {
          store_id: storeId,
          channel: "nuvemshop",
          label: storeName || "Nuvemshop",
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
    return back("error", e instanceof Error ? e.message : String(e));
  }
});