import { createClient } from "jsr:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const STATUS: Record<string, string> = {
  PAYMENT_CONFIRMED: "confirmed",
  PAYMENT_RECEIVED: "received",
  PAYMENT_OVERDUE: "overdue",
  PAYMENT_DELETED: "canceled",
  PAYMENT_REFUNDED: "refunded",
  PAYMENT_CREDIT_CARD_CAPTURE_REFUSED: "failed",
  PAYMENT_REPROVED_BY_RISK_ANALYSIS: "failed",
};
const round2 = (n: number) => Math.round(n * 100) / 100;

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const store = new URL(req.url).searchParams.get("store") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(store)) return new Response("Bad request", { status: 400 });

  const token = req.headers.get("asaas-access-token") ?? "";
  const { data: ok } = await admin.rpc("gestor_fin_webhook_token_check", { p_store: store, p_token: token });
  if (ok !== true) return new Response("Unauthorized", { status: 401 });

  let body: any;
  try { body = await req.json(); } catch { return new Response("Invalid JSON", { status: 400 }); }

  const status = STATUS[String(body?.event ?? "")];
  const pay = body?.payment;
  if (!status || !pay?.id) return new Response("OK (ignored)", { status: 200 });

  // cobranca da loja do token: external_id = id do pagamento ou da parcela (cartao parcelado)
  const ids = [pay.id, pay.installment].filter(Boolean) as string[];
  let externalId: string | null = null;
  for (const id of ids) {
    const { data } = await admin.from("gestor_fin_charges").select("id")
      .eq("provider", "asaas").eq("external_id", id).eq("store_id", store).maybeSingle();
    if (data) { externalId = id; break; }
  }
  if (!externalId) return new Response("OK (charge not found)", { status: 200 });

  // taxa real so quando e pagamento unico (parcelas chegam separadas)
  const value = Number(pay.value);
  const net = Number(pay.netValue);
  const single = !pay.installment;
  const hasFee = single && Number.isFinite(value) && Number.isFinite(net) && pay.netValue != null;
  const fee = hasFee ? round2(value - net) : null;

  const { data, error } = await admin.rpc("gestor_fin_charge_apply", {
    p_provider: "asaas",
    p_event_id: body.id ?? null,
    p_event_type: body.event,
    p_external_id: externalId,
    p_payload: body,
    p_status: status,
    p_paid_at: null,
    p_fee: fee,
    p_net: hasFee ? round2(net) : null,
  });
  if (error) {
    console.error("[gestor-asaas-webhook] apply falhou:", error.message);
    return new Response("Error", { status: 500 }); // Asaas reenvia
  }
  if (data?.warning) console.warn("[gestor-asaas-webhook]", data.warning);
  return new Response("OK", { status: 200 });
});