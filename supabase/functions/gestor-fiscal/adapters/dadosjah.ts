import type { FiscalEmitInput, FiscalEnv, FiscalProvider, FiscalResult } from "../types.ts";

/**
 * DADOS JAH — Adapter oficial (atualizado em 22/12/2026 com exemplos do Postman)
 * Fonte: https://documenter.getpostman.com/view/53424652/2sBXikoBN8
 * Pendencia unica: encaixe exato de gIBSCBS em det[].imposto na emissao.
 */
const BASE_URL = (Deno.env.get("DADOSJAH_BASE_URL") ?? "https://api-dfe.dadosjah.com.br/v1").replace(/\/$/, "");
const SYSTEM_EMAIL = Deno.env.get("DADOSJAH_SYSTEM_EMAIL") ?? "";
const SYSTEM_PASSWORD = Deno.env.get("DADOSJAH_SYSTEM_PASSWORD") ?? "";

const toTpAmb = (env: FiscalEnv): "1" | "2" => (env === "producao" ? "1" : "2");
const money = (v: number | undefined | null): string => Number(v ?? 0).toFixed(2);
const qtyStr = (v: number | undefined | null): string => Number(v ?? 1).toFixed(4);
const onlyDigits = (s?: string | null): string => (s ?? "").replace(/\D/g, "");

function mapSituation(situationDfe?: string, cStat?: string): FiscalResult["status"] {
  if (cStat === "100" || situationDfe === "Emitido") return "autorizada";
  if (situationDfe === "Rejeitado") return "rejeitada";
  if (situationDfe === "Cancelado") return "cancelada";
  return "processando";
}

async function djFetch(path: string, init: RequestInit = {}, token?: string) {
  const headers = new Headers(init.headers ?? {});
  headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const res = await fetch(`${BASE_URL}${path}`, { ...init, headers });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, json };
}

function errMsg(json: any, fallback: string): string {
  if (Array.isArray(json?.message) && json.message.length) return json.message.join(" ");
  if (typeof json?.message === "string" && json.message.trim()) return json.message;
  return fallback;
}

export class DadosJahAdapter implements FiscalProvider {
  readonly name = "dadosjah" as const;

  /** POST /v1/auth/system/login — token da software house */
  async loginSystem(): Promise<{ ok: boolean; accessToken?: string; error?: string }> {
    if (!SYSTEM_EMAIL || !SYSTEM_PASSWORD) {
      return { ok: false, error: "Credenciais DADOSJAH_SYSTEM_EMAIL / DADOSJAH_SYSTEM_PASSWORD não configuradas no servidor." };
    }
    const r = await djFetch("/auth/system/login", {
      method: "POST",
      body: JSON.stringify({ email: SYSTEM_EMAIL, password: SYSTEM_PASSWORD }),
    });
    const token = r.json?.data?.accessToken ?? r.json?.accessToken; if (!r.ok || !token) {
      return { ok: false, error: errMsg(r.json, "Falha ao autenticar sistema na Dados Jah.") };
    }
    return { ok: true, accessToken: token };
  }

  /** POST /v1/auth/user/login — token do emitente */
  async loginUser(email: string, password: string): Promise<{ ok: boolean; accessToken?: string; error?: string }> {
    const r = await djFetch("/auth/user/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    const token = r.json?.data?.accessToken ?? r.json?.accessToken; if (!r.ok || !token) {
      return { ok: false, error: errMsg(r.json, "Falha ao autenticar emitente na Dados Jah.") };
    }
    return { ok: true, accessToken: token };
  }

