import type { Reports360Data } from './relatorios';
import type { NoahTip } from '../components/DicaDoNoahCard';

export interface DismissEntry {
  reason: 'done' | 'later';
  dismissedAt: number;
  valueSnapshot?: number;
}

const DISMISS_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function isTipDismissed(tip: NoahTip, map: Record<string, DismissEntry>): boolean {
  const entry = map[tip.id];
  if (!entry) return false;
  if (Date.now() - entry.dismissedAt > DISMISS_TTL_MS) return false;
  if (
    typeof entry.valueSnapshot === 'number' &&
    typeof tip.valueSnapshot === 'number' &&
    entry.valueSnapshot > 0
  ) {
    const change = Math.abs(tip.valueSnapshot - entry.valueSnapshot) / entry.valueSnapshot;
    if (change > 0.2) return false; // reaparece se o número mudar > 20%
  }
  return true;
}

export interface BuildNoahInput {
  data: Reports360Data;
  includeLegacy: boolean;
  periodDays: number;
  taxRatePct: number;
  fixedCostMonth: number;
  leadTimeDays: number;
  paymentPieData: { method: string; orders: number; total: number; avg_ticket: number; pct: number }[];
  sellerSummary: { name: string; orders: number; revenue: number }[];
  rfvSummary: { segment: string; count: number; monetary: number; pctCli: number; pctRev: number; ltv: number }[];
  hasPlaceholderStock: boolean;
  goTab: (tab: NoahTip['tab']) => void;
  goProdSub: (sub: 'abc' | 'encalhados' | 'ruptura' | 'negativos' | 'estoque_neg') => void;
  goCompras: () => void;
}

