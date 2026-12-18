import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export interface ReportsFilters {
  from: string | null;
  to: string | null;
  channel?: string;
  state?: string;
  payment?: string;
  seller?: string;
  includeLegacy?: boolean;
}

export interface GeoShippingRow {
  label: string;
  region?: string;
  uf?: string;
  orders: number;
  orders_with_shipping: number;
  revenue: number;
  shipping_total: number;
  avg_shipping: number | null;
  shipping_pct: number;
  avg_ticket: number;
}

export interface RfvCustomer {
  customer_id: string;
  name: string;
  phone: string;
  email: string;
  uf: string;
  origin: string;
  has_legacy_order?: boolean;
  recency_days: number;
  frequency: number;
  monetary: number;
  r_score: number;
  f_score: number;
  m_score: number;
  segment: string;
}

export interface FinanceAgingRow {
  bucket: string;
  ord: number;
  rec_count: number;
  rec_amount: number;
  pay_count: number;
  pay_amount: number;
}

export interface Reports360Data {
  kpis: {
    orders_count: number;
    canceled_count: number;
    cancel_rate: number;
    revenue: number;
    interest_total: number;
    items_qty: number;
    no_cost_lines: number;
    avg_ticket: number;
    customers_count: number;
    recurring_customers: number;
    recurring_rate: number;
    cost_total: number;
    gross_profit: number;
    net_profit: number;
    shipping_total: number;
    orders_with_shipping: number;
    shipping_pct: number;
    avg_shipping: number | null;
    free_shipping_count: number;
    promo_shipping_count: number;
    promo_shipping_cost: number;
    promo_shipping_revenue: number;
    discount_total: number;
    fees_total: number;
    uf_known_count: number;
    uf_coverage_pct: number;
    shipping_coverage_pct: number;
    include_legacy: boolean;
    period_days: number;
    legacy_in_range: number;
    legacy_revenue_in_range: number;
    has_comparison: boolean;
    prev_orders_count: number;
    prev_revenue: number;
    prev_items_qty: number;
    prev_gross_profit: number;
    prev_net_profit: number;
    prev_recurring_rate: number;
    prev_avg_ticket: number;
    prev_cancel_rate: number;
  };
  shipping_subsidy: {
    labeled_orders: number;
    unlabeled_orders: number;
    charged_on_labeled: number | null;
    real_label_cost: number | null;
    subsidy_total: number | null;
  };
  boleto_funnel: {
    issued: number;
    paid: number;
    expired: number;
    canceled: number;
    expired_or_canceled: number;
    pending: number;
    pending_amount: number;
  };
  interest_split: {
    no_interest_count: number;
    no_interest_total: number;
    with_interest_count: number;
    with_interest_total: number;
    total_interest: number;
  };
  discounts_summary: {
    with_discount_orders: number;
    without_discount_orders: number;
    with_discount_revenue: number;
    without_discount_revenue: number;
    with_discount_ticket: number;
    without_discount_ticket: number;
    total_discount: number;
    avg_discount_pct: number;
  };
  stock_summary: { positive_skus: number; negative_skus: number; total_stock_value: number };
  finance: {
    summary: {
      receivable_total: number;
      payable_total: number;
      overdue_receivable: number;
      overdue_receivable_count: number;
      overdue_payable: number;
      overdue_payable_count: number;
      next7_receivable: number;
      next7_payable: number;
    };
    aging: FinanceAgingRow[];
    monthly: { month: string; inflows: number; outflows: number }[];
  };
  customers_metrics: {
    ltv_avg: number;
    avg_days_between: number | null;
    repurchase_base: number;
    repurchase_30_count: number;
    repurchase_60_count: number;
    repurchase_90_count: number;
    repurchase_30_pct: number;
    repurchase_60_pct: number;
    repurchase_90_pct: number;
  };
  daily_series: { date: string; orders: number; revenue: number; moving_avg_7d: number }[];
  payment_methods: { method: string; orders: number; total: number; avg_ticket: number }[];
  installments_dist: { installments: number; payments: number; orders: number; total: number; fees: number; interest: number }[];
  channels: { channel: string; is_legacy: boolean; orders: number; total: number; avg_ticket: number; shipping_total: number }[];
  by_region: GeoShippingRow[];
  by_state: GeoShippingRow[];
  by_city: GeoShippingRow[];
  shipping_by_provider: {
    provider: string;
    orders: number;
    orders_with_shipping: number;
    total: number;
    avg_shipping: number | null;
    revenue: number;
    shipping_pct: number;
    avg_delivery_days: number | null;
    delay_pct: number | null;
    cost_per_kg: number | null;
  }[];
  ticket_hist: { bucket: string; ord: number; orders: number; revenue: number }[];
  top_products: {
    sku: string; name: string; category?: string; image_url?: string; stock_qty: number;
    qty: number; revenue: number; cost: number; has_cost?: boolean;
    profit: number | null; margin_pct: number | null; coverage_days: number | null;
  }[];
  abc_curve: {
    sku: string; name: string; category?: string; image_url?: string; stock_qty: number;
    qty: number; revenue: number; cost: number; has_cost?: boolean;
    profit: number | null; margin_pct: number | null; coverage_days: number | null;
    share_pct: number; cumulative_pct: number; abc_class: 'A' | 'B' | 'C';
  }[];
  dead_stock: { sku: string; name: string; category?: string; image_url?: string; stock_qty: number; stock_value: number; days_without_sale: number | null }[];
  negative_stock: { sku: string; name: string; category?: string; image_url?: string; stock_qty: number }[];
  rupture_risk: { sku: string; name: string; category?: string; image_url?: string; stock_qty: number; qty: number; revenue: number }[];
  negative_margin: { sku: string; name: string; category?: string; image_url?: string; stock_qty: number; qty: number; revenue: number; cost: number; profit: number; margin_pct: number }[];
  annual_monthly: { month: string; orders: number; revenue: number; gross_profit: number; net_profit: number }[];
  sellers_month: { month: string; seller_key: string; orders: number; revenue: number }[];
  new_rec_month: { month: string; new_orders: number; recurring_orders: number }[];
  rfv: RfvCustomer[];
  facets: { channels: string[]; states: string[]; payments: string[] };
  reconciliation: {
    region_sum_orders: number;
    region_sum_revenue: number;
    payment_sum_orders: number;
    payment_sum_total: number;
  };
}

