import type { FiscalEmitInput, FiscalEnv, FiscalProvider, FiscalResult } from "../types.ts";

/**
 * PENDENTE DE CONFIRMACAO NO POSTMAN OFICIAL (2sBXikoBN8):
 * Substitua as constantes abaixo com Base URL, header de autenticacao e paths exatos.
 */
const DADOSJAH_CONFIG = {
  baseUrl: Deno.env.get("DADOSJAH_BASE_URL") ?? "",
  authHeader: Deno.env.get("DADOSJAH_AUTH_HEADER") ?? "", // ex.: confirmar no Postman
  token: Deno.env.get("DADOSJAH_API_TOKEN") ?? "",
  paths: {
    emitir: Deno.env.get("DADOSJAH_PATH_EMITIR") ?? "",
    consultar: Deno.env.get("DADOSJAH_PATH_CONSULTAR") ?? "",
    cancelar: Deno.env.get("DADOSJAH_PATH_CANCELAR") ?? "",
    cce: Deno.env.get("DADOSJAH_PATH_CCE") ?? "",
    inutilizar: Deno.env.get("DADOSJAH_PATH_INUTILIZAR") ?? "",
    xml: Deno.env.get("DADOSJAH_PATH_XML") ?? "",
    pdf: Deno.env.get("DADOSJAH_PATH_PDF") ?? "",
    recebidas: Deno.env.get("DADOSJAH_PATH_RECEBIDAS") ?? "",
  },
};

function notConfigured(action: string): FiscalResult {
  return {
    ok: false,
    provider: "dadosjah",
    status: "erro",
    pendingDoc: true,
    friendlyMessage:
      `Operação "${action}" aguardando configuração do endpoint oficial da Dados Jah (collection Postman).`,
  };
}

export class DadosJahAdapter implements FiscalProvider {
  readonly name = "dadosjah" as const;

  private isReady(path: string): boolean {
    return Boolean(DADOSJAH_CONFIG.baseUrl && DADOSJAH_CONFIG.authHeader && DADOSJAH_CONFIG.token && path);
  }

  async emitir(_input: FiscalEmitInput): Promise<FiscalResult> {
    if (!this.isReady(DADOSJAH_CONFIG.paths.emitir)) return notConfigured("emitir");
    return notConfigured("emitir");
  }

  async consultar(_providerRef: string, _environment: FiscalEnv): Promise<FiscalResult> {
    if (!this.isReady(DADOSJAH_CONFIG.paths.consultar)) return notConfigured("consultar");
    return notConfigured("consultar");
  }

  async cancelar(_providerRef: string, _reason: string, _environment: FiscalEnv): Promise<FiscalResult> {
    if (!this.isReady(DADOSJAH_CONFIG.paths.cancelar)) return notConfigured("cancelar");
    return notConfigured("cancelar");
  }

  async cartaCorrecao(_providerRef: string, _text: string, _seq: number, _environment: FiscalEnv): Promise<FiscalResult> {
    if (!this.isReady(DADOSJAH_CONFIG.paths.cce)) return notConfigured("cartaCorrecao");
    return notConfigured("cartaCorrecao");
  }

  async inutilizar(_serie: number, _from: number, _to: number, _reason: string, _environment: FiscalEnv): Promise<FiscalResult> {
    if (!this.isReady(DADOSJAH_CONFIG.paths.inutilizar)) return notConfigured("inutilizar");
    return notConfigured("inutilizar");
  }

  async baixarXml(_providerRef: string, _environment: FiscalEnv) {
    if (!this.isReady(DADOSJAH_CONFIG.paths.xml)) {
      return { ok: false, error: "Endpoint de XML da Dados Jah pendente de confirmação no Postman." };
    }
    return { ok: false, error: "Endpoint de XML da Dados Jah pendente de confirmação no Postman." };
  }

  async baixarPdf(_providerRef: string, _environment: FiscalEnv) {
    if (!this.isReady(DADOSJAH_CONFIG.paths.pdf)) {
      return { ok: false, error: "Endpoint de PDF/DANFE da Dados Jah pendente de confirmação no Postman." };
    }
    return { ok: false, error: "Endpoint de PDF/DANFE da Dados Jah pendente de confirmação no Postman." };
  }

  async listarRecebidas(_cnpj: string, _environment: FiscalEnv) {
    if (!this.isReady(DADOSJAH_CONFIG.paths.recebidas)) {
      return { ok: false, pendingDoc: true, error: "Endpoint de manifestação/recebidas pendente de confirmação no Postman." };
    }
    return { ok: false, pendingDoc: true, error: "Endpoint de manifestação/recebidas pendente de confirmação no Postman." };
  }
}
