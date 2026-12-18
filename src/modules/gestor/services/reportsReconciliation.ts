import type { Reports360Data } from './relatorios';

export interface ReconciliationCheck {
  key: string;
  label: string;
  ok: boolean;
  level: 'ok' | 'warn' | 'error';
  expected: number;
  actual: number;
  diff: number;
  detail: string;
}

export interface ReconciliationReport {
  allOk: boolean;
  hasLegacyOrPlaceholder: boolean;
  placeholderReasons: string[];
  checks: ReconciliationCheck[];
}

const brl = (v: number) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function runReportsReconciliation(params: {
  data: Reports360Data;
  paymentPieData: { method: string; orders: number; total: number }[];
  installmentsGrandTotal: number;
  installmentsCardTotal: number;
  includeLegacy: boolean;
  hasPlaceholderStock: boolean;
}): ReconciliationReport {
  const {
    data,
    paymentPieData,
    installmentsGrandTotal,
    installmentsCardTotal,
    includeLegacy,
    hasPlaceholderStock,
  } = params;

  const k = data.kpis;
  const paySum = paymentPieData.reduce((acc, p) => acc + Number(p.total || 0), 0);
  const payDiff = Number((paySum - Number(k.revenue || 0)).toFixed(2));
  const payTol = Math.max(1, Number(k.revenue || 0) * 0.01);
  const payOk = Math.abs(payDiff) <= payTol || (k.revenue === 0 && paySum === 0);

  const cardDiff = Number((installmentsGrandTotal - installmentsCardTotal).toFixed(2));
  const cardOk = Math.abs(cardDiff) <= 0.5 || (installmentsCardTotal === 0 && installmentsGrandTotal === 0);

  const placeholderReasons: string[] = [];
  if (hasPlaceholderStock) {
    placeholderReasons.push('Valor em estoque desproporcional ao faturamento (possível saldo-placeholder).');
  }
  if (includeLegacy && k.legacy_in_range > 0) {
    placeholderReasons.push(`${k.legacy_in_range.toLocaleString('pt-BR')} pedido(s) do histórico migrado (Bling/Legado) incluídos no recorte.`);
  }
  if (k.no_cost_lines > 0) {
    placeholderReasons.push(`${k.no_cost_lines} item(ns) vendido(s) sem custo cadastrado (lucro bruto parcial).`);
  }
  if (data.stock_summary.negative_skus > 0) {
    placeholderReasons.push(`${data.stock_summary.negative_skus} SKU(s) com saldo de estoque negativo.`);
  }

  const checks: ReconciliationCheck[] = [
    {
      key: 'payments_vs_revenue',
      label: 'Formas de pagamento fecham com a receita',
      ok: payOk,
      level: payOk ? 'ok' : 'warn',
      expected: Number(k.revenue || 0),
      actual: paySum,
      diff: payDiff,
      detail: payOk
        ? `Fechado (${brl(paySum)} vs receita ${brl(k.revenue)}).`
        : `Diferença de ${brl(payDiff)} entre soma das formas (${brl(paySum)}) e receita (${brl(k.revenue)}). Pode haver pedidos sem pagamento vinculado ou juros.`,
    },
    {
      key: 'installments_vs_card',
      label: 'Parcelas 1×–12× (+ sem parcela) fecham com o cartão',
      ok: cardOk,
      level: cardOk ? 'ok' : 'warn',
      expected: installmentsCardTotal,
      actual: installmentsGrandTotal,
      diff: cardDiff,
      detail: cardOk
        ? `Fechado (${brl(installmentsGrandTotal)}).`
        : `Diferença de ${brl(cardDiff)} entre parcelas (${brl(installmentsGrandTotal)}) e total em cartão (${brl(installmentsCardTotal)}).`,
    },
    {
      key: 'data_quality',
      label: 'Qualidade da base (placeholder / legado / custos)',
      ok: placeholderReasons.length === 0,
      level: hasPlaceholderStock || (includeLegacy && k.legacy_in_range > 0) ? 'warn' : placeholderReasons.length > 0 ? 'warn' : 'ok',
      expected: 0,
      actual: placeholderReasons.length,
      diff: placeholderReasons.length,
      detail:
        placeholderReasons.length === 0
          ? 'Nenhum sinal de dado placeholder ou legado não conferido.'
          : placeholderReasons.join(' '),
    },
  ];

  return {
    allOk: checks.every((c) => c.ok),
    hasLegacyOrPlaceholder: hasPlaceholderStock || (includeLegacy && k.legacy_in_range > 0),
    placeholderReasons,
    checks,
  };
}
