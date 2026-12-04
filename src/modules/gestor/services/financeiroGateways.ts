import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export const GATEWAY_LABEL: Record<string, string> = {
  pagarme: 'Pagar.me',
  vindi: 'Vindi',
  pagseguro: 'PagSeguro',
  paypal: 'PayPal',
  mercadopago: 'Mercado Pago',
  asaas: 'Asaas',
  stripe: 'Stripe',
};
export const GATEWAY_PROVIDERS: string[] = Object.keys(GATEWAY_LABEL);
export const gatewayName = (p: string): string => GATEWAY_LABEL[p] ?? p;

export interface StoreGateway { provider: string; enabled: boolean; mode: 'test' | 'live'; has_secret: boolean }
export interface GatewayFee { method: 'debit' | 'credit'; installments: number; fee_pct: number }

export async function listGateways(storeId: string): Promise<StoreGateway[]> {
  const { data, error } = await sb
    .from('gestor_fin_gateways')
    .select('provider,enabled,mode,has_secret')
    .eq('store_id', storeId)
    .order('provider');
  if (error) throw new Error(error.message);
  return ((data ?? []) as any[]).map((g) => ({
    provider: String(g.provider),
    enabled: !!g.enabled,
    mode: (g.mode === 'live' ? 'live' : 'test') as 'test' | 'live',
    has_secret: !!g.has_secret,
  }));
}

export async function addGateway(storeId: string, provider: string): Promise<void> {
  const { error } = await sb.rpc('gestor_fin_gateway_add', { p_store: storeId, p_provider: provider });
  if (error) throw new Error(error.message);
}

export async function getGatewayFees(storeId: string, provider: string): Promise<GatewayFee[]> {
  const { data, error } = await sb.rpc('gestor_fin_gateway_fees_get', { p_store: storeId, p_provider: provider });
  if (error) throw new Error(error.message);
  return ((Array.isArray(data) ? data : []) as any[]).map((f) => ({
    method: f.method === 'debit' ? 'debit' : 'credit',
    installments: Number(f.installments),
    fee_pct: Number(f.fee_pct),
  }));
}

export async function saveGatewayFees(storeId: string, provider: string, fees: GatewayFee[]): Promise<void> {
  const { error } = await sb.rpc('gestor_fin_gateway_fees_save', { p_store: storeId, p_provider: provider, p_fees: fees });
  if (error) throw new Error(error.message);
}

/** channel -> gateway escolhido (null = nenhum). */
export async function getChannelGateways(storeId: string): Promise<Record<string, string | null>> {
  const { data, error } = await sb.from('gestor_channels').select('channel,gateway_provider').eq('store_id', storeId);
  if (error) throw new Error(error.message);
  const out: Record<string, string | null> = {};
  for (const r of (data ?? []) as { channel: string; gateway_provider: string | null }[]) out[r.channel] = r.gateway_provider ?? null;
  return out;
}

export async function setChannelGateway(storeId: string, channel: string, provider: string | null): Promise<void> {
  const { error } = await sb.rpc('gestor_channel_set_gateway', { p_store: storeId, p_channel: channel, p_provider: provider });
  if (error) throw new Error(error.message);
}