import type { Reports360Data } from './relatorios';
import type { NoahTip, NoahTipKind } from '../components/DicaDoNoahCard';

export type NoahTab = NoahTip['tab'];

export interface NoahRuleContext {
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
  budgetOverruns3m?: {
    categoria: string;
    months: string[];
    totalOver: number;
    bills: { id: string; pessoa_nome: string; data_vencimento: string; valor_previsto: number; valor_pago: number; diff: number }[];
  }[];
  goTab: (tab: NoahTab) => void;
  goProdSub: (sub: 'abc' | 'encalhados' | 'ruptura' | 'negativos' | 'estoque_neg') => void;
  goCompras: () => void;
}

export interface NoahRuleHit {
  id?: string;
  title: string;
  summary: string;
  metrics?: string[];
  baseLabel: string;
  n: number;
  coveragePct?: number | null;
  impactMonthly: number;
  confidence: number;
  valueSnapshot?: number;
  suspectData?: boolean;
  suspectReason?: string;
  suppressImpact?: boolean;
  kindOverride?: NoahTipKind;
  onAction?: () => void;
}

export interface NoahRuleDefinition {
  key: string;
  ruleNumber: number;
  domain: string;
  tab: NoahTab;
  kind: NoahTipKind;
  enabled: boolean;
  minSample: number;
  minSampleUnit: 'pedidos' | 'clientes' | 'skus' | 'titulos' | 'etiquetas';
  thresholds: Record<string, number>;
  formula: string;
  ctaLabel?: string;
  evaluate: (ctx: NoahRuleContext, rule: NoahRuleDefinition) => NoahRuleHit | null;
}

export interface NoahRuleOverride {
  enabled?: boolean;
  minSample?: number;
  thresholds?: Record<string, number>;
}

