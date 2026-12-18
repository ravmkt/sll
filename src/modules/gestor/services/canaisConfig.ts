import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type ChannelKind = 'ecommerce' | 'physical' | 'marketplace';
export interface ChannelRow {
  channel: string; active: boolean; warehouse_id: string | null; inherit_from: string | null;
  kind: ChannelKind; label: string | null; is_fin_base?: boolean;
}
export interface StatusRow { external_status: string; gestor_status: string; payment_status: string; returns_stock: boolean }
export interface WarehouseOpt { id: string; name: string; is_ecommerce?: boolean }
export interface ChannelsConfig {
  can_edit: boolean;
  channels: ChannelRow[];
  status_map: (StatusRow & { channel: string })[];
  warehouses: WarehouseOpt[];
}

export const CHANNEL_LABEL: Record<string, string> = {
  yampi: 'Yampi',
  pdv: 'PDV',
  nuvemshop: 'Nuvemshop',
  mercadolivre: 'Mercado Livre',
  tiktok: 'TikTok Shop',
  shopee: 'Shopee',
  amazon: 'Amazon',
  legado: 'Legado',
};
export const KNOWN_CHANNELS = Object.keys(CHANNEL_LABEL);
export const channelName = (c: string) => CHANNEL_LABEL[c] ?? c;

/** Canal-base dos pagamentos (vem do banco: is_fin_base). Na tela aparece como "Padrao (Financeiro)". */
let finBaseKey: string | null = null;
/** Chave do canal-base dos pagamentos da loja (preenchida por getChannelsConfig). */
export const getFinBaseChannel = (): string | null => finBaseKey;
export const sourceName = (c: string) => (finBaseKey && c === finBaseKey ? 'Padrão (Meios de pagamento)' : channelName(c));

export const GESTOR_STATUS: { value: string; label: string }[] = [
  { value: 'pending', label: 'Pendente' },
  { value: 'paid', label: 'Pago' },
  { value: 'processing', label: 'Em separação' },
  { value: 'shipped', label: 'Enviado' },
  { value: 'delivered', label: 'Entregue' },
  { value: 'canceled', label: 'Cancelado' },
  { value: 'returned', label: 'Devolvido' },
];
export const PAYMENT_STATUS: { value: string; label: string }[] = [
  { value: '', label: 'Não altera' },
  { value: 'pending', label: 'Pendente' },
  { value: 'paid', label: 'Pago' },
  { value: 'refunded', label: 'Reembolsado' },
  { value: 'failed', label: 'Falhou' },
];

export async function getChannelsConfig(storeId: string): Promise<ChannelsConfig> {
  const { data, error } = await sb.rpc('gestor_channels_get', { p_store: storeId });
  if (error) throw new Error(error.message);
  try {
    const { data: lab } = await sb.from('gestor_channels').select('channel,label').eq('store_id', storeId);
    for (const r of (lab || []) as { channel: string; label: string | null }[]) {
      if (r.label) CHANNEL_LABEL[r.channel] = r.label;
    }
  } catch { /* sem nome salvo: usa a chave do canal */ }
  const d: any = data || {};
  finBaseKey = (((d.channels || []) as any[]).find((c) => c.is_fin_base)?.channel ?? null) as string | null;
  return {
    can_edit: !!d.can_edit,
    channels: ((d.channels || []) as any[]).map((c) => ({
      channel: c.channel, active: !!c.active, warehouse_id: c.warehouse_id ?? null, inherit_from: c.inherit_from ?? null,
      kind: (c.kind ?? 'ecommerce') as ChannelKind, label: (c.label ?? null) as string | null, is_fin_base: !!c.is_fin_base,
    })),
    status_map: ((d.status_map || []) as any[]).map((m) => ({
      channel: m.channel, external_status: m.external_status, gestor_status: m.gestor_status,
      payment_status: m.payment_status ?? '', returns_stock: !!m.returns_stock,
    })),
    warehouses: ((d.warehouses || []) as any[]).map((w) => ({ id: w.id, name: w.name, is_ecommerce: !!w.is_ecommerce })),
  };
}

export async function saveChannel(storeId: string, channel: string, active: boolean, warehouseId: string | null): Promise<void> {
  const { error } = await sb.rpc('gestor_channel_save', {
    p_store: storeId, p_channel: channel, p_active: active, p_warehouse: warehouseId,
  });
  if (error) throw new Error(error.message);
}

export async function renameChannel(storeId: string, channel: string, label: string): Promise<void> {
  const clean = label.trim();
  const { error } = await sb.rpc('gestor_channel_rename', {
    p_store: storeId, p_channel: channel, p_label: clean,
  });
  if (error) throw new Error(error.message);
  CHANNEL_LABEL[channel] = clean;
}

export async function createChannel(
  storeId: string, channel: string, kind: ChannelKind, label: string,
  warehouseId: string | null, inherit: string | null,
): Promise<Record<string, unknown>> {
  const { data, error } = await sb.rpc('gestor_channel_create', {
    p_store: storeId, p_channel: channel, p_kind: kind, p_label: label,
    p_warehouse: warehouseId, p_inherit: inherit,
  });
  if (error) throw new Error(error.message);
  return (data ?? {}) as Record<string, unknown>;
}

