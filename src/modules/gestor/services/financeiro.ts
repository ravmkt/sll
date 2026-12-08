import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type FinMethodKey = 'cash' | 'pix' | 'debit' | 'credit' | 'transfer' | 'receivable' | 'boleto';
export type FinScope = 'pdv' | 'ecommerce' | 'both';

export const METHOD_ORDER: FinMethodKey[] = ['cash', 'pix', 'debit', 'credit', 'transfer', 'receivable', 'boleto'];
export const METHOD_LABEL: Record<FinMethodKey, string> = {
  cash: 'Dinheiro',
  pix: 'Pix',
  debit: 'Cartão de débito',
  credit: 'Cartão de crédito',
  transfer: 'Transferência',
  receivable: 'A prazo (fiado)',
  boleto: 'Boleto',
};
export const SCOPE_LABEL: Record<FinScope, string> = { both: 'PDV e e-commerce', pdv: 'Só PDV', ecommerce: 'Só e-commerce' };

export interface FinMethod { method: FinMethodKey; enabled: boolean; scope: FinScope; discount_pct: number; receive_days: number }
export interface FinSettings {
  max_installments: number; max_interest_free: number; min_installment_value: number; fees_source?: 'manual' | 'gateway'; fees_source?: 'manual' | 'gateway';
  pix_key_type: string | null; pix_key: string | null; pix_receiver_name: string | null; pix_city: string | null;
}
export interface FinFee { method: 'debit' | 'credit'; installments: number; fee_pct: number }
export interface FinGateway { provider: string; enabled: boolean; mode: 'test' | 'live'; has_secret: boolean }
export interface FinMap { platform: string; platform_method: string; method: FinMethodKey; installments?: number | null }
export interface FinPayload {
  settings: FinSettings; methods: FinMethod[]; fees: FinFee[]; gateways: FinGateway[]; platform_map: FinMap[];
}
export interface FinConfig extends FinPayload {
  can_edit: boolean; inherits_from: string | null; effective_channel: string;
  gateway_provider?: string | null;
  /** Como o Pix do canal e cobrado: pelo gateway ou por chave (QR manual). */
  pix_mode?: 'static' | 'gateway';
  /** Taxas que valem na cobranca (gateway do canal, se houver). Cache antigo pode nao ter. */
  effective_fees?: FinFee[];
}

export async function getFinConfig(storeId: string, channel: string): Promise<FinConfig> {
  const { data, error } = await sb.rpc('gestor_fin_get', { p_store: storeId, p_channel: channel });
  if (error) throw new Error(error.message);
  const d: any = data || {};
  const s: any = d.settings || {};
  return {
    can_edit: !!d.can_edit,
    inherits_from: d.inherits_from ?? null,
    effective_channel: d.effective_channel ?? channel,
    gateway_provider: d.gateway_provider ?? null,
    pix_mode: d.pix_mode === 'static' ? 'static' : 'gateway',
    effective_fees: ((d.effective_fees ?? d.fees ?? []) as any[]).map((f) => ({ method: f.method, installments: Number(f.installments), fee_pct: Number(f.fee_pct) })),
    settings: {
      max_installments: Number(s.max_installments ?? 12),
      max_interest_free: Number(s.max_interest_free ?? 1),
      min_installment_value: Number(s.min_installment_value ?? 0),
      fees_source: s.fees_source === 'gateway' ? 'gateway' : 'manual',
      fees_source: s.fees_source === 'gateway' ? 'gateway' : 'manual',
      pix_key_type: s.pix_key_type ?? null,
      pix_key: s.pix_key ?? null,
      pix_receiver_name: s.pix_receiver_name ?? null,
      pix_city: s.pix_city ?? null,
    },
    methods: ((d.methods || []) as any[]).map((m) => ({
      method: m.method, enabled: !!m.enabled, scope: m.scope, discount_pct: Number(m.discount_pct || 0), receive_days: Number(m.receive_days || 0),
    })),
    fees: ((d.fees || []) as any[]).map((f) => ({ method: f.method, installments: Number(f.installments), fee_pct: Number(f.fee_pct) })),
    gateways: ((d.gateways || []) as any[]).map((g) => ({ provider: g.provider, enabled: !!g.enabled, mode: g.mode, has_secret: !!g.has_secret })),
    platform_map: ((d.platform_map || []) as any[]).map((p) => ({ platform: p.platform ?? channel, platform_method: p.platform_method, method: p.method, installments: p.installments == null ? null : Number(p.installments) })),
  };
}

export async function saveFinConfig(storeId: string, payload: FinPayload, channel: string): Promise<void> {
  const { error } = await sb.rpc('gestor_fin_save', { p_store: storeId, p_data: payload, p_channel: channel });
  if (error) throw new Error(error.message);
}

async function callGateway(body: Record<string, unknown>): Promise<any> {
  const { data, error } = await supabase.functions.invoke('gestor-fin-gateway', { body });
  if (error) {
    let msg = error.message;
    try { const j = await (error as any).context.json(); if (j?.error) msg = String(j.error); } catch { /* mantem */ }
    throw new Error(msg);
  }
  if ((data as any)?.error) throw new Error(String((data as any).error));
  return data;
}

/** Testa a chave no gateway e guarda no Vault. Devolve o modo detectado. */
export async function saveGatewayKey(storeId: string, provider: string, secret: string): Promise<'test' | 'live'> {
  const d = await callGateway({ action: 'save_key', store_id: storeId, provider, secret });
  return d.mode as 'test' | 'live';
}

export async function clearGatewayKey(storeId: string, provider: string): Promise<void> {
  await callGateway({ action: 'clear_key', store_id: storeId, provider });
}

// ---- Validade das cobrancas (Pix/cartao) por canal ----
export interface PayExpiry { pix_mode: 'static' | 'gateway'; has_terminal: boolean; pix_min: number; card_min: number; boleto_days: number; can_edit: boolean }

export async function getPaymentExpiry(storeId: string, channel: string): Promise<PayExpiry> {
  const { data, error } = await sb.rpc('gestor_channel_payment_get', { p_store: storeId, p_channel: channel });
  if (error) throw new Error(error.message);
  const d = (data ?? {}) as Partial<PayExpiry> & { boleto_expiration_days?: number };
  return {
    pix_mode: d.pix_mode === 'gateway' ? 'gateway' : 'static',
    has_terminal: !!d.has_terminal,
    pix_min: Number(d.pix_min ?? 10),
    card_min: Number(d.card_min ?? 60),
    boleto_days: Number(d.boleto_days ?? d.boleto_expiration_days ?? 3),
    can_edit: !!d.can_edit,
  };
}

export function expiryError(e: PayExpiry): string | null {
  const ok = (m: number) => Number.isInteger(m) && m >= 5 && m <= 43200;
  if (!ok(e.pix_min)) return 'Validade do Pix: use de 5 minutos a 30 dias.';
  if (!Number.isInteger(e.boleto_days) || e.boleto_days < 1 || e.boleto_days > 30) return 'Validade do boleto: use de 1 a 30 dias.';
  if (!ok(e.card_min)) return 'Validade do cartão: use de 5 minutos a 30 dias.';
  return null;
}

export async function savePaymentExpiry(storeId: string, channel: string, e: PayExpiry): Promise<void> {
  const { error } = await sb.rpc('gestor_channel_payment_set', {
    p_store: storeId, p_channel: channel, p_pix_mode: e.pix_mode, p_has_terminal: e.has_terminal,
    p_pix_exp_minutes: e.pix_min, p_card_exp_minutes: e.card_min, p_boleto_exp_days: e.boleto_days,
  });
  if (error) throw new Error(error.message);
}