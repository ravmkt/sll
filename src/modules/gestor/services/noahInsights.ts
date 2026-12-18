import {
  NOAH_RULES_CATALOG,
  type NoahRuleContext,
  type NoahRuleDefinition,
  type NoahRuleOverride,
  type NoahTab,
} from './noahRulesCatalog';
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

export type BuildNoahInput = NoahRuleContext & {
  overrides?: Record<string, NoahRuleOverride>;
  dismissed?: Record<string, DismissEntry>;
};

export function buildNoahInsights(inp: BuildNoahInput): Record<NoahTab, NoahTip[]> {
  const catalog = resolveNoahCatalog(inp.overrides);
  const dismissed = inp.dismissed ?? {};
  const evaluated: NoahTip[] = [];

  for (const rule of catalog) {
    if (!rule.enabled) continue;
    const hit = rule.evaluate(inp, rule);
    if (!hit) continue;
    // Garantia central: abaixo da amostra mínima a dica NÃO aparece
    if (hit.n < rule.minSample) continue;

    const tip: NoahTip = {
      id: hit.id ?? `rule-${rule.ruleNumber}-${rule.key}`,
      ruleNumber: rule.ruleNumber,
      tab: rule.tab,
      kind: hit.kindOverride ?? rule.kind,
      title: hit.title,
      summary: hit.summary,
      metrics: hit.metrics,
      formula: rule.formula,
      baseLabel: hit.baseLabel,
      n: hit.n,
      coveragePct: hit.coveragePct,
      includeLegacy: inp.includeLegacy,
      impactMonthly: Math.max(0, hit.impactMonthly),
      confidence: Math.min(1, Math.max(0, hit.confidence)),
      valueSnapshot: hit.valueSnapshot,
      ctaLabel: rule.ctaLabel,
      onAction: hit.onAction,
    };

    if (!isTipDismissed(tip, dismissed)) {
      evaluated.push(tip);
    }
  }

  // Ordenar por impacto × confiança (decrescente)
  evaluated.sort((a, b) => b.impactMonthly * b.confidence - a.impactMonthly * a.confidence);

  // Top 3-5 no topo da Visão Geral
  const geral = evaluated.slice(0, 5);
  const usedInGeral = new Set(geral.map((t) => t.id));

  // O restante distribuído nas abas, SEM repetir a mesma dica em duas abas
  const remaining = evaluated.filter((t) => !usedInGeral.has(t.id));

  return {
    geral,
    fretes: remaining.filter((t) => t.tab === 'fretes'),
    pagamentos: remaining.filter((t) => t.tab === 'pagamentos'),
    descontos: remaining.filter((t) => t.tab === 'descontos'),
    financeiro: remaining.filter((t) => t.tab === 'financeiro'),
    clientes: remaining.filter((t) => t.tab === 'clientes'),
    produtos: remaining.filter((t) => t.tab === 'produtos'),
    vendedores: remaining.filter((t) => t.tab === 'vendedores'),
    decisao: remaining.filter((t) => t.tab === 'decisao'),
  };
}
