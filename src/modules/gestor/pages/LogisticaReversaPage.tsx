import { maskDocument } from '../utils/privacy';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeftRight,
  Bike,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  MessageCircle,
  PackageCheck,
  Plug,
  Plus,
  RotateCcw,
  Search,
  ShieldOff,
  Store,
  Truck,
  UserCheck,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllCard } from '@/components/sll/SllCard';
import { SllButton } from '@/components/sll/SllButton';
import { SllField, SllSearch, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { useGestorAccess } from '../hooks/useGestorAccess';
import { ERR_EMOJI, loadReverseTemplates, OK_EMOJI, openWhatsAppMessage, renderReverseTemplate } from '../utils/reverseMessageTemplates';
import {
  advanceReverseLogistics,
  createReverseLogistics,
  generateReverseLabelViaIntegration,
  getActiveLogisticsIntegration,
  listCourierSuppliers,
  listReverseLogistics,
  listStoreReceivers,
  loadStoreCompanyAddress,
  receiveAndRestockReverse,
  searchOrdersForReverse,
} from '../services/logisticaReversa';
import type {
  ActiveLogisticsIntegration,
  CourierSupplierOption,
  OrderCandidate,
  ReverseAddress,
  ReverseLogisticsRecord,
  ReverseModality,
  ReverseReasonType,
  ReverseStatus,
  StoreMemberOption,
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
  correios_reverso: 'Postagem Reversa (Correios / Transportadora)',
  balcao_pdv: 'Troca Presencial no Balcão (PDV)',
  coleta: 'Coleta no Endereço (Motoboy / Retirada Própria)',
};

const STATUS_META: Record<ReverseStatus, { label: string; badgeCls: string }> = {
  solicitada: {
    label: 'Solicitada',
    badgeCls: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  },
  aguardando_postagem: {
    label: 'Aguardando postagem / coleta',
    badgeCls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  },
  em_transito: {
    label: 'Em trânsito / Coletando',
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

function daysUntilExpiry(expiresAt: string | null): number | null {
  if (!expiresAt) return null;
  const iso = expiresAt.slice(0, 10);
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(y, m - 1, d);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(1, days));
  return d.toISOString().slice(0, 10);
}

function formatAddrLine(addr?: ReverseAddress): string {
  if (!addr) return '';
  return [
    addr.street,
    addr.number,
    addr.complement,
    addr.district,
    addr.city && addr.state ? `${addr.city}/${addr.state}` : addr.city || addr.state,
    addr.zip ? `CEP ${addr.zip}` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

export default function LogisticaReversaPage() {
  const { storeId, store, loading: lojaLoading } = useLoja();
  const { user } = useAuth();
  const { can, isManager } = useGestorAccess();

  const canView = isManager || can('expedicao', 'ver') || can('expedicao', 'editar') || can('pedidos', 'ver');
  const canEdit = isManager || can('expedicao', 'editar') || can('expedicao', 'criar') || can('pedidos', 'editar');

  const [rows, setRows] = useState<ReverseLogisticsRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const revReqRef = useRef(0);
  const prevStoreIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (prevStoreIdRef.current !== storeId) {
      prevStoreIdRef.current = storeId ?? null;
      revReqRef.current += 1;
      setRows([]);
      setLoading(true);
    }
  }, [storeId]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Modal de nova troca / devolução (2 passos ágeis)
  const [createOpen, setCreateOpen] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderCandidates, setOrderCandidates] = useState<OrderCandidate[]>([]);
  const [searchingOrders, setSearchingOrders] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<OrderCandidate | null>(null);

  const [integration, setIntegration] = useState<ActiveLogisticsIntegration>({
    connected: false,
    provider: 'manual',
    label: 'Verificando integração...',
  });
  const [courierSuppliers, setCourierSuppliers] = useState<CourierSupplierOption[]>([]);
  const [storeReceivers, setStoreReceivers] = useState<StoreMemberOption[]>([]);

  const [reasonType, setReasonType] = useState<ReverseReasonType>('troca');
  const [reasonNotes, setReasonNotes] = useState('');
  const [modality, setModality] = useState<ReverseModality>('correios_reverso');
  const [service, setService] = useState('PAC Reverso');
  const [validDays, setValidDays] = useState(10);
  const [declaredValue, setDeclaredValue] = useState('0');
  const [ackReceipt, setAckReceipt] = useState(false);

  // Coleta no Endereço
  const [pickupDate, setPickupDate] = useState(() => addDaysISO(1));
  const [pickupWindow, setPickupWindow] = useState('Comercial (08:00 às 18:00)');
  const [courierMode, setCourierMode] = useState<'supplier' | 'custom'>('supplier');
  const [courierSupplierId, setCourierSupplierId] = useState('');
  const [customCourierName, setCustomCourierName] = useState('');
  const [customCourierPhone, setCustomCourierPhone] = useState('');

  // Troca Presencial no Balcão (PDV)
  const [returnedByName, setReturnedByName] = useState('');
  const [receivedByUserId, setReceivedByUserId] = useState('');
  const [balcaoInspectionOk, setBalcaoInspectionOk] = useState(true);
  const [balcaoRestockNow, setBalcaoRestockNow] = useState(true);

  const [customerName, setCustomerName] = useState('');
  const [customerDoc, setCustomerDoc] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [senderAddr, setSenderAddr] = useState<ReverseAddress>({});
  // Endereço da loja carregado automaticamente (oculto na UI, usado como destino padrão)
  const [storeDefaultAddr, setStoreDefaultAddr] = useState<ReverseAddress>({});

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

  // Modal de resultado imediato após gerar
  const [createdBanner, setCreatedBanner] = useState<{
    rma_code: string;
    tracking_code: string;
    modality: ReverseModality;
    warning?: string;
    record?: ReverseLogisticsRecord;
  } | null>(null);

  // Modal de detalhes / conferência / estoque
  const [detail, setDetail] = useState<ReverseLogisticsRecord | null>(null);
  const [newTrackingInput, setNewTrackingInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [conferItems, setConferItems] = useState<
    Array<{ id: string; name: string; sku: string | null; qty: number; condition: 'bom_estado' | 'avariado' | 'defeito'; restock: boolean; obs?: string }>
  >([]);
  const [busyAction, setBusyAction] = useState(false);

  const reload = useCallback(async () => {
    if (lojaLoading) return;
    if (!storeId) { setRows([]); setLoading(false); return; }
    const reqId = ++revReqRef.current;
    setLoading(true);
    try {
      const list = await listReverseLogistics({
        storeId,
        status: statusFilter,
        search,
        fromIso: dateFrom ? new Date(`${dateFrom}T00:00:00-03:00`).toISOString() : null,
        toIso: dateTo ? new Date(`${dateTo}T23:59:59-03:00`).toISOString() : null,
      });
      if (reqId !== revReqRef.current) return [];
      setRows(list);
      setDetail((cur) => (cur ? list.find((x) => x.id === cur.id) ?? null : null));
      return list;
    } catch (e) {
      if (reqId === revReqRef.current) showError((e as Error).message || 'Erro ao carregar trocas e devoluções.');
      return [];
    } finally {
      if (reqId === revReqRef.current) setLoading(false);
    }
  }, [storeId, lojaLoading, statusFilter, search, dateFrom, dateTo]);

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
    setService('PAC Reverso');
    setValidDays(10);
    setDeclaredValue('0');
    setAckReceipt(false);
    setPickupDate(addDaysISO(1));
    setPickupWindow('Comercial (08:00 às 18:00)');
    setCourierSupplierId('');
    setCustomCourierName('');
    setCustomCourierPhone('');
    setReturnedByName('');
    setBalcaoInspectionOk(true);
    setBalcaoRestockNow(true);
    setSelectedItems([]);
    setCreateOpen(true);

    setSearchingOrders(true);
    try {
      const [orders, company, activeInt, couriers, receivers] = await Promise.all([
        searchOrdersForReverse(storeId, ''),
        loadStoreCompanyAddress(storeId).catch(() => ({} as ReverseAddress)),
        getActiveLogisticsIntegration(storeId),
        listCourierSuppliers(storeId),
        listStoreReceivers(storeId),
      ]);
      setOrderCandidates(orders);
      setIntegration(activeInt);
      setCourierSuppliers(couriers);
      setStoreReceivers(receivers);
      setCourierMode(couriers.length > 0 ? 'supplier' : 'custom');
      if (couriers.length > 0) setCourierSupplierId(couriers[0].id);

      const defaultReceiver = receivers.find((r) => r.user_id === user?.id) ?? receivers[0];
      setReceivedByUserId(defaultReceiver?.user_id || '');

      setStoreDefaultAddr({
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

  const searchSeqRef = useRef(0);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, []);

  const handleSearchOrders = (term: string) => {
    setOrderSearch(term);
    if (!storeId) return;
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    const seq = ++searchSeqRef.current;
    setSearchingOrders(true);
    searchTimerRef.current = setTimeout(async () => {
      try {
        const res = await searchOrdersForReverse(storeId, term);
        if (seq === searchSeqRef.current) {
          setOrderCandidates(res);
        }
      } catch {
        if (seq === searchSeqRef.current) setOrderCandidates([]);
      } finally {
        if (seq === searchSeqRef.current) setSearchingOrders(false);
      }
    }, 280);
  };

  const pickOrder = (ord: OrderCandidate) => {
    setSelectedOrder(ord);
    setCustomerName(ord.customer_name);
    setReturnedByName(ord.customer_name);
    setCustomerDoc(ord.customer_document);
    setCustomerEmail(ord.customer_email);
    setCustomerPhone(ord.customer_phone);
    setSenderAddr({ ...ord.shipping_address });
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
      showError('Selecione um pedido para continuar.');
      return;
    }
    if (selectedItems.length > 0 && checkedItems.length === 0) {
      showError('Selecione pelo menos um produto do pedido para troca/devolução.');
      return;
    }

    const pickedSupplier = courierMode === 'supplier' ? courierSuppliers.find((s) => s.id === courierSupplierId) : undefined;
    const resolvedCourierName =
      modality === 'coleta'
        ? pickedSupplier
          ? pickedSupplier.name
          : customCourierName.trim() || 'Motoboy / Entregador'
        : null;
    const resolvedCourierPhone =
      modality === 'coleta'
        ? pickedSupplier
          ? pickedSupplier.phone
          : customCourierPhone.trim()
        : null;

    const receiverObj = storeReceivers.find((r) => r.user_id === receivedByUserId);

    setCreating(true);
    try {
      const parsedDeclared = Number(declaredValue.replace(/./g, '').replace(',', '.')) || 0;
      let autoTrackingCode = '';
      let autoExternalId = '';
      let autoLabelUrl: string | null = null;
      let integrationWarning: string | undefined;

      if (modality === 'correios_reverso') {
        const gen = await generateReverseLabelViaIntegration({
          store_id: storeId,
          service,
          declared_value: parsedDeclared,
          acknowledgment_receipt: ackReceipt,
          sender_address: {
            ...senderAddr,
            name: customerName,
            document: customerDoc,
            email: customerEmail,
            phone: customerPhone,
          },
          recipient_address: storeDefaultAddr,
          items: checkedItems,
        });
        if (gen.generated && gen.tracking_code) {
          autoTrackingCode = gen.tracking_code;
          autoExternalId = gen.external_shipment_id || '';
          autoLabelUrl = gen.label_url ?? null;
        } else if (gen.warning) {
          integrationWarning = gen.warning;
        }
      }

      const res = await createReverseLogistics(storeId, {
        order_id: selectedOrder?.id ?? null,
        order_number: selectedOrder?.number ?? 'AVULSO',
        reason_type: reasonType,
        reason_notes: reasonNotes,
        modality,
        carrier:
          modality === 'balcao_pdv'
            ? 'Loja Física (PDV)'
            : modality === 'coleta'
              ? resolvedCourierName
              : 'Correios / Transportadora',
        service:
          modality === 'balcao_pdv'
            ? 'Troca Presencial no Balcão'
            : modality === 'coleta'
              ? pickupWindow
              : service,
        integration_provider: modality === 'correios_reverso' ? integration.provider : null,
        external_shipment_id: autoExternalId || null,
        tracking_code: autoTrackingCode || null,
        label_url: autoLabelUrl,
        expires_at: modality === 'correios_reverso' ? addDaysISO(validDays) : null,
        pickup_date: modality === 'coleta' ? pickupDate : null,
        pickup_window: modality === 'coleta' ? pickupWindow : null,
        courier_supplier_id: modality === 'coleta' && pickedSupplier ? pickedSupplier.id : null,
        courier_name: resolvedCourierName,
        courier_phone: resolvedCourierPhone,
        returned_by_name: modality === 'balcao_pdv' ? (returnedByName.trim() || customerName.trim()) : null,
        received_by_user_id: modality === 'balcao_pdv' ? (receiverObj?.user_id || null) : null,
        received_by_name: modality === 'balcao_pdv' ? (receiverObj?.name || null) : null,
        inspection_ok: modality === 'balcao_pdv' ? balcaoInspectionOk : null,
        auto_restock_now: modality === 'balcao_pdv' ? balcaoRestockNow : false,
        declared_value: modality === 'correios_reverso' ? parsedDeclared : 0,
        acknowledgment_receipt: modality === 'correios_reverso' ? ackReceipt : false,
        customer_name: customerName,
        customer_document: customerDoc,
        customer_email: customerEmail,
        customer_phone: customerPhone,
        sender_address: modality === 'balcao_pdv' ? {} : senderAddr,
        recipient_address: storeDefaultAddr,
        items: checkedItems.map((i) => ({
          order_item_id: i.order_item_id,
          product_id: i.product_id,
          variant_id: i.variant_id,
          sku: i.sku,
          name: i.name,
          qty: i.qty,
          unit_price: i.unit_price,
          condition: modality === 'balcao_pdv' && !balcaoInspectionOk ? 'defeito' : 'bom_estado',
        })),
      });

      setCreateOpen(false);
      const updatedList = await reload();
      const createdRec = updatedList.find((x) => x.id === res.id);

      setCreatedBanner({
        rma_code: res.rma_code,
        tracking_code: autoTrackingCode,
        modality,
        warning: integrationWarning,
        record: createdRec,
      });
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
    let savedObs: Record<string, string> = {};
    try {
      savedObs = JSON.parse(localStorage.getItem(`sll.gestor.reverse_item_obs.${rec.id}`) || '{}') || {};
    } catch { /* sem storage */ }
    setConferItems(
      rec.items.map((it) => ({
        id: it.id,
        name: it.name,
        sku: it.sku,
        qty: it.qty,
        condition: it.condition === 'defeito' ? 'avariado' : it.condition,
        restock: it.restock,
        obs: savedObs[it.id] || '',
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
      const obsMap: Record<string, string> = {};
      const obsNotes: string[] = [];
      for (const it of conferItems) {
        const txt = (it.obs || '').trim();
        if (it.condition === 'avariado' && txt) {
          obsMap[it.id] = txt;
          obsNotes.push(`${it.name}: ${txt}`);
        }
      }
      try {
        localStorage.setItem(`sll.gestor.reverse_item_obs.${detail.id}`, JSON.stringify(obsMap));
      } catch { /* sem storage */ }
      const mergedNote = [noteInput.trim(), obsNotes.length ? `Avarias: ${obsNotes.join(' | ')}` : '']
        .filter(Boolean)
        .join(' · ');
      const count = await receiveAndRestockReverse(storeId, detail.id, conferItems, mergedNote);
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

  const buildClientMessage = (rec: ReverseLogisticsRecord) => {
    const typeShort: Record<ReverseReasonType, string> = {
      troca: 'troca',
      devolucao: 'devolução',
      defeito: 'troca por defeito',
      avaria: 'troca por avaria',
      pedido_errado: 'troca',
      outro: 'troca / devolução',
    };
    const tipo = typeShort[rec.reason_type] || 'troca / devolução';

    const itemsLines =
      rec.items.length > 0
        ? rec.items.map((it) => `- ${it.qty}x ${it.name}${it.sku ? ` (${it.sku})` : ''}`).join('\n')
        : `- ${rec.total_items} item(ns) do pedido #${rec.order_number}`;



    if (rec.modality === 'coleta') {
      const lines = [
        `Olá, ${rec.customer_name}!`,
        '',
        `Sua solicitação de ${tipo} do pedido *#${rec.order_number}* foi gerada (Protocolo *${rec.rma_code}*).`,
        '',
        '*Produtos que serão devolvidos*:',
        itemsLines,
        '',
        `Data prevista da coleta: *${fmtDate(rec.pickup_date)}* | Turno: *${rec.pickup_window || 'Comercial'}*`,
        rec.courier_name ? `Portador/Empresa: *${rec.courier_name}*` : '',
        `Endereço de coleta: ${formatAddrLine(rec.sender_address) || 'cadastrado no pedido'}.`,
        '',
        '*Instruções de embalagem*:',
        'Embale os produtos com cuidado, de preferência na embalagem original ou em caixa/envelope seguro e fechado.',
      ].filter((l) => l !== undefined);
      return lines.join('\n');
    }

    if (rec.modality === 'balcao_pdv') {
      const lines = [
        `Olá, ${rec.customer_name}!`,
        '',
        `Sua solicitação de ${tipo} do pedido *#${rec.order_number}* foi registrada no balcão (Protocolo *${rec.rma_code}*).`,
        '',
        '*Produtos*:',
        itemsLines,
      ];
      return lines.join('\n');
    }

    const tpls = loadReverseTemplates(storeId);
    return renderReverseTemplate(tpls.codigo_instrucoes, {
      nome: rec.customer_name,
      pedido: rec.order_number,
      protocolo: rec.rma_code,
      tipo,
      rastreio: rec.tracking_code || rec.rma_code,
      servico: rec.service || 'Postagem Reversa',
      validade: rec.expires_at ? fmtDate(rec.expires_at) : 'a confirmar',
      produtos: itemsLines,
    });
  };

  const buildInspectionMessage = (
    rec: ReverseLogisticsRecord,
    items: Array<{ id: string; name: string; sku: string | null; qty: number; condition: 'bom_estado' | 'avariado' | 'defeito'; restock: boolean; obs?: string }>,
  ) => {
    const isDevolucao = rec.reason_type === 'devolucao';
    const okAction = isDevolucao ? 'devolução' : 'troca';
    const accepted = items.filter((it) => it.condition === 'bom_estado');
    const rejected = items.filter((it) => it.condition !== 'bom_estado');

    const resultLines = items.map((it) => {
      if (it.condition === 'bom_estado') {
        return `${OK_EMOJI} ${it.qty}x ${it.name}${it.sku ? ` (${it.sku})` : ''} — Entrega OK (seguirá para ${okAction})`;
      }
      const obsTxt = (it.obs || '').trim();
      return `${ERR_EMOJI} ${it.qty}x ${it.name}${it.sku ? ` (${it.sku})` : ''} — Avariado${obsTxt ? ` (${obsTxt})` : ''}`;
    }).join('\n');

    let summaryText = 'Vamos manter você informado(a) sobre o andamento da sua solicitação.';
    if (accepted.length > 0 && rejected.length === 0) {
      summaryText = isDevolucao
        ? 'Todas as peças foram conferidas e estão OK. Vamos manter você informado(a) sobre os próximos passos da sua devolução.'
        : 'Todas as peças foram conferidas e estão OK. Vamos manter você informado(a) sobre o envio das peças da sua troca.';
    } else if (accepted.length > 0 && rejected.length > 0) {
      summaryText =
        (isDevolucao
          ? 'Vamos manter você informado(a) sobre o andamento da devolução das peças com Entrega OK.'
          : 'Vamos manter você informado(a) sobre o envio das peças da sua troca que estão com Entrega OK.') +
        `\nAs peças marcadas como avariadas não puderam seguir para a ${okAction}; qualquer dúvida, estamos à disposição por aqui.`;
    } else if (rejected.length > 0) {
      summaryText = `As peças acima apresentaram avaria na conferência e não puderam seguir para a ${okAction}. Qualquer dúvida, estamos à disposição por aqui.`;
    }

    const tpls = loadReverseTemplates(storeId);
    return renderReverseTemplate(tpls.resultado_conferencia, {
      nome: rec.customer_name,
      pedido: rec.order_number,
      protocolo: rec.rma_code,
      tipo: okAction,
      rastreio: rec.tracking_code || rec.rma_code,
      servico: rec.service || 'Postagem Reversa',
      validade: rec.expires_at ? fmtDate(rec.expires_at) : 'a confirmar',
      produtos: items.map((it) => `- ${it.qty}x ${it.name}`).join('\n'),
      resultado_conferencia: resultLines,
      resumo_conferencia: summaryText,
    });
  };

  const buildInTransitMessage = (rec: ReverseLogisticsRecord) => {
    const typeShort: Record<ReverseReasonType, string> = {
      troca: 'troca',
      devolucao: 'devolução',
      defeito: 'troca por defeito',
      avaria: 'troca por avaria',
      pedido_errado: 'troca',
      outro: 'troca / devolução',
    };
    const tipo = typeShort[rec.reason_type] || 'troca / devolução';
    const tpls = loadReverseTemplates(storeId);
    return renderReverseTemplate(tpls.rastreio_recebido, {
      nome: rec.customer_name,
      pedido: rec.order_number,
      protocolo: rec.rma_code,
      tipo,
      rastreio: rec.tracking_code || rec.rma_code,
      servico: rec.service || 'Postagem Reversa',
      validade: rec.expires_at ? fmtDate(rec.expires_at) : 'a confirmar',
      produtos: rec.items.map((it) => `- ${it.qty}x ${it.name}`).join('\n'),
    });
  };

  const buildExpiryReminderMessage = (rec: ReverseLogisticsRecord, daysLeft: number | null) => {
    const whenText =
      daysLeft === null
        ? (rec.expires_at ? `no dia *${fmtDate(rec.expires_at)}*` : 'a confirmar')
        : daysLeft < 0
          ? `*venceu* em ${fmtDate(rec.expires_at)}`
          : daysLeft === 0
            ? '*vence hoje*'
            : daysLeft === 1
              ? '*vence amanhã*'
              : `vence em *${daysLeft} dias* (${fmtDate(rec.expires_at)})`;

    const tpls = loadReverseTemplates(storeId);
    return renderReverseTemplate(tpls.lembrete_vencimento, {
      nome: rec.customer_name,
      pedido: rec.order_number,
      protocolo: rec.rma_code,
      tipo: rec.reason_type === 'devolucao' ? 'devolução' : 'troca',
      rastreio: rec.tracking_code || rec.rma_code,
      servico: rec.service || 'Postagem Reversa',
      validade: rec.expires_at ? fmtDate(rec.expires_at) : 'a confirmar',
      prazo_texto: whenText,
      produtos: rec.items.map((it) => `- ${it.qty}x ${it.name}`).join('\n'),
    });
  };

  const buildCourierMessage = (rec: ReverseLogisticsRecord) => {
    const itemsText =
      rec.items.length > 0
        ? rec.items.map((it) => `• ${it.qty}x ${it.name}${it.sku ? ` (${it.sku})` : ''}`).join('\n')
        : `• ${rec.total_items} volume(s) do pedido #${rec.order_number}`;
    const destAddr = formatAddrLine(rec.recipient_address) || formatAddrLine(storeDefaultAddr);
    return (
      `*SOLICITAÇÃO DE COLETA — ${rec.rma_code}* (Pedido #${rec.order_number})\n` +
      `Data: *${fmtDate(rec.pickup_date)}* · Turno: *${rec.pickup_window || 'Comercial'}*\n\n` +
      `*Retirar com:* ${rec.customer_name}${rec.customer_phone ? ` · Tel/WhatsApp: ${rec.customer_phone}` : ''}\n` +
      `*Endereço de coleta:* ${formatAddrLine(rec.sender_address) || 'Consultar cliente'}\n\n` +
      `*Itens a recolher:*\n${itemsText}\n\n` +
      `*Entregar na loja:* ${rec.recipient_address?.name || storeDefaultAddr?.name || store?.name || 'Loja'}${destAddr ? ` — ${destAddr}` : ''}`
    );
  };

  const openWhatsAppWith = (rawPhone: string | null | undefined, message: string) => {
    openWhatsAppMessage(rawPhone, message);
  };

  const copyText = async (text: string, successMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showSuccess(successMsg);
    } catch {
      showError('Não foi possível copiar.');
    }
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
    <div className="space-y-5">
      <SllPageHeader
        title="Trocas e Devoluções"
        subtitle=""
        actions={
          <div className="flex flex-wrap items-center gap-2">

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
          { key: 'aguardando_postagem', label: 'Aguardando postagem / coleta', value: counts.aguardando_postagem, icon: Clock },
          { key: 'em_transito', label: 'Em trânsito / Coletando', value: counts.em_transito, icon: Truck },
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
          <SllField label="Situação" className="w-56">
            <select
              className={sllFieldCls + ' cursor-pointer'}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">Todas as situações</option>
              {Object.entries(STATUS_META).map(([key, meta]) => (
                <option key={key} value={key}>{meta.label}</option>
              ))}
            </select>
          </SllField>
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
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-[color:var(--sll-text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /> Carregando...
          </div>
        ) : rows.length === 0 ? (
          <div className="py-12 text-center">
            <ArrowLeftRight className="mx-auto mb-3 h-9 w-9 text-slate-400" />
            <p className="font-bold text-[color:var(--sll-text)]">Nenhuma troca ou devolução encontrada</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[color:var(--sll-muted)]">
              Clique em <strong>Nova troca / devolução</strong> para registrar uma troca no balcão, agendar coleta por motoboy ou gerar uma postagem reversa.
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
                  <th className="px-2 py-2.5 font-medium">Postagem / Coleta / Balcão</th>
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
                        {r.customer_document && <p className="text-xs text-[color:var(--sll-muted)]">{maskDocument(r.customer_document)}</p>}
                      </td>
                      <td className="px-2 py-3">
                        <p className="text-xs font-semibold text-[color:var(--sll-text)]">{REASON_LABELS[r.reason_type]}</p>
                        <p className="text-[11px] text-[color:var(--sll-muted)]">
                          {r.modality === 'balcao_pdv'
                            ? 'Troca Presencial no Balcão'
                            : r.modality === 'coleta'
                              ? `Coleta · ${r.courier_name || r.carrier}`
                              : `${r.carrier} · ${r.service}`}
                        </p>
                      </td>
                      <td className="px-2 py-3">
                        {r.modality === 'balcao_pdv' ? (
                          <div className="text-xs">
                            <p className="font-semibold text-[color:var(--sll-text)]">
                              Devolvido por: {r.returned_by_name || r.customer_name}
                            </p>
                            {r.received_by_name && (
                              <p className="text-[11px] text-[color:var(--sll-muted)]">Recebido por: {r.received_by_name}</p>
                            )}
                          </div>
                        ) : r.modality === 'coleta' ? (
                          <div className="text-xs">
                            <p className="font-semibold text-[color:var(--sll-text)]">
                              Coleta: {fmtDate(r.pickup_date)}
                            </p>
                            <p className="text-[11px] text-[color:var(--sll-muted)]">{r.pickup_window || 'Comercial'}</p>
                          </div>
                        ) : r.tracking_code ? (
                          <div>
                            <span className="rounded-md bg-[color:var(--sll-surface-2)] px-2 py-1 font-mono text-xs font-bold text-[color:var(--sll-text)]">
                              {r.tracking_code}
                            </span>
                            {r.expires_at && (() => {
                              const dl = daysUntilExpiry(r.expires_at);
                              const awaiting = r.status === 'aguardando_postagem' || r.status === 'solicitada';
                              if (awaiting && dl !== null && dl <= 2) {
                                return (
                                  <p className={cn('mt-0.5 text-[10px] font-bold', dl <= 0 ? 'text-rose-600' : 'text-amber-600')}>
                                    {dl < 0 ? 'Código vencido' : dl === 0 ? 'Vence hoje!' : dl === 1 ? 'Vence amanhã!' : `Vence em ${dl} dias`}
                                  </p>
                                );
                              }
                              return <p className="mt-0.5 text-[10px] text-[color:var(--sll-muted)]">Validade: {fmtDate(r.expires_at)}</p>;
                            })()}
                          </div>
                        ) : (
                          <span className="text-xs text-[color:var(--sll-muted)]">Aguardando emissão</span>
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
                            title={r.status === 'em_transito' ? 'WhatsApp: confirmar rastreio recebido' : 'WhatsApp do cliente'}
                            onClick={() => {
                              const msg =
                                r.status === 'em_transito'
                                  ? buildInTransitMessage(r)
                                  : buildClientMessage(r);
                              openWhatsAppWith(r.customer_phone, msg);
                            }}
                            className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-500/10"
                          >
                            <MessageCircle className="h-4 w-4" />
                          </button>
                          {(r.status === 'aguardando_postagem' || r.status === 'solicitada') &&
                            r.modality === 'correios_reverso' &&
                            r.expires_at &&
                            (() => {
                              const dl = daysUntilExpiry(r.expires_at);
                              if (dl === null || dl > 2) return null;
                              return (
                                <button
                                  type="button"
                                  title="WhatsApp: lembrar cliente do vencimento do código"
                                  onClick={() => openWhatsAppWith(r.customer_phone, buildExpiryReminderMessage(r, dl))}
                                  className="rounded-lg p-1.5 text-amber-600 hover:bg-amber-500/10"
                                >
                                  <Clock className="h-4 w-4" />
                                </button>
                              );
                            })()}
                          {r.modality === 'coleta' && (
                            <button
                              type="button"
                              title="WhatsApp do motoboy / portador"
                              onClick={() => openWhatsAppWith(r.courier_phone, buildCourierMessage(r))}
                              className="rounded-lg p-1.5 text-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]"
                            >
                              <Bike className="h-4 w-4" />
                            </button>
                          )}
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

      {/* ==================== MODAL: NOVA TROCA / DEVOLUÇÃO (2 PASSOS ÁGEIS) ==================== */}
      <SllModal
        open={createOpen}
        onOpenChange={(o) => { if (!o && !creating) setCreateOpen(false); }}
        title={step === 1 ? 'Nova Troca / Devolução — 1. Pedido e Produtos' : 'Nova Troca / Devolução — 2. Modalidade e Conferência'}
        size="lg"
        footer={
          step === 1 ? (
            <>
              <button type="button" onClick={() => setCreateOpen(false)} className={sllBtnGhost}>Cancelar</button>
              <button
                type="button"
                disabled={!selectedOrder || (selectedItems.length > 0 && checkedItems.length === 0)}
                onClick={() => setStep(2)}
                className={sllBtnPrimary}
              >
                Avançar
              </button>
            </>
          ) : (
            <>
              <button type="button" disabled={creating} onClick={() => setStep(1)} className={sllBtnGhost}>Voltar</button>
              <button type="button" disabled={creating} onClick={() => void handleConfirmCreate()} className={sllBtnPrimary}>
                {creating && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {modality === 'correios_reverso' ? 'Gerar Postagem Reversa' : 'Confirmar Troca / Devolução'}
              </button>
            </>
          )
        }
      >
        {step === 1 ? (
          <div className="space-y-4">
            <SllField label="Pesquisar pedido (número, CPF ou nome do cliente)">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  className={sllFieldCls + ' pl-9'}
                  placeholder="Digite o nº do pedido, CPF ou nome do cliente..."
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
                    Produtos do pedido #{selectedOrder.number} — marque os itens que serão devolvidos ({checkedItems.length} selecionado(s) · {brl(selectedTotalValue)})
                  </span>
                </div>
                {selectedItems.length === 0 ? (
                  <p className="text-xs text-[color:var(--sll-muted)]">
                    Este pedido não possui itens detalhados em order_items. A solicitação será vinculada ao pedido inteiro ({brl(selectedOrder.total)}).
                  </p>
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
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="rounded-md bg-[color:var(--sll-surface-2)] px-2 py-1 text-[11px] font-semibold text-[color:var(--sll-text)]">
                            Comprou: {it.maxQty} un.
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-[color:var(--sll-muted)]">Trocar/devolver:</span>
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
                              className={sllFieldCls + ' !w-20 text-center font-mono'}
                            />
                          </div>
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
            <SllField label="Como o produto será devolvido? *">
              <select
                className={sllFieldCls}
                value={modality}
                onChange={(e) => setModality(e.target.value as ReverseModality)}
              >
                {Object.entries(MODALITY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>{lbl}</option>
                ))}
              </select>
            </SllField>

            {/* 1) POSTAGEM REVERSA: código automático via integração + remetente já preenchido do pedido */}
            {modality === 'correios_reverso' && (
              <>
                <div className="space-y-3 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)]/30 p-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[color:var(--sll-text)]">
                      <Plug className="h-3.5 w-3.5 text-[color:var(--sll-b-brand)]" />
                      Integração logística: <strong>{integration.label}</strong>
                    </span>
                    <span className="text-[11px] text-[color:var(--sll-muted)]">
                      Código gerado automaticamente ao confirmar
                    </span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <SllField label="Serviço de postagem">
                      <select className={sllFieldCls} value={service} onChange={(e) => setService(e.target.value)}>
                        <option value="PAC Reverso">PAC Reverso</option>
                        <option value="SEDEX Reverso">SEDEX Reverso</option>
                      </select>
                    </SllField>

                    <SllField label="Validade do código (dias)">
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

                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[color:var(--sll-text)]">
                    <input
                      type="checkbox"
                      checked={ackReceipt}
                      onChange={(e) => setAckReceipt(e.target.checked)}
                      className="h-4 w-4 accent-[color:var(--sll-b-brand)]"
                    />
                    <span>Solicitar Aviso de Recebimento (AR)</span>
                  </label>
                </div>

                {/* Remetente (Cliente) já preenchido automaticamente do pedido */}
                <div className="space-y-2 rounded-xl border border-[color:var(--sll-border)] p-3.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[color:var(--sll-muted)]">
                    Remetente (Cliente — preenchido do pedido #{selectedOrder?.number})
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input className={sllFieldCls} placeholder="Nome do cliente *" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
                    <input className={sllFieldCls} placeholder="CPF / CNPJ" value={customerDoc} onChange={(e) => setCustomerDoc(e.target.value)} />
                    <input className={sllFieldCls} placeholder="WhatsApp" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-4">
                    <input className={sllFieldCls} placeholder="CEP" value={senderAddr.zip || ''} onChange={(e) => setSenderAddr({ ...senderAddr, zip: e.target.value })} />
                    <input className={sllFieldCls + ' sm:col-span-2'} placeholder="Rua / Logradouro" value={senderAddr.street || ''} onChange={(e) => setSenderAddr({ ...senderAddr, street: e.target.value })} />
                    <input className={sllFieldCls} placeholder="Número" value={senderAddr.number || ''} onChange={(e) => setSenderAddr({ ...senderAddr, number: e.target.value })} />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input className={sllFieldCls} placeholder="Bairro" value={senderAddr.district || ''} onChange={(e) => setSenderAddr({ ...senderAddr, district: e.target.value })} />
                    <input className={sllFieldCls} placeholder="Cidade" value={senderAddr.city || ''} onChange={(e) => setSenderAddr({ ...senderAddr, city: e.target.value })} />
                    <input className={sllFieldCls} placeholder="UF" value={senderAddr.state || ''} onChange={(e) => setSenderAddr({ ...senderAddr, state: e.target.value.toUpperCase() })} />
                  </div>
                </div>
              </>
            )}

            {/* 2) COLETA NO ENDEREÇO: motoboy + endereço de coleta pré-preenchido do pedido mas editável para coleta em outro local */}
            {modality === 'coleta' && (
              <>
                <div className="space-y-3 rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)]/40 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[color:var(--sll-text)]">
                      <Bike className="h-4 w-4 text-[color:var(--sll-b-brand)]" />
                      Agendamento da Coleta (Motoboy / Retirada Própria)
                    </span>
                    <Link
                      to="/dashboard/modules/gestor/fornecedores"
                      target="_blank"
                      className="inline-flex items-center gap-1 font-semibold text-[color:var(--sll-b-brand)] hover:underline"
                    >
                      Cadastrar empresa de motoboy <ExternalLink className="h-3 w-3" />
                    </Link>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <SllField label="Data prevista da coleta">
                      <input
                        type="date"
                        className={sllFieldCls}
                        value={pickupDate}
                        onChange={(e) => setPickupDate(e.target.value)}
                      />
                    </SllField>

                    <SllField label="Turno / Janela da coleta">
                      <select className={sllFieldCls} value={pickupWindow} onChange={(e) => setPickupWindow(e.target.value)}>
                        <option value="Manhã (08:00 às 12:00)">Manhã (08:00 às 12:00)</option>
                        <option value="Tarde (13:00 às 18:00)">Tarde (13:00 às 18:00)</option>
                        <option value="Noite (18:00 às 00:00)">Noite (18:00 às 00:00)</option>
                        <option value="Comercial (08:00 às 18:00)">Comercial (08:00 às 18:00)</option>
                      </select>
                    </SllField>
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setCourierMode('supplier')}
                        className={cn(
                          'cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition',
                          courierMode === 'supplier'
                            ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                            : 'border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] text-[color:var(--sll-text)]'
                        )}
                      >
                        Empresa cadastrada (Fornecedores)
                      </button>
                      <button
                        type="button"
                        onClick={() => setCourierMode('custom')}
                        className={cn(
                          'cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition',
                          courierMode === 'custom'
                            ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                            : 'border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] text-[color:var(--sll-text)]'
                        )}
                      >
                        Informar entregador avulso
                      </button>
                    </div>

                    {courierMode === 'supplier' ? (
                      <SllField label="Empresa de motoboy / transportadora cadastrada">
                        <select
                          className={sllFieldCls}
                          value={courierSupplierId}
                          onChange={(e) => setCourierSupplierId(e.target.value)}
                        >
                          <option value="">
                            {courierSuppliers.length === 0
                              ? 'Nenhuma empresa cadastrada ainda (use "Informar entregador avulso" ou cadastre em Fornecedores)'
                              : 'Selecione a empresa de motoboy...'}
                          </option>
                          {courierSuppliers.map((sup) => (
                            <option key={sup.id} value={sup.id}>
                              {sup.name} {sup.phone ? `— WhatsApp: ${sup.phone}` : ''}
                            </option>
                          ))}
                        </select>
                      </SllField>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <SllField label="Nome do motoboy / entregador">
                          <input
                            className={sllFieldCls}
                            placeholder="Ex.: Carlos Motoboy"
                            value={customCourierName}
                            onChange={(e) => setCustomCourierName(e.target.value)}
                          />
                        </SllField>
                        <SllField label="WhatsApp do motoboy (para enviar a coleta)">
                          <input
                            className={sllFieldCls}
                            placeholder="Ex.: 45999999999"
                            value={customCourierPhone}
                            onChange={(e) => setCustomCourierPhone(e.target.value)}
                          />
                        </SllField>
                      </div>
                    )}
                  </div>
                </div>

                {/* Endereço de coleta (puxado do pedido, editável caso o cliente peça outro local) */}
                <div className="space-y-2 rounded-xl border border-[color:var(--sll-border)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[color:var(--sll-muted)]">
                      <MapPin className="h-3.5 w-3.5 text-[color:var(--sll-b-brand)]" />
                      Endereço onde o motoboy vai coletar
                    </p>
                    <span className="text-[11px] text-[color:var(--sll-muted)]">
                      Puxado do pedido #{selectedOrder?.number} · Edite se o cliente pedir coleta em outro endereço
                    </span>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      className={sllFieldCls}
                      placeholder="Nome de quem vai entregar ao motoboy *"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                    />
                    <input
                      className={sllFieldCls}
                      placeholder="WhatsApp de contato no local"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-4">
                    <input
                      className={sllFieldCls}
                      placeholder="CEP"
                      value={senderAddr.zip || ''}
                      onChange={(e) => setSenderAddr({ ...senderAddr, zip: e.target.value })}
                    />
                    <input
                      className={sllFieldCls + ' sm:col-span-2'}
                      placeholder="Rua / Logradouro"
                      value={senderAddr.street || ''}
                      onChange={(e) => setSenderAddr({ ...senderAddr, street: e.target.value })}
                    />
                    <input
                      className={sllFieldCls}
                      placeholder="Número"
                      value={senderAddr.number || ''}
                      onChange={(e) => setSenderAddr({ ...senderAddr, number: e.target.value })}
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-4">
                    <input
                      className={sllFieldCls}
                      placeholder="Complemento"
                      value={senderAddr.complement || ''}
                      onChange={(e) => setSenderAddr({ ...senderAddr, complement: e.target.value })}
                    />
                    <input
                      className={sllFieldCls}
                      placeholder="Bairro"
                      value={senderAddr.district || ''}
                      onChange={(e) => setSenderAddr({ ...senderAddr, district: e.target.value })}
                    />
                    <input
                      className={sllFieldCls}
                      placeholder="Cidade"
                      value={senderAddr.city || ''}
                      onChange={(e) => setSenderAddr({ ...senderAddr, city: e.target.value })}
                    />
                    <input
                      className={sllFieldCls}
                      placeholder="UF"
                      value={senderAddr.state || ''}
                      onChange={(e) => setSenderAddr({ ...senderAddr, state: e.target.value.toUpperCase() })}
                    />
                  </div>
                </div>
              </>
            )}

            {/* 3) TROCA PRESENCIAL NO BALCÃO (PDV): sem endereço de remetente ou destino */}
            {modality === 'balcao_pdv' && (
              <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900 dark:text-emerald-300">
                  <Store className="h-4 w-4 shrink-0" />
                  <span>Troca / Devolução Presencial no Balcão (PDV)</span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <SllField label="Quem trouxe / devolveu no balcão *">
                    <input
                      className={sllFieldCls}
                      placeholder="Nome de quem entregou na loja"
                      value={returnedByName}
                      onChange={(e) => setReturnedByName(e.target.value)}
                    />
                  </SllField>

                  <SllField label="Vendedor / Atendente que recebeu *">
                    <select
                      className={sllFieldCls}
                      value={receivedByUserId}
                      onChange={(e) => setReceivedByUserId(e.target.value)}
                    >
                      {storeReceivers.map((m) => (
                        <option key={m.user_id} value={m.user_id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </SllField>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                  <label className="flex cursor-pointer items-center gap-2 font-semibold text-[color:var(--sll-text)]">
                    <input
                      type="checkbox"
                      checked={balcaoInspectionOk}
                      onChange={(e) => setBalcaoInspectionOk(e.target.checked)}
                      className="h-4 w-4 accent-[color:var(--sll-b-brand)]"
                    />
                    <span>Mercadoria conferida e OK (sem avarias/defeitos)</span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-2 font-semibold text-[color:var(--sll-text)]">
                    <input
                      type="checkbox"
                      checked={balcaoRestockNow}
                      onChange={(e) => setBalcaoRestockNow(e.target.checked)}
                      className="h-4 w-4 accent-[color:var(--sll-b-brand)]"
                    />
                    <span>Concluir agora e voltar itens OK ao estoque</span>
                  </label>
                </div>
              </div>
            )}
          </div>
        )}
      </SllModal>

      {/* ==================== MODAL DE CONFIRMAÇÃO IMEDIATA ==================== */}
      {createdBanner && (
        <SllModal
          open
          onOpenChange={(o) => { if (!o) setCreatedBanner(null); }}
          title="Troca / Devolução registrada"
          size="md"
          footer={
            <button type="button" onClick={() => setCreatedBanner(null)} className={sllBtnPrimary}>
              Fechar
            </button>
          }
        >
          <div className="space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <div>
              <p className="text-base font-bold text-[color:var(--sll-text)]">
                Protocolo {createdBanner.rma_code} gerado com sucesso!
              </p>
              {createdBanner.tracking_code ? (
                <div className="mt-3 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-3">
                  <p className="text-xs text-[color:var(--sll-muted)]">Código de autorização / postagem reversa:</p>
                  <p className="mt-1 font-mono text-lg font-extrabold text-[color:var(--sll-b-brand)]">
                    {createdBanner.tracking_code}
                  </p>
                </div>
              ) : createdBanner.warning ? (
                <p className="mt-2 rounded-lg bg-amber-500/15 p-2.5 text-xs text-amber-800 dark:text-amber-300">
                  {createdBanner.warning}
                </p>
              ) : null}
            </div>

            {createdBanner.record && (
              <div className="space-y-2">
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => openWhatsAppWith(createdBanner.record!.customer_phone, buildClientMessage(createdBanner.record!))}
                    className={sllBtnPrimary}
                  >
                    <MessageCircle className="mr-1.5 h-4 w-4" /> WhatsApp do Cliente
                  </button>

                  {createdBanner.record.modality === 'coleta' && (
                    <button
                      type="button"
                      onClick={() => openWhatsAppWith(createdBanner.record!.courier_phone, buildCourierMessage(createdBanner.record!))}
                      className={sllBtnPrimary}
                    >
                      <Bike className="mr-1.5 h-4 w-4" /> WhatsApp do Motoboy
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void copyText(buildClientMessage(createdBanner.record!), 'Mensagem para o cliente copiada!')}
                    className={sllBtnGhost + ' !py-1.5 !text-xs'}
                  >
                    <ClipboardCopy className="mr-1 h-3.5 w-3.5" /> Copiar texto cliente
                  </button>
                  {createdBanner.record.modality === 'coleta' && (
                    <button
                      type="button"
                      onClick={() => void copyText(buildCourierMessage(createdBanner.record!), 'Dados da coleta para o motoboy copiados!')}
                      className={sllBtnGhost + ' !py-1.5 !text-xs'}
                    >
                      <ClipboardCopy className="mr-1 h-3.5 w-3.5" /> Copiar texto motoboy
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </SllModal>
      )}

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
                {detail.modality === 'coleta' && formatAddrLine(detail.sender_address) && (
                  <p className="mt-1 text-xs text-[color:var(--sll-muted)]">
                    Local da coleta: <strong>{formatAddrLine(detail.sender_address)}</strong>
                  </p>
                )}
                {detail.modality === 'balcao_pdv' && (
                  <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-[color:var(--sll-text)]">
                    <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                    Trouxe: <strong>{detail.returned_by_name || detail.customer_name}</strong> · Recebeu:{' '}
                    <strong>{detail.received_by_name || 'Loja'}</strong>
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <div className="flex flex-wrap justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => openWhatsAppWith(detail.customer_phone, buildClientMessage(detail))}
                    className={sllBtnGhost + ' !py-1.5 !text-xs'}
                    title="Enviar código de postagem e instruções"
                  >
                    <MessageCircle className="mr-1 h-3.5 w-3.5 text-emerald-600" /> Código / Instruções
                  </button>
                  {detail.modality === 'correios_reverso' &&
                    detail.expires_at &&
                    (detail.status === 'aguardando_postagem' || detail.status === 'solicitada') && (
                      <button
                        type="button"
                        onClick={() =>
                          openWhatsAppWith(
                            detail.customer_phone,
                            buildExpiryReminderMessage(detail, daysUntilExpiry(detail.expires_at)),
                          )
                        }
                        className={sllBtnGhost + ' !py-1.5 !text-xs'}
                        title="Lembrar cliente que o código vai vencer"
                      >
                        <Clock className="mr-1 h-3.5 w-3.5 text-amber-600" /> Lembrar vencimento
                      </button>
                    )}
                  {(detail.status === 'em_transito' || !!detail.tracking_code) &&
                    detail.status !== 'concluida' &&
                    detail.status !== 'cancelada' && (
                      <button
                        type="button"
                        onClick={() => openWhatsAppWith(detail.customer_phone, buildInTransitMessage(detail))}
                        className={sllBtnGhost + ' !py-1.5 !text-xs'}
                        title="Avisar que recebemos o rastreio e vamos analisar ao chegar"
                      >
                        <Truck className="mr-1 h-3.5 w-3.5 text-[color:var(--sll-b-brand)]" /> Rastreio recebido
                      </button>
                    )}
                  {(!!detail.restocked_at || detail.status === 'recebida' || detail.status === 'concluida') && (
                    <button
                      type="button"
                      onClick={() => openWhatsAppWith(detail.customer_phone, buildInspectionMessage(detail, conferItems))}
                      className={sllBtnPrimary + ' !py-1.5 !text-xs'}
                      title="Enviar resultado da conferência com ✅ e ❌"
                    >
                      <MessageCircle className="mr-1 h-3.5 w-3.5" /> Resultado conferência
                    </button>
                  )}
                </div>
                {detail.modality === 'coleta' && (
                  <button
                    type="button"
                    onClick={() => openWhatsAppWith(detail.courier_phone, buildCourierMessage(detail))}
                    className={sllBtnPrimary + ' !py-1.5 !text-xs'}
                  >
                    <Bike className="mr-1 h-3.5 w-3.5" /> WhatsApp Motoboy
                  </button>
                )}
              </div>
            </div>

            {canEdit && detail.status !== 'concluida' && detail.status !== 'cancelada' && (
              <div className="space-y-3 rounded-xl border border-[color:var(--sll-border)] p-3.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[color:var(--sll-muted)]">
                  Atualizar andamento
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {detail.modality === 'correios_reverso' && (
                    <input
                      className={sllFieldCls + ' font-mono'}
                      placeholder="Código de postagem / rastreio"
                      value={newTrackingInput}
                      onChange={(e) => setNewTrackingInput(e.target.value.toUpperCase())}
                    />
                  )}
                  <input
                    className={cn(sllFieldCls, detail.modality !== 'correios_reverso' && 'sm:col-span-2')}
                    placeholder="Observação do andamento (opcional)"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {detail.modality === 'correios_reverso' && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleUpdateStage('aguardando_postagem')}
                      className={sllBtnGhost + ' !py-1.5 !text-xs'}
                    >
                      Salvar código / Aguardando postagem
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleUpdateStage('em_transito')}
                    className={sllBtnGhost + ' !py-1.5 !text-xs'}
                  >
                    {detail.modality === 'coleta' ? 'Motoboy saiu para coleta' : 'Marcar Em trânsito'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleUpdateStage('recebida')}
                    className={sllBtnGhost + ' !py-1.5 !text-xs'}
                  >
                    {detail.modality === 'coleta' ? 'Coleta chegou na loja (Conferir)' : 'Marcar Recebida na loja'}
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

            <div className="space-y-2 rounded-xl border border-[color:var(--sll-border)] p-3.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-[color:var(--sll-muted)]">
                  Conferência dos Itens (Tudo OK?) & Retorno ao Estoque
                </p>
                {detail.restocked_at && (
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                    Conferido em {fmtDt(detail.restocked_at)}
                  </span>
                )}
              </div>

              <div className="divide-y divide-[color:var(--sll-border)]">
                {conferItems.map((it, idx) => (
                  <div key={it.id} className="space-y-2 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[color:var(--sll-text)]">{it.qty}x {it.name}</p>
                        {it.sku && <p className="font-mono text-[10px] text-[color:var(--sll-muted)]">{it.sku}</p>}
                      </div>

                      {!detail.restocked_at && canEdit ? (
                        <div className="flex items-center gap-2">
                          <select
                            className={sllFieldCls + ' !h-8 !py-0 !text-xs'}
                            value={it.condition === 'defeito' ? 'avariado' : it.condition}
                            onChange={(e) => {
                              const cond = e.target.value as 'bom_estado' | 'avariado';
                              setConferItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? {
                                        ...row,
                                        condition: cond,
                                        restock: cond === 'bom_estado',
                                        obs: cond === 'avariado' ? row.obs || '' : '',
                                      }
                                    : row
                                )
                              );
                            }}
                          >
                            <option value="bom_estado">Entrega OK (Volta ao estoque)</option>
                            <option value="avariado">Avariado (Não volta)</option>
                          </select>
                        </div>
                      ) : (
                        <div className="text-right">
                          <span className="text-xs text-[color:var(--sll-muted)]">
                            {it.condition === 'bom_estado' ? 'Entrega OK (Volta ao estoque)' : 'Avariado (Não volta)'}
                          </span>
                          {it.condition !== 'bom_estado' && it.obs && (
                            <p className="mt-0.5 text-[11px] text-[color:var(--sll-muted)]">Obs.: {it.obs}</p>
                          )}
                        </div>
                      )}
                    </div>

                    {!detail.restocked_at && canEdit && it.condition !== 'bom_estado' && (
                      <input
                        className={sllFieldCls + ' !h-8 text-xs'}
                        placeholder="Observação da avaria (ex.: peça manchada, suja, rasgada, sem etiqueta...)"
                        value={it.obs || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setConferItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, obs: val } : row))
                          );
                        }}
                      />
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
                    Confirmar Recebimento & Retornar Itens OK ao Estoque
                  </button>
                </div>
              )}
            </div>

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









