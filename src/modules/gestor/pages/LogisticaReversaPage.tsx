import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  ExternalLink,
  Loader2,
  Mail,
  MessageCircle,
  PackageCheck,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldOff,
  Store,
  Truck,
  XCircle,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllCard } from '@/components/sll/SllCard';
import { SllButton } from '@/components/sll/SllButton';
import { SllField, SllSearch, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { useGestorAccess } from '../hooks/useGestorAccess';
import {
  advanceReverseLogistics,
  createReverseLogistics,
  listReverseLogistics,
  loadStoreCompanyAddress,
  receiveAndRestockReverse,
  searchOrdersForReverse,
} from '../services/logisticaReversa';
import type {
  OrderCandidate,
  ReverseAddress,
  ReverseLogisticsRecord,
  ReverseModality,
  ReverseReasonType,
  ReverseStatus,
} from '../services/logisticaReversa';

const brl = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number.isFinite(v) ? v : 0);

const fmtDt = (iso: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
};

const fmtDate = (iso: string | null) => {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
};

const REASON_LABELS: Record<ReverseReasonType, string> = {
  troca: 'Troca (Tamanho / Cor)',
  devolucao: 'Devolução / Arrependimento',
  defeito: 'Defeito de Fabricação',
  avaria: 'Avaria no Transporte',
  pedido_errado: 'Pedido Enviado Errado',
  outro: 'Outro Motivo',
};

const MODALITY_LABELS: Record<ReverseModality, string> = {
  correios_reverso: 'Postagem Reversa (Correios)',
  transportadora: 'Transportadora / Melhor Envio',
  balcao_pdv: 'Troca Presencial no Balcão (PDV)',
  coleta: 'Coleta no Endereço',
};

const STATUS_META: Record<ReverseStatus, { label: string; badgeCls: string }> = {
  solicitada: {
    label: 'Solicitada',
    badgeCls: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  },
  aguardando_postagem: {
    label: 'Aguardando postagem',
    badgeCls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  },
  em_transito: {
    label: 'Em trânsito',
    badgeCls: 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]',
  },
  recebida: {
    label: 'Recebida (Conferir)',
    badgeCls: 'bg-purple-500/15 text-purple-700 dark:text-purple-300',
  },
  concluida: {
    label: 'Concluída',
    badgeCls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  cancelada: {
    label: 'Cancelada',
    badgeCls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  },
};

function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(1, days));
  return d.toISOString().slice(0, 10);
}

