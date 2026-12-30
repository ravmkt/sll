import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import forge from "npm:node-forge@1.3.1";
import { DadosJahAdapter } from "./adapters/dadosjah.ts";
import { FocusNfeAdapter } from "./adapters/focusnfe.ts";
import { DADOSJAH_REF_COST_CENTS, translateFiscalError, type FiscalProvider } from "./types.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SENSITIVE_KEYS = new Set([
  "password", "senha", "token", "usertoken", "accesstoken", "secret",
  "authorization", "apikey", "pfx", "pfx_base64", "file", "csrt", "csrt_code", "nfce_csc_token",
]);

function sanitizeForLog(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeForLog);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeForLog(v);
      }
    }
    return out;
  }
  return value;
}

async function saveFiscalLog(
  admin: ReturnType<typeof createClient>,
  storeId: string,
  action: string,
  entry: Record<string, unknown>,
): Promise<string | null> {
  try {
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const stamp = now.toISOString().replace(/[:.]/g, "-");
    const path = `${storeId}/${day}/${stamp}-${action}.json`;
    const body = JSON.stringify(sanitizeForLog({
      recorded_at: now.toISOString(),
      store_id: storeId,
      action,
      ...entry,
    }), null, 2);

    const { error } = await admin.storage
      .from("nf-logs")
      .upload(path, new Blob([body], { type: "application/json" }), {
        contentType: "application/json",
        upsert: false,
      });

    if (error) return null;
    return `nf-logs/${path}`;
  } catch {
    return null;
  }
}

function pickProvider(name?: string | null): FiscalProvider {
  if (name === "focusnfe") return new FocusNfeAdapter();
  return new DadosJahAdapter();
}

function onlyDigits(v?: string | null): string {
  return String(v ?? "").replace(/\D/g, "");
}

async function checkCertificateGate(
  admin: ReturnType<typeof createClient>,
  storeId: string,
  expectedCnpj?: string | null,
): Promise<
  | { ok: true; cert: { valid_until: string | null; status: string; cnpj: string | null; subject_name: string | null } }
  | { ok: false; code: string; error: string }
> {
  const { data: cert } = await admin
    .from("gestor_digital_certificates")
    .select("valid_until, status, cnpj, subject_name, cert_mode, storage_path")
    .eq("store_id", storeId)
    .maybeSingle();

  if (!cert) {
    return {
      ok: false,
      code: "CERT_MISSING",
      error: "Nenhum Certificado Digital A1 encontrado para esta loja. Envie o arquivo .pfx em Configurações > Certificado Digital antes de emitir.",
    };
  }

    if (cert.cert_mode !== "a1_server" || !cert.storage_path) {
    return {
      ok: false,
      code: "CERT_FILE_MISSING",
      error: "Para emitir notas pela nuvem, selecione o modo A1 — Servidor (Nuvem) e envie o arquivo .pfx/.p12 em Configurações > Certificado Digital.",
    };
  }

  const expired = cert.status === "expired" || (cert.valid_until ? new Date(cert.valid_until).getTime() <= Date.now() : false);
  if (expired || cert.status !== "active") {
    return {
      ok: false,
      code: "CERT_EXPIRED",
      error: translateFiscalError("certificado vencido"),
    };
  }

  const certCnpj = onlyDigits(cert.cnpj);
  const cfgCnpj = onlyDigits(expectedCnpj);
  if (certCnpj.length === 14 && cfgCnpj.length === 14 && certCnpj !== cfgCnpj) {
    return {
      ok: false,
      code: "CERT_CNPJ_MISMATCH",
      error: "O CNPJ do Certificado Digital A1 é diferente do CNPJ configurado em Notas Fiscais. Ajuste o cadastro antes de emitir.",
    };
  }

  return { ok: true, cert };
}

