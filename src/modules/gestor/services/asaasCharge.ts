import { supabase } from '@/lib/supabase';
import { setOrderOrigin } from './canaisVenda';
import type { SaleOrigin } from './canaisVenda';

const sb: any = supabase;

export type AsaasMethod = 'pix' | 'credit' | 'boleto';
export type AsaasChargeStatus = 'pending' | 'confirmed' | 'received' | 'overdue' | 'refunded' | 'canceled' | 'failed';
export type AsaasWebhookStatus = 'pending' | 'active' | 'error';

export interface AsaasSaleInput {
  storeId: string;
  customerId: string | null;
  items: { variant_id: string; qty: number; unit_price: number; discount?: number }[];
  discount: number;
  autoDiscount?: boolean;
  shipping: number;
  method: AsaasMethod;
  installments: number;
  payments?: {
    method: string;
    amount: number;
    installments?: number;
    cash_given?: number;
    use_asaas?: boolean;
  }[];
  sendToExpedition: boolean;
  shippingProvider: string | null;
  shippingService: string | null;
  shippingServiceId: number | null;
  warehouseId: string | null;
  sellerId?: string | null;
  note: string | null;
  idemKey: string;
  channel: string;
  origin: SaleOrigin | null;
  payer: { name: string | null; cpfCnpj: string | null };
}

export interface AsaasChargeItem {
  chargeId: string;
  method: AsaasMethod;
  installments: number;
  interest: number;
  charged: number;
  dueAt: string | null;
  pixPayload: string | null;
  boletoLine: string | null;
  bankSlipUrl: string | null;
  url: string | null;
}

export interface AsaasPending extends AsaasChargeItem {
  orderId: string;
  number: number;
  total: number;
  methodDiscountTotal?: number;
  /** Lista completa de cobrancas Asaas vinculadas ao pedido (1 ou mais no split). */
  items: AsaasChargeItem[];
}

export interface AsaasChargeRow {
  id: string;
  status: AsaasChargeStatus;
  due_at: string | null;
  pix_payload: string | null;
  external_url: string | null;
}

interface SplitRpcCharge {
  charge_id: string;
  method: AsaasMethod;
  installments: number;
  interest?: number;
  charged: number;
  due_at?: string | null;
}

interface SplitRpcResult {
  order_id: string;
  number: number;
  total: number;
  method_discount_total?: number;
  interest_total?: number;
  charges: SplitRpcCharge[];
  duplicate?: boolean;
}

interface CreateResult {
  charge_id: string;
  external_id: string;
  url: string | null;
  pix_payload: string | null;
  expires_at: string | null;
  reused?: boolean;
  boleto_line?: string | null;
  bank_slip_url?: string | null;
}

async function callCharge<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('gestor-asaas-charge', { body });
  if (error) {
    let msg = error.message;
    try {
      const j = await (error as { context?: { json?: () => Promise<{ error?: string }> } }).context?.json?.();
      if (j?.error) msg = String(j.error);
    } catch { /* mantem a mensagem original */ }
    throw new Error(msg);
  }
  const err = (data as { error?: string } | null)?.error;
  if (err) throw new Error(String(err));
  return data as T;
}

export async function getAsaasCharge(chargeId: string): Promise<AsaasChargeRow | null> {
  const { data, error } = await sb
    .from('gestor_fin_charges')
    .select('id,status,due_at,pix_payload,external_url')
    .eq('id', chargeId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data ?? null) as AsaasChargeRow | null;
}

