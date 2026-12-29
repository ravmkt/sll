import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const INTERNAL_SECRET = Deno.env.get("INTERNAL_TEST_SECRET") ?? "";
const IS_PROD = (Deno.env.get("ASAAS_ENV") ?? "sandbox") === "production";
const ASAAS_URL = IS_PROD ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
const ASAAS_KEY = (IS_PROD ? Deno.env.get("ASAAS_API_KEY") : Deno.env.get("ASAAS_API_KEY_SANDBOX")) ?? "";

const admin = createClient(SUPABASE_URL, SERVICE_KEY);
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const todayBrt = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  const auth = (req.headers.get("Authorization") ?? "").replace("Bearer ", "").trim();
  const okAuth = (auth && auth === SERVICE_KEY) || (INTERNAL_SECRET && req.headers.get("x-internal-secret") === INTERNAL_SECRET);
  if (!okAuth) return json({ error: "FORBIDDEN" }, 403);

  const body = await req.json().catch(() => ({}));
  const dryRun = body?.dry_run === true;
  const today = todayBrt();

  const { data: rulesData } = await admin.rpc("get_gestor_rules");
  const retryDays: number[] = Array.isArray(rulesData?.dunning?.retry_days) ? rulesData.dunning.retry_days : [1, 3, 5];

  const { data: due, error } = await admin
    .from("subscription_retry_queue")
    .select("*")
    .eq("status", "pending")
    .lte("scheduled_for", today)
    .order("scheduled_for", { ascending: true })
    .limit(50);

  if (error) return json({ error: "DB_ERROR", details: error.message }, 500);
  if (dryRun) return json({ ok: true, dry_run: true, retry_days: retryDays, due_count: (due ?? []).length });

  const results: Record<string, unknown>[] = [];
  for (const item of due ?? []) {
    const now = new Date().toISOString();
    let chargeOk = false;
    let errMsg = "Sem cobranca pendente no gateway para retentar.";

    if (ASAAS_KEY && item.invoice_id) {
      const { data: inv } = await admin.from("invoices").select("asaas_payment_id").eq("id", item.invoice_id).maybeSingle();
      if (inv?.asaas_payment_id) {
        const res = await fetch(`${ASAAS_URL}/payments/${inv.asaas_payment_id}/payWithCreditCard`, {
          method: "POST",
          headers: { "Content-Type": "application/json", access_token: ASAAS_KEY },
          body: JSON.stringify({}),
        });
        const data = await res.json().catch(() => ({}));
        chargeOk = res.ok && !data?.errors?.length;
        errMsg = data?.errors?.[0]?.description ?? "Falha na retentativa do cartao.";
      }
    }

    await admin
      .from("subscription_retry_queue")
      .update({
        status: chargeOk ? "succeeded" : "failed",
        last_error: chargeOk ? null : errMsg,
        attempted_at: now,
      })
      .eq("id", item.id);

    results.push({ id: item.id, attempt: item.attempt_index, offset: item.retry_day_offset, ok: chargeOk });
  }

  return json({ ok: true, processed: results.length, results });
});
