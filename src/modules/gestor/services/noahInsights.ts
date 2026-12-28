import {
  NOAH_RULES_CATALOG,
  type NoahRuleContext,
  type NoahRuleDefinition,
  type NoahRuleOverride,
  type NoahTab,
} from './noahRulesCatalog';
import type { NoahAffectedItem, NoahTip } from '../components/DicaDoNoahCard';

export interface DismissEntry {
  reason: 'done' | 'later';
  dismissedAt: number;
  valueSnapshot?: number;
}

const DISMISS_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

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
    if (change > 0.2) return false;
  }
  return true;
}

export function loadNoahRuleOverrides(storeId?: string | null): Record<string, NoahRuleOverride> {
  try {
    const raw = localStorage.getItem(`sll_noah_rules_cfg_${storeId || 'default'}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveNoahRuleOverrides(
  storeId: string | null | undefined,
  overrides: Record<string, NoahRuleOverride>,
): void {
  try {
    localStorage.setItem(`sll_noah_rules_cfg_${storeId || 'default'}`, JSON.stringify(overrides));
  } catch {
    /* ignora */
  }
}

export function resolveNoahCatalog(
  overrides: Record<string, NoahRuleOverride> = {},
): NoahRuleDefinition[] {
  return NOAH_RULES_CATALOG.map((rule) => {
    const ov = overrides[rule.key];
    if (!ov) return rule;
    return {
      ...rule,
      enabled: typeof ov.enabled === 'boolean' ? ov.enabled : rule.enabled,
      minSample: typeof ov.minSample === 'number' && ov.minSample >= 1 ? ov.minSample : rule.minSample,
      thresholds: ov.thresholds ? { ...rule.thresholds, ...ov.thresholds } : rule.thresholds,
    };
  });
}

function enrichTip(tip: NoahTip, ctx: NoahRuleContext): NoahTip {
  const { data } = ctx;
  let plainExplanation = 'Comparamos os pedidos e cadastros do período selecionado aplicando os critérios mínimos de amostra para evitar alarmes falsos.';
  let whyItMatters =
    tip.impactMonthly > 0
      ? `Agir sobre este ponto tem potencial estimado de cerca de ${brl(tip.impactMonthly)}/mês no resultado da loja.`
      : 'Corrigir este ponto melhora a confiabilidade dos números e decisões diárias.';
  let steps: string[] = [
    'Confira os números e a base exibida no selo acima.',
    'Abra a área correspondente usando o botão abaixo.',
    'Aplique o ajuste e acompanhe a evolução na próxima semana.',
  ];
  let affectedItems: NoahAffectedItem[] | undefined;
  let affectedCapNote: string | undefined;
  let fixRoute: string | undefined;
  let fixLabel: string | undefined;

  switch (tip.ruleNumber) {
    case 1:
    case 2:
    case 3:
    case 4:
    case 5:
      plainExplanation = 'Avaliamos o valor médio dos pedidos e o frete cobrado em cada região ou modalidade, considerando apenas locais com volume suficiente de envios.';
      steps = [
        'Acesse Configurações > Fretes ou a aba Fretes dos Relatórios.',
        'Compare o frete médio com o ticket médio da região destacada.',
        'Ajuste a tabela regional ou o valor mínimo para frete grátis.',
      ];
      fixRoute = '/dashboard/modules/gestor/relatorios?aba=fretes';
      fixLabel = 'Abrir aba Fretes';
      break;

    case 6:
    case 7:
    case 8:
    case 9:
    case 10:
      plainExplanation = 'Cruzamos o volume de vendas por forma de pagamento, parcelas de cartão de crédito e taxas efetivamente descontadas no período.';
      steps = [
        'Revise a tabela completa de parcelas (1× a 12×) na aba Pagamentos.',
        'Compare a taxa média do cartão com o desconto à vista oferecido no Pix.',
        'Configure lembrete antes do vencimento para boletos pendentes.',
      ];
      fixRoute = '/dashboard/modules/gestor/relatorios?aba=pagamentos';
      fixLabel = 'Abrir aba Pagamentos';
      break;

    case 11:
    case 12:
    case 13:
      plainExplanation = 'Comparamos o ticket médio dos pedidos que usaram desconto contra os pedidos vendidos no preço cheio.';
      steps = [
        'Identifique os cupons ou campanhas ativos no período.',
        'Defina um valor mínimo de compra maior para liberar o desconto.',
        'Revise produtos com margem negativa antes de repetir a oferta.',
      ];
      break;

    case 14: {
      const hits = data.abc_curve.filter((i) => i.coverage_days != null && i.coverage_days > 0 && i.coverage_days < ctx.leadTimeDays);
      plainExplanation = `Calculamos quantos dias o estoque atual dura no ritmo de vendas recente e comparamos com o prazo de reposição (${ctx.leadTimeDays} dias).`;
      steps = [
        'Confira os itens abaixo que podem zerar antes da entrega do fornecedor.',
        'Ajuste o prazo ou a cobertura desejada na aba Decisão.',
        'Emita o pedido de compra para evitar perder vendas.',
      ];
      affectedItems = hits.slice(0, 50).map((i) => ({
        id: i.sku,
        label: i.name,
        meta: `SKU ${i.sku} · Estoque: ${i.stock_qty} un · Cob.: ${i.coverage_days}d`,
        value: brl(i.revenue),
        editHref: `/dashboard/modules/gestor/produtos?busca=${encodeURIComponent(i.sku)}`,
        editLabel: 'Editar',
      }));
      fixRoute = '/dashboard/modules/gestor/compras';
      fixLabel = 'Ir para Compras';
      break;
    }

    case 15:
      plainExplanation = ctx.hasPlaceholderStock
        ? 'O valor parado em estoque está muito desproporcional ao faturamento do período. Antes de liquidar, vale conferir se existem saldos de teste ou placeholder cadastrados.'
        : 'Listamos produtos com estoque positivo que não registram venda há mais de 60 dias.';
      steps = ctx.hasPlaceholderStock
        ? [
            'Abra a lista de produtos afetados abaixo e confira os saldos mais altos.',
            'Corrija quantidades ou custos de cadastro que forem apenas placeholder.',
            'Só depois disso planeje promoções de queima de estoque.',
          ]
        : [
            'Revise a lista de itens parados abaixo.',
            'Crie kits, combos ou campanhas direcionadas para girar o capital.',
            'Evite recomprar esses itens até normalizar o giro.',
          ];
      affectedItems = data.dead_stock.map((d) => ({
        id: d.sku,
        label: d.name,
        meta: `SKU ${d.sku} · Saldo: ${d.stock_qty} un · ${d.days_without_sale != null ? `${d.days_without_sale}d s/ venda` : 'Sem venda'}`,
        value: brl(d.stock_value),
        editHref: `/dashboard/modules/gestor/produtos?busca=${encodeURIComponent(d.sku)}`,
        editLabel: 'Editar',
      }));
      if (data.dead_stock.length >= 50) {
        affectedCapNote = 'Mostrando os 50 primeiros itens de maior valor parado (pode haver mais na base).';
      }
      fixRoute = '/dashboard/modules/gestor/produtos?aba=estoque';
      fixLabel = 'Abrir Estoque';
      break;

    case 16:
      plainExplanation = 'Identificamos produtos com saldo menor que zero no cadastro de estoque. Isso distorce a cobertura em dias e o valor total imobilizado.';
      whyItMatters = 'Estoque negativo reduz a confiança de todos os relatórios de compra, giro e ruptura.';
      steps = [
        'Clique em "Editar" na linha do produto para abrir o cadastro.',
        'Confira a contagem física e dê entrada no saldo correto.',
        'Revise se há vendas sem baixa ou ajustes duplicados.',
      ];
      affectedItems = data.negative_stock.map((n) => ({
        id: n.sku,
        label: n.name,
        meta: `SKU ${n.sku}${n.category ? ` · ${n.category}` : ''}`,
        value: `${n.stock_qty} un`,
        editHref: `/dashboard/modules/gestor/produtos?busca=${encodeURIComponent(n.sku)}`,
        editLabel: 'Corrigir',
      }));
      if (data.negative_stock.length >= 50) {
        affectedCapNote = 'Mostrando os 50 saldos mais negativos (pode haver mais itens).';
      }
      fixRoute = '/dashboard/modules/gestor/produtos?aba=estoque';
      fixLabel = 'Ir para Estoque';
      break;

    case 17: {
      const lowA = data.abc_curve.filter((i) => i.abc_class === 'A' && i.coverage_days != null && i.coverage_days < 15);
      plainExplanation = 'Estes produtos estão na Classe A (os que mais geram receita) e têm menos de 15 dias de estoque no ritmo atual de vendas.';
      steps = [
        'Priorize a reposição destes itens antes de qualquer outra compra.',
        'Confira se já existe pedido em aberto com o fornecedor.',
        'Se a entrega demorar, ajuste o ritmo de anúncio para evitar ruptura.',
      ];
      affectedItems = lowA.slice(0, 50).map((i) => ({
        id: i.sku,
        label: i.name,
        meta: `SKU ${i.sku} · Saldo: ${i.stock_qty} un · Cob.: ${i.coverage_days}d`,
        value: brl(i.revenue),
        editHref: `/dashboard/modules/gestor/produtos?busca=${encodeURIComponent(i.sku)}`,
        editLabel: 'Editar',
      }));
      fixRoute = '/dashboard/modules/gestor/compras';
      fixLabel = 'Ir para Compras';
      break;
    }

    case 18: {
      const noCost = data.abc_curve.filter((i) => !i.has_cost);
      plainExplanation = 'Alguns produtos vendidos no período estão com custo zero no cadastro. Eles aparecem como "sem custo" para nunca inflar a margem para 100%.';
      steps = [
        'Abra os itens abaixo pelo link "Editar".',
        'Preencha o custo real do produto ou da variação.',
        'Atualize os relatórios para destravar a margem e o lucro reais.',
      ];
      affectedItems = noCost.slice(0, 50).map((i) => ({
        id: i.sku,
        label: i.name,
        meta: `SKU ${i.sku} · ${i.qty} un vendida(s)`,
        value: brl(i.revenue),
        editHref: `/dashboard/modules/gestor/produtos?busca=${encodeURIComponent(i.sku)}`,
        editLabel: 'Cadastrar custo',
      }));
      if (noCost.length > 50) {
        affectedCapNote = `Mostrando os 50 primeiros de ${noCost.length} itens sem custo.`;
      }
      fixRoute = '/dashboard/modules/gestor/produtos';
      fixLabel = 'Ir para Produtos';
      break;
    }

    case 19:
    case 20:
    case 21:
    case 22: {
      const risk = data.rfv.filter((r) => r.segment === 'Em Risco').slice(0, 30);
      plainExplanation = 'Analisamos há quanto tempo cada cliente comprou, quantas vezes voltou e quanto já gastou no histórico disponível.';
      steps = [
        'Use o mapa de blocos na aba Clientes & RFV para filtrar o segmento.',
        'Exporte a lista ou chame no WhatsApp com uma mensagem personalizada.',
        'Acompanhe a taxa de retorno em 30 e 60 dias.',
      ];
      if (tip.ruleNumber === 19 && risk.length > 0) {
        affectedItems = risk.map((r) => ({
          id: r.customer_id,
          label: r.name,
          meta: `${r.uf === 'NI' ? 'UF não inf.' : r.uf} · ${r.recency_days}d sem comprar · ${r.frequency} ped.`,
          value: brl(r.monetary),
        }));
      }
      break;
    }

    case 25:
      plainExplanation = 'Somamos os títulos a receber em aberto com vencimento há mais de 30 dias, separados por faixa de atraso.';
      steps = [
        'Abra o Contas a Receber e filtre pelos títulos vencidos mais antigos.',
        'Acione o cliente com a 2ª via do boleto ou chave Pix.',
        'Dê baixa imediatamente após o pagamento para manter o aging real.',
      ];
      fixRoute = '/dashboard/modules/gestor/contas-a-receber';
      fixLabel = 'Abrir Contas a Receber';
      break;

    case 31:
      plainExplanation = 'Nenhum pedido do período teve um vendedor vinculado. Isso é um ajuste de operação, não significa ausência de vendas.';
      steps = [
        'Verifique nas configurações do PDV/ERP se a seleção de vendedor está ativa.',
        'Oriente a equipe a registrar o vendedor ao lançar ou finalizar cada venda.',
      ];
      break;

    case 32:
      plainExplanation = 'Mais de 30% dos pedidos do período estão sem UF, forma de pagamento ou custo preenchido. Quando falta dado, o Noah prefere avisar em vez de chutar.';
      steps = [
        'Confira os cadastros de endereço, pagamento e custo dos produtos.',
        'Revise os vínculos das integrações de pedidos para evitar campos vazios.',
      ];
      break;

    case 33:
      plainExplanation = 'Você ativou a opção de incluir o histórico migrado do Bling/Legado. Por isso os valores e porcentagens somam vendas antigas junto com as nativas.';
      steps = [
        'Desmarque "Incluir histórico migrado (Bling)" no topo para ver apenas o período nativo.',
        'Sempre confira o selo de base antes de comparar metas ou comissões.',
      ];
      break;

    case 34: {
      const worst = (ctx.budgetOverruns3m ?? []).sort((a, b) => b.totalOver - a.totalOver)[0];
      plainExplanation = 'Cruzamos o orçamento mensal cadastrado em Custos e Orçamento com as contas a pagar dos últimos 3 meses fechados/atuais.';
      whyItMatters = worst
        ? `Esta categoria passou do orçamento em 3 meses seguidos, acumulando ${brl(worst.totalOver)} acima do previsto.`
        : 'Estouro recorrente por 3 meses indica necessidade de renegociar contratos ou recalibrar o orçamento mensal.';
      steps = [
        'Confira a lista de contas a pagar abaixo que causaram o estouro nos 3 meses.',
        'Identifique se houve aumento pontual (ex.: bandeira tarifária) ou recorrente.',
        'Atualize o valor previsto em Financeiro > Custos e Orçamento ou renegocie o fornecedor.',
      ];
      if (worst) {
        affectedItems = worst.bills.slice(0, 50).map((b) => ({
          id: b.id,
          label: b.pessoa_nome || 'Conta a pagar',
          meta: `Venc.: ${b.data_vencimento} · Prev.: ${brl(b.valor_previsto)} · Pago: ${brl(b.valor_pago)}`,
          value: b.diff > 0 ? `+${brl(b.diff)}` : brl(b.diff),
          editHref: '/dashboard/modules/gestor/contas-a-pagar',
          editLabel: 'Ver conta',
        }));
      }
      fixRoute = '/dashboard/modules/gestor/custos-e-orcamento';
      fixLabel = 'Abrir Custos e Orçamento';
      break;
    }

    default:
      break;
  }

  return {
    ...tip,
    plainExplanation,
    whyItMatters,
    steps,
    affectedItems,
    affectedCapNote,
    fixRoute,
    fixLabel,
  };
}

export type BuildNoahInput = NoahRuleContext & {
  overrides?: Record<string, NoahRuleOverride>;
  dismissed?: Record<string, DismissEntry>;
};

export interface NoahInsightsResult {
  byTab: Record<NoahTab, NoahTip[]>;
  allActive: NoahTip[];
  allDismissed: NoahTip[];
}

export function buildNoahInsightsBundle(inp: BuildNoahInput): NoahInsightsResult {
  const catalog = resolveNoahCatalog(inp.overrides);
  const dismissed = inp.dismissed ?? {};
  const allActive: NoahTip[] = [];
  const allDismissed: NoahTip[] = [];

  for (const rule of catalog) {
    if (!rule.enabled) continue;
    const hit = rule.evaluate(inp, rule);
    if (!hit) continue;
    if (hit.n < rule.minSample) continue;

    // Guardrail: não disparar alerta comercial sobre valor zero (exceto qualidade de dado)
    if (
      rule.domain !== 'Qualidade de Dado' &&
      rule.ruleNumber !== 16 &&
      rule.ruleNumber !== 18 &&
      rule.ruleNumber !== 31 &&
      hit.valueSnapshot === 0 &&
      hit.impactMonthly <= 0
    ) {
      continue;
    }

    const baseTip: NoahTip = {
      id: hit.id ?? `rule-${rule.ruleNumber}-${rule.key}`,
      ruleNumber: rule.ruleNumber,
      tab: rule.tab,
      kind: hit.kindOverride ?? rule.kind,
      title: hit.title,
      summary: hit.summary,
      metrics: hit.metrics,
      formula: rule.formula,
      baseLabel: inp.includeLegacy ? String(hit.baseLabel || '').replace(/Período\s+\d+d/gi, 'Histórico acumulado') : hit.baseLabel,
      n: hit.n,
      coveragePct: hit.coveragePct,
      includeLegacy: inp.includeLegacy,
      impactMonthly: Math.max(0, hit.impactMonthly),
      confidence: Math.min(1, Math.max(0, hit.confidence)),
      valueSnapshot: hit.valueSnapshot,
      ctaLabel: rule.ctaLabel,
      onAction: hit.onAction,
    };

    // === GUARDRAIL DE VERDADE (R4) ===
    // 1) Nunca transformar saldo acumulado (inadimplência) em impacto "/mês"
    if (rule.ruleNumber === 25) {
      baseTip.suppressImpact = true;
      baseTip.impactMonthly = 0;
      if (inp.includeLegacy) {
        baseTip.kind = 'atencao';
        baseTip.suspectData = true;
        baseTip.suspectReason = 'Base migrada não conferida — confira títulos legados antes de cobrar.';
        baseTip.title = `Qualidade de dado: conferir títulos vencidos (${brl(hit.valueSnapshot ?? 0)})`;
      } else {
        baseTip.suspectData = false;
      }
    }
    // 2) Encalhados sobre estoque placeholder/suspeito viram dica de qualidade de dado sem "/mês"
    if (rule.ruleNumber === 15 && inp.hasPlaceholderStock) {
      baseTip.kind = 'atencao';
      baseTip.suspectData = true;
      baseTip.suspectReason = 'Saldo-placeholder detectado (valor em estoque desproporcional ao faturamento).';
      baseTip.suppressImpact = true;
      baseTip.impactMonthly = 0;
      baseTip.title = `Qualidade de dado: conferir ${hit.n} item(ns) com saldo elevado`;
    }
    // 3) Estoque negativo é sempre qualidade de dado (sem impacto "/mês" inventado)
    if (rule.ruleNumber === 16) {
      baseTip.suspectData = true;
      baseTip.suspectReason = 'Saldo negativo exige ajuste físico antes de usar cobertura/ruptura.';
      baseTip.suppressImpact = true;
      baseTip.impactMonthly = 0;
    }
    // 4) Quando histórico migrado está ativo, nenhuma dica exibe "/mês" inflado ou manchete de encalhados
    if (inp.includeLegacy) {
      if (rule.ruleNumber === 15) {
        baseTip.kind = 'atencao';
        baseTip.suspectData = true;
        baseTip.suspectReason = baseTip.suspectReason || 'Amostra inclui dados migrados/saldo elevado ainda não conferidos.';
        baseTip.suppressImpact = true;
        baseTip.impactMonthly = 0;
        baseTip.title = `Qualidade de dado: conferir ${hit.n} item(ns) com saldo elevado`;
      } else if (baseTip.impactMonthly > 0) {
        baseTip.suppressImpact = true;
        baseTip.impactMonthly = 0;
        if ([14, 16, 17, 25].includes(rule.ruleNumber)) {
          baseTip.suspectData = true;
          baseTip.suspectReason = baseTip.suspectReason || 'Amostra inclui dados migrados ainda não conferidos.';
        }
      }
    }

    const enriched = enrichTip(baseTip, inp);
    if (enriched.suppressImpact) {
      enriched.whyItMatters = 'Conferir e sanear estes registros antes de tomar decisão financeira evita alarmes falsos e distorção de caixa/margem.';
    }
    if (isTipDismissed(enriched, dismissed)) {
      allDismissed.push(enriched);
    } else {
      allActive.push(enriched);
    }
  }

  // Ordenar por impacto × confiança (decrescente)
  allActive.sort((a, b) => b.impactMonthly * b.confidence - a.impactMonthly * a.confidence);
  allDismissed.sort((a, b) => b.impactMonthly - a.impactMonthly);

  // Top 3 na faixa compacta da Visão Geral; em cada aba, prioriza regras ainda não exibidas na Geral
  // e, se a aba ficar vazia, exibe a própria regra da aba (interpretando o dado local) para nenhuma aba ficar com zero.
  const geral = allActive.slice(0, 3);
  const usedInGeral = new Set(geral.map((t) => t.id));
  const pickForTab = (t: NoahTab): NoahTip[] => {
    const tabAll = allActive.filter((x) => x.tab === t);
    const fresh = tabAll.filter((x) => !usedInGeral.has(x.id));
    if (fresh.length > 0) return fresh;
    if (tabAll.length > 0) return tabAll.slice(0, 3);
    // Fallback honesto interpretando a base da própria aba quando nenhuma regra passou do gatilho
    const k = inp.data.kpis;
    const baseLabel = `Período ${inp.periodDays}d`;
    const fb: Record<NoahTab, { title: string; summary: string; rule: number }> = {
      geral: { title: 'Operação acompanhada', summary: `${k.orders_count} pedido(s) válidos no período selecionado.`, rule: 32 },
      fretes: { title: `Frete em ${k.revenue > 0 ? ((k.shipping_total / k.revenue) * 100).toFixed(1) : '0'}% da receita`, summary: `${k.orders_with_shipping} pedido(s) com frete informado (${k.shipping_coverage_pct.toFixed(1)}% de cobertura).`, rule: 1 },
      pagamentos: { title: `Taxas em ${k.revenue > 0 ? ((k.fees_total / k.revenue) * 100).toFixed(1) : '0'}% da receita`, summary: `${k.orders_count} pedido(s) distribuídos nas formas de pagamento ativas.`, rule: 9 },
      descontos: { title: inp.data.discounts_summary.with_discount_orders > 0 ? `Desconto médio de ${inp.data.discounts_summary.avg_discount_pct.toFixed(1)}%` : 'Sem descontos no período', summary: `${inp.data.discounts_summary.with_discount_orders} pedido(s) c/ desconto vs ${inp.data.discounts_summary.without_discount_orders} s/ desconto.`, rule: 11 },
      financeiro: { title: inp.data.finance.summary.overdue_receivable > 0 ? `Atenção a receber vencido` : 'Contas a receber em dia', summary: `${inp.data.finance.summary.overdue_receivable_count} título(s) vencido(s) em aberto no cadastro financeiro.`, rule: 25 },
      clientes: { title: `${inp.data.rfv.length} cliente(s) na base RFV`, summary: 'Clique em um bloco do mapa para filtrar e acionar o segmento.', rule: 20 },
      produtos: { title: `${inp.data.abc_curve.length} item(ns) ativos na Curva ABC`, summary: `${k.no_cost_lines} item(ns) sem custo cadastrado no período.`, rule: 18 },
      vendedores: { title: `${inp.sellerSummary.length} vendedor(es) no período`, summary: `Cobertura de UF em ${k.uf_coverage_pct.toFixed(1)}% dos pedidos válidos.`, rule: 31 },
      decisao: { title: 'Premissas prontas para simulação', summary: 'Ajuste custo fixo, imposto e prazo de fornecedor para recalcular PE e compras.', rule: 23 },
    };
    const info = fb[t];
    return [{
      id: `tab-info-${t}`,
      ruleNumber: info.rule,
      tab: t,
      kind: 'conquista',
      title: info.title,
      summary: info.summary,
      formula: 'Leitura direta dos dados da aba no período selecionado.',
      plainExplanation: 'Nenhuma regra de alerta ou oportunidade atingiu o limiar mínimo nesta aba, então o Noah resume o status atual da base.',
      baseLabel,
      n: k.orders_count,
      coveragePct: t === 'fretes' ? k.shipping_coverage_pct : t === 'vendedores' ? k.uf_coverage_pct : null,
      includeLegacy: inp.includeLegacy,
      impactMonthly: 0,
      confidence: 0.7,
    }];
  };

  const byTab: Record<NoahTab, NoahTip[]> = {
    geral,
    fretes: pickForTab('fretes'),
    pagamentos: pickForTab('pagamentos'),
    descontos: pickForTab('descontos'),
    financeiro: pickForTab('financeiro'),
    clientes: pickForTab('clientes'),
    produtos: pickForTab('produtos'),
    vendedores: pickForTab('vendedores'),
    decisao: pickForTab('decisao'),
  };

  return { byTab, allActive, allDismissed };
}

export function buildNoahInsights(inp: BuildNoahInput): Record<NoahTab, NoahTip[]> {
  return buildNoahInsightsBundle(inp).byTab;
}

