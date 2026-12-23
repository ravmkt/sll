import { createClient } from "jsr:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const STATUS_MAP: Record<string, { status: string; plain: string }> = {
  "order.paid": { status: "received", plain: "Pagamento confirmado pelo Pagar.me." },
  "charge.paid": { status: "received", plain: "Pagamento confirmado pelo Pagar.me." },
  "order.payment_failed": { status: "failed", plain: "O pagamento não foi aprovado. Peça ao cliente para tentar outro cartão ou pagar via Pix." },
  "charge.payment_failed": { status: "failed", plain: "O pagamento não foi aprovado. Peça ao cliente para tentar outro cartão ou pagar via Pix." },
  "order.canceled": { status: "canceled", plain: "Cobrança cancelada no Pagar.me." },
  "charge.refunded": { status: "refunded", plain: "Valor devolvido ao cliente (estorno concluído)." },
  "charge.chargedback": { status: "chargeback", plain: "O cliente contestou a compra no banco (chargeback). Separe o comprovante de entrega para responder à análise." },
};

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const url = new URL(req.url);
  const store = url.searchParams.get("store") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(store)) return new Response("Bad request", { status: 400 });

  const token = req.headers.get("x-webhook-token") ?? url.searchParams.get("token") ?? "";
  const { data: ok } = await admin.rpc("gestor_fin_webhook_token_check", { p_store: store, p_token: token });
  if (ok !== true) return new Response("Unauthorized", { status: 401 });

  let body: any;
  try { body = await req.json(); } catch { return new Response("Invalid JSON", { status: 400 }); }

  const eventType = String(body?.type ?? "");
  const mapped = STATUS_MAP[eventType];
  if (!mapped) return new Response("OK (ignored)", { status: 200 });

  const externalId = String(body?.data?.order?.id ?? body?.data?.id ?? "");
  if (!externalId) return new Response("OK (no external id)", { status: 200 });

  const { error } = await admin.rpc("gestor_fin_charge_apply", {
    p_provider: "pagarme",
    p_event_id: String(body?.id ?? ""),
    p_event_type: eventType,
    p_external_id: externalId,
    p_payload: { ...body, _plain_message: mapped.plain },
    p_status: mapped.status,
    p_paid_at: null,
    p_fee: null,
    p_net: null,
  });

  if (error) {
    console.error("[gestor-pagarme-webhook] apply error:", error.message);
    return new Response("Error", { status: 500 });
  }
  return new Response("OK", { status: 200 });
});
