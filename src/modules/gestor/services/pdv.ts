import { supabase } from '@/lib/supabase';
import { setOrderOrigin } from './canaisVenda';
import type { SaleOrigin } from './canaisVenda';
import { assertOfflineSale, cleanCustomer, consumeCachedStock, queueSale, resolveCustomer } from './pdvOffline';
import type { NewCustomer } from './pdvOffline';
import { isContingency, isNetworkFailure, reportNetworkFailure, withTimeout } from './pdvNet';

const sb: any = supabase;

export type PdvMethod = 'cash' | 'pix' | 'debit' | 'credit' | 'transfer' | 'other' | 'receivable';

export interface PdvItemInput { variant_id: string; qty: number; unit_price: number; discount?: number }
export interface PdvPaymentInput {
  method: PdvMethod;
  /** Parcela bruta da venda coberta por este meio (antes do desconto automatico do meio). */
  amount: number;
  installments?: number;
  cash_given?: number;
  /** Previa do desconto do meio calculada no caixa (usada apenas na auditoria offline). */
  preview_method_discount?: number;
}

export interface PdvSaleInput {
  storeId: string;
  customerId?: string | null;
  items: PdvItemInput[];
  discount?: number;
  autoDiscount?: boolean;
  shipping?: number;
  /** Frete grátis: o servidor zera o frete e confere se o vendedor pode. */
  freeShipping?: boolean;
  payments: PdvPaymentInput[];
  sendToExpedition?: boolean; shippingProvider?: string | null; shippingService?: string | null; shippingServiceId?: number | null;
  sellerId?: string | null;
  warehouseId?: string | null;
  note?: string | null;
  idemKey: string;
  channel?: string | null;
  origin?: SaleOrigin | null;
  /** Cliente novo (CPF/WhatsApp). Resolvido antes da venda; se a rede cair, vai junto para a fila. */
  newCustomer?: NewCustomer | null;
}

export interface PdvSaleResult {
  order_id: string;
  number: number;
  total: number;
  method_discount_total?: number;
  interest_total: number;
  change_amount: number;
  duplicate: boolean;
  /** true = venda salva na fila deste aparelho (sem internet). number vem 0. */
  queued?: boolean;
  /** Numero provisorio (OFF-...) da venda na fila. */
  provisional?: string | null;
}

export interface PdvSettings { default_warehouse_id: string | null; max_interest_free: number; receipt_width_mm: 58 | 80 }
export interface PdvCardFee { method: 'debit' | 'credit'; installments: number; fee_pct: number }
export interface PdvCharge { fee_pct: number; interest: number; charged: number }

export const newSaleKey = (): string => crypto.randomUUID();

const SALE_TIMEOUT_MS = 8000;

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Salva a venda na fila local, com a MESMA chave de idempotencia (se o servidor ja recebeu, nao duplica). */
async function enqueueSale(i: PdvSaleInput): Promise<PdvSaleResult> {
  const autoDisc = i.autoDiscount ?? true;
  const off = {
    storeId: i.storeId,
    customerId: i.customerId ?? null,
    newCustomer: i.newCustomer ?? null,
    items: i.items,
    discount: i.discount ?? 0,
    autoDiscount: autoDisc,
    shipping: i.shipping ?? 0,
    freeShipping: !!i.freeShipping,
    payments: i.payments,
    sendToExpedition: !!i.sendToExpedition,
    shippingProvider: i.shippingProvider ?? null,
    shippingService: i.shippingService ?? null,
    shippingServiceId: i.shippingServiceId ?? null,
    sellerId: i.sellerId ?? null,
    warehouseId: i.warehouseId ?? null,
    note: i.note ?? null,
    channel: i.channel || 'pdv',
    origin: i.origin ?? null,
    idem: i.idemKey,
  };
  await assertOfflineSale(off);
  const item = await queueSale(off);
  await consumeCachedStock(i.storeId, i.warehouseId, i.items);

  const subtotal = i.items.reduce((s, x) => s + Number(x.unit_price) * Number(x.qty) - Number(x.discount ?? 0), 0);
  const methodDisc = autoDisc && Number(i.discount ?? 0) === 0
    ? r2(i.payments.reduce((s, p) => s + Number(p.preview_method_discount ?? 0), 0))
    : 0;
  const total = r2(subtotal - Number(i.discount ?? 0) - methodDisc + (i.freeShipping ? 0 : Number(i.shipping ?? 0)));
  const cash = i.payments.find((p) => p.method === 'cash');
  const cashNet = cash ? r2(Number(cash.amount) - (autoDisc && Number(i.discount ?? 0) === 0 ? Number(cash.preview_method_discount ?? 0) : 0)) : 0;
  const change = cash && cash.cash_given ? r2(Math.max(Number(cash.cash_given) - cashNet, 0)) : 0;
  return {
    order_id: '', number: 0, total, method_discount_total: methodDisc, interest_total: 0, change_amount: change,
    duplicate: false, queued: true, provisional: item.provisional ?? null,
  };
}

