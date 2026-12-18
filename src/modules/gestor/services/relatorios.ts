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
  avg_shipping: number;
  shipping_pct: number;
  avg_ticket: number;
}

export interface RfvCustomer {
  customer_id: string;
  name: string;
  phone: string;
  email: string;
  recency_days: number;
  frequency: number;
  monetary: number;
  r_score: number;
  f_score: number;
  m_score: number;
  segment: string;
}

export interface Reports360Data {
  kpis: {
    orders_count: number;
    canceled_count: number;
    cancel_rate: number;
    revenue: number;
    items_qty: number;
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
    avg_shipping: number;
    free_shipping_count: number;
    promo_shipping_count: number;
    promo_shipping_cost: number;
    promo_shipping_revenue: number;
    discount_total: number;
    fees_total: number;
    uf_coverage_pct: number;
    shipping_coverage_pct: number;
    legacy_in_range: number;
    has_comparison: boolean;
    prev_orders_count: number;
    prev_revenue: number;
    prev_avg_ticket: number;
    prev_cancel_rate: number;
  };
  shipping_subsidy: {
    labeled_orders: number;
    charged_on_labeled: number;
    real_label_cost: number;
    subsidy_total: number;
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
  finance: {
    summary: {
      receivable_total: number;
      payable_total: number;
      overdue_receivable: number;
      overdue_payable: number;
      next7_receivable: number;
      next7_payable: number;
    };
    monthly: { month: string; inflows: number; outflows: number }[];
  };
  customers_metrics: {
    ltv_avg: number;
    avg_days_between: number;
    repurchase_30_pct: number;
    repurchase_60_pct: number;
    repurchase_90_pct: number;
  };
  daily_series: { date: string; orders: number; revenue: number }[];
  payment_methods: { method: string; orders: number; total: number; avg_ticket: number }[];
  installments_dist: { installments: number; payments: number; total: number; fees: number; interest: number }[];
  channels: { channel: string; is_legacy: boolean; orders: number; total: number; avg_ticket: number; shipping_total: number }[];
  by_region: GeoShippingRow[];
  by_state: GeoShippingRow[];
  by_city: GeoShippingRow[];
  shipping_by_provider: { provider: string; orders: number; orders_with_shipping: number; total: number; avg_shipping: number; revenue: number; shipping_pct: number }[];
  ticket_hist: { bucket: string; ord: number; orders: number; revenue: number }[];
  top_products: { sku: string; name: string; category?: string; image_url?: string; stock_qty: number; qty: number; revenue: number; cost: number; profit: number; margin_pct: number }[];
  abc_curve: { sku: string; name: string; category?: string; image_url?: string; stock_qty: number; qty: number; revenue: number; cost: number; profit: number; margin_pct: number; share_pct: number; cumulative_pct: number; abc_class: 'A' | 'B' | 'C' }[];
  dead_stock: { sku: string; name: string; category?: string; image_url?: string; stock_qty: number; stock_value: number; days_without_sale: number | null }[];
  rupture_risk: { sku: string; name: string; category?: string; image_url?: string; stock_qty: number; qty: number; revenue: number }[];
  negative_margin: { sku: string; name: string; category?: string; image_url?: string; stock_qty: number; qty: number; revenue: number; cost: number; profit: number; margin_pct: number }[];
  annual_monthly: { month: string; orders: number; revenue: number; gross_profit: number; net_profit: number }[];
  sellers_month: { month: string; seller_key: string; orders: number; revenue: number }[];
  new_rec_month: { month: string; new_orders: number; recurring_orders: number }[];
  rfv: RfvCustomer[];
  facets: { channels: string[]; states: string[]; payments: string[] };
}

export const EMPTY_REPORTS_360: Reports360Data = {
  kpis: {
    orders_count: 0, canceled_count: 0, cancel_rate: 0, revenue: 0, items_qty: 0, avg_ticket: 0,
    customers_count: 0, recurring_customers: 0, recurring_rate: 0, cost_total: 0, gross_profit: 0, net_profit: 0,
    shipping_total: 0, orders_with_shipping: 0, shipping_pct: 0, avg_shipping: 0,
    free_shipping_count: 0, promo_shipping_count: 0, promo_shipping_cost: 0, promo_shipping_revenue: 0,
    discount_total: 0, fees_total: 0, uf_coverage_pct: 0, shipping_coverage_pct: 0, legacy_in_range: 0,
    has_comparison: false, prev_orders_count: 0, prev_revenue: 0, prev_avg_ticket: 0, prev_cancel_rate: 0,
  },
  shipping_subsidy: { labeled_orders: 0, charged_on_labeled: 0, real_label_cost: 0, subsidy_total: 0 },
  discounts_summary: {
    with_discount_orders: 0, without_discount_orders: 0, with_discount_revenue: 0, without_discount_revenue: 0,
    with_discount_ticket: 0, without_discount_ticket: 0, total_discount: 0, avg_discount_pct: 0,
  },
  finance: {
    summary: { receivable_total: 0, payable_total: 0, overdue_receivable: 0, overdue_payable: 0, next7_receivable: 0, next7_payable: 0 },
    monthly: [],
  },
  customers_metrics: { ltv_avg: 0, avg_days_between: 0, repurchase_30_pct: 0, repurchase_60_pct: 0, repurchase_90_pct: 0 },
  daily_series: [], payment_methods: [], installments_dist: [], channels: [],
  by_region: [], by_state: [], by_city: [], shipping_by_provider: [], ticket_hist: [],
  top_products: [], abc_curve: [], dead_stock: [], rupture_risk: [], negative_margin: [],
  annual_monthly: [], sellers_month: [], new_rec_month: [], rfv: [],
  facets: { channels: [], states: [], payments: [] },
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
    discounts_summary: { ...EMPTY_REPORTS_360.discounts_summary, ...(raw.discounts_summary ?? {}) },
    finance: {
      summary: { ...EMPTY_REPORTS_360.finance.summary, ...(raw.finance?.summary ?? {}) },
      monthly: Array.isArray(raw.finance?.monthly) ? raw.finance!.monthly : [],
    },
    customers_metrics: { ...EMPTY_REPORTS_360.customers_metrics, ...(raw.customers_metrics ?? {}) },
  };
}