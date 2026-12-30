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

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action ?? "status").trim();
    const storeId = String(body?.store_id ?? "").trim();

    if (!UUID.test(storeId)) return json({ error: "store_id inválido." }, 400);

    const { data: st } = await userClient.from("stores").select("id").eq("id", storeId).maybeSingle();
    if (!st) return json({ error: "Sem acesso a esta loja." }, 403);

    const admin = createClient(supaUrl, serviceKey);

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

      let res: Response;
      try {
        res = await fetchWithTimeout(`${NS_API}/${encodeURIComponent(nsStoreId)}/store`, {
          method: "GET",
          headers: {
            Authentication: `bearer ${accessToken}`,
            "User-Agent": USER_AGENT,
            Accept: "application/json",
          },
        });
      } catch (e) {
        if ((e as { name?: string })?.name === "AbortError") {
          return json({ error: "Tempo esgotado (timeout) ao validar a loja na Nuvemshop." }, 504);
        }
        throw e;
      }

      const rawErr = await res.text().catch(() => "");
      let info: any = null;
      try { info = rawErr ? JSON.parse(rawErr) : null; } catch { info = null; }
      if (!res.ok) {
        const isRate = res.status === 429 || /\b1015\b|rate.?limit/i.test(rawErr);
        return json(
          {
            error: isRate
              ? "Limite de requisições da Nuvemshop atingido (429 / 1015). Aguarde alguns minutos."
              : (info?.message || `Nuvemshop recusou a credencial (HTTP ${res.status}).`),
          },
          isRate ? 429 : 400,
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

      if (upErr) {
        const isConflict = /unique|duplicate|23505/i.test(upErr.message);
        return json(
          { error: isConflict ? "Esta conta da Nuvemshop já está conectada a outra loja no SLL Hub." : upErr.message },
          isConflict ? 409 : 500,
        );
      }

      const { error: chErr } = await admin.from("gestor_channels").upsert(
        { store_id: storeId, channel: "nuvemshop", label: "Nuvemshop", kind: "ecommerce", active: true },
        { onConflict: "store_id,channel" },
      );
      if (chErr) console.error("gestor_channels upsert:", chErr.message);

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
      await admin
        .from("gestor_channels")
        .update({ active: false })
        .eq("store_id", storeId)
        .eq("channel", "nuvemshop");
      return json({ disconnected: true });
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});