export const EMPTY_REPORTS_360: Reports360Data = {
  kpis: {
    orders_count: 0, canceled_count: 0, cancel_rate: 0, revenue: 0, interest_total: 0,
    items_qty: 0, no_cost_lines: 0, avg_ticket: 0,
    customers_count: 0, recurring_customers: 0, recurring_rate: 0, cost_total: 0, gross_profit: 0, net_profit: 0,
    shipping_total: 0, orders_with_shipping: 0, shipping_pct: 0, avg_shipping: null,
    free_shipping_count: 0, promo_shipping_count: 0, promo_shipping_cost: 0, promo_shipping_revenue: 0,
    discount_total: 0, fees_total: 0, uf_known_count: 0, uf_coverage_pct: 0, shipping_coverage_pct: 0,
    include_legacy: false, period_days: 30, legacy_in_range: 0, legacy_revenue_in_range: 0,
    has_comparison: false, prev_orders_count: 0, prev_revenue: 0, prev_items_qty: 0,
    prev_gross_profit: 0, prev_net_profit: 0, prev_recurring_rate: 0, prev_avg_ticket: 0, prev_cancel_rate: 0,
  },
  shipping_subsidy: { labeled_orders: 0, unlabeled_orders: 0, charged_on_labeled: null, real_label_cost: null, subsidy_total: null },
  boleto_funnel: { issued: 0, paid: 0, expired: 0, canceled: 0, expired_or_canceled: 0, pending: 0, pending_amount: 0 },
  interest_split: { no_interest_count: 0, no_interest_total: 0, with_interest_count: 0, with_interest_total: 0, total_interest: 0 },
  discounts_summary: {
    with_discount_orders: 0, without_discount_orders: 0, with_discount_revenue: 0, without_discount_revenue: 0,
    with_discount_ticket: 0, without_discount_ticket: 0, total_discount: 0, avg_discount_pct: 0,
  },
  stock_summary: { positive_skus: 0, negative_skus: 0, total_stock_value: 0 },
  finance: {
    summary: {
      receivable_total: 0, payable_total: 0, overdue_receivable: 0, overdue_receivable_count: 0,
      overdue_payable: 0, overdue_payable_count: 0, next7_receivable: 0, next7_payable: 0,
    },
    aging: [],
    monthly: [],
  },
  customers_metrics: {
    ltv_avg: 0, avg_days_between: null, repurchase_base: 0,
    repurchase_30_count: 0, repurchase_60_count: 0, repurchase_90_count: 0,
    repurchase_30_pct: 0, repurchase_60_pct: 0, repurchase_90_pct: 0,
  },
  daily_series: [], payment_methods: [], installments_dist: [], channels: [],
  by_region: [], by_state: [], by_city: [], shipping_by_provider: [], ticket_hist: [],
  top_products: [], abc_curve: [], dead_stock: [], negative_stock: [], rupture_risk: [], negative_margin: [],
  annual_monthly: [], sellers_month: [], new_rec_month: [], rfv: [],
  facets: { channels: [], states: [], payments: [] },
  reconciliation: { region_sum_orders: 0, region_sum_revenue: 0, payment_sum_orders: 0, payment_sum_total: 0 },
};

