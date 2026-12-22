export type FiscalEnv = "homologacao" | "producao";

export interface FiscalEmitItem {
  sku?: string;
  description: string;
  ncm: string;
  cest?: string;
  cfop: string;
  qty: number;
  unitPrice: number;
  total: number;
  cstIbsCbs?: string;
  cClassTrib?: string;
}

export interface FiscalEmitInput {
  storeId: string;
  notaId: string;
  attemptKey: string;
  environment: FiscalEnv;
  cnpjEmitente: string;
  serie: number;
  number: number;
  recipientName: string;
  recipientDocument: string;
  recipientEmail?: string;
  items: FiscalEmitItem[];
  total: number;
}

export interface FiscalResult {
  ok: boolean;
  provider: "dadosjah" | "focusnfe";
  status: "autorizada" | "processando" | "rejeitada" | "cancelada" | "inutilizada" | "erro";
  providerRef?: string;
  accessKey?: string;
  protocol?: string;
  xmlUrl?: string;
  danfeUrl?: string;
  rawCode?: string;
  friendlyMessage?: string;
  pendingDoc?: boolean;
}

export interface FiscalProvider {
  readonly name: "dadosjah" | "focusnfe";
  emitir(input: FiscalEmitInput): Promise<FiscalResult>;
  consultar(providerRef: string, environment: FiscalEnv): Promise<FiscalResult>;
  cancelar(providerRef: string, reason: string, environment: FiscalEnv): Promise<FiscalResult>;
  cartaCorrecao(providerRef: string, text: string, seq: number, environment: FiscalEnv): Promise<FiscalResult>;
  inutilizar(serie: number, from: number, to: number, reason: string, environment: FiscalEnv): Promise<FiscalResult>;
  baixarXml(providerRef: string, environment: FiscalEnv): Promise<{ ok: boolean; content?: string; error?: string }>;
  baixarPdf(providerRef: string, environment: FiscalEnv): Promise<{ ok: boolean; bytes?: Uint8Array; error?: string }>;
  listarRecebidas(cnpj: string, environment: FiscalEnv): Promise<{ ok: boolean; items?: unknown[]; pendingDoc?: boolean; error?: string }>;
}

/** Tabela publica de referencia Dados Jah (22/12/2026) — em centavos */
export const DADOSJAH_REF_COST_CENTS = {
  emissao: 8,
  cancelamento: 4,
  inutilizacao: 4,
  evento_cce: 4,
  consulta: 3,
  danfe_pdf: 2,
  reenvio_email: 2,
  xml_para_json: 2,
} as const;

/** Traduz erros comuns para linguagem leiga com acao clara */
export function translateFiscalError(raw?: string): string {
  const m = (raw ?? "").toLowerCase();
  if (!m) return "Não foi possível concluir a comunicação com a SEFAZ. Tente novamente em instantes.";
  if (m.includes("ncm")) return "O código NCM de um ou mais produtos está inválido ou ausente. Abra o cadastro do produto e corrija o NCM (8 dígitos).";
  if (m.includes("cclasstrib") || m.includes("ibs") || m.includes("cbs")) {
    return "Os campos tributários IBS/CBS (CST / cClassTrib) precisam ser revisados no cadastro do produto antes de reenviar.";
  }
  if (m.includes("certificad") || m.includes("vencid")) {
    return "O Certificado Digital A1 está vencido ou inválido. Atualize o certificado em Configurações > Certificado Digital.";
  }
  if (m.includes("saldo") || m.includes("credit")) {
    return "Saldo de créditos fiscais insuficiente no momento. O pedido foi salvo na fila e será emitido automaticamente após a recarga.";
  }
  if (m.includes("cnpj") || m.includes("cpf")) {
    return "CPF ou CNPJ do cliente inválido. Confira os dados do destinatário no pedido antes de reenviar.";
  }
  return raw!;
}
