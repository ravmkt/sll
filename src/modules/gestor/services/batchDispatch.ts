import { supabase } from '@/lib/supabase';
import { runMultiQuote, type NormalizedQuote } from './shippingMultiQuote';

export type ServiceTier = 'economic' | 'standard' | 'express' | 'custom';

export function inferServiceTier(serviceName?: string | null): ServiceTier {
  const s = String(serviceName ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!s) return 'standard';
  if (/(sedex|expresso|express|rapido|dhl|azul|latam|10|12|hoje)/.test(s)) return 'express';
  if (/(pac|economic|economico|mini|envios|padrao|jadlog\s*\.?package)/.test(s)) return 'economic';
  return 'standard';
}

export const TIER_LABEL: Record<ServiceTier, string> = {
  economic: 'Econômico (ex.: PAC)',
  standard: 'Padrão',
  express: 'Expresso (ex.: SEDEX)',
  custom: 'Personalizado',
};

export interface BatchOrderCandidate {
  id: string;
  number: string | number;
  channel: string;
  customer_name: string;
  to_zip: string;
  shipping_service: string | null;
  weight_kg: number;
  length_cm: number;
  width_cm: number;
  height_cm: number;
  insurance_value: number;
}

export interface BatchOrderQuoteResult {
  order: BatchOrderCandidate;
  tier: ServiceTier;
  quotes: NormalizedQuote[];
  selected: NormalizedQuote | null;
  downgradeApproved: boolean;
  removed: boolean;
  error: string | null;
}

export function pickCheapestMatchingQuote(
  quotes: NormalizedQuote[],
  tier: ServiceTier,
): NormalizedQuote | null {
  if (quotes.length === 0) return null;
  const sameTier = quotes.filter((q) => inferServiceTier(q.service_name) === tier);
  const pool = sameTier.length > 0 ? sameTier : [];
  if (pool.length === 0) return null;
  return [...pool].sort((a, b) => a.price - b.price)[0];
}

export async function optimizeBatchOrders(
  storeId: string,
  fromZip: string,
  orders: BatchOrderCandidate[],
): Promise<BatchOrderQuoteResult[]> {
  const results: BatchOrderQuoteResult[] = [];
  for (const order of orders) {
    const tier = inferServiceTier(order.shipping_service);
    const svcNorm = String(order.shipping_service ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    if (svcNorm.includes('retirada') || svcNorm.includes('balcao')) {
      results.push({
        order,
        tier,
        quotes: [],
        selected: null,
        downgradeApproved: false,
        removed: true,
        error: 'Pedido de retirada — não precisa de etiqueta de frete.',
      });
      continue;
    }

    const toZipDigits = String(order.to_zip ?? '').replace(/\D/g, '');
    if (toZipDigits.length !== 8) {
      results.push({
        order,
        tier,
        quotes: [],
        selected: null,
        downgradeApproved: false,
        removed: false,
        error: `CEP de destino inválido ou ausente (${toZipDigits || 'vazio'}).`,
      });
      continue;
    }

    try {
      const res = await runMultiQuote({
        store_id: storeId,
        order_id: order.id,
        from_zip: fromZip,
        to_zip: order.to_zip,
        weight_kg: Math.max(0.1, order.weight_kg || 0.3),
        length_cm: Math.max(11, order.length_cm || 20),
        width_cm: Math.max(11, order.width_cm || 16),
        height_cm: Math.max(2, order.height_cm || 5),
        insurance_value: Math.max(0, order.insurance_value || 0),
      });
      const quotes = res.quotes ?? [];
      const selected = pickCheapestMatchingQuote(quotes, tier);
      results.push({
        order,
        tier,
        quotes,
        selected,
        downgradeApproved: false,
        removed: false,
        error: selected ? null : 'Nenhuma cotação equivalente encontrada para manter a mesma modalidade.',
      });
    } catch (e) {
      results.push({
        order,
        tier,
        quotes: [],
        selected: null,
        downgradeApproved: false,
        removed: false,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return results;
}

export async function pushOrderTrackingToChannel(
  storeId: string,
  orderId: string,
  trackingCode: string,
  trackingUrl?: string | null,
  shippingProvider?: string | null,
) {
  const { data, error } = await supabase.functions.invoke('channel-tracking-push', {
    body: {
      store_id: storeId,
      order_id: orderId,
      tracking_code: trackingCode,
      tracking_url: trackingUrl || undefined,
      shipping_provider: shippingProvider || undefined,
    },
  });
  if (error) throw new Error(error.message);
  return data;
}