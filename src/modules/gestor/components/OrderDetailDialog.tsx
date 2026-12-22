import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { FileText, Loader2, Pencil, Plus, RotateCcw, Save , MessageCircle } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllTable } from '@/components/sll/SllTable';
import type { SllColumn } from '@/components/sll/SllTable';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { pushStockToYampi } from '../services/gestor';
import {
  FULFILLMENT_LABEL,
  PAYMENT_LABEL,
  brl,
  cancelOrder,
  customerName,
  fmtDate,
  fulfillmentLabel,
  fulfillmentOf,
  getOrder,
  orderKind, FLOW_STEPS,
  pick,
  setFulfillment,
} from '../services/pedidos';
import type { OrderDetail } from '../services/pedidos';
import { fmtNumber } from '../services/notas';
import type { NfNota } from '../services/notas';
import { useGestorAccess } from '../hooks/useGestorAccess';
import { useSellerOnly } from '@/hooks/useSellerOnly';
import OrderStatusBadge from './OrderStatusBadge';
import ReopenOrderDialog from './ReopenOrderDialog';
import { NotaDetailModal, NotaRegisterModal, StatusBadge } from './NotasModals';

const sb: any = supabase;

interface Props {
  storeId: string;
  orderId: string | null;
  onClose: () => void;
  onChanged: () => void;
}

type Item = OrderDetail['items'][number];


const stepBtn = '!px-3 !py-1.5 !text-xs';

const Card = ({ title, children, tone }: { title: string; children: ReactNode; tone?: 'danger' }) => (
  <section
    className={cn(
      'rounded-xl border bg-white p-4 shadow-sm dark:bg-slate-800/50',
      tone === 'danger' ? 'border-red-300 dark:border-red-500/50' : 'border-slate-200 dark:border-slate-700',
    )}
  >
    <h3 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">{title}</h3>
    <div className="space-y-3">{children}</div>
  </section>
);

function formatAddr(o: Record<string, any> | null | undefined, c: Record<string, any> | null | undefined): string[] {
  const a = (o?.shipping_address && typeof o.shipping_address === 'object' ? o.shipping_address : {}) as Record<string, any>;
  const street = String(a.street || c?.street || '').trim();
  const number = String(a.number || c?.number || '').trim();
  const comp = String(a.complement || c?.complement || '').trim();
  const district = String(a.neighborhood || a.district || c?.district || '').trim();
  const city = String(a.city || c?.city || '').trim();
  const uf = String(a.uf || a.state || c?.state || '').trim().toUpperCase();
  const zip = String(a.zip_code || a.zipcode || a.zip || c?.zip || '').trim();
  const line1 = [street, number].filter(Boolean).join(', ') + (comp ? ` - ${comp}` : '');
  const line2 = [district, [city, uf].filter(Boolean).join('/')].filter(Boolean).join(' · ');
  const line3 = zip ? `CEP: ${zip}` : '';
  return [line1, line2, line3].filter(Boolean);
}

const Pill = ({ children }: { children: ReactNode }) => (
  <span className="inline-flex rounded-full border border-slate-300 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 dark:border-slate-600 dark:text-slate-300">{children}</span>
);

function formatOrderPaymentLabel(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return 'Não informado';
  const low = s.toLowerCase();
  if (low === 'other' || low === 'outro' || low === 'unknown') return 'Não informado';
  if (/pix/.test(low)) return 'Pix';
  if (/credit_card|credit|credito|crédito/.test(low)) return s.length > 12 ? s : 'Cartão de crédito';
  if (/debit_card|debit|debito|débito/.test(low)) return 'Cartão de débito';
  if (/boleto|ticket/.test(low)) return 'Boleto';
  if (/cash|dinheiro/.test(low)) return 'Dinheiro';
  if (/transfer|ted|doc/.test(low)) return 'Transferência';
  return s;
}

const DETAIL_PAY_ICON_BASE = '/assets/platforms/payment/flat-rounded/';

