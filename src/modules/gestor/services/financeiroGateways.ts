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
  const { data, error } = await sb.rpc('gestor_fin_gateways_list', { p_store: storeId });
  if (error) throw new Error(error.message);
  return ((Array.isArray(data) ? data : []) as any[]).map((g) => ({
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
  const { data, error } = await sb.rpc('gestor_channel_gateways_get', { p_store: storeId });
  if (error) throw new Error(error.message);
  const out: Record<string, string | null> = {};
  for (const r of (Array.isArray(data) ? data : []) as { channel: string; gateway_provider: string | null }[]) out[r.channel] = r.gateway_provider ?? null;
  return out;
}

export async function setChannelGateway(storeId: string, channel: string, provider: string | null): Promise<void> {
  const { error } = await sb.rpc('gestor_channel_set_gateway', { p_store: storeId, p_channel: channel, p_provider: provider });
  if (error) throw new Error(error.message);
}

// ---- Regras por gateway (gestor_fin_gateway_settings) ----
export interface GatewaySettings {
  pix_enabled: boolean; debit_enabled: boolean; credit_enabled: boolean; boleto_enabled: boolean;
  max_installments: number; max_interest_free: number; min_installment_value: number;
  fees_source: 'manual' | 'gateway';
  pix_fee_pct: number; pix_fee_fixed: number; boleto_fee_pct: number; boleto_fee_fixed: number;
}

export const DEFAULT_GATEWAY_SETTINGS: GatewaySettings = {
  pix_enabled: true, debit_enabled: true, credit_enabled: true, boleto_enabled: true,
  max_installments: 12, max_interest_free: 1, min_installment_value: 0, fees_source: 'manual',
  pix_fee_pct: 0, pix_fee_fixed: 0, boleto_fee_pct: 0, boleto_fee_fixed: 0,
};

function normSettings(g: any): GatewaySettings {
  const d = DEFAULT_GATEWAY_SETTINGS;
  return {
    pix_enabled: g.pix_enabled ?? d.pix_enabled,
    debit_enabled: g.debit_enabled ?? d.debit_enabled,
    credit_enabled: g.credit_enabled ?? d.credit_enabled,
    boleto_enabled: g.boleto_enabled ?? d.boleto_enabled,
    max_installments: Number(g.max_installments ?? d.max_installments),
    max_interest_free: Number(g.max_interest_free ?? d.max_interest_free),
    min_installment_value: Number(g.min_installment_value ?? d.min_installment_value),
    fees_source: g.fees_source === 'gateway' ? 'gateway' : 'manual',
    pix_fee_pct: Number(g.pix_fee_pct ?? 0),
    pix_fee_fixed: Number(g.pix_fee_fixed ?? 0),
    boleto_fee_pct: Number(g.boleto_fee_pct ?? 0),
    boleto_fee_fixed: Number(g.boleto_fee_fixed ?? 0),
  };
}

/** provider -> regras (so dos gateways cadastrados na loja). */
export async function getGatewaySettings(storeId: string): Promise<Record<string, GatewaySettings>> {
  const { data, error } = await sb.rpc('gestor_fin_gateway_settings_get', { p_store: storeId });
  if (error) throw new Error(error.message);
  const out: Record<string, GatewaySettings> = {};
  for (const g of (Array.isArray(data) ? data : []) as any[]) out[String(g.provider)] = normSettings(g);
  return out;
}

export async function saveGatewaySettings(storeId: string, provider: string, s: GatewaySettings): Promise<void> {
  const { error } = await sb.rpc('gestor_fin_gateway_settings_save', { p_store: storeId, p_provider: provider, p_data: s });
  if (error) throw new Error(error.message);
}