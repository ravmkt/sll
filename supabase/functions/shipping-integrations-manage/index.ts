import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_PROVIDERS = new Set(["superfrete", "frenet", "freterapido", "intelipost", "smartenvios", "mandae"]);
const PROVIDER_LABELS: Record<string, string> = {
  melhor_envio: "Melhor Envio",
  superfrete: "SuperFrete",
  frenet: "Frenet",
  freterapido: "Frete Rápido",
  intelipost: "Intelipost",
  smartenvios: "SmartEnvios",
  mandae: "Mandaê",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const supaUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const authHeader = req.headers.get("Authorization") ?? "";

  if (!authHeader.startsWith("Bearer ")) {
    return json({ error: "Não autenticado." }, 401);
  }

  try {
    const userClient = createClient(supaUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: authData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !authData?.user) {
      return json({ error: "Sessão inválida ou expirada." }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action ?? "").trim();
    const storeId = String(body?.store_id ?? "").trim();

    if (!UUID.test(storeId)) {
      return json({ error: "store_id inválido." }, 400);
    }

    // Garante acesso à loja via RLS do usuário autenticado
    const { data: storeCheck, error: storeErr } = await userClient
      .from("stores")
      .select("id")
      .eq("id", storeId)
      .maybeSingle();
    if (storeErr || !storeCheck) {
      return json({ error: "Sem permissão para esta loja." }, 403);
    }

    const admin = createClient(supaUrl, serviceKey);

    if (action === "list") {
      const { data, error } = await admin
        .from("shipping_integrations")
        .select("id, store_id, provider, environment, label, status, is_active, is_default, updated_at")
        .eq("store_id", storeId)
        .order("provider", { ascending: true });
      if (error) return json({ error: error.message }, 500);
      return json({ integrations: data ?? [] });
    }

    if (action === "upsert") {
      const provider = String(body?.provider ?? "").trim();
      const environment = body?.environment === "sandbox" ? "sandbox" : "production";
      const token = String(body?.token ?? "").trim();

      if (!ALLOWED_PROVIDERS.has(provider)) {
        return json({ error: "Provedor inválido. Use superfrete, frenet, freterapido, intelipost, smartenvios ou mandae." }, 400);
      }
      if (token.length < 8) {
        return json({ error: "Informe um token válido." }, 400);
      }

      const secretsKey = Deno.env.get("SHIPPING_SECRETS_KEY") ?? "";
      if (secretsKey.length < 16) {
        return json({ error: "SHIPPING_SECRETS_KEY não configurada no servidor." }, 500);
      }

      const { data: existing } = await admin
        .from("shipping_integrations")
        .select("id")
        .eq("store_id", storeId)
        .eq("provider", provider)
        .maybeSingle();

      let integrationId: string;
      if (existing?.id) {
        const { error: updErr } = await admin
          .from("shipping_integrations")
          .update({
            environment: provider === "superfrete" || provider === "mandae" ? environment : "production",
            label: PROVIDER_LABELS[provider] ?? provider,
            status: "connected",
            is_active: true,
            updated_at: new Date().toISOString(),
          })
          .eq("id", existing.id)
          .eq("store_id", storeId);
        if (updErr) return json({ error: updErr.message }, 500);
        integrationId = String(existing.id);
      } else {
        const { data: inserted, error: insErr } = await admin
          .from("shipping_integrations")
          .insert({
            store_id: storeId,
            provider,
            environment: provider === "superfrete" || provider === "mandae" ? environment : "production",
            label: PROVIDER_LABELS[provider] ?? provider,
            status: "connected",
            is_active: true,
            is_default: false,
          })
          .select("id")
          .single();
        if (insErr || !inserted?.id) {
          return json({ error: insErr?.message || "Falha ao registrar integradora." }, 500);
        }
        integrationId = String(inserted.id);
      }

      const { error: secretErr } = await admin.rpc("shipping_secret_upsert", {
        p_integration_id: integrationId,
        p_store_id: storeId,
        p_credentials: { token },
        p_key: secretsKey,
      });
      if (secretErr) return json({ error: secretErr.message }, 500);

      return json({ ok: true, id: integrationId });
    }

    if (action === "set_default") {
      const provider = String(body?.provider ?? "").trim();
      if (!provider) return json({ error: "Provedor obrigatório." }, 400);

      await admin
        .from("shipping_integrations")
        .update({ is_default: false, updated_at: new Date().toISOString() })
        .eq("store_id", storeId);

      const { error: defErr } = await admin
        .from("shipping_integrations")
        .update({ is_default: true, updated_at: new Date().toISOString() })
        .eq("store_id", storeId)
        .eq("provider", provider);
      if (defErr) return json({ error: defErr.message }, 500);

      return json({ ok: true });
    }

    if (action === "toggle_active") {
      const provider = String(body?.provider ?? "").trim();
      const isActive = Boolean(body?.is_active);
      if (!provider) return json({ error: "Provedor obrigatório." }, 400);

      const { error: tErr } = await admin
        .from("shipping_integrations")
        .update({ is_active: isActive, updated_at: new Date().toISOString() })
        .eq("store_id", storeId)
        .eq("provider", provider);
      if (tErr) return json({ error: tErr.message }, 500);

      return json({ ok: true });
    }

    if (action === "disconnect") {
      const provider = String(body?.provider ?? "").trim();
      if (!ALLOWED_PROVIDERS.has(provider)) {
        return json({ error: "Use o card específico para desconectar este provedor." }, 400);
      }

      const { data: existing } = await admin
        .from("shipping_integrations")
        .select("id")
        .eq("store_id", storeId)
        .eq("provider", provider)
        .maybeSingle();

      if (existing?.id) {
        await admin
          .from("shipping_integration_secrets")
          .delete()
          .eq("integration_id", existing.id)
          .eq("store_id", storeId);

        const { error: dErr } = await admin
          .from("shipping_integrations")
          .update({
            status: "disconnected",
            is_active: false,
            is_default: false,
            updated_at: new Date().toISOString(),
          })
          .eq("id", existing.id)
          .eq("store_id", storeId);
        if (dErr) return json({ error: dErr.message }, 500);
      }

      return json({ ok: true });
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (e) {
    return json({ error: (e as Error)?.message || "Erro interno." }, 500);
  }
});