function resolveDetailPayment(order: Record<string, any>): {
  label: string;
  icon: string | null;
  installments: number | null;
} {
  const rawMethod = String(order.payment_method_structured ?? order.payment_method ?? '').toLowerCase();
  const rawBrand = String(order.card_brand ?? order.payment_brand ?? '').toLowerCase();
  const combined = `${rawMethod} ${rawBrand}`.trim();
  const rawInst = order.installments ?? order.payment_installments;
  let instNum = rawInst != null && rawInst !== '' && Number.isFinite(Number(rawInst)) ? Number(rawInst) : null;
  if (instNum === null) {
    const m = combined.match(/\b(\d+)\s*x\b/);
    if (m) instNum = Number(m[1]);
  }

  if (/pix/.test(combined)) {
    const isParc = (instNum !== null && instNum > 1) || /parcel/.test(combined);
    return {
      label: isParc ? (instNum ? `Pix parcelado` : 'Pix parcelado') : 'Pix',
      icon: `${DETAIL_PAY_ICON_BASE}${isParc ? 'pix-parcelado.svg' : 'pix.svg'}`,
      installments: isParc ? instNum : null,
    };
  }
  if (/visa/.test(combined)) return { label: 'Visa', icon: `${DETAIL_PAY_ICON_BASE}visa.svg`, installments: instNum };
  if (/master/.test(combined)) return { label: 'Mastercard', icon: `${DETAIL_PAY_ICON_BASE}mastercard.svg`, installments: instNum };
  if (/maestro/.test(combined)) return { label: 'Maestro', icon: `${DETAIL_PAY_ICON_BASE}maestro.svg`, installments: instNum };
  if (/elo/.test(combined)) return { label: 'Elo', icon: `${DETAIL_PAY_ICON_BASE}elo.svg`, installments: instNum };
  if (/hipercard/.test(combined)) return { label: 'Hipercard', icon: `${DETAIL_PAY_ICON_BASE}hipercard.svg`, installments: instNum };
  if (/hiper/.test(combined)) return { label: 'Hiper', icon: `${DETAIL_PAY_ICON_BASE}hiper.svg`, installments: instNum };
  if (/amex|american/.test(combined)) return { label: 'American Express', icon: `${DETAIL_PAY_ICON_BASE}amex.svg`, installments: instNum };
  if (/diners/.test(combined)) return { label: 'Diners', icon: `${DETAIL_PAY_ICON_BASE}diners.svg`, installments: instNum };
  if (/discover/.test(combined)) return { label: 'Discover', icon: `${DETAIL_PAY_ICON_BASE}discover.svg`, installments: instNum };
  if (/jcb/.test(combined)) return { label: 'JCB', icon: `${DETAIL_PAY_ICON_BASE}jcb.svg`, installments: instNum };
  if (/unionpay/.test(combined)) return { label: 'UnionPay', icon: `${DETAIL_PAY_ICON_BASE}unionpay.svg`, installments: instNum };
  if (/paypal/.test(combined)) return { label: 'PayPal', icon: `${DETAIL_PAY_ICON_BASE}paypal.svg`, installments: instNum };
  if (/alipay/.test(combined)) return { label: 'Alipay', icon: `${DETAIL_PAY_ICON_BASE}alipay.svg`, installments: instNum };
  if (/mir/.test(combined)) return { label: 'MIR', icon: `${DETAIL_PAY_ICON_BASE}mir.svg`, installments: instNum };
  if (/cash|dinheiro/.test(combined)) return { label: 'Dinheiro', icon: `${DETAIL_PAY_ICON_BASE}dinheiro.svg`, installments: null };
  if (/boleto|ticket/.test(combined)) return { label: 'Boleto', icon: null, installments: null };
  if (/credit|credito|crédito|debit|debito|débito|cart[aã]o/.test(combined)) {
    return { label: 'Cartão de crédito', icon: `${DETAIL_PAY_ICON_BASE}generic.svg`, installments: instNum };
  }
  return { label: formatOrderPaymentLabel(order.payment_method), icon: null, installments: null };
}

