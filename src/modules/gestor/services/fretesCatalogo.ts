import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type ShippingKind =
  | 'frete_simples' | 'retirada' | 'correios' | 'jt'
  | 'melhor_envio' | 'transportadora' | 'outro';

export const SHIPPING_KINDS: { value: ShippingKind; label: string }[] = [
  { value: 'frete_simples', label: 'Frete simples' },
  { value: 'retirada', label: 'Retirada' },
  { value: 'correios', label: 'Correios' },
  { value: 'jt', label: 'J&T Express' },
  { value: 'melhor_envio', label: 'Melhor Envio' },
  { value: 'transportadora', label: 'Transportadora' },
  { value: 'outro', label: 'Outro' },
];

export interface ShippingMethod {
  id: string;
  name: string;
  carrier: string | null;
  kind: ShippingKind;
  shipping_option_id: string | null;
  option_label: string | null;
  option_amount: number | null;
  tracking_url: string | null;
  active: boolean;
  sort_order: number;
  aliases: number;
}

export interface ShippingAlias {
  id: string;
  method_id: string;
  raw_provider: string | null;
  raw_service: string;
  source: string;
  channels?: string | null;
  pedidos?: number;
}

export interface ShippingCatalog {
  can_edit: boolean;
  methods: ShippingMethod[];
  aliases: ShippingAlias[];
}

export interface UnlinkedShipping {
  shipping_provider: string | null;
  shipping_service: string;
  pedidos: number;
  ultimo: string | null;
  pedido_exemplo: string | null;
  channels?: string | null;
}

export interface ShippingMethodInput {
  id: string | null;
  name: string;
  carrier: string;
  kind: ShippingKind;
  optionId: string | null;
  trackingUrl: string;
  active: boolean;
}

export async function getShippingCatalog(storeId: string): Promise<ShippingCatalog> {
  const { data, error } = await sb.rpc('gestor_shipping_catalog', { p_store: storeId });
  if (error) throw new Error(error.message);
  const d = (data ?? {}) as Partial<ShippingCatalog>;
  return { can_edit: !!d.can_edit, methods: d.methods ?? [], aliases: d.aliases ?? [] };
}

export async function listUnlinkedShipping(storeId: string): Promise<UnlinkedShipping[]> {
  const { data, error } = await sb.rpc('gestor_shipping_unlinked', { p_store: storeId });
  if (error) throw new Error(error.message);
  return ((data ?? []) as UnlinkedShipping[]).map((r) => ({ ...r, pedidos: Number(r.pedidos) }));
}

export async function saveShippingMethod(storeId: string, m: ShippingMethodInput): Promise<string> {
  const { data, error } = await sb.rpc('gestor_shipping_method_save', {
    p_store: storeId,
    p_id: m.id,
    p_name: m.name,
    p_carrier: m.carrier || null,
    p_kind: m.kind,
    p_option_id: m.optionId,
    p_tracking_url: m.trackingUrl || null,
    p_active: m.active,
    p_sort: null,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function deleteShippingMethod(id: string): Promise<void> {
  const { error } = await sb.rpc('gestor_shipping_method_delete', { p_id: id });
  if (error) throw new Error(error.message);
}

export async function linkShippingAlias(
  storeId: string, methodId: string, provider: string, service: string,
): Promise<void> {
  const { error } = await sb.rpc('gestor_shipping_alias_link', {
    p_store: storeId, p_method: methodId, p_provider: provider, p_service: service, p_source: 'manual',
  });
  if (error) throw new Error(error.message);
}

export async function unlinkShippingAlias(aliasId: string): Promise<void> {
  const { error } = await sb.rpc('gestor_shipping_alias_unlink', { p_alias: aliasId });
  if (error) throw new Error(error.message);
}