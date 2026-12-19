import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type DocMode = 'declaration' | 'invoice';

export interface Volume { weight: number; length: number; width: number; height: number }

export interface LabelOption {
  service_id: number;
  name: string;
  company: string;
  price: number;
  days_min: number | null;
  days_max: number | null;
}

export interface ShipmentLabel {
  id: string;
  provider_order_id: string | null;
  service_id: number | null;
  service_name: string | null;
  price: number | null;
  status: string;
  tracking_code: string | null;
  label_url: string | null;
  purchased_at: string | null;
  printed_at: string | null;
  error_message: string | null;
}

export interface LabelInfo {
  env: string;
  order_number: number | string;
  options: LabelOption[];
  quote_error: string | null;
  volume: Volume;
  estimated: boolean;
  invoice_key: string | null;
  service_id: number | null;
  label: ShipmentLabel | null;
  missing: string[];
}

async function invoke<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.functions.invoke('gestor-me-label', { body });
  if (error) {
    let msg = String(error.message || 'Erro ao falar com o Melhor Envio.');
    try {
      const b = await error.context?.json?.();
      if (b?.error) msg = String(b.error);
    } catch { /* corpo nao e JSON */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

/** Valida chave da NF-e: 44 digitos + digito verificador (modulo 11). */
export function isValidNfeKey(raw: string): boolean {
  const k = raw.replace(/\D/g, '');
  if (!/^\d{44}$/.test(k)) return false;
  let w = 2;
  let s = 0;
  for (let i = 42; i >= 0; i--) {
    s += Number(k[i]) * w;
    w = w === 9 ? 2 : w + 1;
  }
  const r = s % 11;
  return (r < 2 ? 0 : 11 - r) === Number(k[43]);
}

export function getLabelInfo(storeId: string, orderId: string, docMode: DocMode, volume?: Volume): Promise<LabelInfo> {
  return invoke<LabelInfo>({ action: 'quote', store_id: storeId, order_id: orderId, doc_mode: docMode, volume });
}

export async function buyLabel(p: {
  storeId: string; orderId: string; serviceId: number; docMode: DocMode; invoiceKey: string; invoiceXml?: string | null; volume: Volume;
}): Promise<ShipmentLabel> {
  const r = await invoke<{ label: ShipmentLabel }>({
    action: 'buy', store_id: p.storeId, order_id: p.orderId, service_id: p.serviceId,
    doc_mode: p.docMode, invoice_key: p.invoiceKey,
    ...(p.invoiceXml ? { invoice_xml: p.invoiceXml } : {}),
    volume: p.volume,
  });
  return r.label;
}

export function printLabel(storeId: string, orderId: string): Promise<{ url: string; tracking_code: string | null; warning: string | null }> {
  return invoke({ action: 'print', store_id: storeId, order_id: orderId });
}

export function clearMeCart(
  storeId: string,
  invoiceKey?: string,
  all = false,
): Promise<{ removed: number; total: number; warning?: string }> {
  return invoke({ action: 'clear_cart', store_id: storeId, invoice_key: invoiceKey || '', all });
}

export function getMeBalance(storeId: string): Promise<{ env: string; balance: number; reserved: number; debts: number }> {
  return invoke({ action: 'balance', store_id: storeId });
}

export function topupMeBalance(
  storeId: string,
  value: number,
  slug: 'pix' | 'boleto' = 'pix',
): Promise<{ env: string; slug: 'pix' | 'boleto'; value: number; data: Record<string, any> }> {
  return invoke({ action: 'topup', store_id: storeId, value, slug });
}

export interface MeCartItem {
  id: string;
  protocol: string;
  service_id: number;
  service_name: string;
  recipient_name: string;
  recipient_city: string;
  invoice_key: string;
  price: number;
  status: string;
  created_at: string;
}

export function listMeCart(storeId: string): Promise<{ items: MeCartItem[]; total: number; env: string }> {
  return invoke({ action: 'list_cart', store_id: storeId });
}

export function removeMeCartItem(storeId: string, itemId: string): Promise<{ ok: boolean; removed: string }> {
  return invoke({ action: 'remove_cart_item', store_id: storeId, item_id: itemId });
}

export function checkoutMeCart(storeId: string, itemIds: string[]): Promise<{ ok: boolean; orders: string[] }> {
  return invoke({ action: 'checkout_cart', store_id: storeId, item_ids: itemIds });
}

export interface UnifiedLabelRow extends ShipmentLabel {
  store_id: string;
  order_id: string;
  provider: string;
  protocol?: string | null;
  order_number?: number | string | null;
  customer_name?: string;
  baseline_provider?: string | null;
  baseline_price?: number | null;
  savings_amount?: number | null;
  created_at?: string | null;
}

async function invokeShippingLabel<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.functions.invoke('shipping-label-manage', { body });
  if (error) {
    let msg = String(error.message || 'Erro ao gerenciar etiquetas.');
    try {
      const b = await error.context?.json?.();
      if (b?.error) msg = String(b.error);
    } catch { /* corpo nao e JSON */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

export async function buySuperFreteLabel(p: {
  storeId: string;
  orderId: string;
  serviceId: number;
  serviceName: string;
  price: number;
  docMode: DocMode;
  invoiceKey: string;
  volume: Volume;
  baselineProvider?: string | null;
  baselinePrice?: number | null;
  savingsAmount?: number | null;
}): Promise<UnifiedLabelRow> {
  const r = await invokeShippingLabel<{ label: UnifiedLabelRow }>({
    action: 'buy_superfrete',
    store_id: p.storeId,
    order_id: p.orderId,
    service_id: p.serviceId,
    service_name: p.serviceName,
    price: p.price,
    doc_mode: p.docMode,
    invoice_key: p.invoiceKey,
    volume: p.volume,
    baseline_provider: p.baselineProvider ?? null,
    baseline_price: p.baselinePrice ?? null,
    savings_amount: p.savingsAmount ?? null,
  });
  return r.label;
}

export function listUnifiedLabels(storeId: string, limit = 100): Promise<{ labels: UnifiedLabelRow[] }> {
  return invokeShippingLabel<{ labels: UnifiedLabelRow[] }>({
    action: 'list_labels',
    store_id: storeId,
    limit,
  });
}

export function batchPrintLabels(
  storeId: string,
  labelIds: string[],
): Promise<{ results: Array<{ id: string; provider: string; url: string | null; tracking_code: string | null; error?: string }> }> {
  return invokeShippingLabel({
    action: 'batch_print',
    store_id: storeId,
    label_ids: labelIds,
  });
}
