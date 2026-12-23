import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PROD = "https://api.asaas.com/v3";
const SANDBOX = "https://api-sandbox.asaas.com/v3";
const MASTER_WALLET_ID = Deno.env.get("ASAAS_MASTER_WALLET_ID") ?? "";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const EVENTS = [
  "PAYMENT_CONFIRMED", "PAYMENT_RECEIVED", "PAYMENT_OVERDUE", "PAYMENT_DELETED",
  "PAYMENT_REFUNDED", "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED", "PAYMENT_REPROVED_BY_RISK_ANALYSIS",
];

const admin = createClient(SUPABASE_URL, SERVICE_KEY);

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const dueDate = (iso: string | null) => {
  const d = iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) : today();
  return d < today() ? today() : d;
};

async function asaas(base: string, key: string, method: string, path: string, body?: unknown) {
  const r = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", access_token: key, "User-Agent": "SLL-Hub" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  let d: any = null;
  try { d = t ? JSON.parse(t) : null; } catch { d = { raw: t }; }
  if (!r.ok) {
    const msg = d?.errors?.[0]?.description ?? `HTTP ${r.status}`;
    throw new HttpError(r.status === 404 ? 404 : 502, `Asaas: ${msg}`);
  }
  return d;
}

async function creds(store: string) {
  // Prioriza subconta BaaS aprovada (chave no Vault)
  const { data: baas } = await admin.rpc("gestor_baas_secret_get", { p_store: store });
  const bRow = Array.isArray(baas) ? baas[0] : baas;
  if (bRow?.secret && bRow?.kyc_status === "APPROVED") {
    return {
      key: bRow.secret as string,
      base: bRow.environment === "production" ? PROD : SANDBOX,
      mode: bRow.environment === "production" ? "live" : "sandbox",
      isBaas: true,
    };
  }
  // Fallback BYOK (chave própria do lojista) — comportamento atual intacto
  const { data, error } = await admin.rpc("gestor_fin_secret_get", { p_store: store, p_provider: "asaas" });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row?.secret) throw new HttpError(400, "Chave do Asaas não cadastrada nesta loja");
  return { key: row.secret as string, base: row.mode === "live" ? PROD : SANDBOX, mode: row.mode as string, isBaas: false };
}

async function resolvePlanSplit(store: string) {
  if (!MASTER_WALLET_ID) return null;
  const { data: st } = await admin.from("stores").select("plan_id").eq("id", store).maybeSingle();
  if (!st?.plan_id) return null;
  const { data: sp } = await admin
    .from("asaas_baas_plan_splits")
    .select("mode, fixed_value, percent_value, is_active")
    .eq("plan_id", st.plan_id)
    .eq("is_active", true)
    .maybeSingle();
  if (!sp) return null;
  return sp as { mode: "fixed" | "percent_net"; fixed_value: number; percent_value: number };
}

async function assertCan(user: SupabaseClient, fn: "gestor_fin_can_sell" | "gestor_fin_can_admin", store: string) {
  const { data, error } = await user.rpc(fn, { p_store: store });
  if (error || data !== true) throw new HttpError(403, "Sem permissão nesta loja");
}

async function loadCharge(id: string) {
  const { data, error } = await admin.from("gestor_fin_charges").select("*").eq("id", id).maybeSingle();
  if (error || !data) throw new HttpError(404, "Cobrança não encontrada");
  return data as any;
}

async function ensureCustomer(base: string, key: string, store: string, customerId: string | null, override: any) {
  let name = "Consumidor";
  let cpf = "";
  let email: string | null = null;
  let phone = "";
  if (customerId) {
    const { data: c } = await admin.from("customers").select("*").eq("id", customerId).eq("store_id", store).maybeSingle();
    if (c) {
      const x = c as Record<string, any>;
      name = x.name ?? name;
      cpf = digits(x.cpf_cnpj ?? x.document ?? x.cpf ?? x.cnpj ?? x.tax_id ?? x.doc);
      email = x.email ?? null;
      phone = digits(x.phone ?? x.mobile ?? x.whatsapp);
    }
  }
  if (override?.name) name = String(override.name);
  if (override?.cpfCnpj) cpf = digits(override.cpfCnpj);
  if (override?.email) email = String(override.email);
  if (customerId) {
    try {
      const f = await asaas(base, key, "GET", `/customers?externalReference=${customerId}&limit=1`);
      if (f?.data?.[0]?.id && !cpf) return f.data[0].id as string;
      if (f?.data?.[0]?.id && f.data[0].cpfCnpj === cpf) return f.data[0].id as string;
    } catch { /* segue e cria */ }
  }
  const body: Record<string, unknown> = { name, notificationDisabled: true };
  if (cpf) body.cpfCnpj = cpf;
  if (email) body.email = email;
  if (phone) body.mobilePhone = phone;
  if (customerId) body.externalReference = customerId;
  const created = await asaas(base, key, "POST", "/customers", body);
  return created.id as string;
}

