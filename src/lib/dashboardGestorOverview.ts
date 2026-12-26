export interface OverviewMetricItem {
  key: 'sales' | 'orders' | 'margin' | 'freight_savings';
  label: string;
  valueText: string;
  isEmpty: boolean;
}

export interface OverviewModuleCard {
  slug: string;
  name: string;
  route: string;
  owned: boolean;
  status: string;
  priceMonthlyCents?: number | null;
}

export const GESTOR_OVERVIEW_COPY = {
  title: 'Seu negócio, em um só Hub',
  primaryCta: 'Acessar Gestor',
  gestorRoute: '/dashboard/modules/gestor',
  emptyPeriodLabel: 'Sem vendas no período',
  ownedSectionTitle: 'Meus módulos',
  shopSectionTitle: 'Conhecer novos módulos',
  secondarySectionTitle: 'Insights do Noah, agenda e apoio',
} as const;

export function formatGestorPeriodMetrics(params: {
  salesCents?: number | null;
  ordersCount?: number | null;
  marginPct?: number | null;
  freightSavingsCents?: number | null;
}): OverviewMetricItem[] {
  const brl = (v: number) => (v / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const hasSales = typeof params.salesCents === 'number' && params.salesCents > 0;
  const hasOrders = typeof params.ordersCount === 'number' && params.ordersCount > 0;
  const hasMargin = typeof params.marginPct === 'number' && Number.isFinite(params.marginPct) && (hasSales || params.marginPct !== 0);
  const hasFreight = typeof params.freightSavingsCents === 'number' && params.freightSavingsCents > 0;

  return [
    { key: 'sales', label: 'Vendas', valueText: hasSales ? brl(params.salesCents!) : GESTOR_OVERVIEW_COPY.emptyPeriodLabel, isEmpty: !hasSales },
    { key: 'orders', label: 'Pedidos', valueText: hasOrders ? String(params.ordersCount) : GESTOR_OVERVIEW_COPY.emptyPeriodLabel, isEmpty: !hasOrders },
    { key: 'margin', label: 'Lucro / margem', valueText: hasMargin ? `${params.marginPct!.toFixed(1).replace('.', ',')}%` : GESTOR_OVERVIEW_COPY.emptyPeriodLabel, isEmpty: !hasMargin },
    { key: 'freight_savings', label: 'Economia de frete', valueText: hasFreight ? brl(params.freightSavingsCents!) : GESTOR_OVERVIEW_COPY.emptyPeriodLabel, isEmpty: !hasFreight },
  ];
}

export function partitionOverviewModules(items: OverviewModuleCard[]) {
  const visible = items.filter((m) => m.status !== 'hidden' && m.status !== 'coming_soon');
  const owned = visible
    .filter((m) => m.owned || m.slug === 'gestor')
    .sort((a, b) => (a.slug === 'gestor' ? -1 : b.slug === 'gestor' ? 1 : a.name.localeCompare(b.name)));
  const available = visible
    .filter((m) => !m.owned && m.slug !== 'gestor' && (m.priceMonthlyCents ?? 0) > 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  return { owned, available };
}
