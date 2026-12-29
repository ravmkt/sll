import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { todayBrt } from "../_shared/gestorPaymentMath.ts";

const IS_PROD = (Deno.env.get("ASAAS_ENV") ?? "sandbox") === "production";
const ASAAS_URL = IS_PROD ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
const ASAAS_KEY = (IS_PROD ? Deno.env.get("ASAAS_API_KEY") : Deno.env.get("ASAAS_API_KEY_SANDBOX")) ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const INTERNAL_SECRET = Deno.env.get("INTERNAL_TEST_SECRET") ?? "";
const admin = createClient(SUPABASE_URL, SERVICE_KEY);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-internal-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const PAID_ASAAS = new Set(["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"]);
const OPEN_ASAAS = new Set(["PENDING", "OVERDUE"]);

async function asaas(path: string, method = "GET", body?: unknown) {
  const r = await fetch(`${ASAAS_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json", access_token: ASAAS_KEY },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) as any };
}

async function authorize(req: Request): Promise<boolean> {
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (token && token === SERVICE_KEY) return true;
  if (INTERNAL_SECRET && req.headers.get("x-internal-secret") === INTERNAL_SECRET) return true;
  if (token && ANON_KEY) {
    try {
      const uc = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: `Bearer ${token}` } } });
      const { data } = await uc.rpc("is_superadmin");
      if (data === true) return true;
    } catch { /* nega */ }
  }
  return false;
}

async function rollback(res: { kind: "subscription" | "payment"; id: string; installmentId?: string | null }, reason: string) {
  try {
    if (res.kind === "subscription") {
      await asaas(`/subscriptions/${res.id}`, "DELETE");
      const pays = await asaas(`/subscriptions/${res.id}/payments?limit=100`);
      for (const p of (pays.data?.data ?? []) as any[]) {
        if (PAID_ASAAS.has(String(p.status))) await asaas(`/payments/${p.id}/refund`, "POST", { description: reason });
        else if (OPEN_ASAAS.has(String(p.status))) await asaas(`/payments/${p.id}`, "DELETE");
      }
      return;
    }
    if (res.installmentId) {
      const rf = await asaas(`/installments/${res.installmentId}/refund`, "POST", { description: reason });
      if (!rf.ok) {
        const pays = await asaas(`/installments/${res.installmentId}/payments?limit=100`);
        for (const p of (pays.data?.data ?? []) as any[]) {
          if (PAID_ASAAS.has(String(p.status))) await asaas(`/payments/${p.id}/refund`, "POST", { description: reason });
          else if (OPEN_ASAAS.has(String(p.status))) await asaas(`/payments/${p.id}`, "DELETE");
        }
      }
      await asaas(`/installments/${res.installmentId}`, "DELETE");
      return;
    }
    await asaas(`/payments/${res.id}/refund`, "POST", { description: reason });
    await asaas(`/payments/${res.id}`, "DELETE");
  } catch (e) { console.error("charge-scheduled rollback:", String(e)); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  if (!(await authorize(req))) return json({ error: "FORBIDDEN" }, 403);
  if (!ASAAS_KEY) return json({ error: "GATEWAY_NAO_CONFIGURADO" }, 500);

  const body = await req.json().catch(() => ({}));
  const dryRun = body?.dry_run === true;
  const today = todayBrt();

  // Nunca cobra antes de scheduled_for (data de trial_ends_at em BRT)
  const { data: dueLegs, error } = await admin
    .from("subscription_payment_legs")
    .select("*")
    .eq("mode", "scheduled_trial")
    .eq("status", "scheduled")
    .lte("scheduled_for", today)
    .order("subscription_id")
    .order("leg_index");
  if (error) return json({ error: "DB_ERROR", details: error.message }, 500);

  const bySub = new Map<string, any[]>();
  for (const leg of dueLegs ?? []) {
    bySub.set(leg.subscription_id, [...(bySub.get(leg.subscription_id) ?? []), leg]);
  }

  const out: Record<string, unknown>[] = [];

  for (const [subId, legs] of bySub.entries()) {
    const { data: sub } = await admin.from("subscriptions").select("id, store_id, billing_cycle, status").eq("id", subId).maybeSingle();
    if (!sub || sub.status !== "trialing") {
      out.push({ subscription_id: subId, skipped: "STATUS_INVALIDO" });
      continue;
    }
    if (dryRun) {
      out.push({ subscription_id: subId, legs: legs.length, scheduled_for: legs[0].scheduled_for, would_charge: true });
      continue;
    }

    const legIds = legs.map((l) => l.id);
    // Trava atomica para evitar cobranca dupla em ticks concorrentes
    const { data: locked } = await admin
      .from("subscription_payment_legs")
      .update({ status: "pending", updated_at: new Date().toISOString() })
      .in("id", legIds)
      .eq("status", "scheduled")
      .select("id");
    if (!locked || locked.length !== legs.length) {
      out.push({ subscription_id: subId, skipped: "LOCK_CONCORRENTE" });
      continue;
    }

    const { data: tokens } = await admin.from("subscription_scheduled_tokens").select("*").in("leg_id", legIds);
    const tokMap = new Map<string, any>((tokens ?? []).map((t: any) => [t.leg_id, t]));
    const rollbacks: { kind: "subscription" | "payment"; id: string; installmentId?: string | null }[] = [];
    const results: { legId: string; patch: Record<string, unknown>; paid: boolean }[] = [];
    let failedMsg: string | null = null;

    for (const leg of legs) {
      const tk = tokMap.get(leg.id);
      if (!tk?.credit_card_token) {
        failedMsg = `Token do cartão ${leg.leg_index} ausente.`;
        break;
      }
      if (sub.billing_cycle === "yearly") {
        const payBody: Record<string, unknown> = {
          customer: tk.asaas_customer_id,
          billingType: "CREDIT_CARD",
          dueDate: today,
          description: `Assinatura Anual SLL Hub (fim do teste)${legs.length > 1 ? ` · Cartão ${leg.leg_index}/${legs.length}` : ""}`,
          externalReference: sub.store_id,
          creditCardToken: tk.credit_card_token,
          remoteIp: tk.remote_ip || "0.0.0.0",
        };
        if (leg.installment_count > 1) {
          payBody.installmentCount = leg.installment_count;
          payBody.totalValue = leg.total_amount_cents / 100;
        } else {
          payBody.value = leg.total_amount_cents / 100;
        }
        const pr = await asaas("/payments", "POST", payBody);
        if (!pr.ok) {
          failedMsg = pr.data?.errors?.[0]?.description ?? `Cartão ${leg.leg_index} recusado.`;
          break;
        }
        const payId = String(pr.data.id);
        const instId = pr.data.installment ? String(pr.data.installment) : null;
        rollbacks.push({ kind: "payment", id: payId, installmentId: instId });
        const paid = PAID_ASAAS.has(String(pr.data.status ?? "").toUpperCase());
        results.push({
          legId: leg.id,
          paid,
          patch: {
            mode: "payment",
            asaas_payment_id: payId,
            asaas_installment_id: instId,
            invoice_url: pr.data.invoiceUrl ?? null,
            status: paid ? "paid" : "pending",
            paid_at: paid ? new Date().toISOString() : null,
            updated_at: new Date().toISOString(),
          },
        });
      } else {
        const sr = await asaas("/subscriptions", "POST", {
          customer: tk.asaas_customer_id,
          billingType: "CREDIT_CARD",
          nextDueDate: today,
          value: leg.total_amount_cents / 100,
          cycle: "MONTHLY",
          description: `Assinatura Mensal SLL Hub (fim do teste)${legs.length > 1 ? ` · Cartão ${leg.leg_index}/${legs.length}` : ""}`,
          externalReference: sub.store_id,
          creditCardToken: tk.credit_card_token,
          remoteIp: tk.remote_ip || "0.0.0.0",
        });
        if (!sr.ok) {
          failedMsg = sr.data?.errors?.[0]?.description ?? `Cartão ${leg.leg_index} recusado.`;
          break;
        }
        const asaasSubId = String(sr.data.id);
        rollbacks.push({ kind: "subscription", id: asaasSubId });
        results.push({
          legId: leg.id,
          paid: false,
          patch: {
            mode: "subscription",
            asaas_subscription_id: asaasSubId,
            status: "pending",
            updated_at: new Date().toISOString(),
          },
        });
      }
    }

    if (failedMsg) {
      for (const rb of rollbacks) {
        await rollback(rb, "Estorno automático fim do trial: falha no outro cartão");
      }
      await admin.from("subscription_payment_legs")
        .update({ status: "failed", error_message: failedMsg, updated_at: new Date().toISOString() })
        .in("id", legIds);
      await admin.from("admin_audit_logs").insert({
        action: "scheduled_trial_charge_failed",
        details: { subscription_id: subId, store_id: sub.store_id, error: failedMsg, rolled_back: rollbacks },
      });
      out.push({ subscription_id: subId, ok: false, error: failedMsg });
      continue;
    }

    for (const r of results) {
      await admin.from("subscription_payment_legs").update(r.patch).eq("id", r.legId);
    }
    // Remove tokens apos o disparo bem-sucedido
    await admin.from("subscription_scheduled_tokens").delete().in("leg_id", legIds);

    const allPaid = results.every((r) => r.paid);
    if (allPaid) {
      await admin.from("subscriptions").update({ status: "active", updated_at: new Date().toISOString() }).eq("id", subId);
    }
    out.push({ subscription_id: subId, ok: true, all_paid: allPaid, legs: results.length });
  }

  return json({ ok: true, dry_run: dryRun, processed: out.length, out });
});
