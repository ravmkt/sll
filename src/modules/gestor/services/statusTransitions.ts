import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type OrderType = 'sale' | 'purchase' | 'production' | 'service';
export type TransitionAction = 'none' | 'post' | 'reverse';

export const ORDER_TYPES: { value: OrderType; label: string }[] = [
  { value: 'sale', label: 'Pedidos de Venda' },
  { value: 'purchase', label: 'Pedidos de Compra' },
  { value: 'production', label: 'Pedidos de Produção' },
  { value: 'service', label: 'Pedidos de Serviço' },
];

export interface StatusTransition {
  id: string;
  store_id: string;
  order_type: OrderType;
  from_status_id: string;
  to_status_id: string;
  stock_action: TransitionAction;
  accounts_action: TransitionAction;
  generate_invoice: boolean;
  active: boolean;
  /** Acoes especificas da categoria (ex.: consume_inputs, update_cost). So chaves true. */
  extra: Record<string, boolean>;
}

export interface TransitionConfig {
  stock_action: TransitionAction;
  accounts_action: TransitionAction;
  generate_invoice: boolean;
  active: boolean;
  extra: Record<string, boolean>;
}

/** Sem registro salvo = transicao ativa e sem acoes. */
export const DEFAULT_TRANSITION: TransitionConfig = {
  stock_action: 'none',
  accounts_action: 'none',
  generate_invoice: false,
  active: true,
  extra: {},
};

export const transitionKey = (from: string, to: string): string => `${from}:${to}`;

export async function listStatusTransitions(storeId: string, type: OrderType): Promise<StatusTransition[]> {
  const { data, error } = await sb.rpc('gestor_status_transitions_list', { p_store: storeId, p_type: type });
  if (error) throw new Error(error.message);
  const list = Array.isArray(data) ? (data as StatusTransition[]) : [];
  return list.map((t) => ({
    ...t,
    extra: t.extra && typeof t.extra === 'object' && !Array.isArray(t.extra) ? t.extra : {},
  }));
}

export async function saveStatusTransition(
  storeId: string, type: OrderType, from: string, to: string, cfg: TransitionConfig,
): Promise<void> {
  const extra = Object.fromEntries(Object.entries(cfg.extra ?? {}).filter(([, v]) => v === true));
  const { error } = await sb.rpc('gestor_status_transitions_save', {
    p_store: storeId,
    p_type: type,
    p_from: from,
    p_to: to,
    p_stock: cfg.stock_action,
    p_accounts: cfg.accounts_action,
    p_invoice: cfg.generate_invoice,
    p_active: cfg.active,
    p_extra: extra,
  });
  if (error) throw new Error(error.message);
}

/** Transicao desativada deixa de ser sugerida (nao bloqueia a mudanca). */
export function isTransitionSuggested(
  map: Map<string, StatusTransition>, from: string, to: string,
): boolean {
  const t = map.get(transitionKey(from, to));
  return t ? t.active : true;
}