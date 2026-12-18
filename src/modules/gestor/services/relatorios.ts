import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export interface ReportsFilters {
  from: string | null;
  to: string | null;
  channel?: string;
  state?: string;
  payment?: string;
  seller?: string;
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
    gross_profit: number;
    net_profit: number;
    shipping_total: number;
    discount_total: number;
    fees_total: number;
    free_shipping_count: number;
    avg_shipping: number;
  };
  daily_series: { date: string; orders: number; revenue: number; ticket: number }[];
  payment_methods: { method: string; orders: number; total: number }[];
  channels: { channel: string; orders: number; total: number }[];
  by_state: { uf: string; orders: number; total: number }[];
  shipping_by_provider: { provider: string; orders: number; total: number }[];
  top_products: { sku: string; name: string; qty: number; revenue: number; cost: number; profit: number }[];
  abc_curve: { sku: string; name: string; qty: number; revenue: number; cost: number; profit: number; share_pct: number; cumulative_pct: number; abc_class: 'A' | 'B' | 'C' }[];
  annual_monthly: { month: string; orders: number; revenue: number; gross_profit: number; net_profit: number }[];
  sellers_month: { month: string; seller_key: string; orders: number; revenue: number }[];
  new_rec_month: { month: string; new_orders: number; recurring_orders: number; new_revenue: number; recurring_revenue: number }[];
  rfv: RfvCustomer[];
  facets: { channels: string[]; states: string[]; payments: string[] };
}

export const EMPTY_REPORTS_360: Reports360Data = {
  kpis: {
    orders_count: 0, canceled_count: 0, cancel_rate: 0, revenue: 0, items_qty: 0, avg_ticket: 0,
    customers_count: 0, recurring_customers: 0, recurring_rate: 0, gross_profit: 0, net_profit: 0,
    shipping_total: 0, discount_total: 0, fees_total: 0, free_shipping_count: 0, avg_shipping: 0,
  },
  daily_series: [], payment_methods: [], channels: [], by_state: [], shipping_by_provider: [],
  top_products: [], abc_curve: [], annual_monthly: [], sellers_month: [], new_rec_month: [], rfv: [],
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
  });
  if (error) throw new Error(error.message);
  return { ...EMPTY_REPORTS_360, ...(data ?? {}) } as Reports360Data;
}