  /** POST /v1/user — cadastra cliente/emitente (usa token de sistema) */
  async createUser(systemToken: string, payload: {
    name: string;
    cnpj: string;
    email: string;
    password: string;
    idExternal?: string;
    nfceCSC?: string;
    nfceIdCSC?: string;
    nfceVersaoQRCode?: string;
    notification?: boolean;
  }) {
    return djFetch("/user", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        cnpj: onlyDigits(payload.cnpj),
      }),
    }, systemToken);
  }

  /** POST /v1/emit — pre-cadastro do emitente */
  async setEmit(userToken: string, emit: {
    CNPJCPF: string;
    xNome: string;
    xFant?: string;
    IE?: string;
    IM?: string;
    CRT: "1" | "2" | "3" | "4";
    enderEmit: {
      xLgr: string;
      nro: string;
      xCpl?: string;
      xBairro: string;
      cMun: string;
      xMun: string;
      UF: string;
      CEP: string;
      cPais?: string;
      xPais?: string;
      fone?: string;
    };
  }) {
    return djFetch("/emit", {
      method: "POST",
      body: JSON.stringify({
        emit: {
          ...emit,
          CNPJCPF: onlyDigits(emit.CNPJCPF),
          enderEmit: {
            cPais: "1058",
            xPais: "BRASIL",
            ...emit.enderEmit,
            CEP: onlyDigits(emit.enderEmit.CEP),
          },
        },
      }),
    }, userToken);
  }

  /** POST /v1/certificate — envia A1 em BASE64 e retorna expirationCertificate */
  async uploadCertificate(userToken: string, base64Pfx: string, password: string) {
    const r = await djFetch("/certificate", {
      method: "POST",
      body: JSON.stringify({ file: base64Pfx, password }),
    }, userToken);
    if (!r.ok) return { ok: false, error: errMsg(r.json, "Erro ao enviar certificado A1.") };
    return {
      ok: true,
      message: r.json?.data?.message ?? "Certificado enviado com sucesso!",
      expirationCertificate: r.json?.data?.expirationCertificate ?? null,
    };
  }

  /** GET /v1/certificate — consulta validade do certificado cadastrado */
  async getCertificate(userToken: string) {
    const r = await djFetch("/certificate", { method: "GET" }, userToken);
    if (!r.ok) return { ok: false, error: errMsg(r.json, "Erro ao consultar certificado.") };
    return {
      ok: true,
      message: r.json?.data?.message ?? "",
      expirationCertificate: r.json?.data?.expirationCertificate ?? null,
    };
  }

  /** POST /v1/rtc/regime-regular/calculation — calculo oficial IBS/CBS */
  async calculateIbsCbs(userToken: string, input: {
    cst: string;
    cClassTrib: string;
    baseCalculo: string;
    aliquotasNominais?: { cbs?: string; ibsEstadual?: string; ibsMunicipal?: string };
  }) {
    return djFetch("/rtc/regime-regular/calculation", {
      method: "POST",
      body: JSON.stringify(input),
    }, userToken);
  }

  /** POST /v1/rtc/regime-regular/xml/ibscbs — gera grupo XML gIBSCBS */
  async buildIbsCbsXml(userToken: string, payload: Record<string, unknown>) {
    return djFetch("/rtc/regime-regular/xml/ibscbs", {
      method: "POST",
      body: JSON.stringify(payload),
    }, userToken);
  }

  /** GET /v1/nfe/service-status ou /v1/nfce/service-status */
  async serviceStatus(kind: "nfe" | "nfce", uf: string, environment: FiscalEnv, userToken: string) {
    const tpAmb = toTpAmb(environment);
    return djFetch(`/${kind}/service-status?UF=${encodeURIComponent(uf)}&tpAmb=${tpAmb}`, { method: "GET" }, userToken);
  }

  /** GET /v1/health/api */
  async health() {
    return djFetch("/health/api", { method: "GET" });
  }

  /**
   * Emissao NF-e / NFC-e (sincrono por padrao para 1 nota).
   * Nota: grupo gIBSCBS nao incluido em det[].imposto ate confirmacao oficial do suporte Dados Jah.
   */
  async emitir(input: FiscalEmitInput & {
    userToken?: string;
    kind?: "nfe" | "nfce";
    asyncMode?: boolean;
    natOp?: string;
    crt?: "1" | "2" | "3" | "4";
    cUF?: string;
    cMunFG?: string;
    destEmail?: string;
    enderDest?: Record<string, unknown>;
    indIEDest?: string;
    IE?: string;
    tPag?: string;
    infCpl?: string;
  }): Promise<FiscalResult> {
    if (!input.userToken) {
      return { ok: false, provider: "dadosjah", status: "erro", friendlyMessage: "Token do emitente não informado para emissão." };
    }

    const kind = input.kind ?? "nfe";
    const isNfce = kind === "nfce";
    const tpAmb = toTpAmb(input.environment);
    const nowIso = new Date().toISOString();
    const cNF = String(Math.floor(10000000 + Math.random() * 89999999));

    const det = input.items.map((it, idx) => {
      const prod = {
        cProd: it.sku || String(idx + 1),
        cEAN: "SEM GTIN",
        xProd: it.description,
        NCM: onlyDigits(it.ncm),
        CFOP: onlyDigits(it.cfop),
        uCom: "UN",
        qCom: qtyStr(it.qty),
        vUnCom: money(it.unitPrice),
        vProd: money(it.total),
        cEANTrib: "SEM GTIN",
        uTrib: "UN",
        qTrib: qtyStr(it.qty),
        vUnTrib: money(it.unitPrice),
        indTot: "1",
      };

      const imposto = isNfce
        ? {
            ICMS: { ICMSSN102: { orig: "0", CSOSN: "102" } },
            PIS: { PISNT: { CST: "07" } },
            COFINS: { COFINSNT: { CST: "07" } },
          }
        : {
            vTotTrib: "0.00",
            ICMS: input.crt === "3"
              ? { ICMS00: { orig: "0", CST: "00", modBC: "3", vBC: money(it.total), pICMS: "0.00", vICMS: "0.00" } }
              : { ICMSSN102: { orig: "0", CSOSN: "102" } },
            PIS: { PISNT: { CST: "07" } },
            COFINS: { COFINSNT: { CST: "07" } },
          };

      return { nItem: String(idx + 1), prod, imposto };
    });

    const ide: Record<string, unknown> = {
      cUF: input.cUF ?? "41",
      cNF,
      natOp: input.natOp ?? "VENDA DE MERCADORIA",
      mod: isNfce ? "65" : "55",
      serie: String(input.serie),
      nNF: String(input.number),
      dhEmi: nowIso,
      tpNF: "1",
      idDest: "1",
      cMunFG: input.cMunFG ?? "4108304",
      tpImp: isNfce ? "4" : "1",
      tpEmis: "1",
      tpAmb,
      finNFe: "1",
      indFinal: "1",
      indPres: isNfce ? "1" : "2",
      procEmi: "0",
      verProc: "SLL-HUB-1.0",
    };
    if (!isNfce) ide.dhSaiEnt = nowIso;

    const dest: Record<string, unknown> = {
      CNPJCPF: onlyDigits(input.recipientDocument),
      xNome: input.recipientName,
    };
    if (!isNfce) {
      if (input.enderDest) dest.enderDest = input.enderDest;
      dest.indIEDest = input.indIEDest ?? "9";
      if (input.IE) dest.IE = input.IE;
      if (input.recipientEmail || input.destEmail) dest.email = input.recipientEmail ?? input.destEmail;
    }

    const total = {
      ICMSTot: {
        vBC: "0.00", vICMS: "0.00", vICMSDeson: "0.00", vFCPUFDest: "0.00",
        vICMSUFDest: "0.00", vICMSUFRemet: "0.00", vFCP: "0.00", vBCST: "0.00",
        vST: "0.00", vFCPST: "0.00", vFCPSTRet: "0.00", vProd: money(input.total),
        vFrete: "0.00", vSeg: "0.00", vDesc: "0.00", vII: "0.00", vIPI: "0.00",
        vIPIDevol: "0.00", vPIS: "0.00", vCOFINS: "0.00", vOutro: "0.00",
        vNF: money(input.total), vTotTrib: "0.00",
      },
    };

    const docBody: Record<string, unknown> = {
      versao: "4.00",
      ide,
      dest,
      det,
      total,
      transp: { modFrete: "9" },
      pag: isNfce
        ? { detPag: [{ tPag: input.tPag ?? "17", vPag: money(input.total) }], vTroco: "0.00" }
        : { detPag: [{ indPag: "0", tPag: input.tPag ?? "17", vPag: money(input.total) }] },
    };
    if (input.infCpl) docBody.infAdic = { infCpl: input.infCpl };

    const wrapper = isNfce
      ? { async: Boolean(input.asyncMode), NFCe: [{ idExternal: input.attemptKey, infNFe: docBody }] }
      : { async: Boolean(input.asyncMode), NFe: [{ idExternal: input.attemptKey, infNFe: docBody }] };

    const r = await djFetch(`/${kind}`, {
      method: "POST",
      body: JSON.stringify(wrapper),
    }, input.userToken);

    if (!r.ok) {
      return {
        ok: false,
        provider: "dadosjah",
        status: "rejeitada",
        rawCode: String(r.status),
        friendlyMessage: errMsg(r.json, "A SEFAZ ou a Dados Jah rejeitou a emissão. Revise os dados da nota."),
      };
    }

    const d = Array.isArray(r.json?.data) ? r.json.data[0] : r.json?.data;
    return {
      ok: true,
      provider: "dadosjah",
      status: input.asyncMode ? "processando" : mapSituation(d?.situationDfe, d?.cStat),
      providerRef: d?.idDfe ?? d?.idBatch ?? input.attemptKey,
      accessKey: d?.chDfe,
      protocol: d?.nProt,
      xmlUrl: d?.xmlLink,
      danfeUrl: d?.pdfLink,
      rawCode: d?.cStat,
      friendlyMessage: d?.xMotivo ?? (input.asyncMode ? "Nota enviada! Aguardando retorno da SEFAZ." : "Nota emitida com sucesso."),
    };
  }

  /** GET /v1/nfe ou /v1/nfce por chave ou idExternal */
  async consultar(providerRef: string, environment: FiscalEnv, userToken?: string, kind: "nfe" | "nfce" = "nfe"): Promise<FiscalResult> {
    if (!userToken) {
      return { ok: false, provider: "dadosjah", status: "erro", friendlyMessage: "Token do emitente não informado para consulta." };
    }
    const tpAmb = toTpAmb(environment);
    const qs = /^\d{44}$/.test(providerRef)
      ? `chDfe=${providerRef}&tpAmb=${tpAmb}`
      : `idExternal=${encodeURIComponent(providerRef)}`;

    const r = await djFetch(`/${kind}?${qs}`, { method: "GET" }, userToken);
    if (!r.ok) {
      return { ok: false, provider: "dadosjah", status: "erro", friendlyMessage: errMsg(r.json, "Erro ao consultar nota na Dados Jah.") };
    }
    const d = Array.isArray(r.json?.data) ? r.json.data[0] : r.json?.data;
    return {
      ok: true,
      provider: "dadosjah",
      status: mapSituation(d?.situationDfe, d?.cStat),
      providerRef: d?.idDfe ?? providerRef,
      accessKey: d?.chDfe,
      protocol: d?.nProt,
      xmlUrl: d?.xmlLink,
      danfeUrl: d?.pdfLink,
      rawCode: d?.cStat,
      friendlyMessage: d?.xMotivo,
    };
  }

  /** POST /v1/nfe/cancel ou /v1/nfce/cancel */
  async cancelar(providerRef: string, reason: string, environment: FiscalEnv, userToken?: string, kind: "nfe" | "nfce" = "nfe"): Promise<FiscalResult> {
    if (!userToken) return { ok: false, provider: "dadosjah", status: "erro", friendlyMessage: "Token do emitente não informado." };
    const r = await djFetch(`/${kind}/cancel`, {
      method: "POST",
      body: JSON.stringify({ chDfe: providerRef, tpAmb: toTpAmb(environment), xJust: reason }),
    }, userToken);
    if (!r.ok) return { ok: false, provider: "dadosjah", status: "erro", friendlyMessage: errMsg(r.json, "Não foi possível cancelar a nota.") };
    return { ok: true, provider: "dadosjah", status: "cancelada", providerRef, friendlyMessage: r.json?.data?.xMotivo ?? "Nota cancelada." };
  }

  /** POST /v1/nfe/events — Carta de Correcao (CC-e) */
  async cartaCorrecao(providerRef: string, text: string, seq: number, environment: FiscalEnv, userToken?: string): Promise<FiscalResult> {
    if (!userToken) return { ok: false, provider: "dadosjah", status: "erro", friendlyMessage: "Token do emitente não informado." };
    const r = await djFetch("/nfe/events", {
      method: "POST",
      body: JSON.stringify({
        chDfe: providerRef,
        tpAmb: toTpAmb(environment),
        xCorrecao: text,
        nSeqEvento: String(seq),
        dhEvento: new Date().toISOString(),
      }),
    }, userToken);
    if (!r.ok) return { ok: false, provider: "dadosjah", status: "erro", friendlyMessage: errMsg(r.json, "Não foi possível registrar a Carta de Correção.") };
    return { ok: true, provider: "dadosjah", status: "autorizada", providerRef, friendlyMessage: r.json?.data?.xMotivo ?? "CC-e registrada." };
  }

  /** POST /v1/nfe/disenable ou /v1/nfce/disenable */
  async inutilizar(serie: number, from: number, to: number, reason: string, environment: FiscalEnv, userToken?: string, kind: "nfe" | "nfce" = "nfe"): Promise<FiscalResult> {
    if (!userToken) return { ok: false, provider: "dadosjah", status: "erro", friendlyMessage: "Token do emitente não informado." };
    const r = await djFetch(`/${kind}/disenable`, {
      method: "POST",
      body: JSON.stringify({
        tpAmb: toTpAmb(environment),
        serie: String(serie),
        nNFIni: String(from),
        nNFFin: String(to),
        xJust: reason,
      }),
    }, userToken);
    if (!r.ok) return { ok: false, provider: "dadosjah", status: "erro", friendlyMessage: errMsg(r.json, "Não foi possível inutilizar a numeração.") };
    return { ok: true, provider: "dadosjah", status: "inutilizada", friendlyMessage: r.json?.data?.xMotivo ?? "Numeração inutilizada." };
  }

  async baixarXml(_providerRef: string, _environment: FiscalEnv) {
    return { ok: false, error: "Em produção, xmlLink é retornado na emissão/consulta com validade de até 36h." };
  }

  async baixarPdf(_providerRef: string, _environment: FiscalEnv) {
    return { ok: false, error: "Em produção, pdfLink é retornado na emissão/consulta com validade de até 36h." };
  }

  async listarRecebidas(_cnpj: string, _environment: FiscalEnv) {
    return {
      ok: false,
      pendingDoc: true,
      error: "Payloads de Distribuição DFe e rotas de Manifestação do Destinatário pendentes de confirmação com a Dados Jah.",
    };
  }
}

