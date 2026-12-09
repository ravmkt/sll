import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type ShippingKind =
  | 'frete_simples' | 'retirada' | 'correios' | 'jt'
  | 'melhor_envio' | 'transportadora' | 'outro';

export const SHIPPING_KINDS: { value: ShippingKind; label: string }[] = [
  { value: 'melhor_envio', label: 'Integração (Melhor Envio)' },
  { value: 'correios', label: 'Correios' },
  { value: 'jt', label: 'J&T Express' },
  { value: 'transportadora', label: 'Transportadora' },
  { value: 'frete_simples', label: 'Frete simples / PDV' },
  { value: 'retirada', label: 'Retirada na loja' },
  { value: 'outro', label: 'Outro' },
];

export const MELHOR_ENVIO_SERVICES: { id: number; name: string; carrier: string }[] = [
  { id: 1, name: 'Correios PAC', carrier: 'Correios' },
  { id: 2, name: 'Correios SEDEX', carrier: 'Correios' },
  { id: 3, name: 'Jadlog .Package', carrier: 'Jadlog' },
  { id: 4, name: 'Jadlog .Com', carrier: 'Jadlog' },
  { id: 17, name: 'Mini Envios (Correios)', carrier: 'Correios' },
  { id: 27, name: 'Loggi Express', carrier: 'Loggi' },
  { id: 31, name: 'J&T Express', carrier: 'J&T Express' },
  { id: 15, name: 'Azul Cargo Express', carrier: 'Azul Cargo' },
];

export interface ShippingMethod {
  id: string;
  name: string;
  carrier: string | null;
  kind: ShippingKind;
  color: string | null;
  shipping_option_id: string | null;
  option_label: string | null;
  option_amount: number | null;
  integration_provider: string | null;
  integration_service_id: number | null;
  integration_service_name: string | null;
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
  color: string | null;
  optionId: string | null;
  integrationProvider: string;
  integrationServiceId: number | null;
  integrationServiceName: string;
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
    p_integration_provider: m.integrationProvider || null,
    p_integration_service_id: m.integrationServiceId ?? null,
    p_integration_service_name: m.integrationServiceName || null,
    p_color: m.color || null,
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