/** Cria o pedido PENDENTE (estoque reservado) e 1 ou mais cobrancas no Asaas. Se falhar, cancela tudo. */
export async function startAsaasSale(i: AsaasSaleInput): Promise<AsaasPending> {
  const payList = i.payments && i.payments.length > 0
    ? i.payments
    : [{ method: i.method, amount: 0, installments: i.method === 'credit' ? i.installments : 1, use_asaas: true }];

  // Se veio do fluxo de meio unico sem amount pre-calculado, soma itens - desconto + frete
  const sub = i.items.reduce((s, it) => s + Number(it.unit_price) * Number(it.qty) - Number(it.discount ?? 0), 0);
  const preTotal = Math.round((sub - Number(i.discount || 0) + Number(i.shipping || 0)) * 100) / 100;
  const normalizedPayments = payList.length === 1 && (!payList[0].amount || payList[0].amount <= 0)
    ? [{ ...payList[0], amount: preTotal, use_asaas: true }]
    : payList;

  const { data, error } = await sb.rpc('gestor_pdv_sale_split_pending', {
    p_store: i.storeId,
    p_customer: i.customerId,
    p_items: i.items,
    p_discount: i.discount,
    p_shipping: i.shipping,
    p_payments: normalizedPayments,
    p_send_to_expedition: i.sendToExpedition,
    p_seller: i.sellerId ?? null,
    p_warehouse: i.warehouseId,
    p_note: i.note,
    p_idem: i.idemKey,
    p_channel: i.channel || 'pdv',
    p_shipping_provider: i.shippingProvider,
    p_shipping_service: i.shippingService,
    p_shipping_service_id: i.shippingServiceId,
    p_auto_discount: i.autoDiscount ?? false,
  });
  if (error) throw new Error(error.message);
  const r = data as SplitRpcResult | null;
  if (!r?.charges || r.charges.length === 0) throw new Error('A cobrança não foi criada.');

  if (i.origin && r.order_id && !r.duplicate) {
    try { await setOrderOrigin(r.order_id, i.origin); }
    catch (e) { console.warn('[PDV] origem não gravada:', e); }
  }

  const payer: Record<string, string> = {};
  if (i.payer.name) payer.name = i.payer.name;
  if (i.payer.cpfCnpj) payer.cpfCnpj = i.payer.cpfCnpj;

  const builtItems: AsaasChargeItem[] = [];
  for (const ch of r.charges) {
    if (!r.duplicate) {
      const exp = await sb.rpc('gestor_fin_charge_apply_expiration', { p_charge: ch.charge_id });
      if (exp.error) console.warn('[PDV] validade da cobranca nao aplicada:', exp.error.message);
    }

    let created: CreateResult;
    try {
      created = await callCharge<CreateResult>({ action: 'create', charge_id: ch.charge_id, customer: payer });
    } catch (e) {
      // cancela todas as cobrancas pendentes do pedido e devolve o estoque reservado
      for (const cItem of r.charges) {
        try {
          await sb.rpc('gestor_fin_charge_cancel', { p_charge: cItem.charge_id, p_reason: 'Falha ao criar a cobrança no Asaas' });
        } catch { /* segue */ }
      }
      throw e;
    }

    let dueAt: string | null = created.expires_at ?? ch.due_at ?? null;
    try {
      const row = await getAsaasCharge(ch.charge_id);
      if (row?.due_at) dueAt = row.due_at;
    } catch { /* usa o valor ja conhecido */ }

    builtItems.push({
      chargeId: ch.charge_id,
      method: ch.method,
      installments: ch.method === 'credit' ? Number(ch.installments || 1) : 1,
      interest: Number(ch.interest ?? 0),
      charged: Number(ch.charged),
      dueAt,
      pixPayload: created.pix_payload ?? null,
      boletoLine: created.boleto_line ?? null,
      bankSlipUrl: created.bank_slip_url ?? null,
      url: created.url ?? null,
    });
  }

  const first = builtItems[0];
  return {
    ...first,
    orderId: r.order_id,
    number: Number(r.number),
    total: Number(r.total),
    methodDiscountTotal: Number(r.method_discount_total ?? 0),
    interest: Number(r.interest_total ?? first.interest),
    items: builtItems,
  };
}

/** Cancela a cobranca (pedido cancelado + estoque devolvido) e tenta excluir no Asaas na hora. */
export async function cancelAsaasCharge(chargeId: string): Promise<void> {
  const { error } = await sb.rpc('gestor_fin_charge_cancel', { p_charge: chargeId, p_reason: 'Cobrança cancelada no PDV' });
  if (error) throw new Error(error.message);
  try { await callCharge({ action: 'cancel_remote', charge_id: chargeId }); }
  catch (e) { console.warn('[PDV] cancelamento remoto fica para o sweeper:', e); }
}

export async function getAsaasWebhookStatus(storeId: string): Promise<AsaasWebhookStatus | null> {
  const { data, error } = await sb.rpc('gestor_fin_webhook_status_get', { p_store: storeId, p_provider: 'asaas' });
  if (error) throw new Error(error.message);
  return (data as AsaasWebhookStatus | null) ?? null;
}

export async function setupAsaasWebhook(storeId: string): Promise<void> {
  await callCharge({ action: 'setup_webhook', store_id: storeId });
}