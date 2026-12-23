import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { PagarmeAdapter } from "../_shared/payments/pagarmeAdapter.ts";
import type { PaymentMethod, SplitRule } from "../_shared/payments/types.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const admin = createClient(SUPABASE_URL, SERVICE_KEY);
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function assertCan(user: SupabaseClient, fn: "gestor_fin_can_sell" | "gestor_fin_can_admin", store: string) {
  const { data, error } = await user.rpc(fn, { p_store: store });
  if (error || data !== true) throw new HttpError(403, "Sem permissão nesta loja.");
}

async function getPagarmeCreds(store: string) {
  const { data, error } = await admin.rpc("gestor_fin_secret_get", { p_store: store, p_provider: "pagarme" });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row?.secret) {
    throw new HttpError(400, "Chave secreta do Pagar.me não cadastrada nesta loja.");
  }
  return { key: String(row.secret), mode: row.mode === "live" ? "live" : "test" };
}

async function createCharge(user: SupabaseClient, body: any) {
  const chargeId = String(body.charge_id ?? "");
  const { data: ch, error: ce } = await admin.from("gestor_fin_charges").select("*").eq("id", chargeId).maybeSingle();
  if (ce || !ch) throw new HttpError(404, "Cobrança não encontrada.");
  await assertCan(user, "gestor_fin_can_sell", ch.store_id);

  if (ch.status !== "pending") throw new HttpError(409, `Esta cobrança não está pendente (${ch.status}).`);
  if (ch.provider !== "pagarme") throw new HttpError(400, "Esta cobrança não está vinculada ao Pagar.me.");

  if (ch.external_id) {
    return {
      charge_id: ch.id,
      external_id: ch.external_id,
      url: ch.external_url,
      pix_payload: ch.pix_payload,
      boleto_line: ch.raw?.boleto_line ?? null,
      bank_slip_url: ch.raw?.bank_slip_url ?? null,
      reused: true,
    };
  }

  // Bloqueio leigo: quando exige split/marketplace, exige recebedor aprovado
  const requireSplit = Boolean(body.require_split);
  let splitRules: SplitRule[] | undefined = undefined;

  if (requireSplit) {
    const { data: rec } = await admin
      .from("pagarme_recipients")
      .select("recipient_id, status")
      .eq("store_id", ch.store_id)
      .maybeSingle();

    if (!rec || rec.status !== "approved") {
      throw new HttpError(
        400,
        "Seu cadastro de recebedor ainda não foi aprovado pelo Pagar.me. Enquanto estiver em análise, as vendas com divisão automática ficam bloqueadas para proteger seu dinheiro.",
      );
    }

    const grossCents = Math.round(Number(ch.gross_amount) * 100);
    splitRules = [{ recipientId: rec.recipient_id, amountCents: grossCents, liable: true, chargeProcessingFee: true }];
  }

  const { key, mode } = await getPagarmeCreds(ch.store_id);
  const adapter = new PagarmeAdapter(key);

  const { data: order } = await admin.from("orders").select("id, number, customer_id, store_id").eq("id", ch.order_id).maybeSingle();
  if (!order || order.store_id !== ch.store_id) throw new HttpError(404, "Pedido não encontrado.");

  const methodMap: Record<string, PaymentMethod> = {
    pix: "pix",
    boleto: "boleto",
    credit: "credit_card",
    credit_card: "credit_card",
    link: "link",
    subscription: "subscription",
  };
  const method = methodMap[String(body.method ?? ch.method)] ?? "pix";
  const amountCents = Math.round(Number(ch.gross_amount) * 100);

  const out = await adapter.createCharge({
    chargeId: ch.id,
    orderNumber: order.number,
    method,
    amountCents,
    installments: Number(ch.installments ?? 1),
    dueDate: ch.due_at ? String(ch.due_at).slice(0, 10) : undefined,
    customer: {
      name: String(body.customer?.name ?? "Consumidor"),
      email: body.customer?.email ?? null,
      document: body.customer?.document ?? body.customer?.cpfCnpj ?? "",
      phone: body.customer?.phone ?? "",
    },
    cardToken: body.card_token ? String(body.card_token) : undefined,
    split: splitRules,
    metadata: { store_id: ch.store_id, charge_id: ch.id, env: mode },
  });

  if (splitRules?.[0]) {
    await admin.from("pagarme_splits").insert({
      store_id: ch.store_id,
      charge_id: ch.id,
      pagarme_order_id: out.externalId,
      recipient_id: splitRules[0].recipientId,
      gross_value: Number(ch.gross_amount),
      platform_fee_value: 0,
      status: "pending",
    });
  }

  const { error: ae } = await admin.rpc("gestor_fin_charge_attach", {
    p_charge: ch.id,
    p_external_id: out.externalId,
    p_external_url: out.url,
    p_pix_payload: out.pixPayload,
    p_raw: { ...out.raw, env: mode },
  });
  if (ae) throw new HttpError(500, "Cobrança criada no Pagar.me, mas falhou ao salvar: " + ae.message);

  return {
    charge_id: ch.id,
    external_id: out.externalId,
    url: out.url,
    pix_payload: out.pixPayload,
    pix_image: out.pixImage,
    boleto_line: out.boletoLine,
    bank_slip_url: out.bankSlipUrl,
    mode,
  };
}

async function refundCharge(user: SupabaseClient, body: any) {
  const chargeId = String(body.charge_id ?? "");
  const { data: ch } = await admin.from("gestor_fin_charges").select("*").eq("id", chargeId).maybeSingle();
  if (!ch) throw new HttpError(404, "Cobrança não encontrada.");
  await assertCan(user, "gestor_fin_can_admin", ch.store_id);

  const remoteChargeId = String(ch.raw?.pagarme_charge_id ?? ch.external_id ?? "");
  if (!remoteChargeId) throw new HttpError(400, "Esta cobrança ainda não foi enviada ao Pagar.me.");

  const { key } = await getPagarmeCreds(ch.store_id);
  const adapter = new PagarmeAdapter(key);
  const amountCents = body.amount ? Math.round(Number(body.amount) * 100) : undefined;
  const res = await adapter.cancelOrRefund(remoteChargeId, amountCents);

  await admin.from("gestor_fin_charges").update({
    status: "refunded",
    raw: { ...(ch.raw ?? {}), refund_message_plain: "Pagamento devolvido ao cliente pelo Pagar.me." },
    updated_at: new Date().toISOString(),
  }).eq("id", ch.id);

  return { ok: res.ok, message: "Estorno solicitado com sucesso. O valor volta ao cliente conforme o prazo do banco ou da operadora do cartão." };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const auth = req.headers.get("Authorization") ?? "";
    const user = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } } });
    const { data: u } = await user.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    if (!u?.user) throw new HttpError(401, "Não autenticado.");
    const body = await req.json().catch(() => ({}));
    switch (body?.action) {
      case "create": return json(await createCharge(user, body));
      case "refund": return json(await refundCharge(user, body));
      default: throw new HttpError(400, "Ação inválida.");
    }
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    const msg = e instanceof Error ? e.message : "Erro interno";
    return json({ error: msg }, status);
  }
});