export async function getReports360(storeId: string, f: ReportsFilters): Promise<Reports360Data> {
  const { data, error } = await sb.rpc('gestor_reports_360', {
    p_store: storeId,
    p_from: f.from ? f.from.slice(0, 10) : null,
    p_to: f.to ? f.to.slice(0, 10) : null,
    p_channel: f.channel || null,
    p_state: f.state || null,
    p_payment: f.payment || null,
    p_seller: f.seller || null,
    p_include_legacy: f.includeLegacy === true,
  });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as Partial<Reports360Data>;
  return {
    ...EMPTY_REPORTS_360,
    ...raw,
    kpis: { ...EMPTY_REPORTS_360.kpis, ...(raw.kpis ?? {}) },
    shipping_subsidy: { ...EMPTY_REPORTS_360.shipping_subsidy, ...(raw.shipping_subsidy ?? {}) },
    boleto_funnel: { ...EMPTY_REPORTS_360.boleto_funnel, ...(raw.boleto_funnel ?? {}) },
    interest_split: { ...EMPTY_REPORTS_360.interest_split, ...(raw.interest_split ?? {}) },
    discounts_summary: { ...EMPTY_REPORTS_360.discounts_summary, ...(raw.discounts_summary ?? {}) },
    stock_summary: { ...EMPTY_REPORTS_360.stock_summary, ...(raw.stock_summary ?? {}) },
    finance: {
      summary: { ...EMPTY_REPORTS_360.finance.summary, ...(raw.finance?.summary ?? {}) },
      aging: Array.isArray(raw.finance?.aging) ? raw.finance!.aging : [],
      monthly: Array.isArray(raw.finance?.monthly) ? raw.finance!.monthly : [],
    },
    customers_metrics: { ...EMPTY_REPORTS_360.customers_metrics, ...(raw.customers_metrics ?? {}) },
    reconciliation: { ...EMPTY_REPORTS_360.reconciliation, ...(raw.reconciliation ?? {}) },
  };
}

export async function syncRfvTags(storeId: string, includeLegacy = false): Promise<{ updated_customers: number }> {
  const { data, error } = await sb.rpc('gestor_rfv_sync_tags', {
    p_store: storeId,
    p_include_legacy: includeLegacy === true,
  });
  if (error) throw new Error(error.message);
  return { updated_customers: Number((data as any)?.updated_customers ?? 0) };
}

export interface StatePaymentSummary {
  top_method: string;
  breakdown: string;
}

export interface GeoPaymentsBundle {
  geral: StatePaymentSummary | null;
  by_region: Record<string, StatePaymentSummary>;
  by_state: Record<string, StatePaymentSummary>;
  by_city: Record<string, StatePaymentSummary>;
}

const METHOD_LABELS: Record<string, string> = {
  pix: 'Pix',
  credit_card: 'Cartão Crédito',
  credit: 'Cartão Crédito',
  credito: 'Cartão Crédito',
  debit_card: 'Cartão Débito',
  debit: 'Cartão Débito',
  debito: 'Cartão Débito',
  boleto: 'Boleto',
  dinheiro: 'Dinheiro',
  cash: 'Dinheiro',
};

const UF_TO_REGION: Record<string, string> = {
  AC: 'Norte', AP: 'Norte', AM: 'Norte', PA: 'Norte', RO: 'Norte', RR: 'Norte', TO: 'Norte',
  AL: 'Nordeste', BA: 'Nordeste', CE: 'Nordeste', MA: 'Nordeste', PB: 'Nordeste',
  PE: 'Nordeste', PI: 'Nordeste', RN: 'Nordeste', SE: 'Nordeste',
  DF: 'Centro-Oeste', GO: 'Centro-Oeste', MT: 'Centro-Oeste', MS: 'Centro-Oeste',
  ES: 'Sudeste', MG: 'Sudeste', RJ: 'Sudeste', SP: 'Sudeste',
  PR: 'Sul', RS: 'Sul', SC: 'Sul',
};

function normPayLabel(raw: unknown): string {
  const key = String(raw ?? '').trim().toLowerCase();
  if (!key) return '';
  return METHOD_LABELS[key] ?? key.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
}