async function fetchBoletoLine(base: string, key: string, paymentId: string): Promise<string | null> {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await asaas(base, key, "GET", `/payments/${paymentId}/identificationField`);
      if (r?.identificationField) return String(r.identificationField);
    } catch { /* boleto ainda registrando: tenta de novo */ }
    await new Promise((res) => setTimeout(res, 1200));
  }
  return null;
}
async function createCharge(user: SupabaseClient, body: any) {
  const ch = await loadCharge(String(body.charge_id ?? ""));
  await assertCan(user, "gestor_fin_can_sell", ch.store_id);
  if (ch.status !== "pending") throw new HttpError(409, `Cobrança não está pendente (${ch.status})`);
  if (ch.provider !== "asaas") throw new HttpError(400, "Cobrança não é do Asaas");

  // retry/reabertura: ja criada no Asaas
  if (ch.external_id) {
    return { charge_id: ch.id, external_id: ch.external_id, url: ch.external_url, pix_payload: ch.pix_payload, boleto_line: ch.raw?.boleto_line ?? null, bank_slip_url: ch.raw?.bank_slip_url ?? null, expires_at: ch.due_at, reused: true };
  }

  const { key, base, isBaas } = await creds(ch.store_id);
  const planSplit = isBaas ? await resolvePlanSplit(ch.store_id) : null;
  const { data: order } = await admin.from("orders").select("id, number, customer_id, store_id").eq("id", ch.order_id).maybeSingle();
  if (!order || order.store_id !== ch.store_id) throw new HttpError(404, "Pedido não encontrado");

  const customer = await ensureCustomer(base, key, ch.store_id, order.customer_id, body.customer);
  const isPix = ch.method === "pix";
  const isBoleto = ch.method === "boleto";
  const n = Number(ch.installments ?? 1);
  const gross = Number(ch.gross_amount);
  const pay: Record<string, unknown> = {
    customer,
    billingType: isPix ? "PIX" : isBoleto ? "BOLETO" : "CREDIT_CARD",
    dueDate: dueDate(ch.due_at),
    description: `Pedido #${order.number}`,
    externalReference: ch.id,
  };
  if (!isPix && !isBoleto && n > 1) { pay.installmentCount = n; pay.totalValue = gross; } else { pay.value = gross; }

  if (planSplit && MASTER_WALLET_ID) {
    if (planSplit.mode === "fixed" && Number(planSplit.fixed_value) > 0) {
      pay.split = [{ walletId: MASTER_WALLET_ID, fixedValue: Number(planSplit.fixed_value) }];
    } else if (planSplit.mode === "percent_net" && Number(planSplit.percent_value) > 0) {
      pay.split = [{ walletId: MASTER_WALLET_ID, percentualValue: Number(planSplit.percent_value) }];
    }
  }

  const p = await asaas(base, key, "POST", "/payments", pay);

  if (planSplit && p?.id) {
    const splitVal = planSplit.mode === "fixed"
      ? Number(planSplit.fixed_value)
      : Math.round((gross * (Number(planSplit.percent_value) / 100)) * 100) / 100;
    await admin.from("asaas_baas_splits").insert({
      store_id: ch.store_id,
      charge_id: ch.id,
      asaas_payment_id: String(p.id),
      gross_value: gross,
      split_mode: planSplit.mode,
      split_value: splitVal,
      status: "PENDING",
    });
  }
  const extId: string = p.installment ?? p.id;

  let payload: string | null = null;
  let image: string | null = null;
  if (isPix) {
    const qr = await asaas(base, key, "GET", `/payments/${p.id}/pixQrCode`);
    payload = qr?.payload ?? null;
    image = qr?.encodedImage ?? null;
  }
  let boletoLine: string | null = null;
  if (isBoleto) boletoLine = await fetchBoletoLine(base, key, p.id);
  const { error } = await admin.rpc("gestor_fin_charge_attach", {
    p_charge: ch.id, p_external_id: extId, p_external_url: p.invoiceUrl ?? null, p_pix_payload: payload,
    p_raw: { asaas_payment_id: p.id, asaas_installment_id: p.installment ?? null, ...(isBoleto ? { boleto_line: boletoLine, bank_slip_url: p.bankSlipUrl ?? null, boleto_due: p.dueDate ?? null } : {}) },
  });
  if (error) throw new HttpError(500, "Cobrança criada no Asaas, mas falhou ao gravar: " + error.message);

  return { charge_id: ch.id, external_id: extId, url: p.invoiceUrl ?? null, pix_payload: payload, pix_image: image, boleto_line: boletoLine, bank_slip_url: isBoleto ? (p.bankSlipUrl ?? null) : null, expires_at: ch.due_at };
}

