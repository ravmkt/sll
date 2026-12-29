import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_KEY);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "").trim();
  const { data: auth } = await admin.auth.getUser(token);
  if (!token || !auth?.user) return json({ error: "NAO_AUTENTICADO" }, 401);

  const body = await req.json().catch(() => ({}));
  const storeId = String(body?.store_id ?? "");
  const scope = String(body?.scope ?? "operational_data");
  if (!storeId) return json({ error: "STORE_ID_OBRIGATORIO" }, 400);

  const { data: store } = await admin.from("stores").select("id, name, owner_user_id").eq("id", storeId).maybeSingle();
  if (!store) return json({ error: "LOJA_NAO_ENCONTRADA" }, 404);

  const { data: isSup } = await admin.rpc("is_superadmin");
  if (store.owner_user_id !== auth.user.id && isSup !== true) return json({ error: "FORBIDDEN" }, 403);

  const fiveYearsAgo = new Date(Date.now() - 5 * 365 * 86400000).toISOString();
  const [invoicesRes, fiscalRes, retentionRes] = await Promise.all([
    admin.from("invoices").select("id, amount_cents, currency, status, due_date, paid_at, payment_method, invoice_url, created_at").eq("store_id", storeId).gte("created_at", fiveYearsAgo).limit(500),
    admin.from("fiscal_cold_archive").select("*").eq("store_id", storeId).gte("created_at", fiveYearsAgo).limit(500),
    admin.from("store_retention_state").select("*").eq("store_id", storeId).maybeSingle(),
  ]);

  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  await admin.from("retention_export_requests").insert({
    store_id: storeId,
    requested_by: auth.user.id,
    scope: ["operational_data", "fiscal_archive", "full_bundle"].includes(scope) ? scope : "operational_data",
    expires_at: expiresAt,
  });

  return json({
    ok: true,
    store_id: storeId,
    store_name: store.name,
    requires_active_subscription: false,
    retention_state: retentionRes.data ?? null,
    invoices: scope === "operational_data" ? [] : (invoicesRes.data ?? []),
    fiscal_archive: scope === "operational_data" ? [] : (fiscalRes.data ?? []),
    exported_at: new Date().toISOString(),
  });
});
