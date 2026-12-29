import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  addDaysBrt,
  brlCents,
  calcInstallment,
  normalizePaymentRules,
  toBrtDate,
  todayBrt,
  type InstallmentCalc,
  type PayMethod,
} from "../_shared/gestorPaymentMath.ts";

const IS_PROD = (Deno.env.get("ASAAS_ENV") ?? "sandbox") === "production";
const ASAAS_URL = IS_PROD ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
const ASAAS_KEY = (IS_PROD ? Deno.env.get("ASAAS_API_KEY") : Deno.env.get("ASAAS_API_KEY_SANDBOX")) ?? "";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const MONTHS: Record<string, number> = { MONTHLY: 1, SEMIANNUAL: 6, YEARLY: 12 };
const ASAAS_CYCLE: Record<string, string> = { MONTHLY: "MONTHLY", SEMIANNUAL: "SEMIANNUALLY", YEARLY: "YEARLY" };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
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

function validateCard(raw: any): { ok: true; card: Record<string, string>; last4: string } | { ok: false; msg: string } {
  const num = digits(raw?.number);
  const mm = digits(raw?.expiryMonth).padStart(2, "0");
  const yy = digits(raw?.expiryYear);
  const ccv = digits(raw?.ccv);
  const holder = String(raw?.holderName ?? "").trim();
  const now = new Date();
  const yFull = yy.length === 2 ? 2000 + Number(yy) : Number(yy);
  if (
    num.length < 13 || num.length > 19 ||
    Number(mm) < 1 || Number(mm) > 12 ||
    !(yFull >= now.getFullYear()) ||
    (yFull === now.getFullYear() && Number(mm) < now.getMonth() + 1) ||
    ccv.length < 3 || ccv.length > 4 ||
    holder.length < 3
  ) {
    return { ok: false, msg: "Confira número, validade, CVV e nome no cartão." };
  }
  return {
    ok: true,
    card: { holderName: holder, number: num, expiryMonth: mm, expiryYear: String(yFull), ccv },
    last4: num.slice(-4),
  };
}

async function fetchBoletoInfo(paymentId: string): Promise<{ line: string | null; url: string | null }> {
  let line: string | null = null;
  let url: string | null = null;
  for (let i = 0; i < 4 && !line; i++) {
    const p = await asaas(`/payments/${paymentId}`);
    if (p.ok) url = p.data?.bankSlipUrl ?? p.data?.invoiceUrl ?? url;
    const f = await asaas(`/payments/${paymentId}/identificationField`);
    if (f.ok && f.data?.identificationField) line = String(f.data.identificationField);
    if (!line) await new Promise((r) => setTimeout(r, 900));
  }
  return { line, url };
}

