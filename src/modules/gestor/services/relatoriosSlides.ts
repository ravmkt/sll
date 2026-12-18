import PptxGenJS from 'pptxgenjs';
import type { Reports360Data } from './relatorios';
import type { NoahTip } from '../components/DicaDoNoahCard';

export type PresentationAudience = 'equipe' | 'socios' | 'banco';

export interface PresentationInput {
  data: Reports360Data;
  tips: NoahTip[];
  audience: PresentationAudience;
  periodLabel: string;
  includeLegacy: boolean;
  storeName?: string;
  fixedCostMonth?: number | null;
  taxRatePct?: number | null;
  budgetMonth?: number | null;
}

const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (v: number) => `${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

const AUDIENCE_LABEL: Record<PresentationAudience, string> = {
  equipe: 'Equipe (foco em operação e metas)',
  socios: 'Sócios (foco em margem e decisões)',
  banco: 'Banco / Investidor (foco em caixa e solvência)',
};

export async function generateRelatoriosPptx(inp: PresentationInput): Promise<void> {
  const { data, tips, audience, periodLabel, includeLegacy, storeName } = inp;
  const k = data.kpis;
  const baseFooter = `Base: ${periodLabel} · n=${k.orders_count} pedidos · ${includeLegacy ? 'COM migrado (Bling/Legado)' : 'SEM migrado'} · ${AUDIENCE_LABEL[audience]}`;

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.author = 'SLL Hub — Gestor';
  pptx.title = `Relatório ${storeName || 'Loja'} (${periodLabel})`;

  const addSlideShell = (title: string, notes: string) => {
    const s = pptx.addSlide();
    s.background = { color: 'FFFFFF' };
    s.addText(title, { x: 0.6, y: 0.35, w: 8.8, h: 0.55, fontSize: 22, bold: true, color: '0F172A' });
    s.addShape(pptx.ShapeType.line, { x: 0.6, y: 0.95, w: 8.8, h: 0, line: { color: 'E2E8F0', width: 1 } });
    s.addText(baseFooter, { x: 0.6, y: 5.15, w: 8.8, h: 0.3, fontSize: 8.5, color: '64748B' });
    s.addNotes(notes);
    return s;
  };

  // 1. Capa
  const s1 = pptx.addSlide();
  s1.background = { color: '0F172A' };
  s1.addText('APRESENTAÇÃO EXECUTIVA', { x: 0.7, y: 1.5, w: 8.6, h: 0.4, fontSize: 12, bold: true, color: '38BDF8' });
  s1.addText(storeName || 'Minha Loja — SLL Gestor', { x: 0.7, y: 2.0, w: 8.6, h: 0.9, fontSize: 34, bold: true, color: 'FFFFFF' });
  s1.addText(`Período: ${periodLabel} · Público: ${AUDIENCE_LABEL[audience]}`, { x: 0.7, y: 3.0, w: 8.6, h: 0.5, fontSize: 14, color: 'CBD5E1' });
  s1.addText(baseFooter, { x: 0.7, y: 5.05, w: 8.6, h: 0.35, fontSize: 9, color: '94A3B8' });
  s1.addNotes(`Abertura: apresentar o período ${periodLabel}, deixar claro que os números seguem o recorte ${includeLegacy ? 'com' : 'sem'} histórico migrado e o foco para ${audience}.`);

  // 2. Resumo com delta
  const revDelta = k.has_comparison && k.prev_revenue > 0 && k.orders_count >= 5 && k.prev_orders_count >= 5
    ? `${(((k.revenue - k.prev_revenue) / k.prev_revenue) * 100).toFixed(1)}% vs anterior`
    : 'base pequena p/ comparar';
  const s2 = addSlideShell(
    '1. Resumo do Período',
    `Fale sobre o faturamento de ${brl(k.revenue)} em ${k.orders_count} vendas, ticket médio de ${brl(k.avg_ticket)} e sobra líquida de ${brl(k.net_profit)}.`,
  );
  s2.addText([
    { text: `Quanto entrou (receita): ${brl(k.revenue)} (${revDelta})\n`, options: { fontSize: 16, bold: true } },
    { text: `Quantas vendas (pedidos): ${k.orders_count} · Cancelados: ${k.canceled_count} (${pct(k.cancel_rate)})\n`, options: { fontSize: 14 } },
    { text: `Média por venda (ticket médio): ${brl(k.avg_ticket)}\n`, options: { fontSize: 14 } },
    { text: `Quanto sobrou após frete e taxas (lucro líquido): ${brl(k.net_profit)}`, options: { fontSize: 15, bold: true, color: '059669' } },
  ], { x: 0.7, y: 1.35, w: 8.6, h: 3.1, lineSpacingMultiple: 1.4, color: '1E293B' });

  // 3. Canais
  const s3 = addSlideShell('2. Desempenho por Canal', 'Destaque qual canal trouxe maior volume e qual merece atenção no ticket médio ou cancelamento.');
  const chRows = [
    [{ text: 'Canal', options: { bold: true } }, { text: 'Pedidos', options: { bold: true } }, { text: 'Ticket', options: { bold: true } }, { text: 'Receita', options: { bold: true } }],
    ...data.channels.slice(0, 7).map((c) => [c.channel, String(c.orders), brl(c.avg_ticket), brl(c.total)]),
  ];
  s3.addTable(chRows as any, { x: 0.7, y: 1.3, w: 8.6, fontSize: 12, border: { pt: 0.5, color: 'CBD5E1' } });

  // 4. Frete
  const s4 = addSlideShell('3. Frete e Logística', 'Explique o peso do frete sobre a receita e reforce que subsídio sem etiqueta real não é exibido como zero.');
  const subTxt = data.shipping_subsidy.subsidy_total != null
    ? `${brl(data.shipping_subsidy.subsidy_total)} (${data.shipping_subsidy.labeled_orders} etiquetas)`
    : 'Sem custo real ainda (nenhuma etiqueta gerada no período)';
  s4.addText([
    { text: `Frete cobrado do cliente: ${brl(k.shipping_total)} (${pct(k.shipping_pct)} da receita)\n`, options: { fontSize: 14 } },
    { text: `Frete médio por envio: ${k.avg_shipping != null ? brl(k.avg_shipping) : '—'}\n`, options: { fontSize: 14 } },
    { text: `Subsídio real da loja: ${subTxt}\n`, options: { fontSize: 14 } },
    { text: `Cobertura de UF preenchida: ${pct(k.uf_coverage_pct)}`, options: { fontSize: 13, color: '64748B' } },
  ], { x: 0.7, y: 1.4, w: 8.6, h: 2.8, lineSpacingMultiple: 1.45, color: '1E293B' });

  // 5. Pagamentos
  const s5 = addSlideShell('4. Formas de Pagamento', 'Mostre o peso de cada meio de pagamento e quanto saiu em taxas.');
  const pmRows = [
    [{ text: 'Forma', options: { bold: true } }, { text: 'Pedidos', options: { bold: true } }, { text: 'Ticket', options: { bold: true } }, { text: 'Total', options: { bold: true } }],
    ...data.payment_methods.slice(0, 6).map((p) => [p.method, String(p.orders), brl(p.avg_ticket), brl(p.total)]),
  ];
  s5.addTable(pmRows as any, { x: 0.7, y: 1.3, w: 8.6, fontSize: 12, border: { pt: 0.5, color: 'CBD5E1' } });
  s5.addText(`Taxas totais no período: ${brl(k.fees_total)} · Boletos pagos/emitidos: ${data.boleto_funnel.paid}/${data.boleto_funnel.issued}`, { x: 0.7, y: 4.3, w: 8.6, h: 0.4, fontSize: 11, color: '475569' });

  // 6. Produtos e Estoque
  const s6 = addSlideShell('5. Produtos e Saúde do Estoque', 'Priorize itens com estoque negativo, sem custo cadastrado e risco de ruptura.');
  s6.addText([
    { text: `SKUs na Curva ABC do período: ${data.abc_curve.length}\n`, options: { fontSize: 14 } },
    { text: `Valor em estoque (cadastro): ${brl(data.stock_summary.total_stock_value)}\n`, options: { fontSize: 14 } },
    { text: `Produtos com estoque negativo: ${data.stock_summary.negative_skus}\n`, options: { fontSize: 14, color: data.stock_summary.negative_skus > 0 ? 'DC2626' : '059669' } },
    { text: `Itens vendidos sem custo cadastrado: ${k.no_cost_lines}\n`, options: { fontSize: 14 } },
    { text: `Encalhados (60+ dias sem venda): ${data.dead_stock.length}`, options: { fontSize: 14 } },
  ], { x: 0.7, y: 1.4, w: 8.6, h: 3.0, lineSpacingMultiple: 1.4, color: '1E293B' });

  // 7. Clientes e RFV
  const s7 = addSlideShell('6. Clientes e Retenção (RFV)', 'Comente o LTV médio e a taxa de segunda compra em 30/60/90 dias.');
  const cm = data.customers_metrics;
  s7.addText([
    { text: `Clientes na base RFV (histórico 12m): ${data.rfv.length}\n`, options: { fontSize: 14 } },
    { text: `LTV médio: ${brl(cm.ltv_avg)}\n`, options: { fontSize: 14 } },
    { text: `Intervalo médio entre compras: ${cm.avg_days_between != null ? `${cm.avg_days_between} dias` : '—'}\n`, options: { fontSize: 14 } },
    { text: `Recompra 30d: ${pct(cm.repurchase_30_pct)} (${cm.repurchase_30_count}/${cm.repurchase_base}) · 60d: ${pct(cm.repurchase_60_pct)} · 90d: ${pct(cm.repurchase_90_pct)}`, options: { fontSize: 13, color: '334155' } },
  ], { x: 0.7, y: 1.4, w: 8.6, h: 2.8, lineSpacingMultiple: 1.45, color: '1E293B' });

  // 8. DRE / Caixa (guardrail: premissa não preenchida não vira número inventado)
  const hasFixed = typeof inp.fixedCostMonth === 'number' && inp.fixedCostMonth > 0;
  const hasTax = typeof inp.taxRatePct === 'number' && inp.taxRatePct >= 0;
  const s8 = addSlideShell('7. Resultado (DRE) e Caixa', 'Deixe explícito quais linhas dependem de premissas manuais (custo fixo / imposto).');
  s8.addText([
    { text: `Receita líquida: ${brl(k.revenue)}\n`, options: { fontSize: 14, bold: true } },
    { text: `(−) CMV: ${brl(k.cost_total)}${k.no_cost_lines > 0 ? ' (parcial — há itens sem custo)' : ''}\n`, options: { fontSize: 13 } },
    { text: `(−) Fretes: ${brl(k.shipping_total)} · (−) Taxas: ${brl(k.fees_total)}\n`, options: { fontSize: 13 } },
    { text: `(=) Lucro operacional parcial: ${brl(k.net_profit)}\n`, options: { fontSize: 14, bold: true } },
    { text: `Impostos: ${hasTax ? pct(inp.taxRatePct!) : 'Premissa não informada'} · Custo fixo mensal: ${hasFixed ? brl(inp.fixedCostMonth!) : 'Premissa não informada'}\n`, options: { fontSize: 12, color: '64748B' } },
    { text: `Inadimplência a receber: ${brl(data.finance.summary.overdue_receivable)} (${data.finance.summary.overdue_receivable_count} títulos)`, options: { fontSize: 13, color: 'DC2626' } },
  ], { x: 0.7, y: 1.35, w: 8.6, h: 3.1, lineSpacingMultiple: 1.4, color: '1E293B' });

  // 9. Top 5 Decisões sugeridas pelo Noah
  const top5 = tips.slice(0, 5);
  const s9 = addSlideShell('8. Cinco Decisões Sugeridas pelo Noah', 'Leia cada decisão com seu impacto estimado e defina responsável na reunião.');
  const decText = top5.length > 0
    ? top5.map((t, i) => ({
        text: `${i + 1}. ${t.title}${t.impactMonthly > 0 ? ` (~${brl(t.impactMonthly)}/mês)` : ''}\n`,
        options: { fontSize: 13, breakLine: false },
      }))
    : [{ text: 'Nenhuma recomendação atingiu amostra mínima no período selecionado.', options: { fontSize: 13 } }];
  s9.addText(decText as any, { x: 0.7, y: 1.4, w: 8.6, h: 3.0, lineSpacingMultiple: 1.45, color: '1E293B' });

  // 10. Próximos passos
  const s10 = addSlideShell('9. Próximos Passos', 'Feche a reunião com dono, prazo e meta para cada item.');
  s10.addText([
    { text: '• Corrigir pendências de qualidade de dado (estoque negativo, itens sem custo e UF vazia).\n', options: { fontSize: 14 } },
    { text: '• Definir responsável para as 3 principais dicas do Noah desta apresentação.\n', options: { fontSize: 14 } },
    { text: '• Revisar meta mensal e premissas de custo fixo/imposto na aba Decisão.\n', options: { fontSize: 14 } },
    { text: '• Reabrir este relatório em 15 dias para comparar evolução.', options: { fontSize: 14 } },
  ], { x: 0.7, y: 1.5, w: 8.6, h: 2.8, lineSpacingMultiple: 1.5, color: '1E293B' });

  await pptx.writeFile({ fileName: `apresentacao-gestor-${audience}.pptx` });
}