export default function LogisticaReversaPage() {
  const { storeId, store, loading: lojaLoading } = useLoja();
  const { can, isManager } = useGestorAccess();

  const canView = isManager || can('expedicao', 'ver') || can('expedicao', 'editar') || can('pedidos', 'ver');
  const canEdit = isManager || can('expedicao', 'editar') || can('expedicao', 'criar') || can('pedidos', 'editar');

  const [rows, setRows] = useState<ReverseLogisticsRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Modal de nova reversão (2 passos ágeis)
  const [createOpen, setCreateOpen] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderCandidates, setOrderCandidates] = useState<OrderCandidate[]>([]);
  const [searchingOrders, setSearchingOrders] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<OrderCandidate | null>(null);

  const [reasonType, setReasonType] = useState<ReverseReasonType>('troca');
  const [reasonNotes, setReasonNotes] = useState('');
  const [modality, setModality] = useState<ReverseModality>('correios_reverso');
  const [carrier, setCarrier] = useState('Correios');
  const [service, setService] = useState('PAC Reverso');
  const [trackingCode, setTrackingCode] = useState('');
  const [validDays, setValidDays] = useState(10);
  const [declaredValue, setDeclaredValue] = useState('0');
  const [ackReceipt, setAckReceipt] = useState(false);

  const [customerName, setCustomerName] = useState('');
  const [customerDoc, setCustomerDoc] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [senderAddr, setSenderAddr] = useState<ReverseAddress>({});
  const [recipientAddr, setRecipientAddr] = useState<ReverseAddress>({});

  const [selectedItems, setSelectedItems] = useState<
    Array<{
      checked: boolean;
      order_item_id: string | null;
      product_id: string | null;
      variant_id: string | null;
      sku: string;
      name: string;
      maxQty: number;
      qty: number;
      unit_price: number;
    }>
  >([]);
  const [creating, setCreating] = useState(false);

  // Modal de detalhes / conferência / estoque
  const [detail, setDetail] = useState<ReverseLogisticsRecord | null>(null);
  const [newTrackingInput, setNewTrackingInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [conferItems, setConferItems] = useState<
    Array<{ id: string; name: string; sku: string | null; qty: number; condition: 'bom_estado' | 'avariado' | 'defeito'; restock: boolean }>
  >([]);
  const [busyAction, setBusyAction] = useState(false);

  const reload = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const list = await listReverseLogistics({
        storeId,
        status: statusFilter,
        search,
        fromIso: dateFrom ? new Date(`${dateFrom}T00:00:00-03:00`).toISOString() : null,
        toIso: dateTo ? new Date(`${dateTo}T23:59:59-03:00`).toISOString() : null,
      });
      setRows(list);
      setDetail((cur) => (cur ? list.find((x) => x.id === cur.id) ?? null : null));
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar logísticas reversas.');
    } finally {
      setLoading(false);
    }
  }, [storeId, statusFilter, search, dateFrom, dateTo]);

  useEffect(() => {
    if (!lojaLoading) void reload();
  }, [lojaLoading, reload]);

  const counts = useMemo(() => {
    const c = { all: rows.length, aguardando_postagem: 0, em_transito: 0, recebida: 0, concluida: 0 };
    for (const r of rows) {
      if (r.status === 'aguardando_postagem' || r.status === 'solicitada') c.aguardando_postagem++;
      if (r.status === 'em_transito') c.em_transito++;
      if (r.status === 'recebida') c.recebida++;
      if (r.status === 'concluida') c.concluida++;
    }
    return c;
  }, [rows]);

  const openCreateModal = async () => {
    if (!storeId) return;
    setStep(1);
    setOrderSearch('');
    setSelectedOrder(null);
    setReasonType('troca');
    setReasonNotes('');
    setModality('correios_reverso');
    setCarrier('Correios');
    setService('PAC Reverso');
    setTrackingCode('');
    setValidDays(10);
    setDeclaredValue('0');
    setAckReceipt(false);
    setSelectedItems([]);
    setCreateOpen(true);

    setSearchingOrders(true);
    try {
      const [orders, company] = await Promise.all([
        searchOrdersForReverse(storeId, ''),
        loadStoreCompanyAddress(storeId).catch(() => ({} as ReverseAddress)),
      ]);
      setOrderCandidates(orders);
      setRecipientAddr({
        name: company.name || store?.name || 'Minha Loja',
        document: company.document || '',
        email: company.email || '',
        phone: company.phone || '',
        zip: company.zip || '',
        street: company.street || '',
        number: company.number || '',
        complement: company.complement || '',
        district: company.district || '',
        city: company.city || '',
        state: company.state || '',
      });
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSearchingOrders(false);
    }
  };

  const handleSearchOrders = async (term: string) => {
    setOrderSearch(term);
    if (!storeId) return;
    setSearchingOrders(true);
    try {
      setOrderCandidates(await searchOrdersForReverse(storeId, term));
    } catch {
      /* ignora */
    } finally {
      setSearchingOrders(false);
    }
  };

  const pickOrder = (ord: OrderCandidate) => {
    setSelectedOrder(ord);
    setCustomerName(ord.customer_name);
    setCustomerDoc(ord.customer_document);
    setCustomerEmail(ord.customer_email);
    setCustomerPhone(ord.customer_phone);
    setSenderAddr(ord.shipping_address);
    setDeclaredValue(ord.total.toFixed(2).replace('.', ','));
    setSelectedItems(
      ord.items.map((it) => ({
        checked: true,
        order_item_id: it.id,
        product_id: it.product_id,
        variant_id: it.variant_id,
        sku: it.sku,
        name: it.name,
        maxQty: it.qty,
        qty: it.qty,
        unit_price: it.unit_price,
      }))
    );
  };

  const checkedItems = selectedItems.filter((i) => i.checked && i.qty > 0);
  const selectedTotalValue = checkedItems.reduce((acc, i) => acc + i.qty * i.unit_price, 0);

  const handleConfirmCreate = async () => {
    if (!storeId) return;
    if (!selectedOrder && !customerName.trim()) {
      showError('Selecione um pedido ou informe o nome do cliente.');
      return;
    }
    if (selectedOrder && checkedItems.length === 0) {
      showError('Marque pelo menos um item para devolução/troca.');
      return;
    }

    setCreating(true);
    try {
      const res = await createReverseLogistics(storeId, {
        order_id: selectedOrder?.id ?? null,
        order_number: selectedOrder?.number ?? 'AVULSO',
        reason_type: reasonType,
        reason_notes: reasonNotes,
        modality,
        carrier: modality === 'balcao_pdv' ? 'Loja Física (PDV)' : carrier,
        service: modality === 'balcao_pdv' ? 'Devolução Presencial' : service,
        tracking_code: trackingCode,
        expires_at: modality === 'balcao_pdv' ? null : addDaysISO(validDays),
        declared_value: Number(declaredValue.replace(/./g, '').replace(',', '.')) || 0,
        acknowledgment_receipt: ackReceipt,
        customer_name: customerName,
        customer_document: customerDoc,
        customer_email: customerEmail,
        customer_phone: customerPhone,
        sender_address: senderAddr,
        recipient_address: recipientAddr,
        items: checkedItems.map((i) => ({
          order_item_id: i.order_item_id,
          product_id: i.product_id,
          variant_id: i.variant_id,
          sku: i.sku,
          name: i.name,
          qty: i.qty,
          unit_price: i.unit_price,
        })),
      });

      showSuccess(`Troca / devolução ${res.rma_code} registrada com sucesso!`);
      setCreateOpen(false);
      await reload();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const openDetailModal = (rec: ReverseLogisticsRecord) => {
    setDetail(rec);
    setNewTrackingInput(rec.tracking_code || '');
    setNoteInput('');
    setConferItems(
      rec.items.map((it) => ({
        id: it.id,
        name: it.name,
        sku: it.sku,
        qty: it.qty,
        condition: it.condition,
        restock: it.restock,
      }))
    );
  };

  const handleUpdateStage = async (nextStatus: ReverseStatus) => {
    if (!storeId || !detail) return;
    setBusyAction(true);
    try {
      await advanceReverseLogistics(storeId, detail.id, nextStatus, newTrackingInput, noteInput);
      showSuccess('Status da troca / devolução atualizado.');
      setNoteInput('');
      await reload();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusyAction(false);
    }
  };

  const handleFinishAndRestock = async () => {
    if (!storeId || !detail) return;
    setBusyAction(true);
    try {
      const count = await receiveAndRestockReverse(storeId, detail.id, conferItems, noteInput);
      showSuccess(
        count > 0
          ? `Concluída! ${count} item(ns) retornaram automaticamente ao estoque.`
          : 'Troca / devolução conferida e concluída.'
      );
      setNoteInput('');
      await reload();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusyAction(false);
    }
  };

  const buildCustomerInstructions = (rec: ReverseLogisticsRecord) => {
    const codeLine = rec.tracking_code
      ? `Código de autorização/postagem: *${rec.tracking_code}*`
      : `Protocolo da solicitação: *${rec.rma_code}*`;
    const expLine = rec.expires_at ? `\nValidade para postagem: até *${fmtDate(rec.expires_at)}*` : '';
    return (
      `Olá, ${rec.customer_name}! Sua solicitação de ${REASON_LABELS[rec.reason_type].toLowerCase()} do pedido *#${rec.order_number}* foi gerada.\n` +
      `${codeLine} (${rec.carrier} - ${rec.service})${expLine}\n` +
      `Basta apresentar este código e um documento com foto na agência dos Correios/transportadora com o produto embalado.`
    );
  };

  const copyInstructions = async (rec: ReverseLogisticsRecord) => {
    try {
      await navigator.clipboard.writeText(buildCustomerInstructions(rec));
      showSuccess('Instruções e código copiados para enviar ao cliente!');
    } catch {
      showError('Não foi possível copiar.');
    }
  };

  const openWhatsApp = (rec: ReverseLogisticsRecord) => {
    const digits = (rec.customer_phone || '').replace(/D/g, '');
    const phone = digits.length >= 10 ? (digits.startsWith('55') ? digits : `55${digits}`) : '';
    const text = encodeURIComponent(buildCustomerInstructions(rec));
    window.open(phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`, '_blank', 'noopener,noreferrer');
  };

  if (!canView && !lojaLoading) {
    return (
      <div className="mx-auto mt-16 max-w-md rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] p-8 text-center">
        <ShieldOff className="mx-auto mb-3 h-8 w-8 text-slate-400" />
        <p className="font-semibold">Sem acesso a Trocas e Devoluções</p>
        <p className="mt-1 text-sm text-[color:var(--sll-muted)]">
          Solicite ao administrador da loja a permissão de Expedição / Logística em Configurações → Usuários.
        </p>
      </div>
    );
  }

  return (
    <div className="sll-page space-y-5">
      <SllPageHeader
        title="Trocas e Devoluções"
        subtitle="Registre trocas presenciais no balcão, devoluções de pedidos online, postagens reversas e retorno automático ao estoque."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SllButton type="button" variant="secondary" onClick={() => void reload()}>
              <RefreshCw className={cn('mr-1.5 h-4 w-4', loading && 'animate-spin')} />
              Atualizar
            </SllButton>
            {canEdit && (
              <SllButton type="button" onClick={() => void openCreateModal()}>
                <Plus className="mr-1.5 h-4 w-4" />
                Nova troca / devolução
              </SllButton>
            )}
          </div>
        }
      />

      {/* KPIs clicáveis por etapa */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          { key: 'all', label: 'Total no período', value: counts.all, icon: ArrowLeftRight },
          { key: 'aguardando_postagem', label: 'Aguardando postagem', value: counts.aguardando_postagem, icon: Clock },
          { key: 'em_transito', label: 'Em trânsito', value: counts.em_transito, icon: Truck },
          { key: 'recebida', label: 'Recebidas (Conferir)', value: counts.recebida, icon: PackageCheck },
          { key: 'concluida', label: 'Concluídas', value: counts.concluida, icon: CheckCircle2 },
        ].map((k) => {
          const Icon = k.icon;
          const active = statusFilter === k.key;
          return (
            <button
              key={k.key}
              type="button"
              onClick={() => setStatusFilter(k.key)}
              className={cn(
                'flex cursor-pointer items-start justify-between rounded-xl border p-4 text-left transition',
                active
                  ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                  : 'border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] hover:border-[color:var(--sll-b-brand-border)]'
              )}
            >
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-muted)]">{k.label}</p>
                <p className="mt-1.5 text-2xl font-extrabold text-[color:var(--sll-text)]">{k.value}</p>
              </div>
              <span className="rounded-lg bg-[color:var(--sll-surface-2)] p-2 text-[color:var(--sll-b-brand)]">
                <Icon className="h-4 w-4" />
              </span>
            </button>
          );
        })}
      </div>

      {/* Filtros */}
      <SllCard>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <SllSearch
              value={search}
              onChange={setSearch}
              placeholder="Buscar por nº pedido, protocolo RMA, código de postagem ou cliente..."
            />
          </div>
          <SllField label="De" className="w-40">
            <input type="date" className={sllFieldCls} value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </SllField>
          <SllField label="Até" className="w-40">
            <input type="date" className={sllFieldCls} value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </SllField>
          {(search || dateFrom || dateTo || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => { setSearch(''); setDateFrom(''); setDateTo(''); setStatusFilter('all'); }}
              className={sllBtnGhost}
            >
              Limpar filtros
            </button>
          )}
        </div>
      </SllCard>

      {/* Tabela principal */}
      <SllCard>
        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
          </div>
        ) : rows.length === 0 ? (
          <div className="py-12 text-center">
            <ArrowLeftRight className="mx-auto mb-3 h-9 w-9 text-slate-400" />
            <p className="font-bold text-[color:var(--sll-text)]">Nenhuma troca ou devolução encontrada</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[color:var(--sll-muted)]">
              Clique em <strong>Nova troca / devolução</strong> para registrar uma troca no balcão ou gerar uma postagem reversa de pedido online.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[color:var(--sll-border)] text-xs text-[color:var(--sll-muted)]">
                  <th className="py-2.5 pr-3 font-medium">Protocolo / Pedido</th>
                  <th className="px-2 py-2.5 font-medium">Cliente</th>
                  <th className="px-2 py-2.5 font-medium">Motivo & Modalidade</th>
                  <th className="px-2 py-2.5 font-medium">Código Reverso</th>
                  <th className="px-2 py-2.5 text-right font-medium">Itens / Valor</th>
                  <th className="px-2 py-2.5 font-medium">Situação</th>
                  <th className="py-2.5 pl-2 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--sll-border)]">
                {rows.map((r) => {
                  const st = STATUS_META[r.status] || STATUS_META.solicitada;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => openDetailModal(r)}
                      className="cursor-pointer transition hover:bg-[color:var(--sll-surface-2)]/60"
                    >
                      <td className="py-3 pr-3">
                        <p className="font-mono text-xs font-bold text-[color:var(--sll-b-brand)]">{r.rma_code}</p>
                        <p className="text-xs text-[color:var(--sll-muted)]">
                          Pedido <strong>#{r.order_number}</strong> · {fmtDt(r.created_at)}
                        </p>
                      </td>
                      <td className="px-2 py-3">
                        <p className="font-semibold text-[color:var(--sll-text)]">{r.customer_name}</p>
                        {r.customer_document && <p className="text-xs text-[color:var(--sll-muted)]">{r.customer_document}</p>}
                      </td>
                      <td className="px-2 py-3">
                        <p className="text-xs font-semibold text-[color:var(--sll-text)]">{REASON_LABELS[r.reason_type]}</p>
                        <p className="text-[11px] text-[color:var(--sll-muted)]">
                          {r.carrier} · {r.service}
                        </p>
                      </td>
                      <td className="px-2 py-3">
                        {r.tracking_code ? (
                          <span className="rounded-md bg-[color:var(--sll-surface-2)] px-2 py-1 font-mono text-xs font-bold text-[color:var(--sll-text)]">
                            {r.tracking_code}
                          </span>
                        ) : (
                          <span className="text-xs text-[color:var(--sll-muted)]">A gerar / Balcão</span>
                        )}
                        {r.expires_at && (
                          <p className="mt-0.5 text-[10px] text-[color:var(--sll-muted)]">Validade: {fmtDate(r.expires_at)}</p>
                        )}
                      </td>
                      <td className="px-2 py-3 text-right">
                        <p className="font-semibold text-[color:var(--sll-text)]">{brl(r.total_amount)}</p>
                        <p className="text-[11px] text-[color:var(--sll-muted)]">{r.total_items} un.</p>
                      </td>
                      <td className="px-2 py-3">
                        <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold', st.badgeCls)}>
                          {st.label}
                        </span>
                        {r.restocked_at && (
                          <p className="mt-0.5 text-[10px] font-semibold text-emerald-600">Estoque estornado</p>
                        )}
                      </td>
                      <td className="py-3 pl-2 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Copiar código e instruções"
                            onClick={() => void copyInstructions(r)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-b-brand)]"
                          >
                            <ClipboardCopy className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            title="Enviar via WhatsApp"
                            onClick={() => openWhatsApp(r)}
                            className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-500/10"
                          >
                            <MessageCircle className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openDetailModal(r)}
                            className="rounded-lg border border-[color:var(--sll-border)] px-2.5 py-1 text-xs font-semibold text-[color:var(--sll-text)] hover:border-[color:var(--sll-b-brand)]"
                          >
                            Gerenciar
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SllCard>

      {/* ==================== MODAL: NOVA LOGÍSTICA REVERSA (2 PASSOS ÁGEIS) ==================== */}
      <SllModal
        open={createOpen}
        onOpenChange={(o) => { if (!o && !creating) setCreateOpen(false); }}
        title={step === 1 ? 'Nova Troca / Devolução — 1. Pedido e Produtos' : 'Nova Troca / Devolução — 2. Modalidade e Endereços'}
        size="lg"
        footer={
          step === 1 ? (
            <>
              <button type="button" onClick={() => setCreateOpen(false)} className={sllBtnGhost}>Cancelar</button>
              <button
                type="button"
                disabled={!selectedOrder && !customerName.trim()}
                onClick={() => setStep(2)}
                className={sllBtnPrimary}
              >
                Avançar para Postagem
              </button>
            </>
          ) : (
            <>
              <button type="button" disabled={creating} onClick={() => setStep(1)} className={sllBtnGhost}>Voltar</button>
              <button type="button" disabled={creating} onClick={() => void handleConfirmCreate()} className={sllBtnPrimary}>
                {creating && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Confirmar Troca / Devolução
              </button>
            </>
          )
        }
      >
        {step === 1 ? (
          <div className="space-y-4">
            <SllField label="Pesquisar pedido de venda (nº do pedido)">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  className={sllFieldCls + ' pl-9'}
                  placeholder="Digite o número do pedido (ex.: 7091)..."
                  value={orderSearch}
                  onChange={(e) => void handleSearchOrders(e.target.value)}
                />
              </div>
            </SllField>

            <div className="max-h-48 overflow-y-auto rounded-xl border border-[color:var(--sll-border)]">
              {searchingOrders ? (
                <div className="flex justify-center py-6">
                  <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
                </div>
              ) : orderCandidates.length === 0 ? (
                <p className="p-4 text-center text-xs text-[color:var(--sll-muted)]">Nenhum pedido encontrado.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] text-[color:var(--sll-muted)]">
                    <tr>
                      <th className="px-3 py-2">Pedido</th>
                      <th className="px-3 py-2">Data</th>
                      <th className="px-3 py-2">Cliente</th>
                      <th className="px-3 py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--sll-border)]">
                    {orderCandidates.map((o) => {
                      const picked = selectedOrder?.id === o.id;
                      return (
                        <tr
                          key={o.id}
                          onClick={() => pickOrder(o)}
                          className={cn(
                            'cursor-pointer transition',
                            picked ? 'bg-[color:var(--sll-b-brand-soft)] font-semibold' : 'hover:bg-[color:var(--sll-surface-2)]/50'
                          )}
                        >
                          <td className="px-3 py-2 font-mono font-bold text-[color:var(--sll-b-brand)]">#{o.number}</td>
                          <td className="px-3 py-2 text-[color:var(--sll-muted)]">{fmtDt(o.created_at)}</td>
                          <td className="px-3 py-2">{o.customer_name}</td>
                          <td className="px-3 py-2 text-right font-semibold">{brl(o.total)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <SllField label="Motivo da troca / devolução *">
                <select
                  className={sllFieldCls}
                  value={reasonType}
                  onChange={(e) => setReasonType(e.target.value as ReverseReasonType)}
                >
                  {Object.entries(REASON_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>{lbl}</option>
                  ))}
                </select>
              </SllField>

              <SllField label="Observação / Detalhe do cliente">
                <input
                  className={sllFieldCls}
                  placeholder="Ex.: Cliente pediu troca do P pelo M..."
                  value={reasonNotes}
                  onChange={(e) => setReasonNotes(e.target.value)}
                />
              </SllField>
            </div>

            {selectedOrder && (
              <div className="space-y-2 rounded-xl border border-[color:var(--sll-border)] p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[color:var(--sll-text)]">
                    Produtos a serem devolvidos ({checkedItems.length} selecionado(s) · {brl(selectedTotalValue)})
                  </span>
                </div>
                {selectedItems.length === 0 ? (
                  <p className="text-xs text-[color:var(--sll-muted)]">Este pedido não possui itens detalhados em order_items.</p>
                ) : (
                  <div className="divide-y divide-[color:var(--sll-border)]">
                    {selectedItems.map((it, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 py-2 text-xs">
                        <label className="flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={it.checked}
                            onChange={(e) =>
                              setSelectedItems((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, checked: e.target.checked } : row))
                              )
                            }
                            className="h-4 w-4 accent-[color:var(--sll-b-brand)]"
                          />
                          <div>
                            <p className="font-semibold text-[color:var(--sll-text)]">{it.name}</p>
                            {it.sku && <p className="font-mono text-[10px] text-[color:var(--sll-muted)]">{it.sku}</p>}
                          </div>
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={1}
                            max={it.maxQty}
                            disabled={!it.checked}
                            value={it.qty}
                            onChange={(e) =>
                              setSelectedItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, qty: Math.min(it.maxQty, Math.max(1, Number(e.target.value) || 1)) } : row
                                )
                              )
                            }
                            className={sllFieldCls + ' !w-20 text-right font-mono'}
                          />
                          <span className="w-24 text-right font-semibold">{brl(it.qty * it.unit_price)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <SllField label="Modalidade da devolução *">
                <select
                  className={sllFieldCls}
                  value={modality}
                  onChange={(e) => {
                    const m = e.target.value as ReverseModality;
                    setModality(m);
                    if (m === 'balcao_pdv') {
                      setCarrier('Loja Física (PDV)');
                      setService('Troca no Balcão');
                    } else if (m === 'correios_reverso') {
                      setCarrier('Correios');
                      setService('PAC Reverso');
                    }
                  }}
                >
                  {Object.entries(MODALITY_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>{lbl}</option>
                  ))}
                </select>
              </SllField>

              {modality !== 'balcao_pdv' && (
                <SllField label="Serviço de postagem">
                  <select className={sllFieldCls} value={service} onChange={(e) => setService(e.target.value)}>
                    <option value="PAC Reverso">PAC Reverso</option>
                    <option value="SEDEX Reverso">SEDEX Reverso</option>
                    <option value="Melhor Envio Reverso">Melhor Envio Reverso</option>
                    <option value="Transportadora">Transportadora</option>
                  </select>
                </SllField>
              )}
            </div>

            {modality !== 'balcao_pdv' && (
              <div className="grid gap-3 sm:grid-cols-3">
                <SllField label="Código de postagem / Autorização">
                  <input
                    className={sllFieldCls + ' font-mono'}
                    placeholder="Ex.: AP897219005BR"
                    value={trackingCode}
                    onChange={(e) => setTrackingCode(e.target.value.toUpperCase())}
                  />
                </SllField>

                <SllField label="Validade (dias)">
                  <input
                    type="number"
                    min={1}
                    max={60}
                    className={sllFieldCls + ' font-mono'}
                    value={validDays}
                    onChange={(e) => setValidDays(Number(e.target.value) || 10)}
                  />
                </SllField>

                <SllField label="Valor declarado (R$)">
                  <input
                    className={sllFieldCls + ' font-mono'}
                    value={declaredValue}
                    onChange={(e) => setDeclaredValue(e.target.value)}
                  />
                </SllField>
              </div>
            )}

            <div className="grid gap-3 rounded-xl border border-[color:var(--sll-border)] p-3 sm:grid-cols-2">
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-[color:var(--sll-muted)]">
                  Remetente (Cliente)
                </p>
                <div className="space-y-2">
                  <input className={sllFieldCls} placeholder="Nome do cliente *" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
                  <div className="grid grid-cols-2 gap-2">
                    <input className={sllFieldCls} placeholder="CPF / CNPJ" value={customerDoc} onChange={(e) => setCustomerDoc(e.target.value)} />
                    <input className={sllFieldCls} placeholder="WhatsApp" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
                  </div>
                  <input className={sllFieldCls} placeholder="E-mail" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} />
                  <p className="text-[11px] text-[color:var(--sll-muted)]">
                    {[senderAddr.street, senderAddr.number, senderAddr.district, senderAddr.city && senderAddr.state ? `${senderAddr.city}/${senderAddr.state}` : '', senderAddr.zip].filter(Boolean).join(', ') || 'Endereço do pedido original'}
                  </p>
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-[color:var(--sll-muted)]">
                  Destinatário (Sua Loja)
                </p>
                <div className="space-y-2">
                  <input
                    className={sllFieldCls}
                    placeholder="Razão Social / Loja"
                    value={recipientAddr.name || ''}
                    onChange={(e) => setRecipientAddr({ ...recipientAddr, name: e.target.value })}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      className={sllFieldCls}
                      placeholder="CEP"
                      value={recipientAddr.zip || ''}
                      onChange={(e) => setRecipientAddr({ ...recipientAddr, zip: e.target.value })}
                    />
                    <input
                      className={sllFieldCls}
                      placeholder="Cidade / UF"
                      value={[recipientAddr.city, recipientAddr.state].filter(Boolean).join('/')}
                      onChange={(e) => {
                        const [c, u] = e.target.value.split('/');
                        setRecipientAddr({ ...recipientAddr, city: c || '', state: u || '' });
                      }}
                    />
                  </div>
                  <input
                    className={sllFieldCls}
                    placeholder="Rua, número e bairro"
                    value={[recipientAddr.street, recipientAddr.number, recipientAddr.district].filter(Boolean).join(', ')}
                    onChange={(e) => setRecipientAddr({ ...recipientAddr, street: e.target.value })}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </SllModal>

      {/* ==================== MODAL: GERENCIAR & CONFERIR REVERSÃO ==================== */}
      {detail && (
        <SllModal
          open
          onOpenChange={(o) => { if (!o && !busyAction) setDetail(null); }}
          title={`${detail.rma_code} · Pedido #${detail.order_number}`}
          size="lg"
          footer={
            <button type="button" onClick={() => setDetail(null)} className={sllBtnGhost}>
              Fechar
            </button>
          }
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)]/50 p-3">
              <div>
                <p className="text-sm font-bold text-[color:var(--sll-text)]">{detail.customer_name}</p>
                <p className="text-xs text-[color:var(--sll-muted)]">
                  {REASON_LABELS[detail.reason_type]} · {detail.carrier} ({detail.service})
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void copyInstructions(detail)} className={sllBtnGhost + ' !py-1.5 !text-xs'}>
                  <ClipboardCopy className="mr-1 h-3.5 w-3.5" /> Copiar código
                </button>
                <button type="button" onClick={() => openWhatsApp(detail)} className={sllBtnPrimary + ' !py-1.5 !text-xs'}>
                  <MessageCircle className="mr-1 h-3.5 w-3.5" /> Enviar no WhatsApp
                </button>
              </div>
            </div>

            {/* Atualização de código e etapa */}
            {canEdit && detail.status !== 'concluida' && detail.status !== 'cancelada' && (
              <div className="space-y-3 rounded-xl border border-[color:var(--sll-border)] p-3.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[color:var(--sll-muted)]">
                  Atualizar andamento / Código de postagem
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    className={sllFieldCls + ' font-mono'}
                    placeholder="Código de postagem / rastreio"
                    value={newTrackingInput}
                    onChange={(e) => setNewTrackingInput(e.target.value.toUpperCase())}
                  />
                  <input
                    className={sllFieldCls}
                    placeholder="Observação do andamento (opcional)"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleUpdateStage('aguardando_postagem')}
                    className={sllBtnGhost + ' !py-1.5 !text-xs'}
                  >
                    Salvar código / Aguardando postagem
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleUpdateStage('em_transito')}
                    className={sllBtnGhost + ' !py-1.5 !text-xs'}
                  >
                    Marcar Em trânsito
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleUpdateStage('recebida')}
                    className={sllBtnGhost + ' !py-1.5 !text-xs'}
                  >
                    Marcar Recebida na loja
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleUpdateStage('cancelada')}
                    className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    Cancelar solicitação
                  </button>
                </div>
              </div>
            )}

            {/* Conferência e retorno ao estoque */}
            <div className="space-y-2 rounded-xl border border-[color:var(--sll-border)] p-3.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-[color:var(--sll-muted)]">
                  Itens da Reversão & Retorno ao Estoque
                </p>
                {detail.restocked_at && (
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                    Processado em {fmtDt(detail.restocked_at)}
                  </span>
                )}
              </div>

              <div className="divide-y divide-[color:var(--sll-border)]">
                {conferItems.map((it, idx) => (
                  <div key={it.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                    <div>
                      <p className="font-semibold text-[color:var(--sll-text)]">{it.qty}x {it.name}</p>
                      {it.sku && <p className="font-mono text-[10px] text-[color:var(--sll-muted)]">{it.sku}</p>}
                    </div>

                    {!detail.restocked_at && canEdit ? (
                      <div className="flex items-center gap-2">
                        <select
                          className={sllFieldCls + ' !h-8 !py-0 !text-xs'}
                          value={it.condition}
                          onChange={(e) => {
                            const cond = e.target.value as 'bom_estado' | 'avariado' | 'defeito';
                            setConferItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, condition: cond, restock: cond === 'bom_estado' } : row
                              )
                            );
                          }}
                        >
                          <option value="bom_estado">Bom estado (Volta ao estoque)</option>
                          <option value="defeito">Com defeito (Não volta)</option>
                          <option value="avariado">Avariado (Não volta)</option>
                        </select>
                      </div>
                    ) : (
                      <span className="text-xs text-[color:var(--sll-muted)]">
                        {it.condition === 'bom_estado' ? 'Bom estado (Estornado)' : it.condition}
                      </span>
                    )}
                  </div>
                ))}
              </div>

              {!detail.restocked_at && canEdit && detail.status !== 'cancelada' && (
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleFinishAndRestock()}
                    className={sllBtnPrimary}
                  >
                    {busyAction ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-1.5 h-4 w-4" />}
                    Confirmar Recebimento & Retornar Itens ao Estoque
                  </button>
                </div>
              )}
            </div>

            {/* Histórico de eventos */}
            {detail.events.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[color:var(--sll-muted)]">Linha do tempo</p>
                <div className="space-y-1.5 text-xs">
                  {detail.events.map((ev) => (
                    <div key={ev.id} className="flex items-start justify-between rounded-lg bg-[color:var(--sll-surface-2)]/50 px-3 py-2">
                      <div>
                        <p className="font-semibold text-[color:var(--sll-text)]">{ev.title}</p>
                        {ev.note && <p className="text-[color:var(--sll-muted)]">{ev.note}</p>}
                      </div>
                      <span className="shrink-0 text-[11px] text-[color:var(--sll-muted)]">{fmtDt(ev.created_at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </SllModal>
      )}
    </div>
  );
}
