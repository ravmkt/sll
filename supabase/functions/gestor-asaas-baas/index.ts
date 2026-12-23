import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const ASAAS_ENV = Deno.env.get("ASAAS_ENV") ?? "sandbox";
const IS_PROD = ASAAS_ENV === "production";
const ASAAS_BASE = IS_PROD ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
const MASTER_KEY = (IS_PROD ? Deno.env.get("ASAAS_API_KEY") : Deno.env.get("ASAAS_API_KEY_SANDBOX")) ?? "";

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

async function asaas(key: string, method: string, path: string, body?: unknown) {
  const r = await fetch(ASAAS_BASE + path, {
    method,
    headers: { "Content-Type": "application/json", access_token: key, "User-Agent": "SLL-Hub-BaaS" },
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

async function assertAdmin(user: SupabaseClient, store: string) {
  const { data, error } = await user.rpc("gestor_fin_can_admin", { p_store: store });
  if (error || data !== true) throw new HttpError(403, "Sem permissão de administrador nesta loja");
}

function mapKycStatus(s: any): "PENDING" | "AWAITING_APPROVAL" | "APPROVED" | "REJECTED" {
  const gen = String(s?.general ?? "").toUpperCase();
  if (gen === "APPROVED") return "APPROVED";
  if (gen === "REJECTED") return "REJECTED";
  if (gen === "AWAITING_APPROVAL") return "AWAITING_APPROVAL";
  return "PENDING";
}

function humanStatus(kyc: string): string {
  switch (kyc) {
    case "APPROVED": return "Aprovada — já pode receber vendas pelo Gestor.";
    case "AWAITING_APPROVAL": return "Em análise pelo Asaas. Assim que liberar, avisamos aqui.";
    case "REJECTED": return "Precisa de ajuste nos dados ou documentos para liberar.";
    default: return "Cadastro iniciado. Envie os dados e documentos pendentes.";
  }
}

async function registerSubWebhook(store: string, subKey: string, email: string) {
  const { data: token, error } = await admin.rpc("gestor_fin_webhook_token_ensure", { p_store: store });
  if (error || !token) throw new HttpError(500, "Falha ao gerar o token do webhook da subconta");
  const url = `${SUPABASE_URL}/functions/v1/gestor-asaas-webhook?store=${store}`;
  const payload = {
    name: "SLL Hub - BaaS", url, email, enabled: true, interrupted: false,
    apiVersion: 3, authToken: token, sendType: "SEQUENTIALLY", events: EVENTS,
  };
  let existingId: string | null = null;
  try {
    const list = await asaas(subKey, "GET", "/webhooks?limit=100");
    existingId = (list?.data ?? []).find((w: any) => w.url === url)?.id ?? null;
  } catch { /* cai para POST */ }
  if (existingId) {
    await asaas(subKey, "PUT", `/webhooks/${existingId}`, payload);
  } else {
    await asaas(subKey, "POST", "/webhooks", payload);
  }
  await admin.from("asaas_subaccounts").update({ webhook_status: "active", updated_at: new Date().toISOString() }).eq("store_id", store);
}

async function createSubaccount(user: SupabaseClient, email: string, body: any) {
  const store = String(body.store_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(store)) throw new HttpError(400, "store_id inválido");
  await assertAdmin(user, store);
  if (!MASTER_KEY) throw new HttpError(500, "Chave mãe do Asaas não configurada no servidor");

  const { data: existing } = await admin.from("asaas_subaccounts").select("*").eq("store_id", store).maybeSingle();
  if (existing) {
    return {
      ok: true,
      reused: true,
      environment: existing.environment,
      kyc_status: existing.kyc_status,
      status_label: humanStatus(existing.kyc_status),
      wallet_id: existing.wallet_id,
    };
  }

  const p = body.account ?? {};
  const payload: Record<string, unknown> = {
    name: String(p.name ?? "").trim(),
    email: String(p.email ?? email).trim(),
    cpfCnpj: digits(p.cpfCnpj),
    mobilePhone: digits(p.mobilePhone),
    incomeValue: Number(p.incomeValue ?? 5000),
    address: String(p.address ?? "").trim(),
    addressNumber: String(p.addressNumber ?? "S/N").trim(),
    province: String(p.province ?? "").trim(),
    postalCode: digits(p.postalCode),
    ...(p.companyType ? { companyType: String(p.companyType) } : {}),
    ...(p.birthDate ? { birthDate: String(p.birthDate) } : {}),
  };

  if (!payload.name || !payload.email || !payload.cpfCnpj || !payload.mobilePhone || !payload.address || !payload.province || !payload.postalCode) {
    throw new HttpError(400, "Preencha nome, e-mail, CPF/CNPJ, celular e endereço completo.");
  }

  const created = await asaas(MASTER_KEY, "POST", "/accounts", payload);
  const subKey = String(created?.apiKey ?? "");
  if (!created?.id || !subKey) {
    throw new HttpError(502, "Asaas não retornou a chave da subconta.");
  }

  const { error: insErr } = await admin.from("asaas_subaccounts").insert({
    store_id: store,
    environment: IS_PROD ? "production" : "sandbox",
    asaas_account_id: String(created.id),
    wallet_id: created.walletId ? String(created.walletId) : null,
    kyc_status: "PENDING",
    onboarding_payload: {
      name: payload.name,
      email: payload.email,
      cpfCnpj: payload.cpfCnpj,
      companyType: payload.companyType ?? null,
    },
  });
  if (insErr) throw new HttpError(500, "Subconta criada, mas falhou ao salvar no banco: " + insErr.message);

  // Salva apiKey criptografada no Vault (nunca retorna ao browser)
  await admin.rpc("gestor_baas_secret_set", { p_store: store, p_secret: subKey });

  // Registra webhook da subconta
  try { await registerSubWebhook(store, subKey, String(payload.email)); } catch { /* pode retentar depois */ }

  return {
    ok: true,
    environment: IS_PROD ? "production" : "sandbox",
    asaas_account_id: created.id,
    wallet_id: created.walletId ?? null,
    kyc_status: "PENDING",
    status_label: humanStatus("PENDING"),
  };
}

async function getStatus(user: SupabaseClient, body: any) {
  const store = String(body.store_id ?? "");
  await assertAdmin(user, store);
  const { data: sub } = await admin.from("asaas_subaccounts").select("*").eq("store_id", store).maybeSingle();
  if (!sub) return { exists: false, environment: IS_PROD ? "production" : "sandbox", status_label: "Conta ainda não ativada." };

  const { data: sec } = await admin.rpc("gestor_baas_secret_get", { p_store: store });
  const row = Array.isArray(sec) ? sec[0] : sec;
  if (!row?.secret) throw new HttpError(500, "Credencial da subconta não encontrada no Vault");

  if (!IS_PROD && sub.kyc_status === "APPROVED") {
    return {
      exists: true,
      environment: sub.environment,
      kyc_status: "APPROVED",
      commercial_status: sub.commercial_status ?? "APPROVED",
      bank_account_status: sub.bank_account_status ?? "APPROVED",
      documentation_status: "APPROVED",
      status_label: humanStatus("APPROVED"),
      wallet_id: sub.wallet_id,
      webhook_status: sub.webhook_status,
    };
  }

  if (!IS_PROD && sub.kyc_status === "APPROVED") {
    return {
      exists: true,
      environment: sub.environment,
      kyc_status: "APPROVED",
      commercial_status: sub.commercial_status ?? "APPROVED",
      bank_account_status: sub.bank_account_status ?? "APPROVED",
      documentation_status: "APPROVED",
      status_label: humanStatus("APPROVED"),
      wallet_id: sub.wallet_id,
      webhook_status: sub.webhook_status,
    };
  }

  const st = await asaas(row.secret, "GET", "/myAccount/status");
  const kyc = mapKycStatus(st);
  await admin.from("asaas_subaccounts").update({
    kyc_status: kyc,
    commercial_status: String(st?.commercialInfo ?? "PENDING"),
    bank_account_status: String(st?.bankAccountInfo ?? "PENDING"),
    approved_at: kyc === "APPROVED" ? (sub.approved_at ?? new Date().toISOString()) : null,
    updated_at: new Date().toISOString(),
  }).eq("store_id", store);

  return {
    exists: true,
    environment: sub.environment,
    kyc_status: kyc,
    commercial_status: st?.commercialInfo ?? "PENDING",
    bank_account_status: st?.bankAccountInfo ?? "PENDING",
    documentation_status: st?.documentation ?? "PENDING",
    status_label: humanStatus(kyc),
    wallet_id: sub.wallet_id,
    webhook_status: sub.webhook_status,
  };
}

async function getBalance(user: SupabaseClient, body: any) {
  const store = String(body.store_id ?? "");
  await assertAdmin(user, store);
  const { data: sec } = await admin.rpc("gestor_baas_secret_get", { p_store: store });
  const row = Array.isArray(sec) ? sec[0] : sec;
  if (!row?.secret) throw new HttpError(400, "Subconta BaaS não configurada");
  const bal = await asaas(row.secret, "GET", "/finance/balance");
  return { balance: Number(bal?.balance ?? 0) };
}

async function requestTransfer(user: SupabaseClient, body: any) {
  const store = String(body.store_id ?? "");
  await assertAdmin(user, store);
  const { data: sec } = await admin.rpc("gestor_baas_secret_get", { p_store: store });
  const row = Array.isArray(sec) ? sec[0] : sec;
  if (!row?.secret) throw new HttpError(400, "Subconta BaaS não configurada");
  const value = Number(body.value ?? 0);
  if (!Number.isFinite(value) || value <= 0) throw new HttpError(400, "Valor inválido para saque.");
  const pixAddressKey = String(body.pix_key ?? "").trim();
  const pixAddressKeyType = String(body.pix_key_type ?? "EVP").toUpperCase();
  if (!pixAddressKey) throw new HttpError(400, "Informe a chave Pix de destino.");

  const tr = await asaas(row.secret, "POST", "/transfers", {
    value,
    pixAddressKey,
    pixAddressKeyType,
    operationType: "PIX",
  });
  return { ok: true, transfer_id: tr?.id, status: tr?.status, value: tr?.value };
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
      case "create_subaccount": return json(await createSubaccount(user, u.user.email ?? "", body));
      case "status": return json(await getStatus(user, body));
      case "balance": return json(await getBalance(user, body));
      case "transfer": return json(await requestTransfer(user, body));
      default: throw new HttpError(400, "Ação inválida");
    }
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    const msg = e instanceof Error ? e.message : "Erro interno";
    if (status >= 500) console.error("[gestor-asaas-baas]", msg);
    return json({ error: msg }, status);
  }
});