export function normalizeCityKey(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*[-/]\s*[a-z]{2}$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function summarizeCounts(map?: Map<string, number>): StatePaymentSummary | null {
  if (!map || map.size === 0) return null;
  const sorted = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((acc, [, c]) => acc + c, 0);
  if (total === 0) return null;
  const topPct = Math.round((sorted[0][1] / total) * 100);
  return {
    top_method: `${sorted[0][0]} (${topPct}%)`,
    breakdown: sorted
      .slice(0, 3)
      .map(([lbl, c]) => `${lbl} ${Math.round((c / total) * 100)}%`)
      .join(' · '),
  };
}

export async function getGeoPaymentsBundle(
  storeId: string,
  f: ReportsFilters,
): Promise<GeoPaymentsBundle> {
  const empty: GeoPaymentsBundle = { geral: null, by_region: {}, by_state: {}, by_city: {} };

  let q = sb
    .from('orders')
    .select('id, shipping_address, channel, canceled_at, status, created_at, seller_id')
    .eq('store_id', storeId);

  if (f.from) q = q.gte('created_at', `${f.from.slice(0, 10)}T00:00:00-03:00`);
  if (f.to) q = q.lte('created_at', `${f.to.slice(0, 10)}T23:59:59-03:00`);
  if (f.channel) q = q.eq('channel', f.channel);
  if (f.seller) q = q.eq('seller_id', f.seller);

  const { data: ordersData, error: oErr } = await q;
  if (oErr || !ordersData) return empty;

  const validOrders = (ordersData as any[]).filter((o) => {
    if (o.canceled_at) return false;
    const st = String(o.status || '').toLowerCase();
    if (st === 'canceled' || st === 'cancelled') return false;
    const ch = String(o.channel || '').trim().toLowerCase();
    if (!f.includeLegacy && (ch === 'bling' || ch === 'legado')) return false;
    return true;
  });

  if (validOrders.length === 0) return empty;

  const orderGeo = new Map<string, { uf: string; region: string; cityKey: string }>();
  for (const o of validOrders) {
    const rawUf = String(o.shipping_address?.state || o.shipping_address?.uf || '')
      .trim()
      .toUpperCase();
    const uf = /^[A-Z]{2}$/.test(rawUf) ? rawUf : 'NI';
    const region = UF_TO_REGION[uf] || 'Não informado';
    const rawCity = o.shipping_address?.city || o.shipping_address?.cidade || '';
    const cityKey = normalizeCityKey(rawCity) || 'nao informado';
    orderGeo.set(String(o.id), { uf, region, cityKey });
  }

  const orderIds = Array.from(orderGeo.keys());
  const geralCounts = new Map<string, number>();
  const regionCounts = new Map<string, Map<string, number>>();
  const stateCounts = new Map<string, Map<string, number>>();
  const cityCounts = new Map<string, Map<string, number>>();

  const inc = (root: Map<string, Map<string, number>>, key: string, label: string) => {
    const m = root.get(key) ?? new Map<string, number>();
    m.set(label, (m.get(label) ?? 0) + 1);
    root.set(key, m);
  };

  for (let i = 0; i < orderIds.length; i += 500) {
    const slice = orderIds.slice(i, i + 500);
    const { data: charges } = await sb
      .from('gestor_fin_charges')
      .select('order_id, method, status')
      .eq('store_id', storeId)
      .in('order_id', slice);

    for (const ch of charges ?? []) {
      const cst = String(ch.status || '').toLowerCase();
      if (cst === 'canceled' || cst === 'cancelled' || cst === 'failed') continue;
      const geo = orderGeo.get(String(ch.order_id));
      const label = normPayLabel(ch.method);
      if (!geo || !label) continue;
      if (
        f.payment &&
        label.toLowerCase() !== f.payment.toLowerCase() &&
        String(ch.method || '').toLowerCase() !== f.payment.toLowerCase()
      ) {
        continue;
      }
      geralCounts.set(label, (geralCounts.get(label) ?? 0) + 1);
      inc(regionCounts, geo.region, label);
      inc(stateCounts, geo.uf, label);
      inc(cityCounts, geo.cityKey, label);
    }
  }

  const by_region: Record<string, StatePaymentSummary> = {};
  for (const [k, m] of regionCounts.entries()) {
    const s = summarizeCounts(m);
    if (s) by_region[k] = s;
  }

  const by_state: Record<string, StatePaymentSummary> = {};
  for (const [k, m] of stateCounts.entries()) {
    const s = summarizeCounts(m);
    if (s) by_state[k] = s;
  }

  const by_city: Record<string, StatePaymentSummary> = {};
  for (const [k, m] of cityCounts.entries()) {
    const s = summarizeCounts(m);
    if (s) by_city[k] = s;
  }

  return {
    geral: summarizeCounts(geralCounts),
    by_region,
    by_state,
    by_city,
  };
}

export async function getStatePaymentsMap(
  storeId: string,
  f: ReportsFilters,
): Promise<Record<string, StatePaymentSummary>> {
  const bundle = await getGeoPaymentsBundle(storeId, f);
  return bundle.by_state;
}

