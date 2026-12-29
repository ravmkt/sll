import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const INTERNAL_SECRET = Deno.env.get("INTERNAL_TEST_SECRET") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const MAIL_FROM = Deno.env.get("MAIL_FROM") || "SLL Hub <no-reply@sllhub.com.br>";
const MAIL_ADMIN_COPY = (Deno.env.get("MAIL_ADMIN_COPY") ?? "").trim();
const APP_URL = (Deno.env.get("APP_URL") ?? "https://app.sllhub.com.br").replace(/\/+$/, "");

// WhatsApp Master (instancia central SLL Hub; se ausente, faz fallback automatico para e-mail)
const EVO_URL = (Deno.env.get("EVOLUTION_API_URL") ?? Deno.env.get("EVOLUTION_URL") ?? "").replace(/\/+$/, "");
const EVO_MASTER_INSTANCE = (Deno.env.get("SLL_MASTER_WA_INSTANCE") ?? Deno.env.get("EVOLUTION_MASTER_INSTANCE") ?? "").trim();
const EVO_MASTER_TOKEN = (Deno.env.get("SLL_MASTER_WA_TOKEN") ?? Deno.env.get("EVOLUTION_API_KEY") ?? "").trim();

const admin = createClient(SUPABASE_URL, SERVICE_KEY);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-internal-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type Milestone = "day_0" | "day_7" | "before_end_24h";

type TrialRules = {
  days: number;
  notify_enabled: boolean;
  notify_day_0: boolean;
  notify_mid_day: number;
  notify_before_end_hours: number;
  notify_morning_hour_brt: number;
  notify_channels: string[];
  wa_fallback_to_email: boolean;
};

const DEFAULT_RULES: TrialRules = {
  days: 10,
  notify_enabled: true,
  notify_day_0: true,
  notify_mid_day: 7,
  notify_before_end_hours: 24,
  notify_morning_hour_brt: 9,
  notify_channels: ["email", "whatsapp"],
  wa_fallback_to_email: true,
};

function brtDateStr(d: Date): string {
  return d.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

function brtDateBR(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function brtHour(d: Date): number {
  const h = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    hour12: false,
  }).format(d);
  return Number(h) % 24;
}

function diffDays(dateA: string, dateB: string): number {
  const a = Date.parse(dateA + "T12:00:00Z");
  const b = Date.parse(dateB + "T12:00:00Z");
  return Math.round((a - b) / 86400000);
}

function normPhone(raw: unknown): string | null {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return d.length >= 12 && d.length <= 13 ? d : null;
}