export async function createPdvSale(i: PdvSaleInput): Promise<PdvSaleResult> {
  if (isContingency()) return enqueueSale(i);

  let res: PdvSaleResult;
  try {
    let customerId = i.customerId ?? null;
    if (!customerId && i.newCustomer) {
      const nc = cleanCustomer(i.newCustomer);
      if (nc) customerId = await withTimeout(resolveCustomer(i.storeId, nc), SALE_TIMEOUT_MS);
    }
    const call = Promise.resolve(sb.rpc('gestor_pdv_sale_sync', {
      p_store: i.storeId,
      p_customer: customerId,
      p_items: i.items,
      p_discount: i.discount ?? 0,
      p_shipping: i.shipping ?? 0,
      p_free_shipping: !!i.freeShipping,
      p_payments: i.payments,
      p_send_to_expedition: !!i.sendToExpedition,
      p_shipping_provider: i.shippingProvider ?? null,
      p_shipping_service: i.shippingService ?? null,
      p_shipping_service_id: i.shippingServiceId ?? null,
      p_seller: i.sellerId ?? null,
      p_warehouse: i.warehouseId ?? null,
      p_note: i.note ?? null,
      p_idem: i.idemKey,
      p_channel: i.channel || 'pdv',
      p_auto_discount: i.autoDiscount ?? true,
    }));
    const { data, error } = await withTimeout(call, SALE_TIMEOUT_MS) as { data: unknown; error: { message: string } | null };
    if (error) throw new Error(error.message);
    res = data as PdvSaleResult;
  } catch (e) {
    // So queda de rede/timeout vai para a fila. Erro de regra (saldo, permissao, desconto) aparece para o operador.
    if (isNetworkFailure(e)) { reportNetworkFailure(); return enqueueSale(i); }
    throw e instanceof Error ? e : new Error(String((e as { message?: unknown })?.message ?? e));
  }

  if (i.origin && res?.order_id) {
    try { await setOrderOrigin(res.order_id, i.origin); }
    catch (e) { console.warn('[PDV] origem não gravada:', e); }
  }
  return res;
}

export async function previewCharge(storeId: string, method: PdvMethod, installments: number, amount: number): Promise<PdvCharge> {
  const { data, error } = await sb.rpc('gestor_pdv_charge', {
    p_store: storeId, p_method: method, p_installments: installments, p_amount: amount,
  });
  if (error) throw new Error(error.message);
  const r = Array.isArray(data) ? data[0] : data;
  return { fee_pct: Number(r?.fee_pct ?? 0), interest: Number(r?.interest ?? 0), charged: Number(r?.charged ?? amount) };
}

export async function loadPdvConfig(storeId: string): Promise<{ settings: PdvSettings; fees: PdvCardFee[] }> {
  const [s, f] = await Promise.all([
    sb.from('gestor_pdv_settings').select('default_warehouse_id,max_interest_free,receipt_width_mm').eq('store_id', storeId).maybeSingle(),
    sb.from('gestor_pdv_card_fees').select('method,installments,fee_pct').eq('store_id', storeId).order('installments'),
  ]);
  if (s.error) throw new Error(s.error.message);
  if (f.error) throw new Error(f.error.message);
  return {
    settings: s.data ?? { default_warehouse_id: null, max_interest_free: 1, receipt_width_mm: 80 },
    fees: (f.data ?? []) as PdvCardFee[],
  };
}