function buildWaUrl(rawPhone: unknown, orderNumber?: unknown): string | null {
  const digits = String(rawPhone ?? '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  const phone = digits.startsWith('55') ? digits : `55${digits}`;
  const msg = orderNumber ? `Olá! Sobre o seu pedido #${orderNumber}:` : 'Olá!';
  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}

export default function OrderDetailDialog({ storeId, orderId, onClose, onChanged }: Props) {
  const { can: allow } = useGestorAccess();
  const { isSeller } = useSellerOnly();
  const [data, setData] = useState<OrderDetail | null>(null);
  const [nota, setNota] = useState<NfNota | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tracking, setTracking] = useState('');
  const [trackingUrl, setTrackingUrl] = useState('');
  const [note, setNote] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState('');
  const [nfRegister, setNfRegister] = useState(false);
  const [nfView, setNfView] = useState<string | null>(null);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [scopeConfirm, setScopeConfirm] = useState(false);
  const [editForm, setEditForm] = useState({
    payment_method: '',
    shipping_provider: '',
    shipping_service: '',
    internal_note: '',
    receiver: '',
    zip_code: '',
    street: '',
    number: '',
    complement: '',
    neighborhood: '',
    city: '',
    uf: '',
  });

  const canSeeNf = allow('notas_fiscais', 'ver');
  const canCreateNf = allow('notas_fiscais', 'criar');
  const canEditNf = allow('notas_fiscais', 'editar');

  const loadNota = useCallback(async () => {
    if (!orderId || !canSeeNf) { setNota(null); return; }
    try {
      const { data: r } = await sb
        .from('gestor_nf_notas')
        .select('*')
        .eq('order_id', orderId)
        .neq('status', 'cancelada')
        .order('created_at', { ascending: false })
        .limit(1);
      setNota((r && r[0]) || null);
    } catch {
      setNota(null);
    }
  }, [orderId, canSeeNf]);

  const load = useCallback(async () => {
    if (!orderId) { setData(null); return; }
    setLoading(true);
    try {
      const d = await getOrder(orderId);
      setData(d);
      setTracking(d.order.tracking_code || '');
      setTrackingUrl(d.order.tracking_url || '');
      setNote(d.order.internal_note || '');
      const a = (d.order.shipping_address && typeof d.order.shipping_address === 'object' ? d.order.shipping_address : {}) as Record<string, any>;
      const c = d.customer || {};
      setEditForm({
        payment_method: String(d.order.payment_method || ''),
        shipping_provider: String(d.order.shipping_provider || ''),
        shipping_service: String(d.order.shipping_service || ''),
        internal_note: String(d.order.internal_note || ''),
        receiver: String(a.receiver || c.name || ''),
        zip_code: String(a.zip_code || a.zipcode || a.zip || c.zip || ''),
        street: String(a.street || c.street || ''),
        number: String(a.number || c.number || ''),
        complement: String(a.complement || c.complement || ''),
        neighborhood: String(a.neighborhood || a.district || c.district || ''),
        city: String(a.city || c.city || ''),
        uf: String(a.uf || a.state || c.state || '').toUpperCase().slice(0, 2),
      });
      setEditOpen(false);
      setCancelOpen(false);
      setRestock(!d.order.restocked_at);
      setReason('');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadNota(); }, [loadNota]);

  async function changeStatus(status: string) {
    if (!orderId) return;
    setBusy(true);
    try {
      await setFulfillment(orderId, status, tracking, trackingUrl, note);
      showSuccess(`Pedido: ${FULFILLMENT_LABEL[status]}.`);
      await load();
      onChanged();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(alsoUpdateCustomer = false) {
    if (!orderId) return;
    setEditSaving(true);
    try {
      const { error } = await sb.rpc('gestor_order_update', {
        p_store: storeId,
        p_order: orderId,
        p_patch: {
          payment_method: editForm.payment_method,
          shipping_provider: editForm.shipping_provider,
          shipping_service: editForm.shipping_service,
          internal_note: editForm.internal_note,
          shipping_address: {
            receiver: editForm.receiver.trim() || null,
            zip_code: editForm.zip_code.trim() || null,
            zipcode: editForm.zip_code.trim() || null,
            street: editForm.street.trim() || null,
            number: editForm.number.trim() || null,
            complement: editForm.complement.trim() || null,
            neighborhood: editForm.neighborhood.trim() || null,
            city: editForm.city.trim() || null,
            uf: editForm.uf.trim().toUpperCase().slice(0, 2) || null,
            state: editForm.uf.trim().toUpperCase().slice(0, 2) || null,
          },
        },
      });
      if (error) throw new Error(error.message);
      showSuccess('Pedido atualizado.');
      if (alsoUpdateCustomer && data?.order?.customer_id) {
      const custAddr = {
        zip: editForm.zip_code.trim() || null,
        street: editForm.street.trim() || null,
        number: editForm.number.trim() || null,
        complement: editForm.complement.trim() || null,
        district: editForm.neighborhood.trim() || null,
        city: editForm.city.trim() || null,
        state: editForm.uf.trim().toUpperCase().slice(0, 2) || null,
      };
      const { error: custErr } = await sb
        .from('customers')
        .update(custAddr)
        .eq('id', data.order.customer_id);
      if (custErr) {
        showError(`Pedido salvo, mas não foi possível atualizar o cadastro do cliente: ${custErr.message}`);
      } else {
        showSuccess('Pedido e cadastro do cliente atualizados.');
      }
    }
    setScopeConfirm(false);
    setEditOpen(false);
      await load();
      onChanged();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setEditSaving(false);
    }
  }

  async function confirmCancel() {
    if (!orderId) return;
    setBusy(true);
    try {
      const items = await cancelOrder(orderId, restock, reason);
      const results = await Promise.all(items.map((i) => pushStockToYampi(storeId, i.sku, i.balance)));
      const falhou = results.includes('erro');
      showSuccess(
        `Pedido cancelado${items.length ? ` · ${items.length} item(ns) devolvido(s) ao estoque` : ''}${falhou ? ' · ERP salvo, mas o envio à Yampi falhou' : ''}`,
      );
      await load();
      onChanged();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const o = data?.order;
  const state = o ? fulfillmentOf(o) : 'pending';
  const canceled = state === 'canceled';
  const kind = o ? orderKind(o) : 'shipping';
  const pickup = kind === 'pickup';
  const trackedCarrier = /correios|jadlog|loggi|melhor|total express/i.test(String(o?.shipping_provider ?? ''));
  const steps = FLOW_STEPS[kind];
  const num = o ? String(pick(o, 'number', 'external_id') ?? '') : '';

  const itemCols: SllColumn<Item>[] = [
    { key: 'p', header: 'Produto', align: 'left', render: (i) => String(pick(i, 'name', 'title', 'product_name') ?? '-') },
    { key: 'sku', header: 'SKU', render: (i) => <span className="font-mono text-xs">{i.sku || '-'}</span> },
    { key: 'q', header: 'Qtd', render: (i) => i.qty },
    { key: 'u', header: 'Unitário', render: (i) => brl(pick(i, 'unit_price', 'price')) },
  ];

  return (
    <>
      <SllModal
        open={!!orderId}
        onOpenChange={(v) => { if (!v && !busy) onClose(); }}
        size="lg"
        title={`Pedido ${o ? '#' + num : ''}`}
        footer={<button type="button" className={sllBtnGhost} onClick={onClose}>Fechar</button>}
      >
        {loading || !data || !o ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>
        ) : (
          <div className="space-y-4">
            {o.internal_note?.includes('ALERTA: pago ap') && (
              <div
                role="alert"
                className="rounded-lg border border-[color:var(--sll-danger)] bg-[color:color-mix(in_srgb,var(--sll-danger)_10%,transparent)] p-3 text-[color:var(--sll-p-text)]"
              >
                <p className="text-sm font-semibold">Pagamento recebido após o cancelamento</p>
                <p className="mt-1 text-xs">
                  {o.internal_note
                    .split('\n')
                    .find((l) => l.includes('ALERTA: pago ap'))
                    ?.replace('ALERTA: ', '')}
                </p>
                <button
                  type="button"
                  onClick={() => setReopenOpen(true)}
                  className="mt-2 rounded-md border border-[color:var(--sll-danger)] px-3 py-1 text-xs font-medium text-[color:var(--sll-p-text)]"
                >
                  Reabrir pedido
                </button>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <OrderStatusBadge status={state} pickup={pickup} />
              <Pill>{PAYMENT_LABEL[o.payment_status] || o.payment_status || 'Sem pagamento'}</Pill>
              {o.channel && <Pill>{o.channel}</Pill>}{(() => { const sm = String((o as any).source_module ?? '').toLowerCase(); const lbl = sm === 'pdv_whatsapp' ? 'WHATSAPP' : sm === 'pdv_live' ? 'LIVE' : sm === 'pdv_evento' ? 'EVENTO' : sm === 'pdv' ? 'BALCÃO' : ''; return lbl ? <Pill>{lbl}</Pill> : null; })()}
              <span className="ml-auto text-lg font-extrabold text-slate-800 dark:text-white">{brl(data.paid_total ?? (Number(o.total || 0) + Number(o.interest_total || 0)))}</span>
            </div>

            <Card title="Cliente, entrega e pagamento">
              {!editOpen ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Cliente</div>
                  {(() => {
                    const waUrl = buildWaUrl(pick(data.customer, 'phone', 'whatsapp'), o.number);
                    if (!waUrl) return null;
                    return (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noreferrer"
                        title="Chamar cliente no WhatsApp"
                        aria-label="Chamar cliente no WhatsApp"
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 transition-colors hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                      >
                        <MessageCircle size={12} />
                        WhatsApp
                      </a>
                    );
                  })()}
                </div>
                      <div className="mt-0.5 text-sm font-semibold text-slate-800 dark:text-slate-100">{customerName(o, data.customer)}</div>
                      <div className="text-xs text-slate-500">
                        <div className="mt-1 space-y-0.5 text-xs text-slate-600 dark:text-slate-300">
                  <div>
                    <span className="font-semibold text-slate-500">CPF/CNPJ:</span>{' '}
                    {pick(data.customer, 'document', 'cpf_cnpj') || '-'}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-500">E-mail:</span>{' '}
                    {pick(data.customer, 'email') || '-'}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-500">Telefone:</span>{' '}
                    {pick(data.customer, 'phone', 'whatsapp') || '-'}
                  </div>
                </div>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Pagamento e frete</div>
                      {(() => {
                    const pInfo = resolveDetailPayment(o);
                    return (
                      <div className="mt-1 flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                        {pInfo.icon && (
                          <img
                            src={pInfo.icon}
                            alt={pInfo.label}
                            title={pInfo.label}
                            className="h-5 w-auto object-contain"
                          />
                        )}
                        <span>{pInfo.label}</span>
                        {pInfo.installments && pInfo.installments >= 1 && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {pInfo.installments}x
                          </span>
                        )}
                      </div>
                    );
                  })()}
                      <div className="text-xs text-slate-500">
                        Frete: {[o.shipping_provider, o.shipping_service].filter(Boolean).join(' · ') || 'Não informado'}
                        {Number(o.shipping_cost ?? 0) > 0 ? ` (${brl(o.shipping_cost)})` : ''}
                      </div>
                      <div className="text-xs text-slate-500">Criado em {fmtDate(pick(o, 'created_at', 'ordered_at'))}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-3 dark:border-slate-700 sm:grid-cols-2">
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Endereço de entrega</div>
                      {formatAddr(o, data.customer).length > 0 ? (
                        <div className="mt-0.5 space-y-0.5 text-xs text-slate-700 dark:text-slate-200">
                          {formatAddr(o, data.customer).map((ln, idx) => <div key={idx}>{ln}</div>)}
                        </div>
                      ) : (
                        <div className="mt-0.5 text-xs text-slate-400">Sem endereço cadastrado.</div>
                      )}
                    </div>
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Observação</div>
                      <div className="mt-0.5 whitespace-pre-wrap text-xs text-slate-700 dark:text-slate-200">
                        {o.internal_note || 'Nenhuma observação.'}
                      </div>
                    </div>
                  </div>

                  {!canceled && allow('pedidos', 'editar') && (
                    <div className="flex justify-end border-t border-slate-100 pt-3 dark:border-slate-700">
                      <button type="button" onClick={() => setEditOpen(true)} className={sllBtnGhost + ' !px-3 !py-1.5 !text-xs'}>
                        <Pencil size={13} /> Editar pedido
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <SllField label="Forma de pagamento">
                      <input className={sllFieldCls} value={editForm.payment_method} onChange={(e) => setEditForm((f) => ({ ...f, payment_method: e.target.value }))} />
                    </SllField>
                    <SllField label="Transportadora">
                      <input className={sllFieldCls} value={editForm.shipping_provider} onChange={(e) => setEditForm((f) => ({ ...f, shipping_provider: e.target.value }))} />
                    </SllField>
                    <SllField label="Serviço de frete">
                      <input className={sllFieldCls} value={editForm.shipping_service} onChange={(e) => setEditForm((f) => ({ ...f, shipping_service: e.target.value }))} />
                    </SllField>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <SllField label="CEP">
                      <input className={sllFieldCls} value={editForm.zip_code} onChange={(e) => setEditForm((f) => ({ ...f, zip_code: e.target.value }))} />
                    </SllField>
                    <SllField label="Rua" className="sm:col-span-2">
                      <input className={sllFieldCls} value={editForm.street} onChange={(e) => setEditForm((f) => ({ ...f, street: e.target.value }))} />
                    </SllField>
                    <SllField label="Número">
                      <input className={sllFieldCls} value={editForm.number} onChange={(e) => setEditForm((f) => ({ ...f, number: e.target.value }))} />
                    </SllField>
                    <SllField label="Complemento">
                      <input className={sllFieldCls} value={editForm.complement} onChange={(e) => setEditForm((f) => ({ ...f, complement: e.target.value }))} />
                    </SllField>
                    <SllField label="Bairro">
                      <input className={sllFieldCls} value={editForm.neighborhood} onChange={(e) => setEditForm((f) => ({ ...f, neighborhood: e.target.value }))} />
                    </SllField>
                    <SllField label="Cidade">
                      <input className={sllFieldCls} value={editForm.city} onChange={(e) => setEditForm((f) => ({ ...f, city: e.target.value }))} />
                    </SllField>
                    <SllField label="UF">
                      <input className={sllFieldCls} maxLength={2} value={editForm.uf} onChange={(e) => setEditForm((f) => ({ ...f, uf: e.target.value.toUpperCase() }))} />
                    </SllField>
                  </div>
                  <SllField label="Observação interna">
                    <textarea rows={2} className={sllFieldCls} value={editForm.internal_note} onChange={(e) => setEditForm((f) => ({ ...f, internal_note: e.target.value }))} />
                  </SllField>
                  <div className="flex justify-end gap-2">
                    {!scopeConfirm ? (
            <>
              <button type="button" disabled={editSaving} onClick={() => { setScopeConfirm(false); setEditOpen(false); }} className={sllBtnGhost + ' !px-3 !py-1.5 !text-xs'}>Cancelar</button>
              <button
                type="button"
                disabled={editSaving}
                onClick={() => {
                  if (data?.order?.customer_id) setScopeConfirm(true);
                  else void saveEdit(false);
                }}
                className={sllBtnPrimary + ' !px-3 !py-1.5 !text-xs'}
              >
                {editSaving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Salvar alterações
              </button>
            </>
          ) : (
            <div className="w-full rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
              <p className="font-bold">Atenção: onde deseja aplicar esta alteração?</p>
              <p className="mt-1 text-amber-900">
                Se você confirmar atualizar o cadastro, o endereço do cliente será alterado <strong>em todo o sistema</strong> (não apenas neste pedido).
              </p>
              <div className="mt-2.5 flex flex-wrap justify-end gap-2">
                <button type="button" disabled={editSaving} onClick={() => setScopeConfirm(false)} className={sllBtnGhost + ' !px-3 !py-1.5 !text-xs'}>
                  Voltar
                </button>
                <button type="button" disabled={editSaving} onClick={() => void saveEdit(false)} className={sllBtnGhost + ' !px-3 !py-1.5 !text-xs border border-[color:var(--sll-border)] bg-white'}>
                  Só neste pedido
                </button>
                <button type="button" disabled={editSaving} onClick={() => void saveEdit(true)} className={sllBtnPrimary + ' !px-3 !py-1.5 !text-xs'}>
                  {editSaving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Pedido + cadastro do cliente
                </button>
              </div>
            </div>
          )}
                  </div>
                </div>
              )}
            </Card>

            <Card title="Valores">
              {(() => {
                const n = (v: unknown) => Number(v ?? 0);
                const interest = n(o.interest_total);
                const fee = n(data.fee_total);
                const paid = data.paid_total ?? n(o.total) + interest;
                const net = data.net_received ?? paid - fee;
                const line = 'flex items-center justify-between';
                const mut = 'text-[color:var(--sll-text-muted)]';
                const METHOD: Record<string, string> = {
                  cash: 'Dinheiro', pix: 'Pix', debit: 'Cartão de débito', credit: 'Cartão de crédito',
                  transfer: 'Transferência', boleto: 'Boleto', receivable: 'A prazo',
                };
                return (
                  <div className="space-y-1 text-sm text-[color:var(--sll-text)]">
                    <div className={line}><span className={mut}>Produtos</span><span>{brl(o.subtotal)}</span></div>
                    {n(o.discount) > 0 && <div className={line}><span className={mut}>Desconto</span><span>-{brl(o.discount)}</span></div>}
                    {n(o.shipping_cost) > 0 && <div className={line}><span className={mut}>Frete</span><span>{brl(o.shipping_cost)}</span></div>}
                    {interest > 0 && <div className={line}><span className={mut}>Juros do parcelamento</span><span>{brl(interest)}</span></div>}
                    <div className={line + ' border-t border-[color:var(--sll-tbl-border)] pt-1 font-bold'}><span>Total pago</span><span>{brl(paid)}</span></div>
                    {fee > 0 && <div className={line}><span className={mut}>Taxa da operadora</span><span>-{brl(fee)}</span></div>}
                    {fee > 0 && <div className={line + ' font-semibold'}><span>Líquido a receber</span><span>{brl(net)}</span></div>}
                    {(data.payments ?? []).length > 0 && (
                      <div className="mt-2 space-y-0.5 border-t border-[color:var(--sll-tbl-border)] pt-2 text-xs">
                        {(data.payments ?? []).map((p, idx) => (
                          <div key={String(p.id ?? idx)} className={line}>
                            <span className={mut}>
                              {METHOD[String(p.method)] ?? String(p.method ?? '-')}
                              {Number(p.installments) > 1 ? ` ${p.installments}x` : ''}
                              {Number(p.fee_pct) > 0 ? ` · taxa ${p.fee_pct}%` : ''}
                            </span>
                            <span>{brl(p.charged_amount ?? p.amount)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </Card>

            <Card title="Itens">
              <SllTable columns={itemCols} rows={data.items} rowKey={(i) => String(i.id ?? i.sku ?? '')} empty="Sem itens." minWidth="30rem" />
            </Card>

            {canSeeNf && (
              <Card title="Nota fiscal">
                {nota ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-bold text-slate-800 dark:text-white">{fmtNumber(nota)}</span>
                      <StatusBadge s={nota.status} />
                    </div>
                    <button type="button" className={sllBtnGhost} onClick={() => setNfView(nota.id)}>
                      <FileText size={15} /> Ver nota
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-sm text-slate-500">Este pedido ainda não tem nota fiscal.</span>
                    {canCreateNf && !canceled && (
                      <button type="button" className={sllBtnPrimary} onClick={() => setNfRegister(true)}>
                        <Plus size={15} /> Registrar nota
                      </button>
                    )}
                  </div>
                )}
              </Card>
            )}

            <Card title="Linha do tempo">
              <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                <p>Criado: {fmtDate(pick(o, 'created_at', 'ordered_at'))}</p>
                {o.shipped_at && <p>Enviado: {fmtDate(o.shipped_at)}</p>}
                {o.delivered_at && <p>Entregue: {fmtDate(o.delivered_at)}</p>}
                {o.canceled_at && <p className="text-red-600">Cancelado: {fmtDate(o.canceled_at)}{o.restocked_at ? ' · itens devolvidos ao estoque' : ''}</p>}
              </div>
            </Card>

            {!canceled && allow('pedidos', 'editar') && (
              <Card title="Expedição">
                <div className="flex flex-wrap gap-2">
                  {steps.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={busy || state === s || (trackedCarrier && (s === 'delivered' || s === 'out_for_delivery'))}
                      onClick={() => void changeStatus(s)}
                      className={cn(state === s ? sllBtnPrimary : sllBtnGhost, stepBtn, 'disabled:cursor-not-allowed')}
                    >
                      {fulfillmentLabel(s, pickup)}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <SllField label="Código de rastreio">
                    <input value={tracking} onChange={(e) => setTracking(e.target.value)} className={sllFieldCls} />
                  </SllField>
                  <SllField label="Link de rastreio">
                    <input value={trackingUrl} onChange={(e) => setTrackingUrl(e.target.value)} className={sllFieldCls} />
                  </SllField>
                </div>
                <SllField label="Observação interna">
                  <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={sllFieldCls} />
                </SllField>
                <p className="text-xs text-slate-500">Rastreio e observação são gravados ao clicar em um dos status acima.</p>
              </Card>
            )}

            {canceled && allow('pedidos', 'editar') && (
              <Card title="Reabertura">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm text-slate-500">Pedido cancelado. Reabra se o cliente decidiu prosseguir com a compra.</span>
                  <button type="button" className={sllBtnPrimary} onClick={() => setReopenOpen(true)}>
                    <RotateCcw size={15} /> Reabrir pedido
                  </button>
                </div>
              </Card>
            )}

            {!canceled && (allow('pedidos', 'excluir') || isSeller) && (
              <Card title="Cancelamento" tone="danger">
                {!cancelOpen ? (
                  <button
                    type="button"
                    onClick={() => setCancelOpen(true)}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-red-300 bg-white px-5 py-2.5 text-sm font-semibold text-red-600 transition hover:bg-red-50 dark:border-red-500/50 dark:bg-transparent dark:hover:bg-red-500/10"
                  >
                    Cancelar pedido
                  </button>
                ) : (
                  <div className="space-y-3">
                    <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                      <input
                        type="checkbox"
                        className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                        checked={restock}
                        disabled={!!o.restocked_at}
                        onChange={(e) => setRestock(e.target.checked)}
                      />
                      Devolver os itens ao estoque
                    </label>
                    <SllField label="Motivo (opcional)">
                      <input value={reason} onChange={(e) => setReason(e.target.value)} className={sllFieldCls} />
                    </SllField>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void confirmCancel()}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {busy && <Loader2 size={15} className="animate-spin" />}Confirmar cancelamento
                      </button>
                      <button type="button" className={sllBtnGhost} disabled={busy} onClick={() => setCancelOpen(false)}>Voltar</button>
                    </div>
                  </div>
                )}
              </Card>
            )}
          </div>
        )}
      </SllModal>

      <ReopenOrderDialog
        storeId={storeId}
        orderId={reopenOpen ? orderId : null}
        label={`#${num}`}
        onClose={() => setReopenOpen(false)}
        onDone={() => { void load(); void loadNota(); onChanged(); }}
      />

      {nfRegister && o && data && (
        <NotaRegisterModal
          storeId={storeId}
          order={{
            id: o.id as string,
            label: `#${num}`,
            name: customerName(o, data.customer),
            document: String(pick(data.customer, 'document', 'cpf_cnpj', 'cpf', 'tax_id') ?? ''),
            total: Number(o.total ?? 0),
            channel: String(o.channel ?? ''),
          }}
          onClose={() => setNfRegister(false)}
          onSaved={() => { void loadNota(); onChanged(); }}
        />
      )}
      {nfView && <NotaDetailModal notaId={nfView} canEdit={canEditNf} onClose={() => setNfView(null)} onChanged={() => { void loadNota(); onChanged(); }} />}
    </>
  );
}