async function rollbackAsaasResource(res: { kind: "subscription" | "payment"; id: string; installmentId?: string | null }, reason: string) {
  try {
    if (res.kind === "subscription") {
      await asaas(`/subscriptions/${res.id}`, "DELETE");
      const pays = await asaas(`/subscriptions/${res.id}/payments?limit=100`);
      for (const p of (pays.data?.data ?? []) as any[]) {
        if (PAID_ASAAS.has(String(p.status))) {
          await asaas(`/payments/${p.id}/refund`, "POST", { description: reason });
        } else if (OPEN_ASAAS.has(String(p.status))) {
          await asaas(`/payments/${p.id}`, "DELETE");
        }
      }
      return;
    }
    if (res.installmentId) {
      const rf = await asaas(`/installments/${res.installmentId}/refund`, "POST", { description: reason });
      if (!rf.ok) {
        const pays = await asaas(`/installments/${res.installmentId}/payments?limit=100`);
        for (const p of (pays.data?.data ?? []) as any[]) {
          if (PAID_ASAAS.has(String(p.status))) {
            await asaas(`/payments/${p.id}/refund`, "POST", { description: reason });
          } else if (OPEN_ASAAS.has(String(p.status))) {
            await asaas(`/payments/${p.id}`, "DELETE");
          }
        }
      }
      await asaas(`/installments/${res.installmentId}`, "DELETE");
      return;
    }
    const p = await asaas(`/payments/${res.id}`);
    if (p.ok && PAID_ASAAS.has(String(p.data?.status))) {
      await asaas(`/payments/${res.id}/refund`, "POST", { description: reason });
    } else {
      await asaas(`/payments/${res.id}`, "DELETE");
    }
  } catch (e) {
    console.error("rollbackAsaasResource erro:", String(e));
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    if (!ASAAS_KEY) return json({ error: "GATEWAY_NAO_CONFIGURADO" }, 500);

    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    const { data: u } = await admin.auth.getUser(token);
    if (!token || !u?.user) return json({ error: "NAO_AUTENTICADO" }, 401);

    const b = await req.json().catch(() => ({}));

    // Acao exclusiva do Master: consulta /myAccount/fees apenas como referencia
    if (b.action === "get_asaas_fees") {
      const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      const { data: isSup } = await userClient.rpc("is_superadmin");
      if (isSup !== true) return json({ error: "FORBIDDEN" }, 403);
      const r = await asaas("/myAccount/fees", "GET");
      if (!r.ok) return json({ error: "ASAAS_FEES_ERROR", message: r.data?.errors?.[0]?.description ?? "Não foi possível consultar as taxas do Asaas." }, 502);
      return json({ ok: true, env: IS_PROD ? "production" : "sandbox", fees: r.data });
    }

    const store_id = String(b.store_id ?? "");
    const plan_id = String(b.plan_id ?? "");
    const cycle = String(b.billing_cycle ?? "").toUpperCase();
    const method = String(b.method ?? "").toUpperCase() as PayMethod;
    const useTwoCards = method === "CREDIT_CARD" && b.use_two_cards === true;
    const addonIds: string[] = Array.from(new Set((Array.isArray(b.selected_addon_ids) ? b.selected_addon_ids : []).filter((x: unknown) => typeof x === "string")));
    const p = b.payer ?? {};

    if (!store_id || !plan_id || !MONTHS[cycle] || !["CREDIT_CARD", "PIX", "BOLETO"].includes(method)) {
      return json({ error: "CAMPOS_OBRIGATORIOS_FALTANTES" }, 400);
    }

    // 1) Regras centrais do Master
    const { data: gRules } = await admin.rpc("get_gestor_rules");
    const payRules = normalizePaymentRules(gRules?.payment);
    const chargeAfterTrial = gRules?.trial?.charge_only_after_trial_end !== false && payRules.schedule_during_trial;

    if (cycle === "MONTHLY" && !payRules.monthly_methods.includes(method)) {
      return json({ error: "METODO_DESABILITADO", message: "Esta forma de pagamento não está habilitada no plano mensal." }, 400);
    }
    if (useTwoCards && cycle === "MONTHLY" && !payRules.allow_two_cards_monthly) {
      return json({ error: "DOIS_CARTOES_DESABILITADO", message: "Pagamento com dois cartões não está ativo para o plano mensal." }, 400);
    }
    if (useTwoCards && cycle === "YEARLY" && !payRules.allow_two_cards_annual) {
      return json({ error: "DOIS_CARTOES_DESABILITADO", message: "Pagamento com dois cartões não está ativo para o plano anual." }, 400);
    }

    // 2) Validacao pagador
    const doc = digits(p.cpfCnpj);
    const cep = digits(p.postalCode);
    const phone = digits(p.phone);
    const name = String(p.name ?? "").trim();
    const email = String(p.email ?? "").trim();
    if (name.length < 3 || ![11, 14].includes(doc.length) || !EMAIL_RE.test(email) || phone.length < 10 || phone.length > 11 || cep.length !== 8 || !String(p.addressNumber ?? "").trim()) {
      return json({ error: "DADOS_PAGADOR_INVALIDOS", message: "Confira nome, CPF/CNPJ, e-mail, telefone, CEP e número." }, 400);
    }

    // 3) Loja do usuario
    const { data: store } = await admin.from("stores").select("id, owner_user_id, contact_name").eq("id", store_id).maybeSingle();
    if (!store || store.owner_user_id !== u.user.id) return json({ error: "LOJA_INVALIDA" }, 403);

    // 4) Plano e preco
    const { data: dyn } = await admin
      .from("dynamic_plans")
      .select("id, plan_name, is_combo, module_slug, is_active, price_monthly_cents, price_semiannual_cents, price_annual_cents")
      .eq("id", plan_id).maybeSingle();
    if (!dyn || !dyn.is_active) return json({ error: "PLANO_INVALIDO" }, 400);
    const { data: sellable, error: sellErr } = await admin.rpc("plan_is_sellable", { p_plan_id: dyn.id });
    if (sellErr || sellable !== true) {
      return json({ error: "PLANO_INDISPONIVEL", message: "Este plano não está disponível para contratação no momento." }, 409);
    }
    const priceCents = cycle === "MONTHLY" ? dyn.price_monthly_cents : cycle === "SEMIANNUAL" ? dyn.price_semiannual_cents : dyn.price_annual_cents;
    if (!priceCents || priceCents < 500) return json({ error: "PLANO_INVALIDO" }, 400);

    // 5) Modulos e checagem de duplicidade / trial ativo
    let blockKeys: string[] = [];
    let moduleKey: string | null = null;
    if (dyn.is_combo) {
      const { data: cm } = await admin.from("combo_modules").select("module_slug").eq("plan_id", dyn.id);
      blockKeys = (cm ?? []).map((r: any) => r.module_slug);
      if (blockKeys.length < 2) return json({ error: "COMBO_INVALIDO" }, 400);
      moduleKey = "bundle";
    } else {
      moduleKey = dyn.module_slug;
      blockKeys = dyn.module_slug ? [dyn.module_slug] : [];
    }

    let activeTrial: { id: string; module_key: string | null; asaas_subscription_id: string | null; current_period_start: string | null; current_period_end: string | null; trial_ends_at: string | null } | null = null;
    let replacedTrialIds: string[] = [];
    if (blockKeys.length) {
      const { data: existingRows } = await admin
        .from("subscriptions")
        .select("id, status, module_key, asaas_subscription_id, current_period_start, current_period_end, trial_ends_at")
        .eq("store_id", store_id)
        .in("module_key", [...blockKeys, "bundle"])
        .in("status", ["active", "trialing", "past_due", "lifetime"]);
      const rows = (existingRows ?? []) as any[];
      const blocking = rows.find((r) => ["active", "past_due", "lifetime"].includes(r.status));
      if (blocking) return json({ error: "MODULE_ALREADY_SUBSCRIBED", module_key: blocking.module_key, status: blocking.status }, 409);

      const liveTrials = rows.filter((r) => {
        if (r.status !== "trialing") return false;
        const eIso = r.trial_ends_at ?? r.current_period_end;
        return eIso && new Date(eIso).getTime() > Date.now();
      });
      if (liveTrials.length > 0) {
        const trialIds = liveTrials.map((r) => r.id);
        const { data: schedLegs } = await admin
          .from("subscription_payment_legs")
          .select("subscription_id")
          .in("subscription_id", trialIds)
          .in("status", ["scheduled", "pending", "paid"]);
        const scheduled = liveTrials.find((r) => Boolean(r.asaas_subscription_id) || (schedLegs ?? []).some((l: any) => l.subscription_id === r.id));
        if (scheduled) {
          return json({
            error: "TRIAL_ALREADY_SCHEDULED",
            message: "Sua assinatura já está agendada para cobrança no fim do período de teste.",
            trial_ends_at: scheduled.trial_ends_at ?? scheduled.current_period_end,
          }, 409);
        }
        liveTrials.sort((a, b) => new Date(b.trial_ends_at ?? b.current_period_end).getTime() - new Date(a.trial_ends_at ?? a.current_period_end).getTime());
        activeTrial = liveTrials[0];
        replacedTrialIds = trialIds;
      }
    }

    // 6) Add-ons + Cupom + Beneficio
    let addonCents = 0;
    let oneTimeCents = 0;
    let oneTimeNames = "";
    if (addonIds.length) {
      const { data: ads } = await admin
        .from("addons").select("id, name, price_monthly, scope, upsell_module_target, billing_type")
        .in("id", addonIds).eq("is_active", true).eq("is_upsell", true);
      const ok = (ads ?? []).filter((a: any) =>
        (a.scope === "global" || blockKeys.includes(a.scope)) &&
        (a.upsell_module_target === "all" || blockKeys.includes(a.upsell_module_target)));
      if (ok.length !== addonIds.length) return json({ error: "ADDON_INDISPONIVEL" }, 400);
      addonCents = ok.filter((a: any) => a.billing_type !== "one_time").reduce((s: number, a: any) => s + Math.round(Number(a.price_monthly) * 100 * MONTHS[cycle]), 0);
      const otAds = ok.filter((a: any) => a.billing_type === "one_time");
      oneTimeCents = otAds.reduce((s: number, a: any) => s + Math.round(Number(a.price_monthly) * 100), 0);
      oneTimeNames = otAds.map((a: any) => a.name).join(" + ");
    }

    let couponId: string | null = null;
    let couponCharges: number | null = null;
    let discountCents = 0;
    const code = String(b.coupon_code ?? "").trim();
    if (code) {
      const { data: q } = await admin.rpc("validate_coupon", { p_code: code, p_plan_id: dyn.id });
      if (!q?.valid) return json({ error: "CUPOM_INVALIDO" }, 400);
      discountCents = q.type === "percentage" ? Math.round((priceCents * Number(q.value)) / 100) : Math.min(priceCents, Number(q.value));
      couponId = q.coupon_id ?? null;
      if (q.duration_type === "first_invoice") couponCharges = 1;
      else if (q.duration_type === "months" && Number(q.duration_months) > 0) couponCharges = Math.ceil(Number(q.duration_months) / MONTHS[cycle]);
    }
    let benefit: { id: string; pct: number; months: number | null } | null = null;
    {
      const { data: bn } = await admin
        .from("admin_store_benefits")
        .select("id, value, months")
        .eq("store_id", store_id).eq("kind", "discount_percent").eq("consumed", false)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      const pct = Number(bn?.value);
      if (bn && Number.isFinite(pct) && pct > 0 && pct <= 100) {
        const bd = Math.round((priceCents * pct) / 100);
        if (bd > discountCents) {
          benefit = { id: bn.id, pct, months: bn.months ?? null };
          discountCents = bd;
          couponId = null;
        }
      }
    }

    const fullValueCents = priceCents + addonCents;
    const recurringCents = priceCents - discountCents + addonCents;
    const totalBaseCents = recurringCents + oneTimeCents;
    if (totalBaseCents < 500) return json({ error: "VALOR_INVALIDO" }, 400);

    // 7) Validacao dos cartoes e parcelas (fonte unica: Master)
    const maxInst = cycle === "YEARLY" ? payRules.annual_max_installments : 1;
    type CardSpec = { card: Record<string, string>; last4: string; calc: InstallmentCalc };
    const cardSpecs: CardSpec[] = [];

    if (method === "CREDIT_CARD") {
      if (useTwoCards) {
        const rawCards = Array.isArray(b.cards) ? b.cards : [];
        if (rawCards.length !== 2) return json({ error: "DADOS_CARTAO_INVALIDOS", message: "Informe os dados dos dois cartões." }, 400);
        const amt1 = Math.round(Number(rawCards[0]?.amount_cents ?? 0));
        const amt2 = Math.round(Number(rawCards[1]?.amount_cents ?? 0));
        if (amt1 < 500 || amt2 < 500 || amt1 + amt2 !== totalBaseCents) {
          return json({ error: "DIVISAO_INVALIDA", message: `A soma dos dois cartões deve ser exatamente ${brlCents(totalBaseCents)} (mínimo R$ 5,00 por cartão).` }, 400);
        }
        for (let i = 0; i < 2; i++) {
          const vc = validateCard(rawCards[i]);
          if (!vc.ok) return json({ error: "DADOS_CARTAO_INVALIDOS", message: `Cartão ${i + 1}: ${vc.msg}` }, 400);
          const n = Math.max(1, Math.min(maxInst, Math.round(Number(rawCards[i]?.installments ?? 1) || 1)));
          const base = i === 0 ? amt1 : amt2;
          cardSpecs.push({
            card: vc.card,
            last4: vc.last4,
            calc: calcInstallment(base, n, payRules.monthly_interest_rate_pct, payRules.installment_1x_free),
          });
        }
      } else {
        const vc = validateCard(b.card);
        if (!vc.ok) return json({ error: "DADOS_CARTAO_INVALIDOS", message: vc.msg }, 400);
        const n = Math.max(1, Math.min(maxInst, Math.round(Number(b.installments ?? 1) || 1)));
        cardSpecs.push({
          card: vc.card,
          last4: vc.last4,
          calc: calcInstallment(totalBaseCents, n, payRules.monthly_interest_rate_pct, payRules.installment_1x_free),
        });
      }
    }

    // 8) Limpa tentativa incompleta anterior do mesmo modulo
    if (moduleKey) {
      const { data: stale } = await admin
        .from("subscriptions").select("id, asaas_subscription_id")
        .eq("store_id", store_id).eq("module_key", moduleKey).eq("status", "incomplete").eq("is_current", true);
      for (const s of stale ?? []) {
        const { data: sLegs } = await admin.from("subscription_payment_legs").select("*").eq("subscription_id", s.id);
        for (const l of (sLegs ?? []) as any[]) {
          if (l.asaas_subscription_id) await asaas(`/subscriptions/${l.asaas_subscription_id}`, "DELETE");
          if (l.asaas_payment_id) await asaas(`/payments/${l.asaas_payment_id}`, "DELETE");
          if (l.asaas_installment_id) await asaas(`/installments/${l.asaas_installment_id}`, "DELETE");
        }
        if (s.asaas_subscription_id) await asaas(`/subscriptions/${s.asaas_subscription_id}`, "DELETE");
        await admin.from("subscriptions").update({ status: "canceled", canceled_at: new Date().toISOString(), is_current: false }).eq("id", s.id);
      }
    }

    // 9) Salva dados de faturamento (nao bloqueia se falhar)
    try {
      const row = { legal_name: name, cnpj_cpf: doc, email, phone, cep, address: String(p.address ?? ""), number: String(p.addressNumber), complement: String(p.complement ?? ""), neighborhood: String(p.province ?? "") };
      const { data: bi } = await admin.from("billing_info").select("store_id").eq("store_id", store_id).maybeSingle();
      const r = bi ? await admin.from("billing_info").update(row).eq("store_id", store_id) : await admin.from("billing_info").insert({ store_id, ...row });
      if (r.error) console.error("billing_info:", r.error.message);
    } catch (e) { console.error("billing_info:", String(e)); }

    // 10) Cliente no Asaas
    const { data: prev } = await admin
      .from("subscriptions").select("asaas_customer_id")
      .eq("store_id", store_id).not("asaas_customer_id", "is", null)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    let customerId: string | null = prev?.asaas_customer_id ?? null;
    if (!customerId) {
      const cu = await asaas("/customers", "POST", {
        name, cpfCnpj: doc, email, mobilePhone: phone, postalCode: cep,
        address: String(p.address ?? ""), addressNumber: String(p.addressNumber),
        complement: String(p.complement ?? ""), province: String(p.province ?? ""),
        externalReference: store_id,
      });
      if (!cu.ok) return json({ error: "ASAAS_CUSTOMER_ERROR", message: cu.data?.errors?.[0]?.description ?? "Não foi possível cadastrar o pagador." }, 400);
      customerId = cu.data.id;
    }

    const today = todayBrt();
    const trialEndIso = activeTrial ? (activeTrial.trial_ends_at ?? activeTrial.current_period_end) : null;
    const firstChargeDate = trialEndIso ? toBrtDate(trialEndIso) : today;
    const isDeferredTrial = Boolean(activeTrial && chargeAfterTrial && firstChargeDate > today);
    const ip = (req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "0.0.0.0";
    const baseDesc = `${dyn.plan_name} - SLL Hub`;
    const firstDesc = oneTimeCents > 0
      ? `Assinatura ${dyn.plan_name} (${brlCents(recurringCents)}) + Setup/Add-on ${oneTimeNames} (${brlCents(oneTimeCents)}) - SLL Hub`
      : baseDesc;

    const holderInfo = {
      name, email, cpfCnpj: doc, postalCode: cep,
      addressNumber: String(p.addressNumber), addressComplement: String(p.complement ?? ""),
      phone, mobilePhone: phone,
    };

    // 11) Execucao no Asaas
    const useScheduledTokenFlow = isDeferredTrial && method === "CREDIT_CARD" && (useTwoCards || cycle === "YEARLY");
    const createdRollback: { kind: "subscription" | "payment"; id: string; installmentId?: string | null }[] = [];
    const legDrafts: Record<string, unknown>[] = [];
    const tokenDrafts: { legIndex: number; token: string; holderName: string }[] = [];
    let primaryAsaasSubId: string | null = null;
    let pix: { payload: string; image: string; expires_at: string | null } | null = null;
    let boleto: { line: string | null; url: string | null; due_date: string } | null = null;
    let invoiceUrl: string | null = null;
    let immediateAllPaid = false;

    if (useScheduledTokenFlow) {
      // Tokeniza os cartoes sem cobrar hoje; cobranca dispara via cron somente em trial_ends_at
      for (let i = 0; i < cardSpecs.length; i++) {
        const spec = cardSpecs[i];
        const tokRes = await asaas("/creditCard/tokenizeCreditCard", "POST", {
          customer: customerId,
          creditCard: spec.card,
          creditCardHolderInfo: { ...holderInfo, name: spec.card.holderName },
          remoteIp: ip,
        });
        if (!tokRes.ok || !tokRes.data?.creditCardToken) {
          const msg = tokRes.data?.errors?.[0]?.description ?? "Não foi possível validar o cartão.";
          return json({ error: "PAGAMENTO_RECUSADO", message: `Cartão ${i + 1}: ${msg} Nenhuma cobrança foi feita.` }, 400);
        }
        tokenDrafts.push({ legIndex: i + 1, token: String(tokRes.data.creditCardToken), holderName: spec.card.holderName });
        legDrafts.push({
          leg_index: i + 1,
          mode: "scheduled_trial",
          billing_type: "CREDIT_CARD",
          base_amount_cents: spec.calc.baseCents,
          interest_cents: spec.calc.interestCents,
          total_amount_cents: spec.calc.totalCents,
          installment_count: spec.calc.installments,
          installment_value_cents: spec.calc.installmentValueCents,
          interest_rate_monthly_pct: spec.calc.monthlyRatePct,
          card_brand: tokRes.data?.creditCardBrand ?? null,
          card_last4: spec.last4,
          scheduled_for: firstChargeDate,
          due_date: firstChargeDate,
          status: "scheduled",
        });
      }
    } else if (method === "CREDIT_CARD" && cycle === "YEARLY") {
      // Anual no cartao (1 ou 2 cartoes, 1x..12x com juros da tabela Master), tudo ou nada
      let paidCount = 0;
      for (let i = 0; i < cardSpecs.length; i++) {
        const spec = cardSpecs[i];
        const payBody: Record<string, unknown> = {
          customer: customerId,
          billingType: "CREDIT_CARD",
          dueDate: today,
          description: `${firstDesc}${useTwoCards ? ` (Cartão ${i + 1}/2)` : ""}${spec.calc.installments > 1 ? ` · ${spec.calc.installments}x` : ""}`,
          externalReference: store_id,
          creditCard: spec.card,
          creditCardHolderInfo: { ...holderInfo, name: spec.card.holderName },
          remoteIp: ip,
        };
        if (spec.calc.installments > 1) {
          payBody.installmentCount = spec.calc.installments;
          payBody.totalValue = spec.calc.totalCents / 100;
        } else {
          payBody.value = spec.calc.totalCents / 100;
        }
        const pr = await asaas("/payments", "POST", payBody);
        if (!pr.ok) {
          for (const rb of createdRollback) {
            await rollbackAsaasResource(rb, "Estorno automático: 2º cartão recusado no checkout (tudo ou nada)");
          }
          if (createdRollback.length > 0) {
            await admin.from("admin_audit_logs").insert({
              action: "two_card_rollback",
              details: { store_id, cycle, rolled_back: createdRollback, failed_leg: i + 1, err: pr.data },
            });
          }
          const msg = pr.data?.errors?.[0]?.description ?? "Cartão recusado pela operadora.";
          return json({
            error: "PAGAMENTO_RECUSADO",
            message: createdRollback.length > 0
              ? `Cartão ${i + 1} recusado (${msg}). O Cartão 1 foi estornado/cancelado automaticamente.`
              : `Cartão ${i + 1} recusado: ${msg}`,
          }, 400);
        }
        const payId = String(pr.data.id);
        const instId = pr.data.installment ? String(pr.data.installment) : null;
        createdRollback.push({ kind: "payment", id: payId, installmentId: instId });
        const st = String(pr.data.status ?? "").toUpperCase();
        const isPaid = PAID_ASAAS.has(st);
        if (isPaid) paidCount++;
        if (i === 0) invoiceUrl = pr.data.invoiceUrl ?? null;
        legDrafts.push({
          leg_index: i + 1,
          mode: "payment",
          billing_type: "CREDIT_CARD",
          base_amount_cents: spec.calc.baseCents,
          interest_cents: spec.calc.interestCents,
          total_amount_cents: spec.calc.totalCents,
          installment_count: spec.calc.installments,
          installment_value_cents: spec.calc.installmentValueCents,
          interest_rate_monthly_pct: spec.calc.monthlyRatePct,
          asaas_payment_id: payId,
          asaas_installment_id: instId,
          card_brand: pr.data?.creditCard?.creditCardBrand ?? null,
          card_last4: spec.last4,
          due_date: today,
          invoice_url: pr.data.invoiceUrl ?? null,
          status: isPaid ? "paid" : "pending",
          paid_at: isPaid ? new Date().toISOString() : null,
        });
      }
      immediateAllPaid = paidCount === cardSpecs.length;
    } else if (method === "CREDIT_CARD" && useTwoCards) {
      // Mensal com 2 cartoes recorrentes (/subscriptions), tudo ou nada
      for (let i = 0; i < cardSpecs.length; i++) {
        const spec = cardSpecs[i];
        const sr = await asaas("/subscriptions", "POST", {
          customer: customerId,
          billingType: "CREDIT_CARD",
          nextDueDate: isDeferredTrial ? firstChargeDate : today,
          value: spec.calc.totalCents / 100,
          cycle: "MONTHLY",
          description: `${firstDesc} (Cartão ${i + 1}/2)`,
          externalReference: store_id,
          creditCard: spec.card,
          creditCardHolderInfo: { ...holderInfo, name: spec.card.holderName },
          remoteIp: ip,
        });
        if (!sr.ok) {
          for (const rb of createdRollback) {
            await rollbackAsaasResource(rb, "Estorno automático: 2º cartão recusado no checkout mensal (tudo ou nada)");
          }
          if (createdRollback.length > 0) {
            await admin.from("admin_audit_logs").insert({
              action: "two_card_rollback",
              details: { store_id, cycle, rolled_back: createdRollback, failed_leg: i + 1, err: sr.data },
            });
          }
          const msg = sr.data?.errors?.[0]?.description ?? "Cartão recusado pela operadora.";
          return json({
            error: "PAGAMENTO_RECUSADO",
            message: createdRollback.length > 0
              ? `Cartão ${i + 1} recusado (${msg}). O Cartão 1 foi estornado/cancelado automaticamente.`
              : `Cartão ${i + 1} recusado: ${msg}`,
          }, 400);
        }
        const subId = String(sr.data.id);
        createdRollback.push({ kind: "subscription", id: subId });
        if (i === 0) primaryAsaasSubId = subId;
        legDrafts.push({
          leg_index: i + 1,
          mode: "subscription",
          billing_type: "CREDIT_CARD",
          base_amount_cents: spec.calc.baseCents,
          interest_cents: 0,
          total_amount_cents: spec.calc.totalCents,
          installment_count: 1,
          installment_value_cents: spec.calc.totalCents,
          interest_rate_monthly_pct: 0,
          asaas_subscription_id: subId,
          card_last4: spec.last4,
          due_date: isDeferredTrial ? firstChargeDate : today,
          status: "pending",
        });
      }
    } else {
      // Fluxo padrao unico: Mensal Pix/Boleto/1 Cartao OU Anual Pix/Boleto
      const dueStr = isDeferredTrial
        ? firstChargeDate
        : method === "BOLETO"
          ? addDaysBrt(payRules.boleto_due_days)
          : today;
      const payload: Record<string, unknown> = {
        customer: customerId,
        billingType: method,
        nextDueDate: dueStr,
        value: totalBaseCents / 100,
        cycle: ASAAS_CYCLE[cycle],
        description: firstDesc,
        externalReference: store_id,
      };
      if (method === "CREDIT_CARD" && cardSpecs[0]) {
        payload.creditCard = cardSpecs[0].card;
        payload.creditCardHolderInfo = { ...holderInfo, name: cardSpecs[0].card.holderName };
        payload.remoteIp = ip;
      }
      const sub = await asaas("/subscriptions", "POST", payload);
      if (!sub.ok) {
        const msg = sub.data?.errors?.[0]?.description ?? "Pagamento não autorizado.";
        return json({ error: method === "CREDIT_CARD" ? "PAGAMENTO_RECUSADO" : "ASAAS_SUBSCRIPTION_ERROR", message: msg }, 400);
      }
      primaryAsaasSubId = String(sub.data.id);
      createdRollback.push({ kind: "subscription", id: primaryAsaasSubId });

      let firstPayId: string | null = null;
      let boletoLine: string | null = null;
      let bankSlipUrl: string | null = null;

      if (method === "PIX") {
        for (let i = 0; i < 4 && !pix; i++) {
          const pays = await asaas(`/subscriptions/${primaryAsaasSubId}/payments`);
          const first = pays.data?.data?.[0];
          if (first) {
            firstPayId = String(first.id);
            invoiceUrl = first.invoiceUrl ?? null;
            const qr = await asaas(`/payments/${first.id}/pixQrCode`);
            if (qr.ok && qr.data?.payload) {
              pix = { payload: qr.data.payload, image: qr.data.encodedImage, expires_at: qr.data.expirationDate ?? null };
            }
          }
          if (!pix) await new Promise((r) => setTimeout(r, 700));
        }
      } else if (method === "BOLETO") {
        for (let i = 0; i < 4 && !firstPayId; i++) {
          const pays = await asaas(`/subscriptions/${primaryAsaasSubId}/payments`);
          const first = pays.data?.data?.[0];
          if (first) {
            firstPayId = String(first.id);
            invoiceUrl = first.invoiceUrl ?? null;
            bankSlipUrl = first.bankSlipUrl ?? first.invoiceUrl ?? null;
          }
          if (!firstPayId) await new Promise((r) => setTimeout(r, 700));
        }
        if (firstPayId) {
          const bi = await fetchBoletoInfo(firstPayId);
          boletoLine = bi.line;
          bankSlipUrl = bi.url ?? bankSlipUrl;
        }
        boleto = { line: boletoLine, url: bankSlipUrl, due_date: dueStr };
      }

      legDrafts.push({
        leg_index: 1,
        mode: "subscription",
        billing_type: method,
        base_amount_cents: totalBaseCents,
        interest_cents: 0,
        total_amount_cents: totalBaseCents,
        installment_count: 1,
        installment_value_cents: totalBaseCents,
        interest_rate_monthly_pct: 0,
        asaas_subscription_id: primaryAsaasSubId,
        asaas_payment_id: firstPayId,
        due_date: dueStr,
        boleto_line: boletoLine,
        bank_slip_url: bankSlipUrl,
        invoice_url: invoiceUrl,
        card_last4: cardSpecs[0]?.last4 ?? null,
        status: "pending",
      });
    }

    // 12) Grava assinatura + pernas (+ tokens opacos se trial agendado)
    const totalWithInterestCents = legDrafts.reduce((s, l) => s + Number(l.total_amount_cents ?? 0), 0);
    const totalInterestCents = legDrafts.reduce((s, l) => s + Number(l.interest_cents ?? 0), 0);
    const end = new Date();
    end.setMonth(end.getMonth() + MONTHS[cycle]);

    const subStatus = isDeferredTrial ? "trialing" : immediateAllPaid ? "active" : "incomplete";
    const subFields = {
      plan_id: null,
      dynamic_plan_id: dyn.id,
      combo_kind: dyn.is_combo ? "fixed" : null,
      module_key: moduleKey,
      billing_cycle: cycle.toLowerCase(),
      payment_method: useTwoCards ? "CREDIT_CARD_2X" : method,
      status: subStatus,
      current_period_start: isDeferredTrial ? (activeTrial?.current_period_start ?? new Date().toISOString()) : new Date().toISOString(),
      current_period_end: isDeferredTrial ? trialEndIso : end.toISOString(),
      trial_ends_at: isDeferredTrial ? trialEndIso : null,
      asaas_customer_id: customerId,
      asaas_subscription_id: primaryAsaasSubId,
      billing_provider: "asaas",
      is_current: true,
      pending_addon_ids: addonIds,
      one_time_pending_cents: oneTimeCents,
      recurring_value_cents: oneTimeCents > 0 ? recurringCents : null,
      recurring_description: oneTimeCents > 0 ? baseDesc : null,
      locked_price_cents: recurringCents,
      locked_cycle: cycle.toLowerCase(),
      coupon_id: couponId,
      benefit_id: benefit?.id ?? null,
      benefit_discount_percent: benefit?.pct ?? null,
      benefit_months_left: benefit ? (benefit.months ? Math.ceil(benefit.months / MONTHS[cycle]) : null) : couponCharges,
      benefit_full_value_cents: (benefit || couponCharges) ? fullValueCents : null,
    };

    let saved: { id: string } | null = null;
    let dbErr: any = null;
    if (isDeferredTrial && activeTrial && !dyn.is_combo && activeTrial.module_key === moduleKey) {
      const upd = await admin.from("subscriptions").update({ ...subFields, updated_at: new Date().toISOString() }).eq("id", activeTrial.id).select("id").single();
      saved = upd.data; dbErr = upd.error;
    } else {
      const ins = await admin.from("subscriptions").insert({ store_id, ...subFields }).select("id").single();
      saved = ins.data; dbErr = ins.error;
      if (!dbErr && saved && isDeferredTrial && replacedTrialIds.length > 0) {
        await admin.from("subscriptions")
          .update({ status: "canceled", is_current: false, canceled_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .in("id", replacedTrialIds);
      }
    }

    if (dbErr || !saved) {
      console.error("asaas-checkout DB_ERROR:", JSON.stringify(dbErr));
      for (const rb of createdRollback) {
        await rollbackAsaasResource(rb, "Estorno automático: falha ao gravar assinatura");
      }
      return json({ error: "DB_ERROR", message: "Não foi possível registrar a assinatura." }, 500);
    }

    for (const draft of legDrafts) {
      const { data: legRow, error: legErr } = await admin
        .from("subscription_payment_legs")
        .insert({ store_id, subscription_id: saved.id, ...draft })
        .select("id, leg_index")
        .single();
      if (legErr) {
        console.error("subscription_payment_legs insert:", legErr.message);
      } else if (legRow) {
        const td = tokenDrafts.find((t) => t.legIndex === legRow.leg_index);
        if (td) {
          await admin.from("subscription_scheduled_tokens").insert({
            leg_id: legRow.id,
            asaas_customer_id: customerId,
            credit_card_token: td.token,
            card_holder_name: td.holderName,
            remote_ip: ip,
          });
        }
      }
    }

    if (couponId) await admin.rpc("redeem_coupon", { p_coupon_id: couponId });
    if (benefit) await admin.from("admin_store_benefits").update({ consumed: true }).eq("id", benefit.id);

    return json({
      success: true,
      subscription_id: saved.id,
      method,
      use_two_cards: useTwoCards,
      base_total_cents: totalBaseCents,
      interest_total_cents: totalInterestCents,
      total_cents: totalWithInterestCents,
      deferred_trial: isDeferredTrial,
      scheduled_token_flow: useScheduledTokenFlow,
      first_charge_date: isDeferredTrial ? firstChargeDate : null,
      trial_ends_at: isDeferredTrial ? trialEndIso : null,
      pix,
      boleto,
      invoice_url: invoiceUrl,
      legs: legDrafts.map((l) => ({
        leg_index: l.leg_index,
        installments: l.installment_count,
        base_cents: l.base_amount_cents,
        interest_cents: l.interest_cents,
        total_cents: l.total_amount_cents,
        installment_value_cents: l.installment_value_cents,
        status: l.status,
      })),
    });
  } catch (err) {
    console.error("asaas-checkout:", String(err));
    return json({ error: "UNEXPECTED_ERROR", message: "Erro inesperado. Tente novamente." }, 500);
  }
});
