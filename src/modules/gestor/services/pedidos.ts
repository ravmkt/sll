import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type Row = Record<string, any>;
export const PAGE_SIZE = 20;

export interface OrderFilters {
  search: string;
  payment: string;
  fulfillment: string;
  statusId?: string;
  sort?: 'data' | 'total' | 'cli';
  dir?: 'asc' | 'desc';
  channel: string;
  page: number;
  pageSize?: number;
  sort?: string;
  dir?: 'asc' | 'desc';
  from?: string | null;
  to?: string | null;
}

export interface OrderDetail {
  order: Row;
  customer: Row | null;
  items: Row[];
  payments?: Row[];
  paid_total?: number;
  fee_total?: number;
  net_received?: number;
}

export interface RestockedItem {
  variant_id: string;
  sku: string;
  balance: number;
}

export const FULFILLMENT_LABEL: Record<string, string> = {
  pending: 'Pendente',
  production: 'Produção',
  separating: 'Separação',
  ready: 'Pronto',
  shipped: 'Enviado',
  out_for_delivery: 'Saiu para entrega',
  delivered: 'Entregue',
  completed: 'Finalizado',
  canceled: 'Cancelado',
};

export type OrderKind = 'counter' | 'pickup' | 'shipping';

/** Balcao (sem frete), retirada ou envio. Mesma regra de public.gestor_order_kind. */
export function orderKind(o: Row): OrderKind {
  const provider = String(o.shipping_provider ?? '').trim();
  const service = String(o.shipping_service ?? '');
  if (/retir/i.test(service) || /retir/i.test(provider)) return 'pickup';
  const ch = String(o.channel ?? '').toLowerCase();
  const isPdv = ch === 'pdv' || ch.startsWith('pdv-');
  if (isPdv && !provider && Number(o.shipping_cost ?? 0) === 0 && !o.free_shipping) return 'counter';
  return 'shipping';
}

/** Etapas manuais exibidas por tipo de pedido. */
export const FLOW_STEPS: Record<OrderKind, string[]> = {
  counter: ['separating', 'delivered'],
  pickup: ['separating', 'delivered'],
  shipping: ['production', 'separating', 'ready', 'shipped', 'out_for_delivery', 'delivered'],
};

export const isPickupService = (s: string | null | undefined): boolean => /retir/i.test(s || '');

/** "Pronto" vira "Pronto para retirada/envio" quando se sabe o tipo do pedido. */
export function fulfillmentLabel(status: string, pickup?: boolean): string {
  if (status === 'ready' && pickup !== undefined) return pickup ? 'Pronto para retirada' : 'Pronto para envio';
  return FULFILLMENT_LABEL[status] || status;
}

export const PAYMENT_LABEL: Record<string, string> = {
  paid: 'Pago',
  approved: 'Pago',
  pending: 'Pendente',
  waiting_payment: 'Aguardando pagamento',
  refused: 'Recusado',
  refunded: 'Reembolsado',
  canceled: 'Cancelado',
  cancelled: 'Cancelado',
};

export const brl = (n: number | string | null | undefined) =>
  Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Valor efetivamente pago pelo cliente: produtos + frete - desconto + juros do parcelamento. */
export const paidTotal = (o: Row): number =>
  Number(o.paid_total ?? (Number(o.total || 0) + Number(o.interest_total || 0)));

export const fmtDate = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString('pt-BR') : '-';

export function pick(o: Row | null | undefined, ...keys: string[]): any {
  for (const k of keys) {
    const v = o?.[k];
    if (v !== null && v !== undefined && v !== '') return v;
  }
  return null;
}

export function customerName(order: Row, customer: Row | null | undefined): string {
  const c = customer || null;
  const full = [pick(c, 'first_name'), pick(c, 'last_name')].filter(Boolean).join(' ');
  return (
    pick(c, 'name', 'full_name') ||
    full ||
    pick(order, 'customer_name', 'buyer_name') ||
    pick(c, 'email') ||
    pick(order, 'customer_email', 'email') ||
    '-'
  );
}

export function fulfillmentOf(o: Row): string {
  if (o.canceled_at) return 'canceled';
  if (o.fulfillment_status) return o.fulfillment_status;
  // sem fulfillment_status gravado: deriva do status do pedido
  switch (String(o.status || '').toLowerCase()) {
    case 'delivered': return 'delivered';
    case 'shipped': return 'shipped';
    case 'processing': return 'separating';
    case 'canceled':
    case 'cancelled': return 'canceled';
    default: return 'pending';
  }
}