async function cancelRemote(user: SupabaseClient, body: any) {
  const ch = await loadCharge(String(body.charge_id ?? ""));
  await assertCan(user, "gestor_fin_can_sell", ch.store_id);
  if (ch.status === "received") throw new HttpError(409, "Cobrança já paga");
  if (!ch.external_id) return { ok: true, skipped: "sem_cobranca_no_asaas" };
  const { key, base, isBaas } = await creds(ch.store_id);
  const planSplit = isBaas ? await resolvePlanSplit(ch.store_id) : null;
  const path = String(ch.external_id).startsWith("ins_") ? `/installments/${ch.external_id}` : `/payments/${ch.external_id}`;
  try {
    await asaas(base, key, "DELETE", path);
  } catch (e) {
    if (!(e instanceof HttpError && e.status === 404)) throw e;
  }
  await admin.from("gestor_fin_charges")
    .update({ raw: { ...(ch.raw ?? {}), gw_cancel_pending: false }, updated_at: new Date().toISOString() })
    .eq("id", ch.id);
  return { ok: true };
}

async function setupWebhook(user: SupabaseClient, email: string, body: any) {
  const store = String(body.store_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(store)) throw new HttpError(400, "store_id inválido");
  await assertCan(user, "gestor_fin_can_admin", store);
  const { key, base, mode } = await creds(store);
  const { data: token, error } = await admin.rpc("gestor_fin_webhook_token_ensure", { p_store: store });
  if (error || !token) throw new HttpError(500, "Falha ao gerar o token do webhook");
  const url = `${SUPABASE_URL}/functions/v1/gestor-asaas-webhook?store=${store}`;
  const payload = {
    name: "SLL Hub - Gestor", url, email, enabled: true, interrupted: false,
    apiVersion: 3, authToken: token, sendType: "SEQUENTIALLY", events: EVENTS,
  };
  let existingId: string | null = null;
  try {
    const list = await asaas(base, key, "GET", "/webhooks?limit=100");
    existingId = (list?.data ?? []).find((w: any) => w.url === url)?.id ?? null;
  } catch { /* cai para POST */ }
  const res = existingId
    ? await asaas(base, key, "PUT", `/webhooks/${existingId}`, payload)
    : await asaas(base, key, "POST", "/webhooks", payload);

  // status e informativo: falha aqui nao derruba a configuracao
  let statusSaved = true;
  const st = await admin.rpc("gestor_fin_webhook_status_set", { p_store: store, p_provider: "asaas", p_status: "active" });
  if (st.error) { statusSaved = false; console.error("webhook_status:", st.error.message); }
  return { ok: true, url, webhook_id: res?.id ?? existingId, status_saved: statusSaved };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const auth = req.headers.get("Authorization") ?? "";
    const user = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } } });
    const { data: u } = await user.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    if (!u?.user) throw new HttpError(401, "Não autenticado");
    const body = await req.json().catch(() => ({}));
    switch (body?.action) {
      case "create": return json(await createCharge(user, body));
      case "cancel_remote": return json(await cancelRemote(user, body));
      case "setup_webhook": return json(await setupWebhook(user, u.user.email ?? "", body));
      default: throw new HttpError(400, "Ação inválida");
    }
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    const msg = e instanceof Error ? e.message : "Erro interno";
    if (status >= 500) console.error("[gestor-asaas-charge]", msg);
    return json({ error: msg }, status);
  }
});