function buildCopy(params: {
  milestone: Milestone;
  firstName: string;
  storeName: string;
  totalDays: number;
  endDateBR: string;
  daysLeft: number;
  paymentScheduled: boolean;
}) {
  const { milestone, firstName, storeName, totalDays, endDateBR, daysLeft, paymentScheduled } = params;
  const linkPlanos = `${APP_URL}/dashboard/planos?modulo=gestor`;
  const linkPainel = `${APP_URL}/dashboard/modules/gestor`;

  if (milestone === "day_0") {
    const subject = `Seu teste grátis de ${totalDays} dias do Gestor começou!`;
    const waText =
      `Olá, ${firstName}! Seu teste grátis de ${totalDays} dias do *Gestor SLL Hub* para *${storeName}* já está liberado (sem cartão).\n` +
      `Acesso até *${endDateBR}*.\n` +
      `Se assinar durante o teste, você não perde dias — a 1ª cobrança acontece só em ${endDateBR}.\n` +
      `Acessar: ${linkPainel}`;
    return {
      subject,
      title: `${firstName}, seu Gestor está liberado!`,
      intro: `O teste grátis de <strong>${totalDays} dias</strong> do <strong>Gestor SLL Hub</strong> para <strong>${esc(storeName)}</strong> já está ativo — <strong>sem cartão</strong>. Seu acesso gratuito vai até <strong>${endDateBR}</strong>.`,
      note: `Se você escolher um plano ainda durante o teste, não perde nenhum dia: a 1ª cobrança fica agendada somente para <strong>${endDateBR}</strong>.`,
      ctaLabel: "Abrir o Gestor",
      ctaLink: linkPainel,
      urgent: false,
      waText,
    };
  }

  if (milestone === "day_7") {
    const restTxt = daysLeft <= 1 ? "1 dia" : `${daysLeft} dias`;
    if (paymentScheduled) {
      return {
        subject: `Seu teste do Gestor está na reta final (${restTxt} restantes)`,
        title: `${firstName}, tudo certo com sua assinatura`,
        intro: `Você está aproveitando o <strong>Gestor SLL Hub</strong> em <strong>${esc(storeName)}</strong>. Ainda restam <strong>${restTxt}</strong> de teste grátis (até <strong>${endDateBR}</strong>).`,
        note: `Sua assinatura já está agendada: nenhum valor foi cobrado antecipadamente e a 1ª cobrança acontece somente em <strong>${endDateBR}</strong>.`,
        ctaLabel: "Acessar o Gestor",
        ctaLink: linkPainel,
        urgent: false,
        waText: `Olá, ${firstName}! Faltam ${restTxt} do seu teste grátis do *Gestor SLL Hub* (${storeName}). Sua assinatura já está agendada para cobrar só em *${endDateBR}*, sem perder dias. Acessar: ${linkPainel}`,
      };
    }
    return {
      subject: `Faltam ${restTxt} do seu teste grátis do Gestor`,
      title: `${firstName}, seu teste está na reta final`,
      intro: `Seu teste grátis do <strong>Gestor SLL Hub</strong> para <strong>${esc(storeName)}</strong> termina em <strong>${endDateBR}</strong> (faltam <strong>${restTxt}</strong>).`,
      note: `Assinando agora, você <strong>não perde nenhum dia de teste</strong>: o acesso segue contínuo e a 1ª cobrança acontece só em <strong>${endDateBR}</strong>.`,
      ctaLabel: "Escolher plano sem perder dias",
      ctaLink: linkPlanos,
      urgent: false,
      waText: `Olá, ${firstName}! Faltam *${restTxt}* do seu teste grátis do *Gestor SLL Hub* (${storeName}), que vai até *${endDateBR}*. Se assinar agora, você não perde dias: a 1ª cobrança acontece só em ${endDateBR}. Ver planos: ${linkPlanos}`,
    };
  }

  // before_end_24h (dia 9, manha BRT)
  if (paymentScheduled) {
    return {
      subject: `Lembrete: seu teste do Gestor termina amanhã (${endDateBR})`,
      title: `${firstName}, amanhã inicia sua assinatura`,
      intro: `Seu período gratuito do <strong>Gestor SLL Hub</strong> em <strong>${esc(storeName)}</strong> termina amanhã (<strong>${endDateBR}</strong>).`,
      note: `Como você já garantiu seu plano, o acesso continua normalmente sem interrupção e a 1ª cobrança ocorre em <strong>${endDateBR}</strong>.`,
      ctaLabel: "Acessar o Gestor",
      ctaLink: linkPainel,
      urgent: false,
      waText: `Olá, ${firstName}! Seu teste do *Gestor SLL Hub* (${storeName}) termina amanhã (*${endDateBR}*). Sua assinatura já está confirmada para iniciar a 1ª cobrança em ${endDateBR}, sem interrupção. Acessar: ${linkPainel}`,
    };
  }

  return {
    subject: `Últimas 24h: seu teste grátis do Gestor termina amanhã`,
    title: `${firstName}, seu teste termina amanhã!`,
    intro: `O teste grátis do <strong>Gestor SLL Hub</strong> para <strong>${esc(storeName)}</strong> expira em <strong>${endDateBR}</strong>.`,
    note: `Escolha seu plano agora para manter operação, pedidos, estoque e financeiro ativos sem bloqueio — a cobrança só entra em <strong>${endDateBR}</strong>.`,
    ctaLabel: "Ativar plano agora",
    ctaLink: linkPlanos,
    urgent: true,
    waText: `Atenção, ${firstName}! Seu teste grátis do *Gestor SLL Hub* (${storeName}) termina amanhã (*${endDateBR}*). Escolha seu plano agora para continuar sem bloqueio (1ª cobrança só em ${endDateBR}): ${linkPlanos}`,
  };
}

