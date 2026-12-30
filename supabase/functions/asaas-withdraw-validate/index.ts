import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

const TOKEN_PROD = Deno.env.get("ASAAS_WITHDRAW_TOKEN") ?? "";
const TOKEN_SANDBOX = Deno.env.get("ASAAS_WITHDRAW_TOKEN_SANDBOX") ?? "";
const MAX_VALUE = Number(Deno.env.get("ASAAS_WITHDRAW_MAX_VALUE") ?? "0"); // 0 = sem teto fixo

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

serve(async (req) => {
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  // 1. Valida header asaas-access-token (Produção ou Sandbox)
  const received = req.headers.get("asaas-access-token") ?? "";
  const validTokens = [TOKEN_PROD, TOKEN_SANDBOX].filter(Boolean);

  if (validTokens.length === 0) {
    console.error("[asaas-withdraw-validate] Nenhum token configurado nos Secrets.");
    return json({ status: "REFUSED", refuseReason: "Configuração de segurança ausente." }, 200);
  }

  if (!received || !validTokens.includes(received)) {
    console.warn("[asaas-withdraw-validate] Token inválido recebido.");
    return json({ error: "Unauthorized" }, 401);
  }

  // 2. Lê payload do Asaas
  let payload: any = null;
  try {
    payload = await req.json();
  } catch {
    return json({ status: "REFUSED", refuseReason: "Payload JSON inválido." }, 200);
  }

  const type = String(payload?.type ?? "TRANSFER").toUpperCase();
  const transfer = payload?.transfer ?? payload?.bill ?? payload?.pix ?? {};
  const value = Number(transfer?.value ?? 0);
  const description = String(transfer?.description ?? "");
  const transferId = String(transfer?.id ?? payload?.id ?? "sem-id");

  // 3. Regras de recusa (valor inválido, teto opcional ou gatilho controlado de auditoria)
  if (!Number.isFinite(value) || value <= 0) {
    console.log(`[asaas-withdraw-validate] REFUSED (${transferId}) valor=${value}`);
    return json({ status: "REFUSED", refuseReason: "Valor de saque inválido." }, 200);
  }

  if (MAX_VALUE > 0 && value > MAX_VALUE) {
    console.log(`[asaas-withdraw-validate] REFUSED (${transferId}) acima do teto=${MAX_VALUE}`);
    return json({ status: "REFUSED", refuseReason: "Valor excede o limite operacional configurado." }, 200);
  }

  if (description.toUpperCase().includes("TESTE_RECUSAR")) {
    console.log(`[asaas-withdraw-validate] REFUSED (${transferId}) gatilho de auditoria TESTE_RECUSAR`);
    return json({ status: "REFUSED", refuseReason: "Saque recusado pela regra de validação SLL Hub (auditoria)." }, 200);
  }

  // 4. Aprovação padrão dentro dos critérios
  console.log(`[asaas-withdraw-validate] APPROVED (${transferId}) type=${type} valor=${value}`);
  return json({ status: "APPROVED" }, 200);
});