const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (v: number) => `${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

const MIN_ORDERS = 20;
const MIN_ENTITIES = 10;

export function buildNoahInsights(inp: BuildNoahInput): Record<NoahTip['tab'], NoahTip[]> {
  const {
    data, includeLegacy, periodDays, taxRatePct, fixedCostMonth, leadTimeDays,
    paymentPieData, sellerSummary, rfvSummary, hasPlaceholderStock,
    goTab, goProdSub, goCompras,
  } = inp;

  const k = data.kpis;
  const sub = data.shipping_subsidy;
  const bf = data.boleto_funnel;
  const disc = data.discounts_summary;
  const fin = data.finance.summary;
  const cm = data.customers_metrics;
  const ss = data.stock_summary;

  const days = Math.max(1, periodDays || k.period_days || 30);
  const periodLabel = `Período ${days}d`;
  const monthFactor = 30 / days;
  const netMarginPct = k.revenue > 0 ? Math.max(0.05, k.net_profit / k.revenue) : 0.2;
  const hasRealOrders = k.orders_count >= MIN_ORDERS;

  const all: NoahTip[] = [];
  const push = (t: NoahTip) => all.push(t);

  // =========================================================================
  // FRETE (1 a 5)
  // =========================================================================
  // 1. Frete grátis por região
  const freeShipRegion = data.by_region
    .filter((r) => r.label !== 'Não informado' && r.orders >= MIN_ENTITIES && r.avg_shipping != null && r.avg_shipping > 0)
    .find((r) => r.avg_ticket * netMarginPct >= Number(r.avg_shipping));
  if (freeShipRegion && freeShipRegion.avg_shipping != null) {
    const piso = Math.ceil((freeShipRegion.avg_ticket * 1.1) / 10) * 10;
    push({
      id: `r1-frete-gratis-${freeShipRegion.label}`,
      ruleNumber: 1,
      tab: 'fretes',
      kind: 'oportunidade',
      title: `Frete grátis acima de ${brl(piso)} em ${freeShipRegion.label} se paga`,
      summary: `Ticket médio ${brl(freeShipRegion.avg_ticket)} e frete médio ${brl(freeShipRegion.avg_shipping)} (${freeShipRegion.orders} envios).`,
      metrics: [`Piso ${brl(piso)}`, `Frete ${brl(freeShipRegion.avg_shipping)}`],
      formula: 'ticket_médio_região × margem_líquida ≥ frete_médio_região',
      baseLabel: periodLabel,
      n: freeShipRegion.orders,
      coveragePct: k.uf_coverage_pct,
      includeLegacy,
      impactMonthly: freeShipRegion.revenue * 0.08 * monthFactor,
      confidence: Math.min(0.95, freeShipRegion.orders / 40),
      valueSnapshot: piso,
      ctaLabel: 'Ver Fretes',
      onAction: () => goTab('fretes'),
    });
  } else if (!hasRealOrders) {
    push({
      id: 'r1-coletando',
      ruleNumber: 1,
      tab: 'fretes',
      kind: 'oportunidade',
      title: `Frete grátis por região: faltam ${Math.max(0, MIN_ORDERS - k.orders_count)} pedidos`,
      summary: 'Amostra mínima de 20 pedidos ainda não atingida para recomendar piso regional.',
      formula: 'n ≥ 20 pedidos e ≥ 10 envios por região',
      baseLabel: periodLabel,
      n: k.orders_count,
      coveragePct: k.shipping_coverage_pct,
      includeLegacy,
      impactMonthly: 0,
      confidence: 0,
      collecting: true,
    });
  }

  // 2. Região/UF cara
  if (k.avg_shipping != null && k.avg_shipping > 0) {
    const expensiveUf = data.by_state
      .filter((s) => s.label !== 'NI' && s.orders >= MIN_ENTITIES && s.avg_shipping != null && s.avg_shipping > k.avg_shipping! * 2)
      .sort((a, b) => Number(b.avg_shipping) - Number(a.avg_shipping))[0];
    if (expensiveUf && expensiveUf.avg_shipping != null) {
      push({
        id: `r2-uf-cara-${expensiveUf.label}`,
        ruleNumber: 2,
        tab: 'fretes',
        kind: 'atencao',
        title: `Frete para ${expensiveUf.label} custa mais de 2× a média`,
        summary: `Frete médio ${brl(expensiveUf.avg_shipping)} vs média geral ${brl(k.avg_shipping)} em ${expensiveUf.orders} envios.`,
        metrics: [`UF ${expensiveUf.label}`, `${expensiveUf.orders} envios`],
        formula: 'frete_médio_UF > 2 × frete_médio_geral (n ≥ 10)',
        baseLabel: periodLabel,
        n: expensiveUf.orders,
        coveragePct: k.uf_coverage_pct,
        includeLegacy,
        impactMonthly: (expensiveUf.avg_shipping - k.avg_shipping) * expensiveUf.orders * monthFactor,
        confidence: 0.85,
        valueSnapshot: expensiveUf.avg_shipping,
      });
    }
  }

  // 3. Subsídio de frete (sem etiqueta = desconhecido, nunca zero)
  if (sub.labeled_orders === 0) {
    push({
      id: 'r3-sem-etiqueta',
      ruleNumber: 3,
      tab: 'fretes',
      kind: 'atencao',
      title: 'Subsídio de frete sem custo real ainda',
      summary: 'Nenhuma etiqueta de envio gerada no período. O subsídio só é calculado com etiqueta real.',
      formula: 'subsídio = soma(custo_etiqueta − frete_cobrado)',
      baseLabel: 'Etiquetas geradas',
      n: 0,
      coveragePct: 0,
      includeLegacy,
      impactMonthly: 0,
      confidence: 0.2,
      collecting: true,
    });
  } else if (sub.subsidy_total != null && sub.subsidy_total > 0) {
    push({
      id: 'r3-subsidio-ativo',
      ruleNumber: 3,
      tab: 'fretes',
      kind: 'problema',
      title: `Subsídio real de frete: ${brl(sub.subsidy_total)}`,
      summary: `Nas ${sub.labeled_orders} etiqueta(s), o custo real (${brl(sub.real_label_cost ?? 0)}) superou o cobrado (${brl(sub.charged_on_labeled ?? 0)}).`,
      metrics: [`${sub.labeled_orders} etiq.`, `${k.revenue > 0 ? pct((sub.subsidy_total / k.revenue) * 100) : '—'} da rec.`],
      formula: 'subsídio = custo_real_etiqueta − frete_cobrado',
      baseLabel: 'Etiquetas geradas',
      n: sub.labeled_orders,
      coveragePct: k.orders_count > 0 ? (sub.labeled_orders / k.orders_count) * 100 : 0,
      includeLegacy,
      impactMonthly: sub.subsidy_total * monthFactor,
      confidence: 0.9,
      valueSnapshot: sub.subsidy_total,
    });
  }

  // 4. Frete promocional que vende
  if (k.promo_shipping_count > 0 && k.promo_shipping_cost > 0) {
    const mult = k.promo_shipping_revenue / k.promo_shipping_cost;
    push({
      id: 'r4-frete-promo',
      ruleNumber: 4,
      tab: 'fretes',
      kind: mult >= 5 ? 'conquista' : 'oportunidade',
      title: `Frete promo gerou ${brl(mult)} por R$ 1 investido`,
      summary: `${k.promo_shipping_count} pedido(s): ${brl(k.promo_shipping_revenue)} em receita vs ${brl(k.promo_shipping_cost)} de custo promocional.`,
      formula: 'retorno_frete_promo = receita_promo / custo_frete_promo',
      baseLabel: periodLabel,
      n: k.promo_shipping_count,
      includeLegacy,
      impactMonthly: k.promo_shipping_revenue * 0.1 * monthFactor,
      confidence: Math.min(0.9, k.promo_shipping_count / 20),
      valueSnapshot: k.promo_shipping_revenue,
    });
  }

  // 5. Retirada subusada
  const pickupRow = data.shipping_by_provider.find((p) => p.provider === 'Retirada na loja');
  if (hasRealOrders) {
    const pickupShare = pickupRow ? (pickupRow.orders / k.orders_count) * 100 : 0;
    if (pickupShare < 5) {
      push({
        id: 'r5-retirada-subusada',
        ruleNumber: 5,
        tab: 'fretes',
        kind: 'oportunidade',
        title: `Retirada na loja em apenas ${pct(pickupShare)} dos pedidos`,
        summary: 'Destacar retirada gratuita no checkout reduz custo de frete nos pedidos locais.',
        metrics: [`${pickupRow?.orders ?? 0} de ${k.orders_count} ped.`],
        formula: 'pedidos_retirada / total_pedidos < 5%',
        baseLabel: periodLabel,
        n: k.orders_count,
        includeLegacy,
        impactMonthly: k.shipping_total * 0.05 * monthFactor,
        confidence: 0.55,
        valueSnapshot: pickupShare,
      });
    }
  }

  // =========================================================================
  // PAGAMENTO (6 a 10)
  // =========================================================================
  const pixRow = paymentPieData.find((p) => p.method === 'PIX');
  const cardRow = paymentPieData.find((p) => p.method === 'Cartão de Crédito');
  const feePct = k.revenue > 0 ? (k.fees_total / k.revenue) * 100 : 0;

  // 6. Desconto Pix que se paga
  if (cardRow && cardRow.total > 0 && k.fees_total > 0 && feePct > 2) {
    const suggestedPixDisc = Math.max(1, Math.min(5, Math.floor(feePct - 0.5)));
    const savingsMonth = (cardRow.total * 0.25 * Math.max(0, feePct - suggestedPixDisc) / 100) * monthFactor;
    if (savingsMonth > 50) {
      push({
        id: 'r6-desconto-pix',
        ruleNumber: 6,
        tab: 'pagamentos',
        kind: 'oportunidade',
        title: `Desconto de ${suggestedPixDisc}% no Pix economiza ${brl(savingsMonth)}/mês`,
        summary: `Taxa média atual de ${pct(feePct)} sobre a receita. Migrar 25% do cartão para Pix preserva margem.`,
        formula: 'taxa_média_cartão > desconto_pix_proposto',
        baseLabel: periodLabel,
        n: cardRow.orders,
        includeLegacy,
        impactMonthly: savingsMonth,
        confidence: 0.72,
        valueSnapshot: savingsMonth,
      });
    }
  }

  // 7. Parcelas sem juros
  const cardInst = data.installments_dist.filter((i) => i.orders > 0);
  if (cardInst.length >= 2) {
    const bestInst = [...cardInst].sort((a, b) => (b.total / b.orders) - (a.total / a.orders))[0];
    const bestTicket = bestInst.orders > 0 ? bestInst.total / bestInst.orders : 0;
    push({
      id: 'r7-parcelas-ticket',
      ruleNumber: 7,
      tab: 'pagamentos',
      kind: 'oportunidade',
      title: `Maior ticket no cartão está em ${bestInst.installments}× (${brl(bestTicket)})`,
      summary: `${bestInst.orders} pedido(s) em ${bestInst.installments}× com ${brl(bestInst.fees)} de taxas.`,
      metrics: [`${bestInst.orders} ped.`, `Taxas ${brl(bestInst.fees)}`],
      formula: 'ticket_por_parcela = valor_total / pedidos_distintos (somente cartão)',
      baseLabel: 'Cartão de Crédito',
      n: bestInst.orders,
      includeLegacy,
      impactMonthly: bestInst.fees * 0.15 * monthFactor,
      confidence: Math.min(0.85, bestInst.orders / 15),
      valueSnapshot: bestTicket,
    });
  }

  // 8. Boleto vazando
  if (bf.issued >= MIN_ENTITIES) {
    const conv = (bf.paid / bf.issued) * 100;
    if (conv < 50) {
      push({
        id: 'r8-boleto-vazando',
        ruleNumber: 8,
        tab: 'pagamentos',
        kind: 'problema',
        title: `Conversão de boleto baixa: ${pct(conv)}`,
        summary: `Apenas ${bf.paid} pago(s) de ${bf.issued} emitido(s). ${bf.pending} ainda em aberto (${brl(bf.pending_amount)}).`,
        formula: 'boletos_pagos / boletos_emitidos < 50% (n ≥ 10)',
        baseLabel: periodLabel,
        n: bf.issued,
        includeLegacy,
        impactMonthly: bf.pending_amount * 0.3 * monthFactor,
        confidence: 0.9,
        valueSnapshot: conv,
      });
    }
  }

  // 9. Taxa fora da curva
  if (hasRealOrders && feePct > 3) {
    push({
      id: 'r9-taxa-alta',
      ruleNumber: 9,
      tab: 'pagamentos',
      kind: 'problema',
      title: `Taxas de pagamento em ${pct(feePct)} da receita`,
      summary: `${brl(k.fees_total)} em taxas acima do limite saudável de 3%. Compare adquirentes/antecipação.`,
      formula: 'taxas_totais / receita_líquida > 3%',
      baseLabel: periodLabel,
      n: k.orders_count,
      includeLegacy,
      impactMonthly: (k.fees_total - k.revenue * 0.03) * monthFactor,
      confidence: 0.92,
      valueSnapshot: k.fees_total,
    });
  }

  // 10. Mix mudando (Pix)
  if (pixRow && hasRealOrders) {
    push({
      id: 'r10-mix-pix',
      ruleNumber: 10,
      tab: 'pagamentos',
      kind: pixRow.pct >= 40 ? 'conquista' : 'oportunidade',
      title: `PIX representa ${pct(pixRow.pct)} da receita`,
      summary: `${pixRow.orders} pedido(s) com ticket médio de ${brl(pixRow.avg_ticket)}. (Comparativo p.p. vs anterior em coleta.)`,
      formula: 'receita_PIX / soma_formas_pagamento',
      baseLabel: periodLabel,
      n: pixRow.orders,
      coveragePct: 100,
      includeLegacy,
      impactMonthly: pixRow.total * 0.03 * monthFactor,
      confidence: 0.78,
      valueSnapshot: pixRow.pct,
    });
  }

  // =========================================================================
  // DESCONTOS (11 a 13)
  // =========================================================================
  if (disc.with_discount_orders >= MIN_ENTITIES && disc.without_discount_orders >= MIN_ENTITIES) {
    const diffPct = disc.without_discount_ticket > 0
      ? ((disc.with_discount_ticket - disc.without_discount_ticket) / disc.without_discount_ticket) * 100
      : 0;
    if (diffPct <= 5) {
      push({
        id: 'r11-cupom-sem-lift',
        ruleNumber: 11,
        tab: 'descontos',
        kind: 'atencao',
        title: `Desconto sem aumento de ticket (${brl(disc.total_discount)})`,
        summary: `Ticket c/ desconto (${brl(disc.with_discount_ticket)}) ficou próximo ao s/ desconto (${brl(disc.without_discount_ticket)}).`,
        formula: 'ticket_com_desconto ≤ ticket_sem_desconto × 1,05',
        baseLabel: periodLabel,
        n: disc.with_discount_orders + disc.without_discount_orders,
        includeLegacy,
        impactMonthly: disc.total_discount * 0.5 * monthFactor,
        confidence: 0.85,
        valueSnapshot: disc.total_discount,
      });
    } else if (diffPct >= 15) {
      push({
        id: 'r13-desconto-funciona',
        ruleNumber: 13,
        tab: 'descontos',
        kind: 'conquista',
        title: `Descontos elevaram o ticket em +${pct(diffPct)}`,
        summary: `Ticket c/ desconto: ${brl(disc.with_discount_ticket)} vs ${brl(disc.without_discount_ticket)} sem desconto.`,
        formula: '(ticket_c_desc − ticket_s_desc) / ticket_s_desc ≥ 15%',
        baseLabel: periodLabel,
        n: disc.with_discount_orders,
        includeLegacy,
        impactMonthly: (disc.with_discount_ticket - disc.without_discount_ticket) * disc.with_discount_orders * monthFactor,
        confidence: 0.82,
        valueSnapshot: diffPct,
      });
    }
  } else if (disc.with_discount_orders > 0) {
    push({
      id: 'r11-coletando',
      ruleNumber: 11,
      tab: 'descontos',
      kind: 'atencao',
      title: `Desconto médio de ${pct(disc.avg_discount_pct)} (${disc.with_discount_orders} ped.)`,
      summary: 'Amostra abaixo de 10 pedidos c/ e s/ desconto para concluir se há ganho real de ticket.',
      formula: 'n ≥ 10 com desconto e ≥ 10 sem desconto',
      baseLabel: periodLabel,
      n: disc.with_discount_orders,
      includeLegacy,
      impactMonthly: 0,
      confidence: 0.3,
      collecting: true,
    });
  }

  // 12. Desconto profundo + margem negativa
  if (disc.avg_discount_pct > 20 && data.negative_margin.length > 0) {
    push({
      id: 'r12-desconto-profundo',
      ruleNumber: 12,
      tab: 'descontos',
      kind: 'problema',
      title: `Descontos > 20% com ${data.negative_margin.length} SKU(s) no prejuízo`,
      summary: `Desconto médio de ${pct(disc.avg_discount_pct)} está corroendo a margem de itens cadastrados.`,
      formula: 'avg_discount_pct > 20% e negative_margin > 0',
      baseLabel: periodLabel,
      n: data.negative_margin.length,
      includeLegacy,
      impactMonthly: Math.abs(data.negative_margin.reduce((a, b) => a + b.profit, 0)) * monthFactor,
      confidence: 0.88,
      valueSnapshot: disc.avg_discount_pct,
      ctaLabel: 'Ver SKUs',
      onAction: () => { goTab('produtos'); goProdSub('negativos'); },
    });
  }

  // =========================================================================
  // PRODUTOS / ESTOQUE (14 a 18)
  // =========================================================================
  // 14. Ruptura anunciada (cobertura < prazo fornecedor)
  const imminentRupture = data.abc_curve.filter((i) => i.coverage_days != null && i.coverage_days > 0 && i.coverage_days < leadTimeDays);
  if (imminentRupture.length > 0) {
    const top = imminentRupture[0];
    push({
      id: 'r14-ruptura-anunciada',
      ruleNumber: 14,
      tab: 'produtos',
      kind: 'problema',
      title: `${imminentRupture.length} SKU(s) acabam antes do prazo de entrega`,
      summary: `Ex.: ${top.name} acaba em ${top.coverage_days}d e o fornecedor leva ${leadTimeDays}d.`,
      formula: 'cobertura_em_dias < prazo_fornecedor',
      baseLabel: `${periodLabel} + estoque`,
      n: imminentRupture.length,
      includeLegacy,
      impactMonthly: imminentRupture.reduce((a, b) => a + b.revenue, 0) * monthFactor,
      confidence: 0.88,
      valueSnapshot: imminentRupture.length,
      ctaLabel: 'Comprar',
      onAction: goCompras,
    });
  }

  // 15. Dinheiro parado (encalhados)
  if (data.dead_stock.length > 0) {
    const val = data.dead_stock.reduce((a, b) => a + Number(b.stock_value || 0), 0);
    push({
      id: 'r15-dinheiro-parado',
      ruleNumber: 15,
      tab: 'produtos',
      kind: hasPlaceholderStock ? 'atencao' : 'problema',
      title: `${data.dead_stock.length} SKU(s) parados (${brl(val)})`,
      summary: hasPlaceholderStock
        ? 'Valor muito alto frente à receita — confira se há saldo placeholder antes de liquidar.'
        : 'Produtos há 60+ dias sem venda travando capital de giro.',
      formula: 'estoque > 0 e última venda > 60d ou nula',
      baseLabel: 'Cadastro de estoque',
      n: data.dead_stock.length,
      impactMonthly: val * 0.15,
      confidence: hasPlaceholderStock ? 0.35 : 0.85,
      valueSnapshot: val,
      ctaLabel: 'Ver Encalhados',
      onAction: () => { goTab('produtos'); goProdSub('encalhados'); },
    });
  }

  // 16. Estoque negativo
  if (ss.negative_skus > 0) {
    push({
      id: 'r16-estoque-negativo',
      ruleNumber: 16,
      tab: 'produtos',
      kind: 'problema',
      title: `${ss.negative_skus} produto(s) com estoque negativo`,
      summary: 'Saldo negativo distorce cobertura, sugestão de compra e valor em estoque.',
      formula: 'COUNT(*) WHERE stock_qty < 0',
      baseLabel: 'Cadastro de estoque',
      n: ss.negative_skus,
      impactMonthly: ss.negative_skus * 250,
      confidence: 0.98,
      valueSnapshot: ss.negative_skus,
      ctaLabel: 'Corrigir',
      onAction: () => { goTab('produtos'); goProdSub('estoque_neg'); },
    });
  }

  // 17. Campeão classe A sem estoque
  const classALow = data.abc_curve.filter((i) => i.abc_class === 'A' && i.coverage_days != null && i.coverage_days < 15);
  if (classALow.length > 0) {
    push({
      id: 'r17-campeao-sem-estoque',
      ruleNumber: 17,
      tab: 'produtos',
      kind: 'problema',
      title: `${classALow.length} SKU(s) Classe A com menos de 15d de estoque`,
      summary: `Prioridade máxima: ${classALow[0].name} tem cobertura de ${classALow[0].coverage_days}d.`,
      formula: 'abc_class = A e cobertura < 15 dias',
      baseLabel: `${periodLabel} + estoque`,
      n: classALow.length,
      includeLegacy,
      impactMonthly: classALow.reduce((a, b) => a + b.revenue, 0) * monthFactor,
      confidence: 0.95,
      valueSnapshot: classALow.length,
      ctaLabel: 'Gerar Compra',
      onAction: goCompras,
    });
  }

  // 18. Margem sem custo
  if (k.no_cost_lines > 0) {
    const noCostRev = data.abc_curve.filter((i) => !i.has_cost).reduce((a, b) => a + b.revenue, 0);
    const noCostPct = k.revenue > 0 ? (noCostRev / k.revenue) * 100 : 0;
    push({
      id: 'r18-margem-sem-custo',
      ruleNumber: 18,
      tab: 'produtos',
      kind: 'atencao',
      title: `Margem desconhecida em ${pct(noCostPct)} da receita`,
      summary: `${k.no_cost_lines} linha(s) vendida(s) sem custo cadastrado. Elas aparecem como "sem custo" (nunca 100%).`,
      formula: 'cost_price ≤ 0 no item, variação e produto',
      baseLabel: periodLabel,
      n: k.no_cost_lines,
      includeLegacy,
      impactMonthly: noCostRev * 0.1 * monthFactor,
      confidence: 0.95,
      valueSnapshot: k.no_cost_lines,
    });
  }

  // =========================================================================
  // CLIENTES / RFV (19 a 22)
  // =========================================================================
  const riskSeg = rfvSummary.find((s) => s.segment === 'Em Risco');
  const champSeg = rfvSummary.find((s) => s.segment === 'Campeões');
  const totalRfv = data.rfv.length;

  // 19. Em risco com valor
  if (riskSeg && riskSeg.count >= MIN_ENTITIES) {
    push({
      id: 'r19-em-risco',
      ruleNumber: 19,
      tab: 'clientes',
      kind: 'atencao',
      title: `${riskSeg.count} clientes "Em Risco" somam ${brl(riskSeg.monetary)}`,
      summary: 'Clientes já recorrentes que sumiram. Uma campanha de retorno com cupom recupera receita rápido.',
      formula: 'segmento = "Em Risco" (n ≥ 10)',
      baseLabel: 'Histórico 12m',
      n: riskSeg.count,
      includeLegacy,
      impactMonthly: riskSeg.monetary * 0.08,
      confidence: 0.85,
      valueSnapshot: riskSeg.monetary,
      ctaLabel: 'Ver RFV',
      onAction: () => goTab('clientes'),
    });
  }

  // 20. Segunda compra (60d)
  if (cm.repurchase_base >= MIN_ENTITIES) {
    push({
      id: 'r20-segunda-compra',
      ruleNumber: 20,
      tab: 'clientes',
      kind: cm.repurchase_60_pct < 20 ? 'atencao' : 'conquista',
      title: `Recompra em 60d: ${pct(cm.repurchase_60_pct)} (${cm.repurchase_60_count}/${cm.repurchase_base})`,
      summary: cm.repurchase_60_pct < 20
        ? 'Abaixo de 20% voltam em 60 dias. Ative pós-venda e cupom de retorno.'
        : 'Boa retenção inicial — mantenha a régua de pós-venda.',
      formula: 'clientes com 2º pedido em ≤ 60d / base RFV',
      baseLabel: 'Histórico 12m',
      n: cm.repurchase_base,
      includeLegacy,
      impactMonthly: cm.repurchase_base * cm.ltv_avg * 0.03,
      confidence: 0.82,
      valueSnapshot: cm.repurchase_60_pct,
    });
  }

  // 21. Campeões
  if (champSeg && champSeg.count >= 5) {
    push({
      id: 'r21-campeoes',
      ruleNumber: 21,
      tab: 'clientes',
      kind: 'conquista',
      title: `${champSeg.count} Campeões geram ${pct(champSeg.pctRev)} da receita`,
      summary: `LTV médio de ${brl(champSeg.ltv)}. Ofereça acesso antecipado a lançamentos e programa VIP.`,
      formula: 'r_score ≥ 4 e f_score ≥ 4',
      baseLabel: 'Histórico 12m',
      n: champSeg.count,
      includeLegacy,
      impactMonthly: champSeg.monetary * 0.05,
      confidence: 0.88,
      valueSnapshot: champSeg.count,
    });
  }

  // 22. Novos clientes (comparativo futuro)
  if (totalRfv < MIN_ENTITIES) {
    push({
      id: 'r22-coletando',
      ruleNumber: 22,
      tab: 'clientes',
      kind: 'atencao',
      title: `Base RFV pequena (${totalRfv} clientes)`,
      summary: 'A partir de 10 clientes identificados, o Noah avalia variação de aquisição e risco.',
      formula: 'n ≥ 10 clientes com pedidos válidos',
      baseLabel: 'Histórico 12m',
      n: totalRfv,
      includeLegacy,
      impactMonthly: 0,
      confidence: 0.2,
      collecting: true,
    });
  }

  // =========================================================================
  // FINANCEIRO / DECISÃO (23 a 27)
  // =========================================================================
  const contribMargin = k.revenue - k.cost_total - k.shipping_total - k.fees_total - (k.revenue * taxRatePct) / 100;
  const contribPct = k.revenue > 0 ? contribMargin / k.revenue : 0;
  const breakeven = contribPct > 0.01 ? fixedCostMonth / contribPct : null;
  const runRate = k.revenue * monthFactor;

  // 23. Ponto de equilíbrio
  push({
    id: 'r23-breakeven',
    ruleNumber: 23,
    tab: 'decisao',
    kind: breakeven && runRate >= breakeven ? 'conquista' : 'atencao',
    title: breakeven
      ? runRate >= breakeven
        ? `No ritmo atual, fecha ACIMA do equilíbrio (${brl(runRate)}/mês)`
        : `Faltam ${brl(breakeven - runRate)}/mês para o equilíbrio`
      : 'Margem insuficiente para calcular ponto de equilíbrio',
    summary: breakeven
      ? `Meta de equilíbrio: ${brl(breakeven)}/mês (margem de contribuição ${pct(contribPct * 100)}).`
      : 'Ajuste premissas de custo fixo/imposto ou revise preços.',
    formula: 'PE = custo_fixo_mensal / %_margem_contribuição',
    baseLabel: `${periodLabel} + premissas`,
    n: k.orders_count,
    includeLegacy,
    impactMonthly: breakeven ? Math.abs(breakeven - runRate) * 0.5 : 0,
    confidence: hasRealOrders ? 0.85 : 0.4,
    valueSnapshot: breakeven ?? 0,
  });

  // 24. Caixa negativo à frente
  const dailyNet = (k.revenue - k.cost_total - k.shipping_total - k.fees_total - (k.revenue * taxRatePct) / 100) / days - fixedCostMonth / 30;
  if (dailyNet < 0) {
    push({
      id: 'r24-caixa-negativo',
      ruleNumber: 24,
      tab: 'decisao',
      kind: 'problema',
      title: `Fluxo operacional negativo (${brl(dailyNet * 30)}/mês)`,
      summary: 'Saídas estimadas superam entradas no ritmo atual. Renegocie prazos ou reduza custos fixos.',
      formula: '(receita − variáveis) / dias − (custo_fixo / 30) < 0',
      baseLabel: `${periodLabel} + premissas`,
      n: k.orders_count,
      includeLegacy,
      impactMonthly: Math.abs(dailyNet * 30),
      confidence: 0.8,
      valueSnapshot: Math.abs(dailyNet * 30),
    });
  }

  // 25. Inadimplência envelhecendo (faixa 31–60d+)
  const aged = data.finance.aging.filter((a) => a.ord >= 3 && a.rec_amount > 0);
  if (aged.length > 0) {
    const agedTotal = aged.reduce((a, b) => a + b.rec_amount, 0);
    const agedCount = aged.reduce((a, b) => a + b.rec_count, 0);
    push({
      id: 'r25-inadimplencia-aging',
      ruleNumber: 25,
      tab: 'financeiro',
      kind: 'problema',
      title: `Inadimplência antiga: ${brl(agedTotal)} (31+ dias)`,
      summary: `${agedCount} título(s) vencido(s) há mais de 30 dias exigem régua de cobrança ativa.`,
      formula: 'soma(saldo_aberto) com atraso ≥ 31 dias',
      baseLabel: 'Contas a receber (cadastro)',
      n: agedCount,
      impactMonthly: agedTotal,
      confidence: 0.96,
      valueSnapshot: agedTotal,
      ctaLabel: 'Ver Aging',
      onAction: () => goTab('financeiro'),
    });
  }

  // 26. Margem vazando (nomeia o maior vilão)
  if (hasRealOrders && k.revenue > 0) {
    const villains = [
      { label: 'frete', value: k.shipping_total },
      { label: 'taxas', value: k.fees_total },
      { label: 'descontos', value: k.discount_total },
    ].sort((a, b) => b.value - a.value);
    const topV = villains[0];
    if (topV.value > 0) {
      push({
        id: 'r26-vilao-margem',
        ruleNumber: 26,
        tab: 'decisao',
        kind: 'atencao',
        title: `Maior peso na margem hoje: ${topV.label} (${pct((topV.value / k.revenue) * 100)})`,
        summary: `${brl(topV.value)} no período — acima de ${villains[1].label} (${brl(villains[1].value)}) e ${villains[2].label} (${brl(villains[2].value)}).`,
        formula: 'maior parcela entre frete, taxas e descontos / receita',
        baseLabel: periodLabel,
        n: k.orders_count,
        includeLegacy,
        impactMonthly: topV.value * 0.15 * monthFactor,
        confidence: 0.85,
        valueSnapshot: topV.value,
      });
    }
  }

  // 27. Ciclo financeiro (nota de base)
  if (cm.avg_days_between != null && cm.avg_days_between > 0) {
    push({
      id: 'r27-ciclo-ref',
      ruleNumber: 27,
      tab: 'decisao',
      kind: 'oportunidade',
      title: `Intervalo médio de recompra: ${cm.avg_days_between}d`,
      summary: 'Use este prazo junto com o prazo de fornecedor para calibrar a cobertura desejada de estoque.',
      formula: 'média(data_pedido_n − data_pedido_n-1)',
      baseLabel: 'Histórico 12m',
      n: cm.repurchase_base,
      includeLegacy,
      impactMonthly: 0,
      confidence: 0.7,
    });
  }

  // =========================================================================
  // CANAIS / VENDEDORES / UF (28 a 31)
  // =========================================================================
  // 29. Cancelamento alto
  if (hasRealOrders && k.cancel_rate > 15) {
    push({
      id: 'r29-cancelamento-alto',
      ruleNumber: 29,
      tab: 'geral',
      kind: 'problema',
      title: `Taxa de cancelamento alta: ${pct(k.cancel_rate)}`,
      summary: `${k.canceled_count} pedido(s) cancelado(s). Investigue ruptura, prazo de entrega ou boleto não pago.`,
      formula: 'cancelados / total_pedidos > 15%',
      baseLabel: periodLabel,
      n: k.orders_count + k.canceled_count,
      includeLegacy,
      impactMonthly: k.canceled_count * k.avg_ticket * 0.3 * monthFactor,
      confidence: 0.92,
      valueSnapshot: k.cancel_rate,
    });
  }

  // 30. UF promissora (ticket alto e poucos pedidos)
  const promUf = data.by_state
    .filter((s) => s.label !== 'NI' && s.orders >= 2 && s.orders < 10 && s.avg_ticket > k.avg_ticket * 1.2)
    .sort((a, b) => b.avg_ticket - a.avg_ticket)[0];
  if (promUf && hasRealOrders) {
    push({
      id: `r30-uf-promissora-${promUf.label}`,
      ruleNumber: 30,
      tab: 'vendedores',
      kind: 'oportunidade',
      title: `UF promissora: ${promUf.label} (ticket ${brl(promUf.avg_ticket)})`,
      summary: `Apenas ${promUf.orders} pedido(s), mas ticket ${pct(((promUf.avg_ticket / k.avg_ticket) - 1) * 100)} acima da média.`,
      formula: 'ticket_UF > 1,2 × ticket_geral com 2 ≤ pedidos < 10',
      baseLabel: periodLabel,
      n: promUf.orders,
      coveragePct: k.uf_coverage_pct,
      includeLegacy,
      impactMonthly: promUf.avg_ticket * 5,
      confidence: 0.65,
      valueSnapshot: promUf.avg_ticket,
    });
  }

  // 31. Sem vendedor (100% sem vendedor)
  if (hasRealOrders && sellerSummary.length === 1 && sellerSummary[0].name === 'Sem vendedor') {
    push({
      id: 'r31-sem-vendedor',
      ruleNumber: 31,
      tab: 'vendedores',
      kind: 'problema',
      title: '100% dos pedidos estão "Sem vendedor"',
      summary: 'Problema de atribuição de dado (não de venda): vincule vendedores no PDV/ERP.',
      formula: 'seller_id IS NULL em todos os pedidos do período',
      baseLabel: periodLabel,
      n: k.orders_count,
      includeLegacy,
      impactMonthly: 0,
      confidence: 0.99,
      valueSnapshot: k.orders_count,
    });
  } else if (sellerSummary.length > 0 && sellerSummary[0].name !== 'Sem vendedor') {
    push({
      id: 'r31-lider',
      ruleNumber: 31,
      tab: 'vendedores',
      kind: 'conquista',
      title: `Líder do período: ${sellerSummary[0].name}`,
      summary: `${sellerSummary[0].orders} pedido(s) e ${brl(sellerSummary[0].revenue)} em vendas.`,
      formula: 'soma(total) por seller_id',
      baseLabel: periodLabel,
      n: sellerSummary[0].orders,
      includeLegacy,
      impactMonthly: sellerSummary[0].revenue * 0.05 * monthFactor,
      confidence: 0.85,
    });
  }

  // =========================================================================
  // QUALIDADE DE DADO (32 e 33)
  // =========================================================================
  // 32. Cobertura baixa (> 30% faltando)
  if (k.orders_count > 0 && k.uf_coverage_pct < 70) {
    push({
      id: 'r32-cobertura-uf',
      ruleNumber: 32,
      tab: 'geral',
      kind: 'atencao',
      title: `Não consigo opinar bem sobre regiões: falta UF em ${pct(100 - k.uf_coverage_pct)}`,
      summary: `Apenas ${k.uf_known_count} de ${k.orders_count} pedido(s) têm UF preenchida.`,
      formula: 'uf_coverage_pct < 70%',
      baseLabel: periodLabel,
      n: k.orders_count,
      coveragePct: k.uf_coverage_pct,
      includeLegacy,
      impactMonthly: 500,
      confidence: 0.95,
      valueSnapshot: 100 - k.uf_coverage_pct,
    });
  }

  // 33. Migrado distorcendo
  if (includeLegacy && k.legacy_in_range > 0) {
    push({
      id: 'r33-migrado-ativo',
      ruleNumber: 33,
      tab: 'geral',
      kind: 'atencao',
      title: `Histórico migrado ATIVO: ${k.legacy_in_range.toLocaleString('pt-BR')} pedido(s)`,
      summary: `${brl(k.legacy_revenue_in_range)} do Bling/Legado estão incluídos nos cálculos e nas dicas.`,
      formula: 'p_include_legacy = true e legacy_in_range > 0',
      baseLabel: periodLabel,
      n: k.legacy_in_range,
      includeLegacy: true,
      impactMonthly: 999999,
      confidence: 1,
      valueSnapshot: k.legacy_in_range,
    });
  }

  // Ordenar por impacto × confiança (coletando sempre no final)
  const sortTips = (list: NoahTip[]) =>
    [...list].sort((a, b) => {
      if (!!a.collecting !== !!b.collecting) return a.collecting ? 1 : -1;
      return b.impactMonthly * b.confidence - a.impactMonthly * a.confidence;
    });

  const byTab: Record<NoahTip['tab'], NoahTip[]> = {
    geral: sortTips(all.filter((t) => !t.collecting)).slice(0, 5),
    fretes: sortTips(all.filter((t) => t.tab === 'fretes')),
    pagamentos: sortTips(all.filter((t) => t.tab === 'pagamentos')),
    descontos: sortTips(all.filter((t) => t.tab === 'descontos')),
    financeiro: sortTips(all.filter((t) => t.tab === 'financeiro')),
    clientes: sortTips(all.filter((t) => t.tab === 'clientes')),
    produtos: sortTips(all.filter((t) => t.tab === 'produtos')),
    vendedores: sortTips(all.filter((t) => t.tab === 'vendedores')),
    decisao: sortTips(all.filter((t) => t.tab === 'decisao')),
  };

  return byTab;
}
