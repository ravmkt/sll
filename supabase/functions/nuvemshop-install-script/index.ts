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
const HUB = (Deno.env.get("HUB_ORIGIN") ?? "https://app.sllhub.com.br").replace(/\/$/, "");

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
    const action = String(body?.action ?? "install").trim();
    const storeId = String(body?.store_id ?? "").trim();

    if (!UUID.test(storeId)) return json({ error: "store_id inválido." }, 400);

    const { data: st } = await userClient.from("stores").select("id").eq("id", storeId).maybeSingle();
    if (!st) return json({ error: "Sem acesso a esta loja." }, 403);

    const admin = createClient(supaUrl, serviceKey);

    const { data: conn } = await admin
      .from("nuvemshop_connections")
      .select("store_id, nuvemshop_store_id, access_token, script_id")
      .eq("store_id", storeId)
      .maybeSingle();

    if (!conn) return json({ error: "Conecte a loja Nuvemshop primeiro." }, 400);

    const nsHeaders = {
      Authentication: `bearer ${conn.access_token}`,
      "User-Agent": USER_AGENT,
      Accept: "application/json",
      "Content-Type": "application/json",
    };

    if (action === "uninstall") {
      if (conn.script_id) {
        await fetchWithTimeout(`${NS_API}/${encodeURIComponent(conn.nuvemshop_store_id)}/scripts/${encodeURIComponent(conn.script_id)}`, {
          method: "DELETE",
          headers: nsHeaders,
        }).catch(() => null);
      }
      await admin
        .from("nuvemshop_connections")
        .update({ script_id: null, script_updated_at: new Date().toISOString() })
        .eq("store_id", storeId);
      return json({ installed: false });
    }

    const { data: stRow } = await admin
      .from("stores")
      .select("security_token")
      .eq("id", storeId)
      .maybeSingle();

    const token = String(stRow?.security_token ?? "").replace(/[^\w-]/g, "");
    const src = `${HUB}/sll-loader.js?store_id=${encodeURIComponent(storeId)}${token ? `&token=${encodeURIComponent(token)}` : ""}`;

    if (conn.script_id) {
      await fetchWithTimeout(`${NS_API}/${encodeURIComponent(conn.nuvemshop_store_id)}/scripts/${encodeURIComponent(conn.script_id)}`, {
        method: "DELETE",
        headers: nsHeaders,
      }).catch(() => null);
    }

    let res: Response;
    try {
      res = await fetchWithTimeout(`${NS_API}/${encodeURIComponent(conn.nuvemshop_store_id)}/scripts`, {
        method: "POST",
        headers: nsHeaders,
        body: JSON.stringify({
          src,
          event: "onload",
          where: "store",
        }),
      });
    } catch (e) {
      if ((e as { name?: string })?.name === "AbortError") {
        return json({ error: "Tempo esgotado (timeout) ao instalar script na Nuvemshop." }, 504);
      }
      throw e;
    }

    const rawText = await res.text().catch(() => "");
    let data: any = null;
    try { data = rawText ? JSON.parse(rawText) : null; } catch { data = null; }
    if (!res.ok) {
      const isRate = res.status === 429 || /\b1015\b|rate.?limit/i.test(rawText);
      return json(
        {
          error: isRate
            ? "Limite de requisições da Nuvemshop atingido (429 / 1015). Aguarde alguns minutos."
            : (data?.message || `Nuvemshop recusou o script (HTTP ${res.status}).`),
        },
        isRate ? 429 : 400,
      );
    }

    const scriptId = data?.id != null ? String(data.id) : null;
    await admin
      .from("nuvemshop_connections")
      .update({
        script_id: scriptId,
        script_updated_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("store_id", storeId);

    return json({ installed: true, script_id: scriptId, src });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});