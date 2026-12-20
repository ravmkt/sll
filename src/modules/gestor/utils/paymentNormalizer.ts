export type NormalizedPaymentMethod =
  | 'credit'
  | 'debit'
  | 'pix'
  | 'boleto'
  | 'cash'
  | 'transfer'
  | 'other';

export type NormalizationSource =
  | 'structured'
  | 'store_rule'
  | 'dictionary'
  | 'unknown_structured_method'
  | 'legacy_missing_details'
  | 'fallback_other';

export const NORMALIZED_METHOD_LABEL: Record<NormalizedPaymentMethod, string> = {
  credit: 'Cartão de crédito',
  debit: 'Cartão de débito',
  pix: 'Pix',
  boleto: 'Boleto',
  cash: 'Dinheiro',
  transfer: 'Transferência',
  other: 'Outro',
};

export interface NuvemshopOrderPaymentInput {
  payment_details?: {
    method?: string | null;
    credit_card_company?: string | null;
    installments?: string | number | null;
  } | null;
  gateway_name?: string | null;
  gateway?: string | null;
  payment_name?: string | null;
}

export interface NormalizedPaymentResult {
  method: NormalizedPaymentMethod;
  method_label: string;
  structured_method: string | null;
  raw_payment_name: string;
  raw_pattern: string;
  gateway_name: string | null;
  card_brand: string | null;
  /** null = "parcela não informada" (nunca inferida do texto) */
  installments: number | null;
  installments_label: string;
  source: NormalizationSource;
  needs_review: boolean;
}

export function cleanPattern(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const STRUCTURED_MAP: Record<string, NormalizedPaymentMethod> = {
  credit_card: 'credit',
  credit: 'credit',
  debit_card: 'debit',
  debit: 'debit',
  pix: 'pix',
  boleto: 'boleto',
  ticket: 'boleto',
  bank_slip: 'boleto',
  bank_transfer: 'transfer',
  wire_transfer: 'transfer',
  cash: 'cash',
};

const DICTIONARY_RULES: Array<{ test: RegExp; method: NormalizedPaymentMethod }> = [
  { test: /\bpix\b/, method: 'pix' },
  { test: /\b(boleto|ticket|bank.?slip)\b/, method: 'boleto' },
  { test: /\b(debito|debit)\b/, method: 'debit' },
  { test: /\b(credito|credit|visa|mastercard|master|elo|hipercard|amex|american express|diners|cabal)\b/, method: 'credit' },
  { test: /\b(transferencia|deposito bancario|ted|doc)\b/, method: 'transfer' },
  { test: /\b(dinheiro|cash|especie)\b/, method: 'cash' },
];

function parseStructuredInstallments(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1 || !Number.isInteger(n)) return null;
  return n;
}

export function normalizeNuvemshopPayment(
  input: NuvemshopOrderPaymentInput,
  storeRules: Record<string, NormalizedPaymentMethod> = {},
): NormalizedPaymentResult {
  const details = input.payment_details ?? null;
  const hasDetailsObj = details !== null && typeof details === 'object';
  const structuredMethod = cleanPattern(details?.method ?? '') || null;
  const cardBrand = details?.credit_card_company ? String(details.credit_card_company).trim() : null;
  const gatewayName = (input.gateway_name ?? input.gateway ?? null)
    ? String(input.gateway_name ?? input.gateway).trim()
    : null;

  const rawPaymentName =
    String(input.payment_name ?? '').trim() ||
    [gatewayName, details?.method, cardBrand].filter(Boolean).join(' - ') ||
    'não informado';
  const rawPattern = cleanPattern(rawPaymentName);

  // Parcelas vêm SOMENTE do campo estruturado; sem campo = null ("parcela não informada")
  const installments = parseStructuredInstallments(details?.installments);
  const installments_label = installments === null ? 'parcela não informada' : `${installments}x`;

  // 1) Se existe payment_details.method:
  if (structuredMethod) {
    if (STRUCTURED_MAP[structuredMethod]) {
      const method = STRUCTURED_MAP[structuredMethod];
      return {
        method,
        method_label: NORMALIZED_METHOD_LABEL[method],
        structured_method: structuredMethod,
        raw_payment_name: rawPaymentName,
        raw_pattern: rawPattern,
        gateway_name: gatewayName,
        card_brand: cardBrand,
        installments,
        installments_label,
        source: 'structured',
        needs_review: false,
      };
    }

    // Regra de loja mapeada manualmente para esse valor novo
    if (storeRules[structuredMethod]) {
      const method = storeRules[structuredMethod];
      return {
        method,
        method_label: NORMALIZED_METHOD_LABEL[method],
        structured_method: structuredMethod,
        raw_payment_name: rawPaymentName,
        raw_pattern: structuredMethod,
        gateway_name: gatewayName,
        card_brand: cardBrand,
        installments,
        installments_label,
        source: 'store_rule',
        needs_review: false,
      };
    }

    // Valor estruturado desconhecido -> NUNCA chuta pelo texto; vai direto para revisão
    return {
      method: 'other',
      method_label: NORMALIZED_METHOD_LABEL.other,
      structured_method: structuredMethod,
      raw_payment_name: rawPaymentName,
      raw_pattern: structuredMethod,
      gateway_name: gatewayName,
      card_brand: cardBrand,
      installments,
      installments_label,
      source: 'unknown_structured_method',
      needs_review: true,
    };
  }

  // 2) Pedido legado sem payment_details e sem payment_name -> marcado explicitamente "não informado"
  if (!hasDetailsObj && !String(input.payment_name ?? '').trim()) {
    return {
      method: 'other',
      method_label: 'não informado',
      structured_method: null,
      raw_payment_name: 'não informado',
      raw_pattern: 'nao informado',
      gateway_name: gatewayName,
      card_brand: null,
      installments: null,
      installments_label: 'parcela não informada',
      source: 'legacy_missing_details',
      needs_review: false,
    };
  }

  // 3) Fallback quando payment_details vier vazio: regra da loja
  if (rawPattern && storeRules[rawPattern]) {
    const method = storeRules[rawPattern];
    return {
      method,
      method_label: NORMALIZED_METHOD_LABEL[method],
      structured_method: null,
      raw_payment_name: rawPaymentName,
      raw_pattern: rawPattern,
      gateway_name: gatewayName,
      card_brand: cardBrand,
      installments,
      installments_label,
      source: 'store_rule',
      needs_review: false,
    };
  }

  // 4) Fallback quando payment_details vier vazio: dicionário global
  for (const rule of DICTIONARY_RULES) {
    if (rule.test.test(rawPattern)) {
      return {
        method: rule.method,
        method_label: NORMALIZED_METHOD_LABEL[rule.method],
        structured_method: null,
        raw_payment_name: rawPaymentName,
        raw_pattern: rawPattern,
        gateway_name: gatewayName,
        card_brand: cardBrand,
        installments,
        installments_label,
        source: 'dictionary',
        needs_review: false,
      };
    }
  }

  // 5) Texto desconhecido -> "other" + fila de revisão
  return {
    method: 'other',
    method_label: NORMALIZED_METHOD_LABEL.other,
    structured_method: null,
    raw_payment_name: rawPaymentName,
    raw_pattern: rawPattern,
    gateway_name: gatewayName,
    card_brand: cardBrand,
    installments,
    installments_label,
    source: 'fallback_other',
    needs_review: true,
  };
}