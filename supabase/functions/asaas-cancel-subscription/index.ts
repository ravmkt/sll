import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ASAAS_ENV = Deno.env.get("ASAAS_ENV") ?? "sandbox";
const IS_PROD = ASAAS_ENV === "production";
const ASAAS_API_URL = IS_PROD ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
const ASAAS_API_KEY = (IS_PROD ? Deno.env.get("ASAAS_API_KEY") : Deno.env.get("ASAAS_API_KEY_SANDBOX"))!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GUARANTEE_DAYS = 7;
const PAID_ST = new Set(["CONFIRMED", "RECEIVED", "RECEIVED_IN_CASH"]);
const OPEN_ST = new Set(["PENDING", "OVERDUE"]);

const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function isSuperadmin(user: { id: string; app_metadata?: Record<string, unknown> }) {
  if (user.app_metadata?.is_superadmin === true) return true;
  const { data, error } = await supabaseAdmin
    .from("admin_superusers")
    .select("*")
    .eq("user_id", user.id).eq("is_active", true)
    .limit(1);
  return !error && !!data && data.length > 0;
}

const when = (p: any) => String(p.confirmedDate ?? p.paymentDate ?? p.dateCreated ?? "");

async function findLastPaid(h: Record<string, string>, asaasId: string) {
  const all: any[] = [];
  for (const st of ["CONFIRMED", "RECEIVED"]) {
    const r = await fetch(`${ASAAS_API_URL}/payments?subscription=${asaasId}&status=${st}&limit=100`, { headers: h });
    const b = await r.json().catch(() => ({}));
    all.push(...(b?.data ?? []));
  }
  all.sort((a, b) => when(b).localeCompare(when(a)));
  return all[0] ?? null;
}

async function refundPayment(h: Record<string, string>, paymentId: string, desc: string) {
  const r = await fetch(`${ASAAS_API_URL}/payments/${paymentId}/refund`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({ description: desc }),
  });
  const rb = await r.json().catch(() => ({}));
  return { ok: r.ok, data: rb };
}