const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (v: number) => `${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

export const NOAH_RULES_CATALOG: NoahRuleDefinition[] = [
  // =========================================================================
  // FRETE (1 a 5)
  // =========================================================================
  {
    key: 'frete_gratis_regiao',
    ruleNumber: 1,
    domain: 'Frete',
    tab: 'fretes',
    kind: 'oportunidade',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'pedidos',
    thresholds: { minRegionOrders: 10, ticketLiftMult: 1.1, revenueLiftPct: 0.08 },
    formula: 'ticket_médio_região × margem_líquida ≥ frete_médio_região (n_região ≥ 10)',
    ctaLabel: 'Ver Fretes',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.orders_count < rule.minSample) return null;
      const netMargin = k.revenue > 0 ? Math.max(0.05, k.net_profit / k.revenue) : 0.2;
      const reg = ctx.data.by_region
        .filter((r) => r.label !== 'Não informado' && r.orders >= rule.thresholds.minRegionOrders && r.avg_shipping != null && r.avg_shipping > 0)
        .find((r) => r.avg_ticket * netMargin >= Number(r.avg_shipping));
      if (!reg || reg.avg_shipping == null) return null;
      const piso = Math.ceil((reg.avg_ticket * rule.thresholds.ticketLiftMult) / 10) * 10;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        id: `r1-${reg.label}`,
        title: `Frete grátis acima de ${brl(piso)} em ${reg.label} se paga`,
        summary: `Ticket médio ${brl(reg.avg_ticket)}, frete médio ${brl(reg.avg_shipping)} (${reg.orders} envios).`,
        metrics: [`Piso ${brl(piso)}`, `Frete ${brl(reg.avg_shipping)}`],
        baseLabel: `Período ${ctx.periodDays}d`,
        n: reg.orders,
        coveragePct: k.uf_coverage_pct,
        impactMonthly: reg.revenue * rule.thresholds.revenueLiftPct * mf,
        confidence: Math.min(0.95, reg.orders / 40),
        valueSnapshot: piso,
        onAction: () => ctx.goTab('fretes'),
      };
    },
  },
  {
    key: 'frete_uf_cara',
    ruleNumber: 2,
    domain: 'Frete',
    tab: 'fretes',
    kind: 'atencao',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'pedidos',
    thresholds: { minUfOrders: 10, avgMultiplier: 2 },
    formula: 'frete_médio_UF > 2 × frete_médio_geral (n_UF ≥ 10)',
    ctaLabel: 'Revisar Fretes',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.orders_count < rule.minSample || !k.avg_shipping || k.avg_shipping <= 0) return null;
      const uf = ctx.data.by_state
        .filter((s) => s.label !== 'NI' && s.orders >= rule.thresholds.minUfOrders && s.avg_shipping != null && s.avg_shipping > k.avg_shipping! * rule.thresholds.avgMultiplier)
        .sort((a, b) => Number(b.avg_shipping) - Number(a.avg_shipping))[0];
      if (!uf || uf.avg_shipping == null) return null;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        id: `r2-${uf.label}`,
        title: `Frete para ${uf.label} custa mais de ${rule.thresholds.avgMultiplier}× a média`,
        summary: `Frete médio ${brl(uf.avg_shipping)} vs média geral ${brl(k.avg_shipping)} em ${uf.orders} envios.`,
        metrics: [`UF ${uf.label}`, `${uf.orders} envios`],
        baseLabel: `Período ${ctx.periodDays}d`,
        n: uf.orders,
        coveragePct: k.uf_coverage_pct,
        impactMonthly: (uf.avg_shipping - k.avg_shipping) * uf.orders * mf,
        confidence: 0.85,
        valueSnapshot: uf.avg_shipping,
        onAction: () => ctx.goTab('fretes'),
      };
    },
  },
  {
    key: 'frete_subsidio_crescendo',
    ruleNumber: 3,
    domain: 'Frete',
    tab: 'fretes',
    kind: 'problema',
    enabled: true,
    minSample: 5,
    minSampleUnit: 'etiquetas',
    thresholds: {},
    formula: 'subsídio = soma(custo_real_etiqueta − frete_cobrado) > 0',
    ctaLabel: 'Ver Subsídio',
    evaluate: (ctx, rule) => {
      const sub = ctx.data.shipping_subsidy;
      const k = ctx.data.kpis;
      if (sub.labeled_orders < rule.minSample || sub.subsidy_total == null || sub.subsidy_total <= 0) return null;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        title: `Subsídio real de frete: ${brl(sub.subsidy_total)}`,
        summary: `Nas ${sub.labeled_orders} etiqueta(s), custo real (${brl(sub.real_label_cost ?? 0)}) superou o cobrado (${brl(sub.charged_on_labeled ?? 0)}).`,
        metrics: [`${sub.labeled_orders} etiq.`, `${k.revenue > 0 ? pct((sub.subsidy_total / k.revenue) * 100) : '—'} da rec.`],
        baseLabel: 'Etiquetas geradas',
        n: sub.labeled_orders,
        coveragePct: k.orders_count > 0 ? (sub.labeled_orders / k.orders_count) * 100 : 0,
        impactMonthly: sub.subsidy_total * mf,
        confidence: 0.9,
        valueSnapshot: sub.subsidy_total,
        onAction: () => ctx.goTab('fretes'),
      };
    },
  },
  {
    key: 'frete_promocional_retorno',
    ruleNumber: 4,
    domain: 'Frete',
    tab: 'fretes',
    kind: 'oportunidade',
    enabled: true,
    minSample: 5,
    minSampleUnit: 'pedidos',
    thresholds: { conquestMult: 5 },
    formula: 'retorno_frete_promo = receita_frete_promo / custo_frete_promo',
    ctaLabel: 'Ver Fretes',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.promo_shipping_count < rule.minSample || k.promo_shipping_cost <= 0) return null;
      const mult = k.promo_shipping_revenue / k.promo_shipping_cost;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        kindOverride: mult >= rule.thresholds.conquestMult ? 'conquista' : 'oportunidade',
        title: `Frete promo gerou ${brl(mult)} por R$ 1 investido`,
        summary: `${k.promo_shipping_count} pedido(s): ${brl(k.promo_shipping_revenue)} em receita vs ${brl(k.promo_shipping_cost)} de subsídio.`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: k.promo_shipping_count,
        impactMonthly: k.promo_shipping_revenue * 0.1 * mf,
        confidence: Math.min(0.9, k.promo_shipping_count / 20),
        valueSnapshot: k.promo_shipping_revenue,
        onAction: () => ctx.goTab('fretes'),
      };
    },
  },
  {
    key: 'frete_retirada_subusada',
    ruleNumber: 5,
    domain: 'Frete',
    tab: 'fretes',
    kind: 'oportunidade',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'pedidos',
    thresholds: { maxSharePct: 5 },
    formula: '(pedidos_retirada_na_loja / total_pedidos) × 100 < 5%',
    ctaLabel: 'Ver Modalidades',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.orders_count < rule.minSample) return null;
      const pickup = ctx.data.shipping_by_provider.find((p) => p.provider === 'Retirada na loja');
      const share = pickup ? (pickup.orders / k.orders_count) * 100 : 0;
      if (share >= rule.thresholds.maxSharePct) return null;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        title: `Retirada na loja em apenas ${pct(share)} dos pedidos`,
        summary: 'Destacar retirada gratuita no checkout reduz custo de frete para clientes locais.',
        metrics: [`${pickup?.orders ?? 0} de ${k.orders_count} ped.`],
        baseLabel: `Período ${ctx.periodDays}d`,
        n: k.orders_count,
        impactMonthly: k.shipping_total * 0.05 * mf,
        confidence: 0.6,
        valueSnapshot: share,
        onAction: () => ctx.goTab('fretes'),
      };
    },
  },

  // =========================================================================
  // PAGAMENTO (6 a 10)
  // =========================================================================
  {
    key: 'pag_desconto_pix',
    ruleNumber: 6,
    domain: 'Pagamento',
    tab: 'pagamentos',
    kind: 'oportunidade',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'pedidos',
    thresholds: { minFeePct: 2, migrationShare: 0.25 },
    formula: 'taxa_média_cartão > desconto_pix_proposto (economia = receita_cartão × 25% × Δtaxa)',
    ctaLabel: 'Ver Pagamentos',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.orders_count < rule.minSample || k.revenue <= 0) return null;
      const card = ctx.paymentPieData.find((p) => p.method === 'Cartão de Crédito');
      const feePct = (k.fees_total / k.revenue) * 100;
      if (!card || card.total <= 0 || feePct <= rule.thresholds.minFeePct) return null;
      const pixDisc = Math.max(1, Math.min(5, Math.floor(feePct - 0.5)));
      const mf = 30 / Math.max(1, ctx.periodDays);
      const savings = ((card.total * rule.thresholds.migrationShare * Math.max(0, feePct - pixDisc)) / 100) * mf;
      if (savings <= 50) return null;
      return {
        title: `Dar ${pixDisc}% no Pix economiza ${brl(savings)}/mês vs cartão`,
        summary: `Taxa média atual de ${pct(feePct)} sobre a receita. Migrar 25% do cartão para Pix preserva margem.`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: card.orders,
        impactMonthly: savings,
        confidence: 0.75,
        valueSnapshot: savings,
        onAction: () => ctx.goTab('pagamentos'),
      };
    },
  },
  {
    key: 'pag_parcelas_sem_juros',
    ruleNumber: 7,
    domain: 'Pagamento',
    tab: 'pagamentos',
    kind: 'oportunidade',
    enabled: true,
    minSample: 10,
    minSampleUnit: 'pedidos',
    thresholds: {},
    formula: 'ticket_parcela = valor_total / pedidos_distintos (somente Cartão de Crédito)',
    ctaLabel: 'Ver Parcelas',
    evaluate: (ctx, rule) => {
      const inst = ctx.data.installments_dist.filter((i) => i.orders > 0);
      const totalCardOrders = inst.reduce((a, b) => a + b.orders, 0);
      if (totalCardOrders < rule.minSample || inst.length < 2) return null;
      const best = [...inst].sort((a, b) => b.total / b.orders - a.total / a.orders)[0];
      const bestTicket = best.total / best.orders;
      const base1x = inst.find((i) => i.installments === 1);
      const lift = base1x && base1x.orders > 0 ? ((bestTicket / (base1x.total / base1x.orders) - 1) * 100) : 0;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        title: `Sem juros até ${best.installments}× puxa ticket para ${brl(bestTicket)}`,
        summary: lift > 0
          ? `Ticket +${pct(lift)} vs 1× (${best.orders} pedidos, ${brl(best.fees)} em taxas).`
          : `${best.orders} pedido(s) em ${best.installments}× com ${brl(best.fees)} em taxas.`,
        metrics: [`${best.orders} ped.`, `Taxas ${brl(best.fees)}`],
        baseLabel: 'Cartão de Crédito',
        n: totalCardOrders,
        impactMonthly: best.fees * 0.15 * mf,
        confidence: Math.min(0.85, totalCardOrders / 25),
        valueSnapshot: bestTicket,
        onAction: () => ctx.goTab('pagamentos'),
      };
    },
  },
  {
    key: 'pag_boleto_vazando',
    ruleNumber: 8,
    domain: 'Pagamento',
    tab: 'pagamentos',
    kind: 'problema',
    enabled: true,
    minSample: 10,
    minSampleUnit: 'pedidos',
    thresholds: { minConvPct: 50 },
    formula: '(boletos_pagos / boletos_emitidos) × 100 < 50% (n ≥ 10)',
    ctaLabel: 'Ver Boletos',
    evaluate: (ctx, rule) => {
      const bf = ctx.data.boleto_funnel;
      if (bf.issued < rule.minSample) return null;
      const conv = (bf.paid / bf.issued) * 100;
      if (conv >= rule.thresholds.minConvPct) return null;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        title: `Conversão de boleto baixa: ${pct(conv)}`,
        summary: `${bf.paid} pago(s) de ${bf.issued} emitido(s); ${bf.pending} em aberto (${brl(bf.pending_amount)}). Envie lembrete Pix/WhatsApp.`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: bf.issued,
        impactMonthly: bf.pending_amount * 0.3 * mf,
        confidence: 0.9,
        valueSnapshot: conv,
        onAction: () => ctx.goTab('pagamentos'),
      };
    },
  },
  {
    key: 'pag_taxa_fora_curva',
    ruleNumber: 9,
    domain: 'Pagamento',
    tab: 'pagamentos',
    kind: 'problema',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'pedidos',
    thresholds: { maxFeePct: 3 },
    formula: '(taxas_pagamento / receita_líquida) × 100 > 3%',
    ctaLabel: 'Ver Taxas',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.orders_count < rule.minSample || k.revenue <= 0) return null;
      const feePct = (k.fees_total / k.revenue) * 100;
      if (feePct <= rule.thresholds.maxFeePct) return null;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        title: `Taxas em ${pct(feePct)} da receita (acima de ${rule.thresholds.maxFeePct}%)`,
        summary: `${brl(k.fees_total)} pagos em taxas no período. Compare adquirente e custo de antecipação.`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: k.orders_count,
        impactMonthly: (k.fees_total - (k.revenue * rule.thresholds.maxFeePct) / 100) * mf,
        confidence: 0.92,
        valueSnapshot: k.fees_total,
        onAction: () => ctx.goTab('pagamentos'),
      };
    },
  },
  {
    key: 'pag_mix_pix',
    ruleNumber: 10,
    domain: 'Pagamento',
    tab: 'pagamentos',
    kind: 'conquista',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'pedidos',
    thresholds: { strongPixPct: 35 },
    formula: '(receita_PIX / soma_formas_pagamento) × 100 ≥ 35%',
    ctaLabel: 'Ver Mix',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.orders_count < rule.minSample) return null;
      const pix = ctx.paymentPieData.find((p) => p.method === 'PIX');
      if (!pix || pix.pct < rule.thresholds.strongPixPct) return null;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        title: `PIX representa ${pct(pix.pct)} da receita`,
        summary: `${pix.orders} pedido(s) com ticket médio de ${brl(pix.avg_ticket)} e custo mínimo de taxa.`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: pix.orders,
        coveragePct: 100,
        impactMonthly: pix.total * 0.02 * mf,
        confidence: 0.85,
        valueSnapshot: pix.pct,
        onAction: () => ctx.goTab('pagamentos'),
      };
    },
  },

  // =========================================================================
  // DESCONTOS (11 a 13)
  // =========================================================================
  {
    key: 'desc_sem_ganho_ticket',
    ruleNumber: 11,
    domain: 'Descontos',
    tab: 'descontos',
    kind: 'atencao',
    enabled: true,
    minSample: 10,
    minSampleUnit: 'pedidos',
    thresholds: { maxTicketLiftPct: 5 },
    formula: 'ticket_com_desconto ≤ ticket_sem_desconto × 1,05 (n ≥ 10 em ambos)',
    ctaLabel: 'Ver Descontos',
    evaluate: (ctx, rule) => {
      const d = ctx.data.discounts_summary;
      if (d.with_discount_orders < rule.minSample || d.without_discount_orders < rule.minSample || d.without_discount_ticket <= 0) return null;
      const lift = ((d.with_discount_ticket - d.without_discount_ticket) / d.without_discount_ticket) * 100;
      if (lift > rule.thresholds.maxTicketLiftPct) return null;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        title: `Desconto sem ganho de ticket (${brl(d.total_discount)} dados)`,
        summary: `Ticket c/ desconto (${brl(d.with_discount_ticket)}) ficou igual/abaixo do s/ desconto (${brl(d.without_discount_ticket)}).`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: d.with_discount_orders + d.without_discount_orders,
        impactMonthly: d.total_discount * 0.5 * mf,
        confidence: 0.86,
        valueSnapshot: d.total_discount,
        onAction: () => ctx.goTab('descontos'),
      };
    },
  },
  {
    key: 'desc_profundo_margem_negativa',
    ruleNumber: 12,
    domain: 'Descontos',
    tab: 'descontos',
    kind: 'problema',
    enabled: true,
    minSample: 1,
    minSampleUnit: 'skus',
    thresholds: { minDiscountPct: 20 },
    formula: 'avg_discount_pct > 20% AND count(negative_margin) > 0',
    ctaLabel: 'Ver itens no Prejuízo',
    evaluate: (ctx, rule) => {
      const d = ctx.data.discounts_summary;
      const nm = ctx.data.negative_margin;
      if (d.avg_discount_pct <= rule.thresholds.minDiscountPct || nm.length < rule.minSample) return null;
      const mf = 30 / Math.max(1, ctx.periodDays);
      const loss = Math.abs(nm.reduce((a, b) => a + Number(b.profit || 0), 0));
      return {
        title: `Descontos > ${rule.thresholds.minDiscountPct}% com ${nm.length} item(ns) no prejuízo`,
        summary: `Desconto médio de ${pct(d.avg_discount_pct)} gerou ${brl(loss)} de margem negativa nos itens com custo.`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: nm.length,
        impactMonthly: loss * mf,
        confidence: 0.9,
        valueSnapshot: d.avg_discount_pct,
        onAction: () => { ctx.goTab('produtos'); ctx.goProdSub('negativos'); },
      };
    },
  },
  {
    key: 'desc_que_funciona',
    ruleNumber: 13,
    domain: 'Descontos',
    tab: 'descontos',
    kind: 'conquista',
    enabled: true,
    minSample: 10,
    minSampleUnit: 'pedidos',
    thresholds: { minTicketLiftPct: 15 },
    formula: '((ticket_c_desc − ticket_s_desc) / ticket_s_desc) × 100 ≥ 15% e margem > 0',
    ctaLabel: 'Ver Campanha',
    evaluate: (ctx, rule) => {
      const d = ctx.data.discounts_summary;
      const k = ctx.data.kpis;
      if (d.with_discount_orders < rule.minSample || d.without_discount_orders < rule.minSample || d.without_discount_ticket <= 0) return null;
      const lift = ((d.with_discount_ticket - d.without_discount_ticket) / d.without_discount_ticket) * 100;
      if (lift < rule.thresholds.minTicketLiftPct || k.net_profit <= 0) return null;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        title: `Descontos elevaram o ticket em +${pct(lift)}`,
        summary: `Ticket c/ desconto: ${brl(d.with_discount_ticket)} vs ${brl(d.without_discount_ticket)} sem desconto, mantendo margem positiva.`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: d.with_discount_orders,
        impactMonthly: (d.with_discount_ticket - d.without_discount_ticket) * d.with_discount_orders * mf,
        confidence: 0.84,
        valueSnapshot: lift,
        onAction: () => ctx.goTab('descontos'),
      };
    },
  },

  // =========================================================================
  // PRODUTOS / ESTOQUE (14 a 18)
  // =========================================================================
  {
    key: 'prod_ruptura_anunciada',
    ruleNumber: 14,
    domain: 'Produtos',
    tab: 'produtos',
    kind: 'problema',
    enabled: true,
    minSample: 1,
    minSampleUnit: 'skus',
    thresholds: {},
    formula: 'cobertura_dias > 0 AND cobertura_dias < prazo_fornecedor',
    ctaLabel: 'Gerar Compra',
    evaluate: (ctx, rule) => {
      const hits = ctx.data.abc_curve.filter((i) => i.coverage_days != null && i.coverage_days > 0 && i.coverage_days < ctx.leadTimeDays);
      if (hits.length < rule.minSample) return null;
      const top = hits[0];
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        title: `${hits.length} item(ns) acabam antes da reposição`,
        summary: `${top.name} acaba em ${top.coverage_days}d e o fornecedor leva ${ctx.leadTimeDays}d.`,
        baseLabel: `Período ${ctx.periodDays}d + estoque`,
        n: hits.length,
        impactMonthly: hits.reduce((a, b) => a + b.revenue, 0) * mf,
        confidence: 0.9,
        valueSnapshot: hits.length,
        onAction: ctx.goCompras,
      };
    },
  },
  {
    key: 'prod_dinheiro_parado',
    ruleNumber: 15,
    domain: 'Produtos',
    tab: 'produtos',
    kind: 'problema',
    enabled: true,
    minSample: 1,
    minSampleUnit: 'skus',
    thresholds: { minStoppedValue: 500 },
    formula: 'estoque > 0 AND (última_venda IS NULL OR dias_sem_venda ≥ 60)',
    ctaLabel: 'Ver Encalhados',
    evaluate: (ctx, rule) => {
      const ds = ctx.data.dead_stock;
      if (ds.length < rule.minSample) return null;
      const val = ds.reduce((a, b) => a + Number(b.stock_value || 0), 0);
      if (val < rule.thresholds.minStoppedValue) return null;
      return {
        kindOverride: ctx.hasPlaceholderStock ? 'atencao' : 'problema',
        title: `${ds.length} item(ns) encalhados somam ${brl(val)}`,
        summary: ctx.hasPlaceholderStock
          ? 'Valor elevado frente ao faturamento — confira se há saldo-placeholder antes de liquidar.'
          : 'Produtos há 60+ dias sem giro travando capital. Faça campanha de giro antes de comprar mais.',
        baseLabel: 'Cadastro de estoque',
        n: ds.length,
        impactMonthly: val * 0.15,
        confidence: ctx.hasPlaceholderStock ? 0.35 : 0.85,
        valueSnapshot: val,
        onAction: () => { ctx.goTab('produtos'); ctx.goProdSub('encalhados'); },
      };
    },
  },
  {
    key: 'prod_estoque_negativo',
    ruleNumber: 16,
    domain: 'Produtos',
    tab: 'produtos',
    kind: 'problema',
    enabled: true,
    minSample: 1,
    minSampleUnit: 'skus',
    thresholds: {},
    formula: 'COUNT(*) FROM products WHERE stock_qty < 0',
    ctaLabel: 'Corrigir Saldo',
    evaluate: (ctx, rule) => {
      const neg = ctx.data.stock_summary.negative_skus;
      if (neg < rule.minSample) return null;
      return {
        title: `${neg} produto(s) com estoque negativo`,
        summary: 'Saldo negativo quebra a confiança da cobertura, ruptura e valor em estoque.',
        baseLabel: 'Cadastro de estoque',
        n: neg,
        impactMonthly: neg * 300,
        confidence: 0.98,
        valueSnapshot: neg,
        onAction: () => { ctx.goTab('produtos'); ctx.goProdSub('estoque_neg'); },
      };
    },
  },
  {
    key: 'prod_campeao_sem_estoque',
    ruleNumber: 17,
    domain: 'Produtos',
    tab: 'produtos',
    kind: 'problema',
    enabled: true,
    minSample: 1,
    minSampleUnit: 'skus',
    thresholds: { maxCoverDays: 15 },
    formula: 'abc_class = A AND coverage_days < 15',
    ctaLabel: 'Comprar Agora',
    evaluate: (ctx, rule) => {
      const lowA = ctx.data.abc_curve.filter((i) => i.abc_class === 'A' && i.coverage_days != null && i.coverage_days < rule.thresholds.maxCoverDays);
      if (lowA.length < rule.minSample) return null;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        title: `${lowA.length} Campeão(ões) Classe A com < ${rule.thresholds.maxCoverDays}d de estoque`,
        summary: `Prioridade máxima: ${lowA[0].name} tem cobertura de ${lowA[0].coverage_days}d.`,
        baseLabel: `Período ${ctx.periodDays}d + estoque`,
        n: lowA.length,
        impactMonthly: lowA.reduce((a, b) => a + b.revenue, 0) * mf,
        confidence: 0.95,
        valueSnapshot: lowA.length,
        onAction: ctx.goCompras,
      };
    },
  },
  {
    key: 'prod_margem_sem_custo',
    ruleNumber: 18,
    domain: 'Produtos',
    tab: 'produtos',
    kind: 'atencao',
    enabled: true,
    minSample: 1,
    minSampleUnit: 'skus',
    thresholds: {},
    formula: 'cost_price ≤ 0 no item, variação e produto',
    ctaLabel: 'Ver Curva ABC',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.no_cost_lines < rule.minSample || k.revenue <= 0) return null;
      const noCostRev = ctx.data.abc_curve.filter((i) => !i.has_cost).reduce((a, b) => a + b.revenue, 0);
      const share = (noCostRev / k.revenue) * 100;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        title: `Margem desconhecida em ${pct(share)} da receita`,
        summary: `${k.no_cost_lines} item(ns) vendido(s) sem custo cadastrado — exibidos como "sem custo" (nunca 100%).`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: k.no_cost_lines,
        coveragePct: Math.max(0, 100 - share),
        impactMonthly: noCostRev * 0.1 * mf,
        confidence: 0.95,
        valueSnapshot: k.no_cost_lines,
        onAction: () => { ctx.goTab('produtos'); ctx.goProdSub('abc'); },
      };
    },
  },

  // =========================================================================
  // CLIENTES / RFV (19 a 22)
  // =========================================================================
  {
    key: 'cli_em_risco_valor',
    ruleNumber: 19,
    domain: 'Clientes',
    tab: 'clientes',
    kind: 'atencao',
    enabled: true,
    minSample: 10,
    minSampleUnit: 'clientes',
    thresholds: {},
    formula: 'segmento = "Em Risco" (r_score ≤ 2 AND f_score ≥ 3, n ≥ 10)',
    ctaLabel: 'Acionar Em Risco',
    evaluate: (ctx, rule) => {
      const risk = ctx.rfvSummary.find((s) => s.segment === 'Em Risco');
      if (!risk || risk.count < rule.minSample) return null;
      return {
        title: `${risk.count} clientes "Em Risco" somam ${brl(risk.monetary)}`,
        summary: 'Já compraram com recorrência e estão sumidos. Envie oferta personalizada de retenção.',
        baseLabel: 'Histórico 12m',
        n: risk.count,
        impactMonthly: risk.monetary * 0.08,
        confidence: 0.85,
        valueSnapshot: risk.monetary,
        onAction: () => ctx.goTab('clientes'),
      };
    },
  },
  {
    key: 'cli_segunda_compra_60d',
    ruleNumber: 20,
    domain: 'Clientes',
    tab: 'clientes',
    kind: 'atencao',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'clientes',
    thresholds: { targetPct: 20 },
    formula: '(clientes_com_2a_compra_em_60d / base_clientes) × 100',
    ctaLabel: 'Ver Retenção',
    evaluate: (ctx, rule) => {
      const cm = ctx.data.customers_metrics;
      if (cm.repurchase_base < rule.minSample) return null;
      const low = cm.repurchase_60_pct < rule.thresholds.targetPct;
      return {
        kindOverride: low ? 'atencao' : 'conquista',
        title: `Só ${pct(cm.repurchase_60_pct)} fazem 2ª compra em 60d (${cm.repurchase_60_count}/${cm.repurchase_base})`,
        summary: low
          ? 'Ative fluxo de pós-venda e cupom de retorno para acelerar a segunda compra.'
          : 'Taxa saudável de retorno em 60 dias.',
        baseLabel: 'Histórico 12m',
        n: cm.repurchase_base,
        impactMonthly: cm.repurchase_base * cm.ltv_avg * 0.03,
        confidence: 0.82,
        valueSnapshot: cm.repurchase_60_pct,
        onAction: () => ctx.goTab('clientes'),
      };
    },
  },
  {
    key: 'cli_campeoes_vip',
    ruleNumber: 21,
    domain: 'Clientes',
    tab: 'clientes',
    kind: 'conquista',
    enabled: true,
    minSample: 5,
    minSampleUnit: 'clientes',
    thresholds: {},
    formula: 'segmento = "Campeões" (r_score ≥ 4 AND f_score ≥ 4)',
    ctaLabel: 'Ver Campeões',
    evaluate: (ctx, rule) => {
      const ch = ctx.rfvSummary.find((s) => s.segment === 'Campeões');
      if (!ch || ch.count < rule.minSample) return null;
      return {
        title: `${ch.count} Campeões geram ${pct(ch.pctRev)} da receita`,
        summary: `LTV médio de ${brl(ch.ltv)}. Ofereça acesso antecipado e programa VIP.`,
        baseLabel: 'Histórico 12m',
        n: ch.count,
        impactMonthly: ch.monetary * 0.05,
        confidence: 0.88,
        valueSnapshot: ch.count,
        onAction: () => ctx.goTab('clientes'),
      };
    },
  },
  {
    key: 'cli_novos_caindo',
    ruleNumber: 22,
    domain: 'Clientes',
    tab: 'clientes',
    kind: 'atencao',
    enabled: true,
    minSample: 2,
    minSampleUnit: 'clientes',
    thresholds: { dropPct: 20 },
    formula: '((novos_mês_atual − novos_mês_anterior) / novos_mês_anterior) × 100 ≤ −20%',
    ctaLabel: 'Ver Aquisição',
    evaluate: (ctx, rule) => {
      const rows = ctx.data.new_rec_month;
      if (rows.length < rule.minSample) return null;
      const last = rows[rows.length - 1];
      const prev = rows[rows.length - 2];
      if (!prev || prev.new_orders < 10) return null;
      const diff = ((last.new_orders - prev.new_orders) / prev.new_orders) * 100;
      if (diff > -rule.thresholds.dropPct) return null;
      return {
        title: `Novos clientes caíram ${pct(Math.abs(diff))} vs mês anterior`,
        summary: `${last.new_orders} novos pedidos em ${last.month} vs ${prev.new_orders} em ${prev.month}.`,
        baseLabel: 'Série mensal',
        n: last.new_orders + prev.new_orders,
        impactMonthly: Math.max(0, prev.new_orders - last.new_orders) * ctx.data.kpis.avg_ticket,
        confidence: 0.82,
        valueSnapshot: last.new_orders,
        onAction: () => ctx.goTab('clientes'),
      };
    },
  },

  // =========================================================================
  // FINANCEIRO / DECISÃO (23 a 27)
  // =========================================================================
  {
    key: 'dec_ponto_equilibrio',
    ruleNumber: 23,
    domain: 'Decisão',
    tab: 'decisao',
    kind: 'atencao',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'pedidos',
    thresholds: {},
    formula: 'PE = custo_fixo_mensal / %_margem_contribuição',
    ctaLabel: 'Abrir DRE / PE',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.orders_count < rule.minSample || k.revenue <= 0) return null;
      const contrib = k.revenue - k.cost_total - k.shipping_total - k.fees_total - (k.revenue * ctx.taxRatePct) / 100;
      const contribPct = contrib / k.revenue;
      if (contribPct <= 0.01) return null;
      if (ctx.includeLegacy) {
        return {
          kindOverride: 'atencao',
          title: 'Ponto de equilíbrio indisponível com histórico migrado ativo',
          summary: 'Desligue "Histórico migrado" para calcular o ritmo mensal real e comparar com o ponto de equilíbrio.',
          baseLabel: 'Histórico acumulado (incl. migrado) + premissas',
          n: k.orders_count,
          impactMonthly: 0,
          confidence: 0,
          suspectData: true,
          suspectReason: 'Ritmo mensal não pode ser estimado sobre histórico acumulado/migrado.',
          valueSnapshot: 0,
          onAction: () => ctx.goTab('decisao'),
        };
      }
      if (ctx.includeLegacy) {
        return {
          kindOverride: 'atencao',
          title: 'Ponto de equilíbrio indisponível com histórico migrado ativo',
          summary: 'Desligue "Histórico migrado" para calcular o ritmo mensal real e comparar com o ponto de equilíbrio.',
          baseLabel: 'Histórico acumulado (incl. migrado) + premissas',
          n: k.orders_count,
          impactMonthly: 0,
          confidence: 0,
          suspectData: true,
          suspectReason: 'Ritmo mensal não pode ser estimado sobre histórico acumulado/migrado.',
          valueSnapshot: 0,
          onAction: () => ctx.goTab('decisao'),
        };
      }
      const be = ctx.fixedCostMonth / contribPct;
      const runRate = (k.revenue / Math.max(1, ctx.periodDays)) * 30;
      const above = runRate >= be;
      return {
        kindOverride: above ? 'conquista' : 'atencao',
        title: above
          ? `Ritmo atual fecha ACIMA do equilíbrio (${brl(runRate)}/mês)`
          : `Faltam ${brl(be - runRate)}/mês para o ponto de equilíbrio`,
        summary: `Equilíbrio estimado em ${brl(be)}/mês (margem de contribuição ${pct(contribPct * 100)}).`,
        baseLabel: `Período ${ctx.periodDays}d + premissas`,
        n: k.orders_count,
        impactMonthly: Math.abs(be - runRate) * 0.4,
        confidence: 0.85,
        valueSnapshot: be,
        onAction: () => ctx.goTab('decisao'),
      };
    },
  },
  {
    key: 'dec_caixa_negativo',
    ruleNumber: 24,
    domain: 'Decisão',
    tab: 'decisao',
    kind: 'problema',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'pedidos',
    thresholds: {},
    formula: 'entradas_diárias − saídas_variáveis_diárias − (custo_fixo / 30) < 0',
    ctaLabel: 'Ver Projeção',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.orders_count < rule.minSample) return null;
      const days = Math.max(1, ctx.periodDays);
      const dailyNet = (k.revenue - k.cost_total - k.shipping_total - k.fees_total - (k.revenue * ctx.taxRatePct) / 100) / days - ctx.fixedCostMonth / 30;
      if (dailyNet >= 0) return null;
      const gapMonth = Math.abs(dailyNet * 30);
      return {
        title: `Fluxo projetado negativo (${brl(gapMonth)}/mês)`,
        summary: 'No ritmo atual, saídas superam entradas. Antecipe recebíveis ou renegocie custos fixos.',
        baseLabel: `Período ${ctx.periodDays}d + premissas`,
        n: k.orders_count,
        impactMonthly: gapMonth,
        confidence: 0.8,
        valueSnapshot: gapMonth,
        onAction: () => ctx.goTab('decisao'),
      };
    },
  },
  {
    key: 'fin_inadimplencia_envelhecendo',
    ruleNumber: 25,
    domain: 'Financeiro',
    tab: 'financeiro',
    kind: 'problema',
    enabled: true,
    minSample: 1,
    minSampleUnit: 'titulos',
    thresholds: { minBucketOrd: 3 },
    formula: 'soma(saldo_aberto) WHERE tipo = receber AND atraso ≥ 31 dias',
    ctaLabel: 'Ver Aging',
    evaluate: (ctx, rule) => {
      const aged = ctx.data.finance.aging.filter((a) => a.ord >= rule.thresholds.minBucketOrd && a.rec_amount > 0);
      const count = aged.reduce((a, b) => a + b.rec_count, 0);
      const total = aged.reduce((a, b) => a + b.rec_amount, 0);
      if (count < rule.minSample || total <= 0) return null;
      return {
        title: `Inadimplência antiga: ${brl(total)} (31+ dias)`,
        summary: `${count} título(s) vencido(s) há mais de 30 dias precisam de régua de cobrança.`,
        baseLabel: 'Contas a receber (cadastro)',
        n: count,
        impactMonthly: total,
        confidence: 0.96,
        valueSnapshot: total,
        onAction: () => ctx.goTab('financeiro'),
      };
    },
  },
  {
    key: 'dec_margem_vazando_vilao',
    ruleNumber: 26,
    domain: 'Decisão',
    tab: 'decisao',
    kind: 'atencao',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'pedidos',
    thresholds: {},
    formula: 'maior_vilão = max(frete, taxas, descontos) quando margem_líquida caiu vs anterior',
    ctaLabel: 'Analisar DRE',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.orders_count < rule.minSample || k.revenue <= 0) return null;
      const curMargin = (k.net_profit / k.revenue) * 100;
      const prevMargin = k.has_comparison && k.prev_revenue > 0 ? (k.prev_net_profit / k.prev_revenue) * 100 : null;
      if (prevMargin != null && curMargin >= prevMargin) return null;
      const villains = [
        { name: 'frete', val: k.shipping_total },
        { name: 'taxas', val: k.fees_total },
        { name: 'descontos', val: k.discount_total },
      ].sort((a, b) => b.val - a.val);
      if (villains[0].val <= 0) return null;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        title: `Maior peso na margem: ${villains[0].name} (${pct((villains[0].val / k.revenue) * 100)})`,
        summary: `${brl(villains[0].val)} no período — acima de ${villains[1].name} (${brl(villains[1].val)}).`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: k.orders_count,
        impactMonthly: villains[0].val * 0.15 * mf,
        confidence: 0.85,
        valueSnapshot: villains[0].val,
        onAction: () => ctx.goTab('decisao'),
      };
    },
  },
  {
    key: 'dec_ciclo_financeiro',
    ruleNumber: 27,
    domain: 'Decisão',
    tab: 'decisao',
    kind: 'oportunidade',
    enabled: true,
    minSample: 10,
    minSampleUnit: 'clientes',
    thresholds: { minGapDays: 45 },
    formula: 'intervalo_médio_recompra + prazo_fornecedor > 45 dias',
    ctaLabel: 'Ajustar Cobertura',
    evaluate: (ctx, rule) => {
      const cm = ctx.data.customers_metrics;
      if (cm.repurchase_base < rule.minSample || cm.avg_days_between == null) return null;
      const cycle = cm.avg_days_between + ctx.leadTimeDays;
      if (cycle <= rule.thresholds.minGapDays) return null;
      return {
        title: `Ciclo de giro estimado em ${Math.round(cycle)} dias`,
        summary: `Recompra média de ${cm.avg_days_between}d + prazo de fornecedor de ${ctx.leadTimeDays}d. Calibre a cobertura de compra.`,
        baseLabel: 'Histórico 12m',
        n: cm.repurchase_base,
        impactMonthly: ctx.data.kpis.cost_total * 0.05,
        confidence: 0.72,
        valueSnapshot: cycle,
        onAction: () => ctx.goTab('decisao'),
      };
    },
  },

  // =========================================================================
  // CANAIS / VENDEDORES / UF (28 a 31)
  // =========================================================================
  {
    key: 'canal_margem_ticket_menor',
    ruleNumber: 28,
    domain: 'Canais',
    tab: 'geral',
    kind: 'atencao',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'pedidos',
    thresholds: { minChannelOrders: 10, ticketRatio: 0.8 },
    formula: 'ticket_canal < 0,8 × ticket_geral (n_canal ≥ 10)',
    ctaLabel: 'Ver Canais',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.orders_count < rule.minSample || ctx.data.channels.length < 2) return null;
      const weak = ctx.data.channels
        .filter((c) => c.orders >= rule.thresholds.minChannelOrders && c.avg_ticket < k.avg_ticket * rule.thresholds.ticketRatio)
        .sort((a, b) => a.avg_ticket - b.avg_ticket)[0];
      if (!weak) return null;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        id: `r28-${weak.channel}`,
        title: `Canal ${weak.channel} tem ticket ${pct((1 - weak.avg_ticket / k.avg_ticket) * 100)} menor`,
        summary: `Ticket de ${brl(weak.avg_ticket)} (${weak.orders} ped.) vs média geral ${brl(k.avg_ticket)}. Revise precificação/kits do canal.`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: weak.orders,
        impactMonthly: (k.avg_ticket - weak.avg_ticket) * weak.orders * 0.3 * mf,
        confidence: 0.8,
        valueSnapshot: weak.avg_ticket,
        onAction: () => ctx.goTab('geral'),
      };
    },
  },
  {
    key: 'geral_cancelamento_alto',
    ruleNumber: 29,
    domain: 'Operação',
    tab: 'geral',
    kind: 'problema',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'pedidos',
    thresholds: { maxCancelPct: 15 },
    formula: '(pedidos_cancelados / total_pedidos) × 100 > 15%',
    ctaLabel: 'Ver Pagamentos',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      const total = k.orders_count + k.canceled_count;
      if (total < rule.minSample || k.cancel_rate <= rule.thresholds.maxCancelPct) return null;
      const mf = 30 / Math.max(1, ctx.periodDays);
      return {
        title: `Cancelamento alto: ${pct(k.cancel_rate)} (${k.canceled_count} pedidos)`,
        summary: 'Acima de 15%. Investigue ruptura de estoque, prazo de entrega ou boletos vencidos.',
        baseLabel: `Período ${ctx.periodDays}d`,
        n: total,
        impactMonthly: k.canceled_count * k.avg_ticket * 0.3 * mf,
        confidence: 0.92,
        valueSnapshot: k.cancel_rate,
        onAction: () => ctx.goTab('pagamentos'),
      };
    },
  },
  {
    key: 'uf_promissora',
    ruleNumber: 30,
    domain: 'Vendedores & UF',
    tab: 'vendedores',
    kind: 'oportunidade',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'pedidos',
    thresholds: { minUfOrders: 3, maxUfOrders: 12, ticketMult: 1.2 },
    formula: 'ticket_UF > 1,2 × ticket_geral com 3 ≤ pedidos_UF ≤ 12',
    ctaLabel: 'Ver Estados',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.orders_count < rule.minSample || k.avg_ticket <= 0) return null;
      const uf = ctx.data.by_state
        .filter((s) => s.label !== 'NI' && s.orders >= rule.thresholds.minUfOrders && s.orders <= rule.thresholds.maxUfOrders && s.avg_ticket > k.avg_ticket * rule.thresholds.ticketMult)
        .sort((a, b) => b.avg_ticket - a.avg_ticket)[0];
      if (!uf) return null;
      return {
        id: `r30-${uf.label}`,
        title: `UF promissora: ${uf.label} (ticket ${brl(uf.avg_ticket)})`,
        summary: `${uf.orders} pedido(s) com ticket ${pct((uf.avg_ticket / k.avg_ticket - 1) * 100)} acima da média. Vale teste de campanha regional.`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: uf.orders,
        coveragePct: k.uf_coverage_pct,
        impactMonthly: uf.avg_ticket * 5,
        confidence: 0.7,
        valueSnapshot: uf.avg_ticket,
        onAction: () => ctx.goTab('vendedores'),
      };
    },
  },
  {
    key: 'vend_sem_vendedor_100',
    ruleNumber: 31,
    domain: 'Vendedores & UF',
    tab: 'vendedores',
    kind: 'problema',
    enabled: true,
    minSample: 20,
    minSampleUnit: 'pedidos',
    thresholds: {},
    formula: 'seller_id IS NULL em 100% dos pedidos do período',
    ctaLabel: 'Ver Vendedores',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.orders_count < rule.minSample) return null;
      if (ctx.sellerSummary.length !== 1 || ctx.sellerSummary[0].name !== 'Sem vendedor') return null;
      return {
        title: '100% dos pedidos estão "Sem vendedor" (relatório cego)',
        summary: 'Problema de dado, não de venda: ative atribuição de vendedor no PDV/ERP.',
        baseLabel: `Período ${ctx.periodDays}d`,
        n: k.orders_count,
        coveragePct: 0,
        impactMonthly: 400,
        confidence: 0.99,
        valueSnapshot: k.orders_count,
        onAction: () => ctx.goTab('vendedores'),
      };
    },
  },

  // =========================================================================
  // QUALIDADE DE DADO (32 e 33)
  // =========================================================================
  {
    key: 'qualidade_cobertura_baixa',
    ruleNumber: 32,
    domain: 'Qualidade de Dado',
    tab: 'geral',
    kind: 'atencao',
    enabled: true,
    minSample: 10,
    minSampleUnit: 'pedidos',
    thresholds: { minCoveragePct: 70 },
    formula: 'cobertura(UF | pagamento | custo) < 70% (> 30% faltando)',
    ctaLabel: 'Conferir Base',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (k.orders_count < rule.minSample) return null;
      const missing: string[] = [];
      let worstCov = 100;
      if (k.uf_coverage_pct < rule.thresholds.minCoveragePct) {
        missing.push(`UF (${pct(100 - k.uf_coverage_pct)} sem estado)`);
        worstCov = Math.min(worstCov, k.uf_coverage_pct);
      }
      const unkPay = ctx.paymentPieData.find((p) => p.method === 'Não informado');
      const payCov = unkPay && k.orders_count > 0 ? ((k.orders_count - unkPay.orders) / k.orders_count) * 100 : 100;
      if (payCov < rule.thresholds.minCoveragePct) {
        missing.push(`pagamento (${pct(100 - payCov)} sem forma)`);
        worstCov = Math.min(worstCov, payCov);
      }
      const costCov = k.items_qty > 0 ? Math.max(0, ((k.items_qty - k.no_cost_lines) / k.items_qty) * 100) : 100;
      if (costCov < rule.thresholds.minCoveragePct) {
        missing.push(`custo (${pct(100 - costCov)} sem custo)`);
        worstCov = Math.min(worstCov, costCov);
      }
      if (missing.length === 0) return null;
      return {
        title: `Estou cego em parte da base: falta ${missing[0]}`,
        summary: `Cobertura abaixo de ${rule.thresholds.minCoveragePct}% em ${missing.join(', ')}. Não chuto conclusões onde falta dado.`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: k.orders_count,
        coveragePct: worstCov,
        impactMonthly: 600,
        confidence: 0.97,
        valueSnapshot: worstCov,
        onAction: () => ctx.goTab('produtos'),
      };
    },
  },
  {
    key: 'qualidade_migrado_ativo',
    ruleNumber: 33,
    domain: 'Qualidade de Dado',
    tab: 'geral',
    kind: 'atencao',
    enabled: true,
    minSample: 1,
    minSampleUnit: 'pedidos',
    thresholds: {},
    formula: 'p_include_legacy = true AND legacy_in_range > 0',
    ctaLabel: 'Ver Canais',
    evaluate: (ctx, rule) => {
      const k = ctx.data.kpis;
      if (!ctx.includeLegacy || k.legacy_in_range < rule.minSample) return null;
      return {
        title: `Histórico migrado ATIVO: ${k.legacy_in_range.toLocaleString('pt-BR')} pedido(s)`,
        summary: `${brl(k.legacy_revenue_in_range)} do Bling/Legado estão somados. Toda dica afetada exibe o selo "com migrado".`,
        baseLabel: `Período ${ctx.periodDays}d`,
        n: k.legacy_in_range,
        impactMonthly: undefined,
        confidence: 1,
        valueSnapshot: k.legacy_in_range,
        onAction: () => ctx.goTab('geral'),
      };
    },
  },
  {
    key: 'fin_orcamento_estouro_3m',
    ruleNumber: 34,
    domain: 'Financeiro',
    tab: 'financeiro',
    kind: 'problema',
    enabled: true,
    minSample: 3,
    minSampleUnit: 'titulos',
    thresholds: {},
    formula: 'realizado_categoria > orcamento_mensal em 3 meses consecutivos',
    ctaLabel: 'Abrir Custos e Orçamento',
    evaluate: (ctx, rule) => {
      const list = ctx.budgetOverruns3m ?? [];
      if (list.length === 0) return null;
      const worst = [...list].sort((a, b) => b.totalOver - a.totalOver)[0];
      if (!worst || worst.months.length < 3) return null;
      return {
        id: `r34-${worst.categoria.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        title: `Categoria "${worst.categoria}" estourou 3 meses seguidos (+${brl(worst.totalOver)})`,
        summary: `Meses acima do orçamento: ${worst.months.join(', ')} (${worst.bills.length} conta(s) a pagar no período).`,
        metrics: [`+${brl(worst.totalOver)} acum.`, `${worst.bills.length} conta(s)`],
        baseLabel: 'Previsto × Realizado (3m)',
        n: Math.max(rule.minSample, worst.bills.length),
        impactMonthly: worst.totalOver / 3,
        confidence: 0.94,
        valueSnapshot: worst.totalOver,
        onAction: () => ctx.goTab('financeiro'),
      };
    },
  },
];