function renderEmailHtml(copy: ReturnType<typeof buildCopy>, endDateBR: string) {
  const logo = `${APP_URL}/assets/sll-hub-logo-quadrado.png`;
  const bar = copy.urgent ? "#e11d48" : "#0094eb";
  return `<!doctype html>
<html lang="pt-BR"><body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8f0;">
<tr><td style="height:6px;background:${bar};font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td align="center" style="padding:28px 32px 8px;">
<img src="${logo}" alt="SLL Hub" width="200" style="display:block;height:auto;border:0;">
</td></tr>
<tr><td style="padding:16px 40px 8px;">
<h1 style="margin:0 0 12px;font-size:23px;line-height:1.3;color:#0f172a;">${copy.title}</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#475569;">${copy.intro}</p>
<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;font-size:13px;line-height:1.6;color:#334155;">
  ${copy.note}<br>
  <strong>Fim do período gratuito:</strong> ${esc(endDateBR)}
</div>
</td></tr>
<tr><td align="center" style="padding:24px 40px 28px;">
<a href="${copy.ctaLink}" style="display:inline-block;background:#fd8539;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:14px 30px;border-radius:12px;">${esc(copy.ctaLabel)}</a>
</td></tr>
<tr><td align="center" style="background:#0f172a;padding:18px 24px;font-size:12px;color:#94a3b8;">
SLL Hub · RAV Marketing e Treinamento LTDA · CNPJ 62.894.336/0001-00
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

async function authorize(req: Request): Promise<boolean> {
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (token !== "" && token === SERVICE_KEY) return true;
  if (INTERNAL_SECRET !== "" && req.headers.get("x-internal-secret") === INTERNAL_SECRET) return true;
  if (token && ANON_KEY) {
    try {
      const userClient = createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      const { data } = await userClient.rpc("is_superadmin");
      if (data === true) return true;
    } catch { /* nega */ }
  }
  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  if (!(await authorize(req))) return json({ error: "FORBIDDEN" }, 403);

  const body = await req.json().catch(() => ({}));
  const dryRun = body?.dry_run === true;
  const targetSubId = body?.subscription_id ? String(body.subscription_id) : null;
  const forcedMilestone = body?.milestone ? String(body.milestone) as Milestone : null;

  const { data: rulesData } = await admin.rpc("get_gestor_rules");
  const rawTrial = rulesData?.trial ?? {};
  const rules: TrialRules = {
    days: Number(rawTrial.days) > 0 ? Number(rawTrial.days) : DEFAULT_RULES.days,
    notify_enabled: rawTrial.notify_enabled !== false,
    notify_day_0: rawTrial.notify_day_0 !== false,
    notify_mid_day: Number.isFinite(Number(rawTrial.notify_mid_day)) ? Number(rawTrial.notify_mid_day) : DEFAULT_RULES.notify_mid_day,
    notify_before_end_hours: Number(rawTrial.notify_before_end_hours) > 0 ? Number(rawTrial.notify_before_end_hours) : DEFAULT_RULES.notify_before_end_hours,
    notify_morning_hour_brt: Number.isFinite(Number(rawTrial.notify_morning_hour_brt)) ? Number(rawTrial.notify_morning_hour_brt) : DEFAULT_RULES.notify_morning_hour_brt,
    notify_channels: Array.isArray(rawTrial.notify_channels) && rawTrial.notify_channels.length ? rawTrial.notify_channels : DEFAULT_RULES.notify_channels,
    wa_fallback_to_email: rawTrial.wa_fallback_to_email !== false,
  };

  if (!rules.notify_enabled && !forcedMilestone) {
    return json({ ok: true, skipped: "notify_disabled" });
  }

  let query = admin
    .from("subscriptions")
    .select("id, store_id, module_key, status, current_period_start, current_period_end, trial_ends_at, asaas_subscription_id")
    .eq("module_key", "gestor")
    .eq("status", "trialing")
    .eq("is_current", true);
  if (targetSubId) query = query.eq("id", targetSubId);

  const { data: subs, error: subsErr } = await query;
  if (subsErr) return json({ error: "DB_ERROR", details: subsErr.message }, 500);

  const now = new Date();
  const todayBrt = brtDateStr(now);
  const hourBrt = brtHour(now);
  const waMasterReady = Boolean(EVO_URL && EVO_MASTER_INSTANCE && EVO_MASTER_TOKEN);
  const results: Record<string, unknown>[] = [];

  for (const sub of subs ?? []) {
    const startIso = String(sub.current_period_start ?? "");
    const endIso = String(sub.trial_ends_at ?? sub.current_period_end ?? "");
    if (!startIso || !endIso) continue;
    const endMs = Date.parse(endIso);
    const startMs = Date.parse(startIso);
    if (!Number.isFinite(endMs) || endMs <= now.getTime()) continue;

    const startBrt = brtDateStr(new Date(startIso));
    const endBrt = brtDateStr(new Date(endIso));
    const totalDays = Math.max(1, diffDays(endBrt, startBrt));
    const elapsedDays = diffDays(todayBrt, startBrt);
    const daysUntilEnd = diffDays(endBrt, todayBrt);
    const hoursLeft = (endMs - now.getTime()) / 3600000;

    let milestone: Milestone | null = null;
    if (forcedMilestone && ["day_0", "day_7", "before_end_24h"].includes(forcedMilestone)) {
      milestone = forcedMilestone;
    } else if (
      (daysUntilEnd === 1 && hourBrt >= rules.notify_morning_hour_brt) ||
      (daysUntilEnd >= 0 && hoursLeft > 0 && hoursLeft <= rules.notify_before_end_hours)
    ) {
      milestone = "before_end_24h";
    } else if (
      rules.notify_mid_day > 0 &&
      rules.notify_mid_day < totalDays &&
      elapsedDays >= rules.notify_mid_day &&
      daysUntilEnd > 1 &&
      hourBrt >= rules.notify_morning_hour_brt
    ) {
      milestone = "day_7";
    } else if (rules.notify_day_0 && elapsedDays <= 1 && now.getTime() >= startMs) {
      milestone = "day_0";
    }

    if (!milestone) continue;

    const { data: store } = await admin
      .from("stores")
      .select("id, name, contact_name, owner_user_id, owner_contact_email, store_email, manager_whatsapp, store_whatsapp, whatsapp")
      .eq("id", sub.store_id)
      .maybeSingle();
    if (!store) continue;

    let emailTo: string | null = store.owner_contact_email || store.store_email || null;
    if (!emailTo && store.owner_user_id) {
      const { data: uData } = await admin.auth.admin.getUserById(store.owner_user_id);
      emailTo = uData?.user?.email ?? null;
    }
    const phoneTo = normPhone(store.manager_whatsapp || store.store_whatsapp || store.whatsapp);
    const firstName = String(store.contact_name ?? "").trim().split(" ")[0] || "Olá";
    const copy = buildCopy({
      milestone,
      firstName,
      storeName: String(store.name ?? "sua loja"),
      totalDays,
      endDateBR: brtDateBR(endIso),
      daysLeft: Math.max(1, daysUntilEnd),
      paymentScheduled: Boolean(sub.asaas_subscription_id),
    });

    const wantsWa = rules.notify_channels.includes("whatsapp");
    const wantsEmail = rules.notify_channels.includes("email") || rules.wa_fallback_to_email;
    let waSent = false;

    // 1) WhatsApp (tenta primeiro se habilitado; falha/ausencia cai no fallback de e-mail)
    if (wantsWa) {
      if (dryRun) {
        results.push({ sub: sub.id, milestone, channel: "whatsapp", ready: waMasterReady, to: phoneTo, dry_run: true });
      } else {
        const { error: lockErr } = await admin.from("trial_notifications_log").insert({
          store_id: sub.store_id,
          subscription_id: sub.id,
          module_key: "gestor",
          milestone,
          channel: "whatsapp",
          recipient: phoneTo ?? "",
          status: "sending",
        });
        if (!lockErr) {
          let st: "sent" | "failed" | "skipped" = "skipped";
          let errMsg: string | null = null;
          if (!waMasterReady) {
            errMsg = "EVOLUTION_MASTER_INSTANCE_NOT_CONFIGURED";
          } else if (!phoneTo) {
            errMsg = "SEM_WHATSAPP";
          } else {
            try {
              const r = await fetch(`${EVO_URL}/message/sendText/${EVO_MASTER_INSTANCE}`, {
                method: "POST",
                headers: { apikey: EVO_MASTER_TOKEN, "Content-Type": "application/json" },
                body: JSON.stringify({ number: phoneTo, text: copy.waText }),
              });
              if (r.ok) {
                st = "sent";
                waSent = true;
              } else {
                st = "failed";
                errMsg = `Evolution HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`;
              }
            } catch (e) {
              st = "failed";
              errMsg = String((e as Error)?.message || e);
            }
          }
          await admin.from("trial_notifications_log")
            .update({ status: st, error: errMsg, sent_at: st === "sent" ? new Date().toISOString() : null })
            .eq("subscription_id", sub.id).eq("milestone", milestone).eq("channel", "whatsapp");
          if (st === "sent" && phoneTo) {
            await admin.from("admin_store_communications").insert({
              store_id: sub.store_id,
              channel: "whatsapp",
              recipient: phoneTo,
              subject: `Trial Gestor (${milestone})`,
              message: copy.waText,
              status: "sent",
            });
          }
          results.push({ sub: sub.id, milestone, channel: "whatsapp", status: st, error: errMsg });
        }
      }
    }

    // 2) E-mail (sempre se 'email' estiver ativo, ou fallback se WA falhou/ausente)
    const shouldSendEmail = rules.notify_channels.includes("email") || (rules.wa_fallback_to_email && !waSent);
    if (wantsEmail && shouldSendEmail) {
      if (dryRun) {
        results.push({ sub: sub.id, milestone, channel: "email", to: emailTo, subject: copy.subject, dry_run: true });
      } else {
        const { error: lockErr } = await admin.from("trial_notifications_log").insert({
          store_id: sub.store_id,
          subscription_id: sub.id,
          module_key: "gestor",
          milestone,
          channel: "email",
          recipient: emailTo ?? "",
          status: "sending",
        });
        if (!lockErr) {
          let st: "sent" | "failed" | "skipped" = "skipped";
          let errMsg: string | null = null;
          if (!RESEND_API_KEY) {
            errMsg = "RESEND_API_KEY_AUSENTE";
          } else if (!emailTo) {
            errMsg = "SEM_EMAIL";
          } else {
            try {
              const payload: Record<string, unknown> = {
                from: MAIL_FROM,
                to: [emailTo],
                subject: copy.subject,
                html: renderEmailHtml(copy, brtDateBR(endIso)),
              };
              if (MAIL_ADMIN_COPY && MAIL_ADMIN_COPY.toLowerCase() !== emailTo.toLowerCase()) {
                payload.bcc = [MAIL_ADMIN_COPY];
              }
              const r = await fetch("https://api.resend.com/emails", {
                method: "POST",
                headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
                body: JSON.stringify(payload),
              });
              if (r.ok) {
                st = "sent";
              } else {
                st = "failed";
                errMsg = `Resend HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`;
              }
            } catch (e) {
              st = "failed";
              errMsg = String((e as Error)?.message || e);
            }
          }
          await admin.from("trial_notifications_log")
            .update({ status: st, error: errMsg, sent_at: st === "sent" ? new Date().toISOString() : null })
            .eq("subscription_id", sub.id).eq("milestone", milestone).eq("channel", "email");
          if (st === "sent" && emailTo) {
            await admin.from("admin_store_communications").insert({
              store_id: sub.store_id,
              channel: "email",
              recipient: emailTo,
              subject: copy.subject,
              message: copy.waText,
              status: "sent",
            });
          }
          results.push({ sub: sub.id, milestone, channel: "email", status: st, error: errMsg });
        }
      }
    }
  }

  return json({ ok: true, dry_run: dryRun, wa_master_ready: waMasterReady, processed: results.length, results });
});