function jsonResp(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json();
    const { action, store_id, nota_id, attempt_key } = body;

    if (!store_id || !action) {
      return jsonResp({ ok: false, error: "Parâmetros obrigatórios ausentes." }, 400);
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: cfg } = await admin
      .from("gestor_nf_settings")
      .select("*")
      .eq("store_id", store_id)
      .maybeSingle();

    const provider = pickProvider(cfg?.provider || "dadosjah");

    // -------------------------------------------------------------------------
    // TESTE EM HOMOLOGACAO (SANDBOX — SERIE 99 — NUNCA CONSOME next_number)
    // -------------------------------------------------------------------------
    // -------------------------------------------------------------------------
    // INSPECIONAR CERTIFICADO .PFX / .P12 (EM MEMORIA — SEM GRAVAR SENHA)
    // -------------------------------------------------------------------------
    if (action === "inspecionar_certificado") {
      const fileB64 = String(body.file_base64 ?? "").trim();
      const pwd = String(body.password ?? "");
      if (!fileB64 || !pwd) {
        return jsonResp({ ok: false, error: "Envie o arquivo .pfx/.p12 e a senha do certificado." }, 400);
      }
      try {
        const der = forge.util.decode64(fileB64);
        const asn1 = forge.asn1.fromDer(der);
        const p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, pwd);
        const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
        const certObj = certBags.find((b: any) => b?.cert)?.cert;
        if (!certObj) {
          return jsonResp({ ok: false, error: "Não encontramos um certificado válido dentro deste arquivo." }, 400);
        }

        const cnAttr = certObj.subject.getField("CN");
        const rawCn = String(cnAttr?.value ?? "").trim();
        const issuerAttr = certObj.issuer.getField("CN") || certObj.issuer.getField("O");
        const issuerAc = String(issuerAttr?.value ?? "ICP-Brasil").trim();

        let cnpj = "";
        const cnCnpj = rawCn.match(/(\d{14})/);
        if (cnCnpj) {
          cnpj = cnCnpj[1];
        } else {
          const allSubject = certObj.subject.attributes.map((a: any) => String(a?.value ?? "")).join(" ");
          const m = allSubject.match(/(\d{14})/);
          if (m) cnpj = m[1];
        }

        const subjectName = rawCn.replace(/:\d{14}$/, "").trim();
        const validFrom = certObj.validity.notBefore ? new Date(certObj.validity.notBefore).toISOString() : null;
        const validUntil = certObj.validity.notAfter ? new Date(certObj.validity.notAfter).toISOString() : null;

        return jsonResp({
          ok: true,
          subject_name: subjectName,
          cnpj,
          issuer_ac: issuerAc,
          valid_from: validFrom,
          valid_until: validUntil,
          serial_number: certObj.serialNumber ?? null,
          expired: validUntil ? new Date(validUntil).getTime() <= Date.now() : false,
        }, 200);
      } catch {
        return jsonResp({
          ok: false,
          error: "Não foi possível abrir o certificado. Confira se a senha está correta e se o arquivo é .pfx ou .p12 válido.",
        }, 400);
      }
    }
    if (action === "testar_homologacao") {
      const prodNextBefore = Number(cfg?.next_number ?? 1);
      const gate = await checkCertificateGate(admin, store_id, cfg?.cnpj);
      if (!gate.ok) {
        const logPath = await saveFiscalLog(admin, store_id, "testar_homologacao_blocked", {
          environment: "homologacao",
          code: gate.code,
          friendly_message: gate.error,
          prod_next_number_before: prodNextBefore,
          prod_next_number_after: prodNextBefore,
        });
        return jsonResp({
          ok: false,
          code: gate.code,
          friendlyMessage: gate.error,
          prodNextNumberBefore: prodNextBefore,
          prodNextNumberAfter: prodNextBefore,
          logPath,
        }, 400);
      }

      const { data: seqRows, error: seqErr } = await admin.rpc("gestor_nf_next_homolog_number", {
        p_store: store_id,
      });
      if (seqErr) {
        return jsonResp({ ok: false, error: "Não foi possível reservar numeração de homologação." }, 500);
      }

      const seq = Array.isArray(seqRows) ? seqRows[0] : seqRows;
      const homologSerie = Number(seq?.serie ?? 99);
      const homologNumber = Number(seq?.number ?? 1);
      const prodNextAfter = Number(seq?.prod_next_number ?? prodNextBefore);

      const dj = new DadosJahAdapter();
      const health = await dj.health().catch(() => ({ ok: false, status: 0, json: {} }));

      let emitResult: Record<string, unknown> = {
        ok: false,
        status: "rejeitada",
        rawCode: "974",
        friendlyMessage: translateFiscalError("cStat 974 CSRT responsavel tecnico", "974"),
        note: "Credenciamento CSRT da desenvolvedora (SEFAZ-PR) e autorizacao do emitente pendentes da Parte 1.",
      };

      const djUserEmail = Deno.env.get("DADOSJAH_HOMOLOG_USER_EMAIL") ?? "";
      const djUserPass = Deno.env.get("DADOSJAH_HOMOLOG_USER_PASSWORD") ?? "";
      if (djUserEmail && djUserPass) {
        const login = await dj.loginUser(djUserEmail, djUserPass);
        if (login.ok && login.accessToken) {
          const res = await dj.emitir({
            storeId: store_id,
            notaId: `homolog-${Date.now()}`,
            attemptKey: `homolog-${store_id.slice(0, 8)}-${homologSerie}-${homologNumber}`,
            environment: "homologacao",
            cnpjEmitente: onlyDigits(cfg?.cnpj || gate.cert.cnpj),
            serie: homologSerie,
            number: homologNumber,
            recipientName: "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL",
            recipientDocument: "99999999000191",
            items: [{
              sku: "TESTE-HOMOLOG",
              description: "NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL",
              ncm: "62063000",
              cfop: "5102",
              qty: 1,
              unitPrice: 1,
              total: 1,
            }],
            total: 1,
            userToken: login.accessToken,
          });
          emitResult = {
            ...res,
            friendlyMessage: res.ok
              ? (res.friendlyMessage || "Nota de homologação processada com sucesso.")
              : translateFiscalError(res.friendlyMessage, res.rawCode),
          };
        }
      }

      const logPath = await saveFiscalLog(admin, store_id, "testar_homologacao", {
        environment: "homologacao",
        tpAmb: "2",
        serie: homologSerie,
        number: homologNumber,
        prod_next_number_before: prodNextBefore,
        prod_next_number_after: prodNextAfter,
        prod_preserved: prodNextBefore === prodNextAfter,
        certificate_valid_until: gate.cert.valid_until,
        dadosjah_health_ok: health.ok,
        result: emitResult,
      });

      return jsonResp({
        ok: Boolean(emitResult.ok),
        environment: "homologacao",
        tpAmb: "2",
        serie: homologSerie,
        number: homologNumber,
        prodNextNumberBefore: prodNextBefore,
        prodNextNumberAfter: prodNextAfter,
        prodPreserved: prodNextBefore === prodNextAfter,
        certificateValidUntil: gate.cert.valid_until,
        rawCode: emitResult.rawCode ?? null,
        status: emitResult.status ?? "rejeitada",
        friendlyMessage: emitResult.friendlyMessage,
        logPath,
        testedAt: new Date().toISOString(),
      }, 200);
    }

    // -------------------------------------------------------------------------
    // EMISSAO NORMAL (PRODUCAO OU HOMOLOGACAO)
    // -------------------------------------------------------------------------
    if (action === "emitir") {
      const gate = await checkCertificateGate(admin, store_id, cfg?.cnpj);
      if (!gate.ok) {
        const logPath = await saveFiscalLog(admin, store_id, "emitir_blocked", {
          code: gate.code,
          error: gate.error,
        });
        return jsonResp({ ok: false, code: gate.code, error: gate.error, logPath }, 400);
      }

      const { data: bal } = await admin.rpc("gestor_fiscal_master_balance_cents");
      if (Number(bal ?? 0) < DADOSJAH_REF_COST_CENTS.emissao && nota_id && attempt_key) {
        await admin.rpc("gestor_fiscal_enqueue", {
          p_store: store_id,
          p_nota: nota_id,
          p_order: body.order_id ?? null,
          p_attempt_key: attempt_key,
          p_reason: "saldo_insuficiente",
        });
        const msg = translateFiscalError("saldo insuficiente");
        const logPath = await saveFiscalLog(admin, store_id, "emitir_queued", { nota_id, attempt_key, message: msg });
        return jsonResp({ ok: true, queued: true, status: "pendente", message: msg, logPath }, 202);
      }

      const res = await provider.emitir(body.payload);
      const friendly = res.ok ? res.friendlyMessage : translateFiscalError(res.friendlyMessage, res.rawCode);
      const logPath = await saveFiscalLog(admin, store_id, "emitir", {
        nota_id: nota_id ?? null,
        environment: body.payload?.environment ?? cfg?.environment ?? "homologacao",
        serie: body.payload?.serie ?? null,
        number: body.payload?.number ?? null,
        result: { ...res, friendlyMessage: friendly },
      });

      return jsonResp({ ...res, friendlyMessage: friendly, logPath }, res.pendingDoc ? 501 : res.ok ? 200 : 400);
    }

    if (action === "consultar") {
      const res = await provider.consultar(body.provider_ref, cfg?.environment ?? "homologacao");
      const logPath = await saveFiscalLog(admin, store_id, "consultar", { provider_ref: body.provider_ref, result: res });
      return jsonResp({ ...res, logPath });
    }

    if (action === "cancelar") {
      const res = await provider.cancelar(body.provider_ref, body.reason, cfg?.environment ?? "homologacao");
      const logPath = await saveFiscalLog(admin, store_id, "cancelar", { provider_ref: body.provider_ref, result: res });
      return jsonResp({ ...res, logPath });
    }

    if (action === "carta_correcao") {
      const res = await provider.cartaCorrecao(body.provider_ref, body.text, body.seq ?? 1, cfg?.environment ?? "homologacao");
      const logPath = await saveFiscalLog(admin, store_id, "carta_correcao", { provider_ref: body.provider_ref, result: res });
      return jsonResp({ ...res, logPath });
    }

    if (action === "inutilizar") {
      const res = await provider.inutilizar(body.serie, body.from, body.to, body.reason, cfg?.environment ?? "homologacao");
      const logPath = await saveFiscalLog(admin, store_id, "inutilizar", { serie: body.serie, from: body.from, to: body.to, result: res });
      return jsonResp({ ...res, logPath });
    }

    return jsonResp({ ok: false, error: `Ação desconhecida: ${action}` }, 400);
  } catch (e) {
    return jsonResp({ ok: false, error: translateFiscalError((e as Error).message) }, 500);
  }
});

