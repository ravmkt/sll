import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { addDaysBrt } from "../_shared/gestorPaymentMath.ts";

const IS_PROD = (Deno.env.get("ASAAS_ENV") ?? "sandbox") === "production";
const ASAAS_URL = IS_PROD ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
const ASAAS_KEY = (IS_PROD ? Deno.env.get("ASAAS_API_KEY") : Deno.env.get("ASAAS_API_KEY_SANDBOX")) ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const INTERNAL_SECRET = Deno.env.get("INTERNAL_TEST_SECRET") ?? "";

const admin = createClient(SUPABASE_URL, SERVICE_KEY);

const STALE_HOURS = 48;
const BATCH = 50;
const BLOCKING = new Set(["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH", "AWAITING_RISK_ANALYSIS"]);
const OPEN = new Set(["PENDING", "OVERDUE"]);

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

async function asaas(path: string, method = "GET") {
  const r = await fetch(`${ASAAS_URL}${path}`, { method, headers: { access_token: ASAAS_KEY } });
  const body = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, body };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const authorized =
    (token !== "" && token === SERVICE_KEY) ||
    (INTERNAL_SECRET !== "" && req.headers.get("x-internal-secret") === INTERNAL_SECRET);
  if (!authorized) return json({ error: "FORBIDDEN" }, 403);
  if (!ASAAS_KEY) return json({ error: "ASAAS_KEY_AUSENTE" }, 500);

  const { dry_run } = await req.json().catch(() => ({}));
  const cutoff = new Date(Date.now() - STALE_HOURS * 3600 * 1000).toISOString();
  const boletoGraceCutoff = addDaysBrt(-1); // so limpa boleto apos vencimento + 1 dia de compensacao

  const { data: subs, error } = await admin
    .from("subscriptions")
    .select("id, store_id, created_at, asaas_subscription_id, coupon_id")
    .eq("status", "incomplete")
    .lt("created_at", cutoff)
    .order("created_at", { ascending: true })
    .limit(BATCH);
  if (error) return json({ error: "DB_ERROR", details: error.message }, 500);

  const result: Record<string, unknown>[] = [];

  for (const s of subs ?? []) {
    const row: Record<string, unknown> = { subscription: s.id, store: s.store_id, created_at: s.created_at };

    const { data: paidInv } = await admin
      .from("invoices").select("id").eq("subscription_id", s.id).not("paid_at", "is", null).limit(1);
    if (paidInv?.length) { result.push({ ...row, skipped: "FATURA_PAGA_NO_BANCO" }); continue; }

    const { data: legsData } = await admin.from("subscription_payment_legs").select("*").eq("subscription_id", s.id);
    const legs = (legsData ?? []) as any[];

    // Nunca cancela boleto ainda dentro do vencimento (+ 1 dia util/corrido de compensacao)
    const activeBoleto = legs.find((l) => l.billing_type === "BOLETO" && l.due_date && String(l.due_date) >= boletoGraceCutoff);
    if (activeBoleto) { result.push({ ...row, skipped: "BOLETO_DENTRO_DO_PRAZO", due_date: activeBoleto.due_date }); continue; }

    const openPayments: string[] = [];
    const delSubs: string[] = [];
    const delInsts: string[] = [];
    let blocked = false;
    let checkErr: number | null = null;

    if (legs.length > 0) {
      for (const l of legs) {
        if (l.asaas_subscription_id) {
          const pay = await asaas(`/subscriptions/${l.asaas_subscription_id}/payments?limit=100`);
          if (!pay.ok && pay.status !== 404) { checkErr = pay.status; break; }
          const list: any[] = pay.ok ? (pay.body?.data ?? []) : [];
          if (list.some((p) => BLOCKING.has(String(p.status)))) { blocked = true; break; }
          for (const p of list) if (OPEN.has(String(p.status))) openPayments.push(String(p.id));
          delSubs.push(String(l.asaas_subscription_id));
        } else if (l.asaas_installment_id) {
          const pay = await asaas(`/installments/${l.asaas_installment_id}/payments?limit=100`);
          if (!pay.ok && pay.status !== 404) { checkErr = pay.status; break; }
          const list: any[] = pay.ok ? (pay.body?.data ?? []) : [];
          if (list.some((p) => BLOCKING.has(String(p.status)))) { blocked = true; break; }
          for (const p of list) if (OPEN.has(String(p.status))) openPayments.push(String(p.id));
          delInsts.push(String(l.asaas_installment_id));
        } else if (l.asaas_payment_id) {
          const pay = await asaas(`/payments/${l.asaas_payment_id}`);
          if (!pay.ok && pay.status !== 404) { checkErr = pay.status; break; }
          if (pay.ok && BLOCKING.has(String(pay.data?.status))) { blocked = true; break; }
          if (pay.ok && OPEN.has(String(pay.data?.status))) openPayments.push(String(l.asaas_payment_id));
        }
      }
    } else if (s.asaas_subscription_id) {
      const pay = await asaas(`/subscriptions/${s.asaas_subscription_id}/payments?limit=100`);
      if (!pay.ok && pay.status !== 404) checkErr = pay.status;
      else {
        const list: any[] = pay.ok ? (pay.body?.data ?? []) : [];
        if (list.some((p) => BLOCKING.has(String(p.status)))) blocked = true;
        else {
          for (const p of list) if (OPEN.has(String(p.status))) openPayments.push(String(p.id));
          delSubs.push(String(s.asaas_subscription_id));
        }
      }
    }

    if (checkErr !== null) { result.push({ ...row, skipped: "ERRO_CONSULTA_ASAAS", status: checkErr }); continue; }
    if (blocked) { result.push({ ...row, skipped: "PAGAMENTO_NO_ASAAS" }); continue; }
    if (dry_run) { result.push({ ...row, would_cancel: true, legs_count: legs.length, open_payments: openPayments.length }); continue; }

    const { data: fresh } = await admin.from("subscriptions").select("status").eq("id", s.id).maybeSingle();
    if (fresh?.status !== "incomplete") { result.push({ ...row, skipped: "STATUS_MUDOU" }); continue; }

    for (const pid of new Set(openPayments)) await asaas(`/payments/${pid}`, "DELETE");
    for (const iid of new Set(delInsts)) await asaas(`/installments/${iid}`, "DELETE");
    for (const sid of new Set(delSubs)) {
      const del = await asaas(`/subscriptions/${sid}`, "DELETE");
      if (!del.ok && del.status !== 404) result.push({ ...row, warn: "ERRO_CANCELAR_ASAAS_SUB", sid, status: del.status });
    }

    const nowIso = new Date().toISOString();
    if (legs.length > 0) {
      await admin.from("subscription_scheduled_tokens").delete().in("leg_id", legs.map((l) => l.id));
      await admin.from("subscription_payment_legs").update({ status: "canceled", canceled_at: nowIso, updated_at: nowIso }).eq("subscription_id", s.id);
    }

    const { data: upd, error: upErr } = await admin
      .from("subscriptions")
      .update({ status: "canceled", canceled_at: nowIso })
      .eq("id", s.id)
      .eq("status", "incomplete")
      .select("id");
    if (upErr) { result.push({ ...row, error: "ERRO_DB", details: upErr.message }); continue; }

    let couponReleased = false;
    if (upd?.length && s.coupon_id) {
      const { error: rcErr } = await admin.rpc("release_coupon", { p_coupon_id: s.coupon_id });
      couponReleased = !rcErr;
    }
    result.push({ ...row, canceled: !!upd?.length, coupon_id: s.coupon_id ?? null, coupon_released: couponReleased });
  }

  // Trials vencidos ha mais de 3 dias sem pagamento: encerra cobranca no Asaas e solta vinculos
  const trialCutoff = new Date(Date.now() - 3 * 86400000).toISOString();
  const { data: trials } = await admin
    .from("subscriptions")
    .select("id, store_id, asaas_subscription_id, coupon_id")
    .eq("status", "trialing")
    .not("asaas_subscription_id", "is", null)
    .lt("current_period_end", trialCutoff)
    .limit(BATCH);

  for (const t of trials ?? []) {
    const row: Record<string, unknown> = { subscription: t.id, store: t.store_id, kind: "trial_expired" };
    const asaasId = String(t.asaas_subscription_id);

    const pay = await asaas(`/subscriptions/${asaasId}/payments?limit=100`);
    if (!pay.ok && pay.status !== 404) { result.push({ ...row, skipped: "ERRO_CONSULTA_ASAAS", status: pay.status }); continue; }
    const list: any[] = pay.ok ? (pay.body?.data ?? []) : [];
    if (list.some((p) => BLOCKING.has(String(p.status)))) { result.push({ ...row, skipped: "PAGAMENTO_NO_ASAAS" }); continue; }
    const openPayments = list.filter((p) => OPEN.has(String(p.status))).map((p) => String(p.id));

    if (dry_run) { result.push({ ...row, would_cancel: true, open_payments: openPayments.length }); continue; }

    const nowIso = new Date().toISOString();
    const { error: unlinkErr } = await admin
      .from("subscriptions")
      .update({ asaas_subscription_id: null, updated_at: nowIso })
      .eq("id", t.id)
      .eq("status", "trialing");
    if (unlinkErr) { result.push({ ...row, error: "ERRO_DB", details: unlinkErr.message }); continue; }

    await admin.from("subscription_payment_legs")
      .update({ asaas_subscription_id: null, status: "canceled", canceled_at: nowIso, updated_at: nowIso })
      .eq("subscription_id", t.id)
      .eq("asaas_subscription_id", asaasId);

    for (const pid of openPayments) await asaas(`/payments/${pid}`, "DELETE");
    const del = await asaas(`/subscriptions/${asaasId}`, "DELETE");
    if (!del.ok && del.status !== 404) {
      await admin.from("subscriptions").update({ asaas_subscription_id: asaasId }).eq("id", t.id);
      result.push({ ...row, error: "ERRO_CANCELAR_ASAAS", status: del.status });
      continue;
    }

    let couponReleased = false;
    if (t.coupon_id) {
      const { error: rcErr } = await admin.rpc("release_coupon", { p_coupon_id: t.coupon_id });
      couponReleased = !rcErr;
    }
    result.push({ ...row, canceled_billing: true, coupon_released: couponReleased });
  }

  console.log("cancel-stale-checkouts", JSON.stringify(result));
  return json({ dry_run: !!dry_run, processed: result.length, result });
});
