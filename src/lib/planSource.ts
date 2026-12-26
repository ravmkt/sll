export type BillingCycleKey = 'monthly' | 'semiannual' | 'annual';

export interface GestorLimitsSummary {
  users: number | null;
  storageGb: number | null;
  noahCredits: number | null;
  ordersPerMonth: number | null;
  nfeQuota: number | null;
  cnpjs: number | null;
}

export interface PlanPriceSource {
  price_monthly_cents?: number | null;
  price_semiannual_cents?: number | null;
  price_annual_cents?: number | null;
  limits_config?: Record<string, unknown> | null;
}

export function normalizeCents(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

export function getCycleCents(plan: PlanPriceSource, cycle: BillingCycleKey): number {
  const monthly = normalizeCents(plan.price_monthly_cents);
  const semiannual = normalizeCents(plan.price_semiannual_cents);
  const annual = normalizeCents(plan.price_annual_cents);

  if (cycle === 'annual') return annual > 0 ? annual : monthly * 12;
  if (cycle === 'semiannual') return semiannual > 0 ? semiannual : monthly * 6;
  return monthly;
}

export function normalizeAddonMonthlyReais(rawPrice: unknown): number {
  const n = Number(rawPrice ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n;
}

function readNum(cfg: Record<string, unknown>, keys: string[]): number | null {
  for (const k of keys) {
    const v = cfg[k];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
    if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) && Number(v) > 0) {
      return Number(v);
    }
  }
  return null;
}

export function extractGestorCostLimits(limitsConfig: unknown): GestorLimitsSummary {
  const cfg = (limitsConfig && typeof limitsConfig === 'object' ? limitsConfig : {}) as Record<string, unknown>;
  return {
    users: readNum(cfg, ['users', 'max_users', 'usuarios']),
    storageGb: readNum(cfg, ['storage_gb', 'storageGb', 'armazenamento_gb']),
    noahCredits: readNum(cfg, ['noah_credits', 'ai_credits', 'creditos_noah']),
    ordersPerMonth: readNum(cfg, ['orders_per_month', 'max_orders', 'pedidos_mes']),
    nfeQuota: readNum(cfg, ['nfe_quota', 'nfe_limit', 'franquia_nfe']),
    cnpjs: readNum(cfg, ['cnpjs', 'max_cnpjs', 'companies']),
  };
}
