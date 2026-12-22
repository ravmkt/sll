import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async (req) => {
  const secret = req.headers.get("x-cron-key") ?? "";
  if (secret !== (Deno.env.get("CRON_KEY") ?? "")) {
    return new Response("Unauthorized", { status: 401 });
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // 1. Alertas de vencimento do Certificado Digital A1 (30, 15, 7 dias e vencido)
  const { data: certs } = await admin
    .from("gestor_digital_certificates")
    .select("id, store_id, valid_until, alert_30_sent_at, alert_15_sent_at, alert_7_sent_at, alert_expired_sent_at");

  const now = Date.now();
  let alertsTriggered = 0;
  for (const c of certs ?? []) {
    if (!c.valid_until) continue;
    const daysLeft = Math.ceil((new Date(c.valid_until).getTime() - now) / 86400000);
    const patch: Record<string, string> = {};
    if (daysLeft <= 0 && !c.alert_expired_sent_at) patch.alert_expired_sent_at = new Date().toISOString();
    else if (daysLeft <= 7 && daysLeft > 0 && !c.alert_7_sent_at) patch.alert_7_sent_at = new Date().toISOString();
    else if (daysLeft <= 15 && daysLeft > 7 && !c.alert_15_sent_at) patch.alert_15_sent_at = new Date().toISOString();
    else if (daysLeft <= 30 && daysLeft > 15 && !c.alert_30_sent_at) patch.alert_30_sent_at = new Date().toISOString();

    if (Object.keys(patch).length > 0) {
      await admin.from("gestor_digital_certificates").update(patch).eq("id", c.id);
      alertsTriggered++;
    }
  }

  // 2. Retomada de fila quando saldo master for positivo
  const { data: bal } = await admin.rpc("gestor_fiscal_master_balance_cents");
  const canResume = Number(bal ?? 0) >= 8;

  return new Response(JSON.stringify({
    ok: true,
    alertsTriggered,
    masterBalanceCents: Number(bal ?? 0),
    queueResumeEligible: canResume,
    note: "Polling ativo aguardando preenchimento dos endpoints oficiais da Dados Jah (Postman).",
  }), { headers: { "Content-Type": "application/json" } });
});
