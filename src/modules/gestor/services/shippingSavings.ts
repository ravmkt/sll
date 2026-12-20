import { supabase } from '@/lib/supabase';

export interface ShippingSavingsEvent {
  id: string;
  store_id: string;
  order_id: string | null;
  order_number: string | null;
  provider: string;
  carrier: string | null;
  service_name: string | null;
  paid_price: number;
  min_competitor_price: number | null;
  max_competitor_price: number | null;
  savings_min_amount: number;
  savings_max_amount: number;
  tracking_code: string | null;
  source: 'label' | 'manual_dispatch';
  dispatched_at: string;
}

export interface ProviderSavingsRow {
  provider: string;
  count: number;
  paid: number;
  savings_min: number;
  savings_max: number;
}

export interface RealShippingSavingsSummary {
  count: number;
  total_paid: number;
  total_min: number;
  total_max: number;
  by_provider: ProviderSavingsRow[];
  rows: ShippingSavingsEvent[];
}

export async function getRealShippingSavings(
  storeId: string,
  sinceIso: string,
  untilIso?: string,
): Promise<RealShippingSavingsSummary> {
  let query = supabase
    .from('shipping_savings_events')
    .select(
      'id, store_id, order_id, order_number, provider, carrier, service_name, paid_price, min_competitor_price, max_competitor_price, savings_min_amount, savings_max_amount, tracking_code, source, dispatched_at',
    )
    .eq('store_id', storeId)
    .gte('dispatched_at', sinceIso)
    .order('dispatched_at', { ascending: false });

  if (untilIso) {
    query = query.lte('dispatched_at', untilIso);
  }

  const { data, error } = await query;
  if (error) throw error;

  const rows = ((data ?? []) as any[]).map((r) => ({
    ...r,
    paid_price: Number(r.paid_price || 0),
    min_competitor_price: r.min_competitor_price != null ? Number(r.min_competitor_price) : null,
    max_competitor_price: r.max_competitor_price != null ? Number(r.max_competitor_price) : null,
    savings_min_amount: Number(r.savings_min_amount || 0),
    savings_max_amount: Number(r.savings_max_amount || 0),
  })) as ShippingSavingsEvent[];

  let total_paid = 0;
  let total_min = 0;
  let total_max = 0;
  const provMap = new Map<string, ProviderSavingsRow>();

  for (const r of rows) {
    total_paid += r.paid_price;
    total_min += r.savings_min_amount;
    total_max += r.savings_max_amount;
    const key = (r.provider || 'Outro').trim();
    const cur = provMap.get(key) ?? { provider: key, count: 0, paid: 0, savings_min: 0, savings_max: 0 };
    cur.count += 1;
    cur.paid += r.paid_price;
    cur.savings_min += r.savings_min_amount;
    cur.savings_max += r.savings_max_amount;
    provMap.set(key, cur);
  }

  return {
    count: rows.length,
    total_paid,
    total_min,
    total_max,
    by_provider: Array.from(provMap.values()).sort((a, b) => b.savings_max - a.savings_max),
    rows,
  };
}

export interface RecordSavingsEventInput {
  store_id: string;
  order_id?: string | null;
  order_number?: string | null;
  provider: string;
  carrier?: string | null;
  service_name?: string | null;
  paid_price: number;
  savings_min_amount?: number | null;
  savings_max_amount?: number | null;
  tracking_code?: string | null;
  source: 'label' | 'manual_dispatch';
}

export async function recordShippingSavingsEvent(input: RecordSavingsEventInput): Promise<void> {
  const paid = Number(input.paid_price || 0);
  const savMax = Math.max(0, Number(input.savings_max_amount ?? 0));
  const savMin = Math.max(0, Number(input.savings_min_amount ?? savMax));

  const payload = {
    store_id: input.store_id,
    order_id: input.order_id ?? null,
    order_number: input.order_number ?? null,
    provider: input.provider || 'Outro',
    carrier: input.carrier ?? null,
    service_name: input.service_name ?? null,
    paid_price: Math.round(paid * 100) / 100,
    min_competitor_price: paid > 0 && savMin > 0 ? Math.round((paid + savMin) * 100) / 100 : null,
    max_competitor_price: paid > 0 && savMax > 0 ? Math.round((paid + savMax) * 100) / 100 : null,
    savings_min_amount: Math.round(savMin * 100) / 100,
    savings_max_amount: Math.round(savMax * 100) / 100,
    tracking_code: input.tracking_code ?? null,
    source: input.source,
    dispatched_at: new Date().toISOString(),
  };

  const { error } = input.order_id
    ? await supabase
        .from('shipping_savings_events')
        .upsert(payload, { onConflict: 'store_id,order_id' })
    : await supabase.from('shipping_savings_events').insert(payload);

  if (error) {
    console.error('shipping_savings_events write:', error);
  }
}