Deno.serve(async (req) => {
  try {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (req.method !== "POST") return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);

    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    if (!token) return jsonResponse({ error: "NAO_AUTENTICADO" }, 401);

    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
    if (userErr || !userData?.user) return jsonResponse({ error: "NAO_AUTENTICADO" }, 401);
    const user = userData.user;

    const body = await req.json().catch(() => ({}));
    const subscription_id = body?.subscription_id;
    const wantsRefund = body?.refund === true;
    const preview = body?.preview === true;
    if (!subscription_id) return jsonResponse({ error: "SUBSCRIPTION_ID_OBRIGATORIO" }, 400);

    const { data: sub, error: subErr } = await supabaseAdmin
      .from("subscriptions")
      .select("id, store_id, asaas_subscription_id, status, is_current, created_at, current_period_end, stores!inner(owner_user_id)")
      .eq("id", subscription_id)
      .maybeSingle();
    if (subErr || !sub) return jsonResponse({ error: "ASSINATURA_NAO_ENCONTRADA" }, 404);

    const store = sub.stores as unknown as { owner_user_id: string };
    const superadmin = await isSuperadmin(user);
    if (store.owner_user_id !== user.id && !superadmin) return jsonResponse({ error: "NAO_AUTORIZADO" }, 403);
    if ((wantsRefund || preview) && !superadmin) return jsonResponse({ error: "SOMENTE_MASTER" }, 403);

    const h = { access_token: ASAAS_API_KEY, "Content-Type": "application/json" };
    const asaasId = sub.asaas_subscription_id as string | null;
    const { data: firstSub } = await supabaseAdmin
      .from("subscriptions")
      .select("created_at")
      .eq("store_id", sub.store_id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    const anchorDate = firstSub?.created_at ?? sub.created_at;
    const isFirstSubscription = !firstSub?.created_at || firstSub.created_at === sub.created_at;
    const days = Math.max(0, Math.floor((Date.now() - Date.parse(anchorDate)) / 86400000));
    const alreadyCanceled = sub.status === "canceled" && !sub.is_current;

    const { data: legsData } = await supabaseAdmin
      .from("subscription_payment_legs")
      .select("*")
      .eq("subscription_id", subscription_id)
      .order("leg_index");
    const legs = (legsData ?? []) as any[];

    if (preview) {
      let last: any = null;
      let totalPaidCents = 0;
      if (legs.length > 0) {
        for (const l of legs) {
          if (l.status === "paid") totalPaidCents += Number(l.total_amount_cents ?? 0);
          if (l.asaas_subscription_id && !last) last = await findLastPaid(h, l.asaas_subscription_id);
          else if (l.asaas_payment_id && !last && l.status === "paid") {
            const pr = await fetch(`${ASAAS_API_URL}/payments/${l.asaas_payment_id}`, { headers: h });
            if (pr.ok) last = await pr.json().catch(() => null);
          }
        }
      } else if (asaasId) {
        last = await findLastPaid(h, asaasId);
        if (last) totalPaidCents = Math.round(Number(last.value ?? 0) * 100);
      }

      return jsonResponse({
        created_at: sub.created_at,
        days,
        guarantee_days: GUARANTEE_DAYS,
        within_guarantee: days <= GUARANTEE_DAYS,
        already_canceled: alreadyCanceled,
        legs_count: legs.length,
        scheduled_only: legs.length > 0 && legs.every((l) => l.mode === "scheduled_trial"),
        total_paid_cents: totalPaidCents,
        last_payment: last
          ? {
              id: last.id,
              value: totalPaidCents > 0 ? totalPaidCents / 100 : Number(last.value ?? 0),
              date: last.paymentDate ?? last.confirmedDate ?? last.dateCreated ?? null,
              billing_type: last.billingType ?? null,
            }
          : null,
      });
    }

    if (alreadyCanceled && !wantsRefund) {
      return jsonResponse({ success: true, message: "Assinatura já estava cancelada." });
    }

    let paymentsRemoved = 0;
    const paymentErrors: unknown[] = [];
    const now = new Date().toISOString();

    if (!alreadyCanceled) {
      if (legs.length > 0) {
        const legIds = legs.map((l) => l.id);
        // Remove tokens de trial agendado (evita cobranca futura)
        await supabaseAdmin.from("subscription_scheduled_tokens").delete().in("leg_id", legIds);

        const seenSubs = new Set<string>();
        const seenInsts = new Set<string>();
        for (const l of legs) {
          if (l.asaas_subscription_id && !seenSubs.has(l.asaas_subscription_id)) {
            seenSubs.add(l.asaas_subscription_id);
            const r = await fetch(`${ASAAS_API_URL}/subscriptions/${l.asaas_subscription_id}`, { method: "DELETE", headers: h });
            if (!r.ok && r.status !== 404) paymentErrors.push({ sub: l.asaas_subscription_id, status: r.status });
            for (const st of ["PENDING", "OVERDUE"]) {
              const lr = await fetch(`${ASAAS_API_URL}/payments?subscription=${l.asaas_subscription_id}&status=${st}&limit=100`, { headers: h });
              const lb = await lr.json().catch(() => ({}));
              for (const p of (lb?.data ?? []) as { id: string }[]) {
                const dr = await fetch(`${ASAAS_API_URL}/payments/${p.id}`, { method: "DELETE", headers: h });
                if (dr.ok) paymentsRemoved++; else paymentErrors.push({ payment: p.id, status: dr.status });
              }
            }
          }
          if (l.asaas_installment_id && !seenInsts.has(l.asaas_installment_id) && l.status !== "paid") {
            seenInsts.add(l.asaas_installment_id);
            const lr = await fetch(`${ASAAS_API_URL}/installments/${l.asaas_installment_id}/payments?limit=100`, { headers: h });
            const lb = await lr.json().catch(() => ({}));
            for (const p of (lb?.data ?? []) as any[]) {
              if (OPEN_ST.has(String(p.status))) {
                const dr = await fetch(`${ASAAS_API_URL}/payments/${p.id}`, { method: "DELETE", headers: h });
                if (dr.ok) paymentsRemoved++;
              }
            }
          } else if (l.asaas_payment_id && !l.asaas_installment_id && ["pending", "overdue", "scheduled"].includes(l.status)) {
            const dr = await fetch(`${ASAAS_API_URL}/payments/${l.asaas_payment_id}`, { method: "DELETE", headers: h });
            if (dr.ok) paymentsRemoved++;
          }
        }

        await supabaseAdmin
          .from("subscription_payment_legs")
          .update({ status: "canceled", canceled_at: now, updated_at: now })
          .eq("subscription_id", subscription_id)
          .neq("status", "refunded");
      }

      // Garante cancelamento da assinatura Asaas principal (legado ou caso fora das legs)
      if (asaasId && !legs.some((l) => l.asaas_subscription_id === asaasId)) {
        const asaasRes = await fetch(`${ASAAS_API_URL}/subscriptions/${asaasId}`, { method: "DELETE", headers: h });
        const asaasBody = await asaasRes.json().catch(() => ({}));
        if (!asaasRes.ok && asaasRes.status !== 404) {
          return jsonResponse({ error: "ASAAS_CANCEL_ERROR", details: asaasBody }, 400);
        }
        for (const st of ["PENDING", "OVERDUE"]) {
          const listRes = await fetch(`${ASAAS_API_URL}/payments?subscription=${asaasId}&status=${st}&limit=100`, { headers: h });
          const list = await listRes.json().catch(() => ({}));
          for (const p of (list?.data ?? []) as { id: string }[]) {
            const r = await fetch(`${ASAAS_API_URL}/payments/${p.id}`, { method: "DELETE", headers: h });
            if (r.ok) paymentsRemoved++;
          }
        }
      }

      const { error: updateErr } = await supabaseAdmin
        .from("subscriptions")
        .update(
          !wantsRefund && body?.at_period_end === true && sub.current_period_end
            ? { cancel_at_period_end: true, updated_at: now }
            : { status: "canceled", canceled_at: now, cancel_at_period_end: false, is_current: false }
        )
        .eq("id", subscription_id);
      if (updateErr) return jsonResponse({ error: "DB_ERROR", details: updateErr }, 500);
    }

    let refunded: { payment_id: string; value: number; legs_refunded?: number } | null = null;
    let refundError: string | null = null;
    if (wantsRefund) {
      const desc = `Estorno integral - garantia de ${GUARANTEE_DAYS} dias (Master)`;
      if (legs.length > 0) {
        let refundedCount = 0;
        let refundedTotal = 0;
        const refundedIds: string[] = [];
        const errs: string[] = [];
        for (const l of legs) {
          if (l.status === "refunded") continue;
          if (l.asaas_installment_id) {
            const rf = await fetch(`${ASAAS_API_URL}/installments/${l.asaas_installment_id}/refund`, {
              method: "POST",
              headers: h,
              body: JSON.stringify({ description: desc }),
            });
            if (rf.ok) {
              refundedCount++;
              refundedTotal += Number(l.total_amount_cents ?? 0) / 100;
              refundedIds.push(l.asaas_installment_id);
              await supabaseAdmin.from("subscription_payment_legs").update({ status: "refunded", refunded_at: now, updated_at: now }).eq("id", l.id);
              continue;
            }
            const lr = await fetch(`${ASAAS_API_URL}/installments/${l.asaas_installment_id}/payments?limit=100`, { headers: h });
            const lb = await lr.json().catch(() => ({}));
            for (const p of (lb?.data ?? []) as any[]) {
              if (PAID_ST.has(String(p.status))) {
                const pr = await refundPayment(h, String(p.id), desc);
                if (pr.ok) {
                  refundedIds.push(String(p.id));
                  refundedTotal += Number(p.value ?? 0);
                } else errs.push(pr.data?.errors?.[0]?.description ?? String(p.id));
              }
            }
            await supabaseAdmin.from("subscription_payment_legs").update({ status: "refunded", refunded_at: now, updated_at: now }).eq("id", l.id);
            refundedCount++;
          } else if (l.asaas_payment_id && l.status === "paid") {
            const pr = await refundPayment(h, l.asaas_payment_id, desc);
            if (pr.ok) {
              refundedCount++;
              refundedTotal += Number(l.total_amount_cents ?? 0) / 100;
              refundedIds.push(l.asaas_payment_id);
              await supabaseAdmin.from("subscription_payment_legs").update({ status: "refunded", refunded_at: now, updated_at: now }).eq("id", l.id);
            } else errs.push(pr.data?.errors?.[0]?.description ?? l.asaas_payment_id);
          } else if (l.asaas_subscription_id) {
            const last = await findLastPaid(h, l.asaas_subscription_id);
            if (last) {
              const pr = await refundPayment(h, String(last.id), desc);
              if (pr.ok) {
                refundedCount++;
                refundedTotal += Number(last.value ?? 0);
                refundedIds.push(String(last.id));
                await supabaseAdmin.from("subscription_payment_legs").update({ status: "refunded", refunded_at: now, updated_at: now }).eq("id", l.id);
              } else errs.push(pr.data?.errors?.[0]?.description ?? String(last.id));
            }
          }
        }
        for (const pid of refundedIds) {
          try { await supabaseAdmin.rpc("cancel_referral_reward_by_payment", { p_payment_id: pid }); } catch { /* segue */ }
        }
        if (refundedCount > 0) {
          refunded = { payment_id: refundedIds[0], value: Number(refundedTotal.toFixed(2)), legs_refunded: refundedCount };
          await supabaseAdmin.from("admin_audit_logs").insert({
            admin_id: user.id,
            action: "subscription_refunded",
            details: { store_id: sub.store_id, subscription_id, payment_ids: refundedIds, value: refunded.value, days_since_signup: days, within_guarantee: days <= GUARANTEE_DAYS },
          });
        }
        if (errs.length > 0) refundError = errs.join(" | ");
        else if (refundedCount === 0) refundError = "Nenhuma cobrança paga encontrada para estornar.";
      } else if (!asaasId) {
        refundError = "Assinatura sem cobrança no Asaas.";
      } else {
        const last = await findLastPaid(h, asaasId);
        if (!last) {
          refundError = "Nenhuma cobrança paga encontrada para estornar.";
        } else {
          const pr = await refundPayment(h, last.id, desc);
          if (pr.ok) {
            refunded = { payment_id: last.id, value: Number(last.value ?? 0) };
            try { await supabaseAdmin.rpc("cancel_referral_reward_by_payment", { p_payment_id: last.id }); } catch { /* segue */ }
            await supabaseAdmin.from("admin_audit_logs").insert({
              admin_id: user.id,
              action: "subscription_refunded",
              details: { store_id: sub.store_id, subscription_id, payment_id: last.id, value: refunded.value, days_since_signup: days, within_guarantee: days <= GUARANTEE_DAYS },
            });
          } else {
            refundError = pr.data?.errors?.[0]?.description ?? "O Asaas recusou o estorno.";
          }
        }
      }
    }

    if (!alreadyCanceled) {
      try {
        await fetch(`${SUPABASE_URL}/functions/v1/send-cancel-email`, {
          method: "POST",
          headers: { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ subscription_id }),
        });
      } catch (e) {
        console.error("send-cancel-email falhou", e);
      }
    }

    return jsonResponse({ success: true, payments_removed: paymentsRemoved, payment_errors: paymentErrors, refunded, refund_error: refundError });
  } catch (err) {
    return jsonResponse({ error: "UNEXPECTED_ERROR", details: String(err) }, 500);
  }
});