export async function listOrders(storeId: string, f: OrderFilters): Promise<{ total: number; rows: Row[] }> {
  const size = f.pageSize ?? PAGE_SIZE;
  const baseParams = {
    p_store: storeId,
    p_search: f.search.trim() || null,
    p_payment: f.payment || null,
    p_fulfillment: f.fulfillment || null,
    p_status_id: f.statusId || null,
    p_sort: f.sort || 'data',
    p_dir: f.dir || 'desc',
    p_channel: f.channel || null,
    p_from: f.from || null,
    p_to: f.to || null,
    p_limit: size,
    p_offset: f.page * size,
  };

  const { data, error } = await sb.rpc('gestor_orders_list', {
    ...baseParams,
    p_sort: f.sort || 'data',
    p_dir: f.dir || 'desc',
  });

  if (error) {
    const msg = String(error.message || '');
    if (error.code === 'PGRST202' || msg.includes('p_sort') || msg.includes('Could not find the function')) {
      const retry = await sb.rpc('gestor_orders_list', baseParams);
      if (retry.error) throw new Error(retry.error.message);
      return retry.data as { total: number; rows: Row[] };
    }
    throw new Error(msg);
  }

  return data as { total: number; rows: Row[] };
}

export async function orderFacets(storeId: string): Promise<{ payment: string[]; channel: string[] }> {
  const { data, error } = await sb.rpc('gestor_orders_facets', { p_store: storeId });
  if (error) throw new Error(error.message);
  return data as { payment: string[]; channel: string[] };
}

export async function getOrder(id: string): Promise<OrderDetail> {
  const { data, error } = await sb.rpc('gestor_order_detail', { p_order: id });
  if (error) throw new Error(error.message);
  return data as OrderDetail;
}

export async function setFulfillment(
  id: string,
  status: string,
  tracking: string,
  trackingUrl: string,
  note: string,
): Promise<void> {
  const { error } = await sb.rpc('gestor_order_set_fulfillment', {
    p_order: id,
    p_status: status,
    p_tracking: tracking || null,
    p_tracking_url: trackingUrl || null,
    p_note: note,
  });
  if (error) throw new Error(error.message);
}

export async function cancelOrder(id: string, restock: boolean, reason: string): Promise<RestockedItem[]> {
  const { data, error } = await sb.rpc('gestor_order_cancel', {
    p_order: id,
    p_restock: restock,
    p_reason: reason || null,
  });
  if (error) throw new Error(error.message);
  return (data || []) as RestockedItem[];
}
export type ReopenResult = {
  ok: boolean;
  unavailable: string[];
  items: { sku: string; balance: number }[];
  message: string | null;
};

export async function reopenOrder(id: string, reason: string): Promise<ReopenResult> {
  const { data, error } = await sb.rpc('gestor_order_reopen', { p_order: id, p_reason: reason });
  if (error) throw new Error(error.message);
  const d: any = (Array.isArray(data) ? data[0] : data) ?? {};
  const rawMissing: any = d.unavailable ?? d.missing ?? d.insufficient ?? d.skus_unavailable ?? [];
  const unavailable: string[] = (Array.isArray(rawMissing) ? rawMissing : [])
    .map((x: any) => (typeof x === 'string' ? x : String(x?.sku ?? x?.name ?? '')))
    .filter(Boolean);
  const items = (Array.isArray(d.items) ? d.items : [])
    .filter((i: any) => i?.sku != null && i?.balance != null)
    .map((i: any) => ({ sku: String(i.sku), balance: Number(i.balance) }));
  return {
    ok: d.ok !== false && unavailable.length === 0,
    unavailable,
    items,
    message: typeof d.message === 'string' ? d.message : null,
  };
}

export async function softDeleteOrder(
  id: string,
  reason: 'teste' | 'duplicado' | 'erro' | 'outro',
  note?: string,
  deleteCase: 'teste' | 'etiqueta' = 'teste',
  labelCanceled = false,
): Promise<{ ok: boolean; already_deleted?: boolean; stock_reversed?: any[] }> {
  const { data, error } = await sb.rpc('gestor_order_soft_delete', {
    p_order: id,
    p_reason: reason,
    p_note: note?.trim() || null,
    p_case: deleteCase,
    p_label_canceled: labelCanceled,
  });
  if (error) throw error;
  return data;
}

export async function restoreOrder(id: string): Promise<{ ok: boolean }> {
  const { data, error } = await sb.rpc('gestor_order_restore', { p_order: id });
  if (error) throw error;
  return data;
}

export async function clearTestOrders(storeId: string): Promise<{ ok: boolean; cleared: number }> {
  const { data, error } = await sb.rpc('gestor_orders_clear_tests', { p_store: storeId });
  if (error) throw error;
  return data;
}
