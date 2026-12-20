import { supabase } from '@/lib/supabase';

export type ShippingProvider =
  | 'melhor_envio'
  | 'superfrete'
  | 'frenet'
  | 'conectenvios'
  | 'custom_contract';

export interface MultiQuoteInput {
  store_id: string;
  order_id?: string;
  from_zip: string;
  to_zip: string;
  weight_kg: number;
  length_cm: number;
  width_cm: number;
  height_cm: number;
  insurance_value: number;
  force_refresh?: boolean;
}

export interface NormalizedQuote {
  provider: ShippingProvider;
  provider_label: string;
  carrier: string;
  service_code: string;
  service_name: string;
  price: number;
  original_price: number | null;
  is_promotional: boolean;
  promo_condition: string | null;
  delivery_days: number;
  days_min: number;
  days_max: number;
  drop_off_location: string;
  recommended: boolean;
  baseline_provider: string | null;
  baseline_service_name: string | null;
  baseline_price: number | null;
  savings_amount: number | null;
  savings_min_amount?: number | null;
  savings_max_amount?: number | null;
  expires_at: string;
}

export interface ProviderQuoteError {
  provider: string;
  provider_label: string;
  message: string;
}

export interface MultiQuoteResponse {
  quotes: NormalizedQuote[];
  errors: ProviderQuoteError[];
  baseline_provider: string | null;
  cached: boolean;
  expires_at?: string;
  message?: string;
}

export interface ShippingAutomationRule {
  store_id: string;
  auto_select_enabled: boolean;
  max_delivery_days: number | null;
  allow_promotional: boolean;
  fallback_strategy: 'manual_review' | 'cheapest_non_promo';
}

export interface ShippingSavingsSummary {
  total_savings: number;
  labels_with_baseline: number;
  total_labels: number;
  baseline_provider: string | null;
  top_saving_provider: string | null;
  top_saving_amount: number;
}

export async function runMultiQuote(input: MultiQuoteInput): Promise<MultiQuoteResponse> {
  const { data, error } = await supabase.functions.invoke('shipping-multiquote', {
    body: input,
  });
  if (error) {
    let realMsg = error.message || 'Erro ao executar multi-cotação de frete.';
    try {
      const body = await (error as any)?.context?.json?.();
      if (body?.error) realMsg = String(body.error);
    } catch { /* mantém mensagem padrão */ }
    throw new Error(realMsg);
  }
  return data as MultiQuoteResponse;
}

export async function getShippingAutomationRule(storeId: string): Promise<ShippingAutomationRule> {
  const { data } = await supabase
    .from('shipping_automation_rules')
    .select('store_id, auto_select_enabled, max_delivery_days, allow_promotional, fallback_strategy')
    .eq('store_id', storeId)
    .maybeSingle();

  if (data) return data as ShippingAutomationRule;
  return {
    store_id: storeId,
    auto_select_enabled: false,
    max_delivery_days: 5,
    allow_promotional: false,
    fallback_strategy: 'manual_review',
  };
}

export async function saveShippingAutomationRule(rule: ShippingAutomationRule): Promise<void> {
  const { error } = await supabase.from('shipping_automation_rules').upsert(
    {
      store_id: rule.store_id,
      auto_select_enabled: rule.auto_select_enabled,
      max_delivery_days: rule.max_delivery_days,
      allow_promotional: rule.allow_promotional,
      fallback_strategy: rule.fallback_strategy,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'store_id' },
  );
  if (error) throw new Error(error.message || 'Falha ao salvar regra automática de frete.');
}

export async function logSelectedQuote(params: {
  store_id: string;
  order_id?: string | null;
  shipment_label_id?: string | null;
  quote: NormalizedQuote;
  rule_applied: 'manual' | 'cheapest_until_x_days';
}): Promise<void> {
  const { quote } = params;
  const { error } = await supabase.from('shipping_quotes_log').insert({
    store_id: params.store_id,
    order_id: params.order_id ?? null,
    shipment_label_id: params.shipment_label_id ?? null,
    chosen_provider: quote.provider,
    chosen_service_code: quote.service_code,
    chosen_service_name: `${quote.carrier} ${quote.service_name}`.trim(),
    chosen_price: quote.price,
    chosen_days: quote.delivery_days,
    is_promotional: quote.is_promotional,
    promo_condition: quote.promo_condition,
    baseline_provider: quote.baseline_provider,
    baseline_service_name: quote.baseline_service_name,
    baseline_price: quote.baseline_price,
    savings_amount: quote.baseline_price != null ? quote.savings_amount : null,
    rule_applied: params.rule_applied,
  });
  if (error) {
    console.error('shipping_quotes_log insert:', error);
  }
}

export async function getShippingSavingsSummary(
  storeId: string,
  days = 30,
): Promise<ShippingSavingsSummary> {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const { data, error } = await supabase
    .from('shipping_quotes_log')
    .select('chosen_provider, baseline_provider, baseline_price, savings_amount')
    .eq('store_id', storeId)
    .gte('created_at', since);

  if (error || !data) {
    return {
      total_savings: 0,
      labels_with_baseline: 0,
      total_labels: 0,
      baseline_provider: null,
      top_saving_provider: null,
      top_saving_amount: 0,
    };
  }

  let totalSavings = 0;
  let labelsWithBaseline = 0;
  let baselineProvider: string | null = null;
  const byProvider = new Map<string, number>();

  for (const row of data) {
    if (row.baseline_price != null && row.savings_amount != null) {
      const s = Number(row.savings_amount);
      if (Number.isFinite(s)) {
        labelsWithBaseline += 1;
        totalSavings += s;
        if (!baselineProvider && row.baseline_provider) {
          baselineProvider = String(row.baseline_provider);
        }
        const key = String(row.chosen_provider);
        byProvider.set(key, (byProvider.get(key) ?? 0) + s);
      }
    }
  }

  let topProvider: string | null = null;
  let topAmount = 0;
  for (const [prov, amt] of byProvider.entries()) {
    if (amt > topAmount) {
      topAmount = amt;
      topProvider = prov;
    }
  }

  return {
    total_savings: Math.round(totalSavings * 100) / 100,
    labels_with_baseline: labelsWithBaseline,
    total_labels: data.length,
    baseline_provider: baselineProvider,
    top_saving_provider: topProvider,
    top_saving_amount: Math.round(topAmount * 100) / 100,
  };
}
