import { supabase } from '@/lib/supabase';
import type { OrderType } from './statusTransitions';

const sb: any = supabase;

export type StatusTone = 'warning' | 'danger' | 'info' | 'brand' | 'success' | 'neutral' | 'blue' | 'orange' | 'violet' | 'pink' | 'lime' | 'teal';

export type BaseStage =
  | 'pending' | 'production' | 'separating' | 'ready'
  | 'shipped' | 'out_for_delivery' | 'delivered' | 'completed';

export interface OrderStatus {
  id: string;
  store_id: string;
  name: string;
  tone: StatusTone;
  base_stage: BaseStage | null;
  is_cancel: boolean;
  is_system: boolean;
  active: boolean;
  position: number;
  order_type?: OrderType;
  color_hex?: string | null;
  description?: string | null;
}

export interface OrderStatusInput {
  id: string | null;
  name: string;
  tone: StatusTone;
  base_stage: BaseStage | null;
  is_cancel: boolean;
  active: boolean;
  color_hex?: string | null;
  description?: string | null;
}

export async function listOrderStatuses(storeId: string, onlyActive = false, type: OrderType = 'sale'): Promise<OrderStatus[]> {
  const { data, error } = await sb.rpc('gestor_order_statuses_list_typed', { p_store: storeId, p_type: type });
  if (error) throw new Error(error.message);
  const rows: OrderStatus[] = Array.isArray(data) ? data : ((data as { rows?: OrderStatus[] } | null)?.rows ?? []);
  return rows
    .filter((s) => (onlyActive ? s.active : true))
    .sort((a, b) => a.position - b.position);
}

export async function saveOrderStatus(storeId: string, s: OrderStatusInput, type: OrderType = 'sale'): Promise<void> {
  if (type !== 'sale') {
    const { error: typedError } = await sb.rpc('gestor_order_statuses_save_typed', {
      p_store: storeId,
      p_type: type,
      p_id: s.id,
      p_name: s.name.trim(),
      p_tone: s.tone,
      p_active: s.active,
      p_color_hex: s.color_hex ?? null,
      p_description: s.description ?? null,
    });
    if (typedError) throw new Error(typedError.message);
    return;
  }
  const { error } = await sb.rpc('gestor_order_statuses_save', {
    p_store: storeId,
    p_id: s.id,
    p_name: s.name.trim(),
    p_tone: s.tone,
    p_base_stage: s.is_cancel ? null : s.base_stage,
    p_is_cancel: s.is_cancel,
    p_active: s.active,
    p_color_hex: s.color_hex ?? null,
    p_description: s.description ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function removeOrderStatus(storeId: string, id: string, type: OrderType = 'sale'): Promise<void> {
  const { error } = await sb.rpc(
    type === 'sale' ? 'gestor_order_statuses_remove' : 'gestor_order_statuses_delete_typed',
    { p_store: storeId, p_id: id },
  );
  if (error) throw new Error(error.message);
}

export async function reorderOrderStatuses(storeId: string, ids: string[]): Promise<void> {
  const { error } = await sb.rpc('gestor_order_statuses_reorder', { p_store: storeId, p_ids: ids });
  if (error) throw new Error(error.message);
}
export interface SetStatusResult {
  updated: number;
  failed: { id: string; number: number | string; reason: string }[];
}

export async function setOrdersStatus(storeId: string, orderIds: string[], statusId: string): Promise<SetStatusResult> {
  const { data, error } = await sb.rpc('gestor_orders_set_status', {
    p_store: storeId,
    p_orders: orderIds,
    p_status: statusId,
  });
  if (error) throw new Error(error.message);
  const d = (data ?? {}) as Partial<SetStatusResult>;
  return { updated: Number(d.updated ?? 0), failed: d.failed ?? [] };
}