export async function setChannelInherit(storeId: string, channel: string, from: string | null): Promise<void> {
  const { error } = await sb.rpc('gestor_channel_set_inherit', { p_store: storeId, p_channel: channel, p_from: from });
  if (error) throw new Error(error.message);
}

export async function saveStatusMap(storeId: string, channel: string, rows: StatusRow[]): Promise<void> {
  const { error } = await sb.rpc('gestor_channel_status_save', {
    p_store: storeId, p_channel: channel,
    p_rows: rows.map((r) => ({
      external_status: r.external_status.trim(), gestor_status: r.gestor_status,
      payment_status: r.payment_status || null, returns_stock: r.returns_stock,
    })),
  });
  if (error) throw new Error(error.message);
}
export interface ChannelDeleteCheck { can_delete: boolean; reasons: string[]; config: Record<string, number>; history: Record<string, number> }

/** Diz se o canal pode ser excluido e o que sera apagado junto (configuracao). */
export async function checkChannelDelete(storeId: string, channel: string): Promise<ChannelDeleteCheck> {
  const { data, error } = await sb.rpc('gestor_channel_delete_check', { p_store: storeId, p_channel: channel });
  if (error) throw new Error(error.message);
  const d: any = data ?? {};
  return {
    can_delete: !!d.can_delete,
    reasons: Array.isArray(d.reasons) ? d.reasons.map(String) : [],
    config: (d.config ?? {}) as Record<string, number>,
    history: (d.history ?? {}) as Record<string, number>,
  };
}

export async function deleteChannel(storeId: string, channel: string): Promise<void> {
  const { error } = await sb.rpc('gestor_channel_delete', { p_store: storeId, p_channel: channel });
  if (error) throw new Error(error.message);
}

// ---------- Fretes e Pix por canal (PDV) ----------
export interface ChannelShippingOption {
  id: string; label: string; kind: string; value: number;
  days_min: number | null; days_max: number | null; enabled: boolean;
}
export interface ChannelShippingData { can_edit: boolean; options: ChannelShippingOption[] }

export async function getChannelShipping(storeId: string, channel: string): Promise<ChannelShippingData> {
  const { data, error } = await sb.rpc('gestor_channel_shipping_get', { p_store: storeId, p_channel: channel });
  if (error) throw new Error(error.message);
  const d: any = data ?? {};
  const list: any[] = Array.isArray(d.options) ? d.options : [];
  return {
    can_edit: d.can_edit === true,
    options: list.map((o) => ({
      id: String(o.id),
      label: String(o.label ?? ''),
      kind: String(o.kind ?? 'fixed'),
      value: Number(o.value ?? 0),
      days_min: o.days_min == null ? null : Number(o.days_min),
      days_max: o.days_max == null ? null : Number(o.days_max),
      enabled: o.enabled !== false,
    })),
  };
}

/** Recebe os ids DESATIVADOS neste canal. Lista vazia = todos ativos. */
export async function setChannelShipping(storeId: string, channel: string, disabledIds: string[]): Promise<void> {
  const { error } = await sb.rpc('gestor_channel_shipping_set', { p_store: storeId, p_channel: channel, p_disabled: disabledIds });
  if (error) throw new Error(error.message);
}

export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';
export interface PixInfo {
  pix_key_type: string | null; pix_key: string | null; pix_receiver_name: string | null; pix_city: string | null;
}
export interface ChannelPixData { can_edit: boolean; is_base: boolean; own: boolean; general: PixInfo; effective: PixInfo }

const pixInfo = (o: any): PixInfo => ({
  pix_key_type: o?.pix_key_type ?? null,
  pix_key: o?.pix_key ?? null,
  pix_receiver_name: o?.pix_receiver_name ?? null,
  pix_city: o?.pix_city ?? null,
});

export async function getChannelPix(storeId: string, channel: string): Promise<ChannelPixData> {
  const { data, error } = await sb.rpc('gestor_channel_pix_get', { p_store: storeId, p_channel: channel });
  if (error) throw new Error(error.message);
  const d: any = data ?? {};
  return {
    can_edit: d.can_edit === true,
    is_base: d.is_base === true,
    own: d.own === true,
    general: pixInfo(d.general),
    effective: pixInfo(d.effective),
  };
}

/** pix_key vazio = volta para a chave geral da loja. */
export async function setChannelPix(storeId: string, channel: string, info: PixInfo): Promise<void> {
  const { error } = await sb.rpc('gestor_channel_pix_set', {
    p_store: storeId, p_channel: channel,
    p_data: {
      pix_key_type: info.pix_key_type, pix_key: info.pix_key,
      pix_receiver_name: info.pix_receiver_name, pix_city: info.pix_city,
    },
  });
  if (error) throw new Error(error.message);
}
