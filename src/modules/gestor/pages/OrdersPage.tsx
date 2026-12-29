import { getShippingCatalog, type ShippingMethod } from '../services/fretesCatalogo';
import { loadIntegratorTrackingLinks } from '../components/RastreamentoLinksCard';
import { supabase } from '@/lib/supabase';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText, Loader2, Plus, Printer, RefreshCw, ShoppingCart, Tag,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllField, SllFilterBar, SllSearch, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllPeriodFilter, periodRange } from '@/components/sll/SllPeriodFilter';
import type { PeriodValue } from '@/components/sll/SllPeriodFilter';
import { SllPager } from '@/components/sll/SllTable';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import OrderDetailDialog from '../components/OrderDetailDialog';
import OrderStatusDialog from '../components/OrderStatusDialog';
import { NotaDetailModal, NotaRegisterModal } from '../components/NotasModals';
import type { NfOrderPrefill } from '../components/NotasModals';
import { activeNotasByOrder } from '../services/notas';
import type { NfNota } from '../services/notas';
import { listOrderStatuses } from '../services/orderStatuses';
import type { OrderStatus } from '../services/orderStatuses';
import { useGestorAccess } from '../hooks/useGestorAccess';
import {
  PAGE_SIZE, customerName, fulfillmentOf, listOrders, orderFacets, paidTotal, pick, softDeleteOrder, restoreOrder, clearTestOrders,
} from '../services/pedidos';
import type { Row } from '../services/pedidos';
import { buildOrdersHtml, fetchDetails } from '../services/pedidosBulk';
import { loadReverseTemplates, openWhatsAppMessage, renderReverseTemplate } from '../utils/reverseMessageTemplates';
import { whatsappLink } from '../services/contato';
import OrderCardItem from '../components/OrderCardItem';
import { TestModeBanner, TestModeToggleButton } from '../components/TestModeBar';
import { getTestMode } from '../services/testMode';
import OrdersSelectionBar from '../components/OrdersSelectionBar';
import { MeCartModal } from '../components/MeCartModal';
import BatchDispatchModal from '../components/BatchDispatchModal';

const DEFAULT_PERIOD: PeriodValue = { preset: '30', from: '', to: '' };

const normalizeTagText = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

const levenshtein = (a: string, b: string): number => {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
};

const extractOrderTags = (order: any): string[] => {
  const out: string[] = [];
  const sm = String(order?.source_module ?? '').trim().toLowerCase();
  if (sm === 'pdv') out.push('balcao');
  else if (sm === 'pdv_whatsapp') out.push('whatsapp');
  else if (sm === 'pdv_live') out.push('live');
  else if (sm === 'pdv_evento') out.push('evento');
  const origin = String(order?.origin ?? order?.sale_origin ?? '').trim();
  if (origin) out.push(origin);
  if (Array.isArray(order?.tags)) {
    for (const t of order.tags) if (t) out.push(String(t));
  }
  return Array.from(new Set(out));
};

export default function OrdersPage() {
  const navigate = useNavigate();
  const { can: allow } = useGestorAccess();
  const { storeId, loading: lojaLoading } = useLoja();
  const canEdit = allow('pedidos', 'editar');

  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadedStoreId, setLoadedStoreId] = useState<string | null>(null); // isOrdersLoading
  const loadReqRef = useRef(0);
  const prevStoreIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (prevStoreIdRef.current !== storeId) {
      prevStoreIdRef.current = storeId ?? null;
      loadReqRef.current += 1;
      setRows([]);
      setTotal(0);
      setNotasMap({});
      setLoadedStoreId(null);
      setLoading(true);
    }
  }, [storeId]);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZE);
  const [sortOption, setSortOption] = useState<string>('data:desc');
  const [trackingOrder, setTrackingOrder] = useState<Row | null>(null);
  const [manualTrackCode, setManualTrackCode] = useState('');
  const [manualTrackUrl, setManualTrackUrl] = useState('');
  const [manualTrackMethodId, setManualTrackMethodId] = useState('');
  const [savingTrack, setSavingTrack] = useState(false);
  const [shippingMethods, setShippingMethods] = useState<ShippingMethod[]>([]);
  const lastClickedIdRef = useRef<string | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => { const t = setTimeout(() => setDebouncedSearch(search), 250); return () => clearTimeout(t); }, [search]);
  const [period, setPeriod] = useState<PeriodValue>(DEFAULT_PERIOD);
  const [statusFilter, setStatusFilter] = useState(() => (getTestMode() ? '__test__' : ''));
  const [channelFilter, setChannelFilter] = useState('');
  const [channels, setChannels] = useState<string[]>([]);
  const [channelOptions, setChannelOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [freightFilter, setFreightFilter] = useState('');
  const [statuses, setStatuses] = useState<OrderStatus[]>([]);
  const [notasMap, setNotasMap] = useState<Record<string, NfNota>>({});

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detailId, setDetailId] = useState<string | null>(null);
  const [statusIds, setStatusIds] = useState<string[] | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);
  const [deleteReason, setDeleteReason] = useState<'teste' | 'duplicado' | 'erro' | 'outro'>('teste');
  const [deleteNote, setDeleteNote] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [notaPrefill, setNotaPrefill] = useState<NfOrderPrefill | null>(null);
  const [notaViewId, setNotaViewId] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);

  const load = useCallback(async () => {
    if (lojaLoading) return;
    if (!storeId) {
      setRows([]);
      setTotal(0);
      setLoadedStoreId('');
      setLoading(false);
      return;
    }
    const reqId = ++loadReqRef.current;
    setLoading(true);
    try {
      const range = periodRange(period);
      const res = await listOrders(storeId, {
        search: debouncedSearch,
        payment: '',
                statusId: statusFilter && statusFilter !== '__deleted__' && statusFilter !== '__test__' ? statusFilter : undefined,
        fulfillment: statusFilter === '__deleted__' ? 'deleted' : statusFilter === '__test__' ? 'test' : undefined,
        sort: (sortOption.split(':')[0] as 'data' | 'total' | 'cli') || 'data',
        dir: (sortOption.split(':')[1] as 'asc' | 'desc') || 'desc',
        channel: channelFilter,
        from: range.from || null,
        to: range.to || null,
        page,
        pageSize,
      });
      if (reqId !== loadReqRef.current) return;
      setRows(res.rows || []);
      setTotal(Number(res.total || 0));
      setLoadedStoreId(storeId);

      const ids = (res.rows || []).map((r) => String(r.id));
      if (ids.length > 0) {
        try {
          const map = await activeNotasByOrder(storeId, ids);
          if (reqId === loadReqRef.current) setNotasMap(map || {});
        } catch {
          if (reqId === loadReqRef.current) setNotasMap({});
        }
      } else {
        setNotasMap({});
      }
    } catch (e) {
      if (reqId === loadReqRef.current) showError(e instanceof Error ? e.message : 'Erro ao carregar vendas.');
    } finally {
      if (reqId === loadReqRef.current) setLoading(false);
    }
  }, [storeId, lojaLoading, debouncedSearch, period, statusFilter, channelFilter, page, pageSize, sortOption]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!storeId) return;
    listOrderStatuses(storeId, false, 'sale').then(setStatuses).catch(() => {});
    orderFacets(storeId).then((f) => { setChannels(f.channel || []); setChannelOptions(Array.isArray((f as any).channel_options) ? (f as any).channel_options : []); }).catch(() => {});
  }, [storeId]);

  const toggleSelect = (id: string, shiftKey = false) => {
    const visibleIds = rows.map((r) => String(r.id));
    setSelected((prev) => {
      const next = new Set(prev);
      const lastId = lastClickedIdRef.current;

      if (shiftKey && lastId && visibleIds.includes(lastId) && visibleIds.includes(id)) {
        const start = visibleIds.indexOf(lastId);
        const end = visibleIds.indexOf(id);
        const [from, to] = start < end ? [start, end] : [end, start];
        const shouldSelect = !prev.has(id);
        for (let i = from; i <= to; i++) {
          if (shouldSelect) next.add(visibleIds[i]);
          else next.delete(visibleIds[i]);
        }
      } else {
        if (next.has(id)) next.delete(id);
        else next.add(id);
      }

      lastClickedIdRef.current = id;
      return next;
    });
  };

    const filteredRows = useMemo(() => {
    if (!freightFilter) return rows;
    return rows.filter((order) => {
      const rawProvider = String(pick(order, 'shipping_provider', 'label_provider') ?? '').trim();
      const rawCarrier = String(pick(order, 'carrier', 'shipping_service', 'shipping_provider') ?? '').trim();
      const rawService = String(pick(order, 'shipping_service', 'carrier') ?? '').trim();
      const hay = `${rawProvider} ${rawCarrier} ${rawService}`.toLowerCase();

      if (freightFilter === 'none') return !hay.trim();
      if (freightFilter === 'melhorenvio') return /^me_/i.test(rawProvider) || /^me_/i.test(rawCarrier) || hay.includes('melhor envio') || hay.includes('melhorenvio');
      if (freightFilter === 'superfrete') return hay.includes('superfrete') || hay.includes('super frete');
      if (freightFilter === 'conectenvios') return hay.includes('conectenvios') || hay.includes('connect envios') || hay.includes('conect envios');
      if (freightFilter === 'frenet') return hay.includes('frenet');
      if (freightFilter === 'freterapido') return hay.includes('freterapido') || hay.includes('frete rapido') || hay.includes('frete rápido');
      if (freightFilter === 'intelipost') return hay.includes('intelipost');
      if (freightFilter === 'mandae') return hay.includes('mandae') || hay.includes('mandaê');
      if (freightFilter === 'smartenvios') return hay.includes('smartenvios') || hay.includes('smart envios');
      return true;
    });
  }, [rows, freightFilter]);

  const tagSuggestion = useMemo(() => {
    const q = normalizeTagText(search);
    if (q.length < 3) return null;
    const allTags = new Set<string>(['balcao', 'whatsapp', 'live', 'evento']);
    for (const r of rows) {
      for (const t of extractOrderTags(r)) allTags.add(t);
    }
    let best: { tag: string; dist: number } | null = null;
    for (const t of allTags) {
      const nt = normalizeTagText(t);
      if (nt === q || nt.includes(q)) return null;
      const dist = levenshtein(q, nt);
      const maxDist = nt.length <= 5 ? 2 : 3;
      if (dist <= maxDist && (!best || dist < best.dist)) {
        best = { tag: t, dist };
      }
    }
    return best?.tag ?? null;
  }, [rows, search]);

  const visibleIds = useMemo(() => filteredRows.map((r) => String(r.id)), [filteredRows]);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));

  const toggleSelectAllVisible = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const selectedRows = useMemo(
    () => rows.filter((r) => selected.has(String(r.id))),
    [rows, selected]
  );

  const selectionSummary = useMemo(() => {
    let sold = 0;
    let pending = 0;
    let canceled = 0;
    const statusById = new Map(statuses.map((s) => [s.id, s]));

    for (const r of selectedRows) {
      const val = paidTotal(r);
      const stage = fulfillmentOf(r);
      const pay = String(r.payment_status ?? '').toLowerCase();
      const rawStatus = String(r.status ?? '').toLowerCase();
      const cfg = r.order_status_id ? statusById.get(String(r.order_status_id)) : undefined;
      const cfgName = String(cfg?.name ?? '').toLowerCase();

      const isCanceled =
        Boolean(r.canceled_at) ||
        stage === 'canceled' ||
        Boolean(cfg?.is_cancel) ||
        ['canceled', 'cancelled', 'refunded'].includes(pay) ||
        ['canceled', 'cancelled', 'refunded'].includes(rawStatus);

      const isSoldByStage = [
        'production',
        'separating',
        'ready',
        'shipped',
        'out_for_delivery',
        'delivered',
        'completed',
      ].includes(stage);

      const isPending =
        !isCanceled &&
        !isSoldByStage &&
        (
          stage === 'pending' ||
          ['pending', 'waiting_payment'].includes(pay) ||
          /pendente|aguardando/i.test(cfgName)
        ) &&
        !['paid', 'approved'].includes(pay) &&
        !/aprovad|pago|produc|separa|pronto|enviad|entreg|retir|conclu|finaliz/i.test(cfgName);

      if (isCanceled) {
        canceled += val;
      } else if (isPending) {
        pending += val;
      } else {
        sold += val;
      }
    }
    return { sold, pending, canceled };
  }, [selectedRows, statuses]);

  const handleOpenWhatsApp = (order: Row) => {
    const phone = String(pick(order.customer, 'whatsapp', 'phone', 'mobile') ?? pick(order, 'customer_phone', 'whatsapp', 'phone') ?? '');
    const link = whatsappLink(phone);
    if (!link) {
      showError('Este cliente ainda não possui WhatsApp válido cadastrado.');
      return;
    }
    window.open(link, '_blank', 'noopener,noreferrer');
  };

  const handleSendTracking = (order: Row) => {
    const tracking = String(order.tracking_code ?? '').trim();
    if (!tracking) {
      setTrackingOrder(order);
      setManualTrackCode('');
      setManualTrackUrl(String(order.tracking_url ?? ''));
      setManualTrackMethodId('');
      if (storeId && shippingMethods.length === 0) {
        void getShippingCatalog(storeId)
          .then((cat) => {
            const list = (cat?.methods ?? []).filter((m) => Boolean(m.tracking_url && m.tracking_url.trim()));
            setShippingMethods(list);
          })
          .catch(() => {});
      }
      return;
    }
    const phone = String(pick(order.customer, 'whatsapp', 'phone', 'mobile') ?? pick(order, 'customer_phone', 'whatsapp', 'phone') ?? '');
    if (!phone) {
      showError('Este cliente ainda não possui WhatsApp cadastrado para enviar o rastreio.');
      return;
    }
    const tpls = loadReverseTemplates(storeId);
    const num = String(pick(order, 'number', 'external_id') ?? '');
    const name = customerName(order, order.customer ?? null);
    const msg = renderReverseTemplate(tpls.rastreio_recebido, {
      nome: name,
      pedido: num,
      protocolo: num,
      tipo: 'entrega',
      rastreio: tracking,
      servico: String(order.shipping_service ?? order.shipping_provider ?? 'Transportadora'),
      validade: '',
      prazo_texto: '',
      produtos: '',
      resultado_conferencia: '',
      resumo_conferencia: '',
    });
    openWhatsAppMessage(phone, msg);
  };

    const handleSaveManualTracking = async () => {
    if (!trackingOrder) return;
    const code = manualTrackCode.trim();
    if (!code) {
      showError('Informe o código de rastreio.');
      return;
    }
    setSavingTrack(true);
    try {
      const { error } = await supabase
        .from('orders')
        .update({
          tracking_code: code,
          tracking_url: manualTrackUrl.trim() ? manualTrackUrl.trim().replace(/\{codigo\}/gi, encodeURIComponent(code)) : null,
        })
        .eq('id', String(trackingOrder.id));
      if (error) throw error;
      setTrackingOrder(null);
      await reload();
    } catch (e: any) {
      showError(e?.message || 'Não foi possível salvar o rastreio.');
    } finally {
      setSavingTrack(false);
    }
  };

  const handleOpenNf = (order: Row) => {
    const existing = notasMap[String(order.id)];
    if (existing) {
      setNotaViewId(existing.id);
      return;
    }
    setNotaPrefill({
      order_id: String(order.id),
      number: pick(order, 'number', 'external_id'),
      customer_id: order.customer_id ?? null,
      recipient_name: customerName(order, order.customer ?? null),
      total: paidTotal(order),
    });
  };

  const handlePrintSelected = async () => {
    const ids = Array.from(selected);
    if (ids.length === 0) {
      showError('Selecione pelo menos uma venda para imprimir.');
      return;
    }
    try {
      const details = await fetchDetails(ids);
      const html = buildOrdersHtml(details, 'page');
      const win = window.open('', '_blank', 'width=900,height=700');
      if (!win) {
        showError('Permita pop-ups para imprimir.');
        return;
      }
      win.document.write(html);
      win.document.close();
      win.focus();
      win.print();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao preparar impressão.');
    }
  };

  const clearFilters = () => {
    setSearch('');
    setPeriod(DEFAULT_PERIOD);
    setStatusFilter('');
    setChannelFilter('');
    setFreightFilter('');
    setPage(0);
  };

  const hasFilters = Boolean(search || statusFilter || channelFilter || freightFilter || period.preset !== '30');

  if (lojaLoading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-28">
      {/* Topo da página */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <TestModeBanner
        storeId={storeId}
        onCleared={() => {
          setStatusFilter('__test__');
          setPage(1);
          void load();
        }}
      />

      <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--sll-text)]">Pedidos de venda</h1>
          <p className="text-sm text-[color:var(--sll-text-muted)]"></p>
        </div>

        

      <div className="flex flex-wrap items-center gap-2">
          <TestModeToggleButton
            storeId={storeId}
            onChanged={(active) => {
              setStatusFilter(active ? '__test__' : '');
              setPage(1);
            }}
          />
          <button
            type="button"
            onClick={() => navigate('/dashboard/modules/gestor/pdv')}
            className={sllBtnPrimary}
          >
            <Plus size={16} /> Nova venda
          </button>
          <button
            type="button"
            onClick={() => {
              if (selectedRows.length === 1) handleOpenNf(selectedRows[0]);
              else navigate('/dashboard/modules/gestor/notas-fiscais');
            }}
            className={sllBtnGhost}
          >
            <FileText size={16} /> Gerar NF
          </button>
          <button type="button" onClick={() => void handlePrintSelected()} className={sllBtnGhost}>
            <Printer size={16} /> Imprimir
          </button>
          <button
            type="button"
            onClick={() => {
              if (selected.size === 0) {
                showError('Selecione pelo menos uma venda para cotar etiquetas.');
                return;
              }
              setBatchOpen(true);
            }}
            className={sllBtnGhost}
          >
            <Tag size={16} /> Cotar etiquetas
          </button>
          <button type="button" onClick={() => setCartOpen(true)} className={sllBtnGhost}>
            <ShoppingCart size={16} /> Carrinho
          </button>
          <button
            type="button"
            onClick={() => {
              if (selected.size === 0) {
                showError('Selecione pelo menos uma venda para alterar o status.');
                return;
              }
              setStatusIds(Array.from(selected));
            }}
            className={sllBtnGhost}
          >
            <RefreshCw size={16} /> Status
          </button>
        </div>
      </div>

      {/* Barra de filtros */}
      <SllFilterBar>
        <div className="min-w-[240px] flex-1">
          <SllSearch
            value={search}
            onChange={(v) => { setSearch(v); setPage(0); }}
            placeholder="Número, cliente, e-mail, SKU ou tag" /></div>

        <SllPeriodFilter
            value={period}
            onChange={(v) => { setPeriod(v); setPage(0); }} />

        <SllField label="Status">
          <select
            className={sllFieldCls}
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(0); }}
          >
            <option value="">Todos os status</option>
            <option value="__deleted__">Excluídos</option>
            <option value="__test__">Vendas de teste</option>
            {statuses.filter((s) => s.active).map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </SllField>

        <SllField label="Canal">
          <select
            className={sllFieldCls}
            value={channelFilter}
            onChange={(e) => { setChannelFilter(e.target.value); setPage(0); }}
          >
            <option value="">Todos os canais</option>
            {(channelOptions.length > 0
              ? channelOptions
              : channels.map((ch) => ({ value: ch, label: ch }))
            ).map((ch) => (
              <option key={ch.value} value={ch.value}>{ch.label}</option>
            ))}
          </select>
        </SllField>
          <SllField label="Frete">
            <select
              className={sllFieldCls}
              value={freightFilter}
              onChange={(e) => { setFreightFilter(e.target.value); setPage(0); }}
            >
              <option value="">Todos os fretes</option>
              <option value="melhorenvio">Melhor Envio</option>
              <option value="superfrete">SuperFrete</option>
              <option value="conectenvios">ConectEnvios</option>
              <option value="frenet">Frenet</option>
              <option value="freterapido">Frete Rápido</option>
              <option value="intelipost">Intelipost</option>
              <option value="mandae">Mandaê</option>
              <option value="smartenvios">SmartEnvios</option>
              <option value="none">Sem frete</option>
            </select>
          </SllField>


      </SllFilterBar>

      {tagSuggestion && (
        <div className="-mt-1 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <span>Você quis dizer:</span>
          <button
            type="button"
            onClick={() => { setSearch(tagSuggestion); setPage(0); }}
            className="cursor-pointer font-bold underline hover:opacity-80"
          >
            {tagSuggestion}
          </button>
          <span>?</span>
        </div>
      )}

      <div className="-mt-3 flex h-5 items-center justify-end px-1">
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="cursor-pointer text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline"
          >
            Limpar filtros
          </button>
        )}
      </div>

      {/* Barra de seleção em lote + exibição por página */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <label className="inline-flex cursor-pointer select-none items-center gap-2.5 text-sm font-semibold text-[color:var(--sll-p-text)]">
          <input
            type="checkbox"
            checked={allVisibleSelected}
            onChange={toggleSelectAllVisible}
            disabled={visibleIds.length === 0}
            className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
          />
          <span>
            Selecionar todos
            {selected.size > 0 && (
              <span className="ml-1.5 text-xs font-bold text-[color:var(--sll-b-brand)]">
                ({selected.size} selecionado{selected.size === 1 ? '' : 's'})
              </span>
            )}
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-[color:var(--sll-text-muted)]">
          <div className="flex items-center gap-2">
            <span>Ordenar:</span>
            <select
              aria-label="Ordenar vendas"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              value={sortOption}
              onChange={(e) => {
                setSortOption(e.target.value);
                setPage(0);
              }}
            >
              <option value="data:desc">Data (mais recentes)</option>
              <option value="data:asc">Data (mais antigos)</option>
              <option value="total:desc">Valor total (maior → menor)</option>
              <option value="total:asc">Valor total (menor → maior)</option>
              <option value="cli:asc">Nome do cliente (A → Z)</option>
              <option value="cli:desc">Nome do cliente (Z → A)</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span>Exibir:</span>
          <select
            aria-label="Vendas por página"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(0);
            }}
          >
            {[10, 20, 50, 100].map((n) => (
              <option key={n} value={n}>{n} por página</option>
            ))}
          </select>
          </div>
        </div>
      </div>

      {/* Lista de cartões de pedido */}
      {loading || lojaLoading || (Boolean(storeId) && loadedStoreId !== storeId) ? (
        <div className="flex min-h-[200px] items-center justify-center gap-2 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] text-sm text-[color:var(--sll-text-muted)]">
          <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
          <span>Carregando...</span>
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] p-10 text-center text-sm text-[color:var(--sll-text-muted)]">
          Nenhuma venda encontrada para os filtros selecionados.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRows.map((order) => (
            <div key={String(order.id)}>
              {statusFilter === '__deleted__' && (
                <div className="mb-1 flex items-center justify-between rounded-t-xl border border-b-0 border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                  <span>
                    <strong>Excluído</strong>
                    {order.deleted_reason ? ` • Motivo: ${order.deleted_reason}` : ''}
                    {order.deleted_note ? ` — "${order.deleted_note}"` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await restoreOrder(String(order.id));
                        showSuccess('Venda restaurada com sucesso!');
                        void load();
                      } catch (err: any) {
                        showError(err?.message || 'Não foi possível restaurar a venda.');
                      }
                    }}
                    className="cursor-pointer rounded-md bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    Restaurar venda
                  </button>
                </div>
              )}
              <OrderCardItem
              order={order}
              selected={selected.has(String(order.id))}
              onToggle={toggleSelect}
              statuses={statuses}
              onOpenDetail={(id) => setDetailId(id)}
              onOpenWhatsApp={handleOpenWhatsApp}
              onSendTracking={handleSendTracking}
              onOpenNf={handleOpenNf}
              onChangeStatus={(o) => {
                if (!canEdit) {
                  showError('Você não tem permissão para alterar status.');
                  return;
                }
                setStatusIds([String(o.id)]);
              }}
              onDelete={(o) => {
                setDeleteReason('teste');
                setDeleteNote('');
                setDeleteTarget(o);
              }}
              hasNf={Boolean(notasMap[String(order.id)])}
            />
            </div>
          ))}
        </div>
      )}

      {/* Paginação */}
      {total > pageSize && (
        <SllPager
          page={page}
          pageSize={pageSize}
          total={total}
          onPage={(p) => setPage(p)}
        />
      )}

      {/* Barra inferior fixa de seleção */}
      <OrdersSelectionBar
        count={selected.size}
        soldTotal={selectionSummary.sold}
        pendingTotal={selectionSummary.pending}
        canceledTotal={selectionSummary.canceled}
        onClear={() => setSelected(new Set())}
        onGenerateNf={() => {
          if (selectedRows.length === 1) handleOpenNf(selectedRows[0]);
          else navigate('/dashboard/modules/gestor/notas-fiscais');
        }}
        onPrint={() => void handlePrintSelected()}
        onQuoteLabels={() => setBatchOpen(true)}
        onOpenCart={() => setCartOpen(true)}
        onChangeStatus={() => setStatusIds(Array.from(selected))}
      />

      {/* Modais existentes reaproveitados */}
      {detailId && (
        <OrderDetailDialog
          orderId={detailId}
          onClose={() => setDetailId(null)}
          onChanged={() => void load()}
        />
      )}

      {statusIds && (
        <OrderStatusDialog
          ids={statusIds}
          onClose={() => setStatusIds(null)}
          onDone={() => {
            setStatusIds(null);
            setSelected(new Set());
            showSuccess('Status atualizado.');
            void load();
          }}
        />
      )}

      {notaPrefill && (
        <NotaRegisterModal
          prefill={notaPrefill}
          onClose={() => setNotaPrefill(null)}
          onSaved={() => {
            setNotaPrefill(null);
            void load();
          }}
        />
      )}

      {notaViewId && (
        <NotaDetailModal
          notaId={notaViewId}
          onClose={() => setNotaViewId(null)}
          onChanged={() => void load()}
        />
      )}

      {cartOpen && (
        <MeCartModal
          open={cartOpen}
          onClose={() => setCartOpen(false)}
          onChanged={() => void load()}
        />
      )}

      {batchOpen && (
        <BatchDispatchModal
          open={batchOpen}
          orderIds={Array.from(selected)}
          onClose={() => setBatchOpen(false)}
          onDone={() => {
            setBatchOpen(false);
            setSelected(new Set());
            void load();
          }}
        />
      )}
      {trackingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              Adicionar rastreio — Venda #{String(pick(trackingOrder, 'number', 'external_id') ?? '')}
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Esta venda ainda não possui código de rastreio. Informe manualmente abaixo.
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                  Código de rastreio
                </label>
                <input
                  type="text"
                  value={manualTrackCode}
                  onChange={(e) => {
                    const nextCode = e.target.value;
                    setManualTrackCode(nextCode);
                    if (manualTrackMethodId) {
                      let tplUrl = '';
                      if (manualTrackMethodId.startsWith('int:')) {
                        const key = manualTrackMethodId.slice(4);
                        const it = loadIntegratorTrackingLinks(storeId).find((x) => x.key === key);
                        tplUrl = it?.url ?? '';
                      } else {
                        const found = shippingMethods.find((m) => m.id === manualTrackMethodId);
                        tplUrl = found?.tracking_url ?? '';
                      }
                      if (tplUrl) {
                        setManualTrackUrl(nextCode.trim() ? tplUrl.replace(/\{codigo\}/gi, encodeURIComponent(nextCode.trim())) : tplUrl);
                      }
                    }
                  }}
                  placeholder="Ex.: AA123456789BR"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[color:var(--sll-b-brand)] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                    Operadora / Transportadora (preenche o link)
                  </label>
                  <select
                    value={manualTrackMethodId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setManualTrackMethodId(id);
                      let tplUrl = '';
                      if (id.startsWith('int:')) {
                        const key = id.slice(4);
                        const it = loadIntegratorTrackingLinks(storeId).find((x) => x.key === key);
                        tplUrl = it?.url ?? '';
                      } else {
                        const found = shippingMethods.find((m) => m.id === id);
                        tplUrl = found?.tracking_url ?? '';
                      }
                      if (tplUrl) {
                        setManualTrackUrl(manualTrackCode.trim() ? tplUrl.replace(/\{codigo\}/gi, encodeURIComponent(manualTrackCode.trim())) : tplUrl);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[color:var(--sll-b-brand)] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="">Selecionar operadora cadastrada...</option>
                    {loadIntegratorTrackingLinks(storeId)
                      .filter((it) => Boolean(it.url && it.url.trim()))
                      .map((it) => (
                        <option key={`int:${it.key}`} value={`int:${it.key}`}>
                          {it.name}
                        </option>
                      ))}
                    {shippingMethods.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                  Link de rastreio
                </label>
                <input
                  type="url"
                  value={manualTrackUrl}
                  onChange={(e) => setManualTrackUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[color:var(--sll-b-brand)] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setTrackingOrder(null)}
                className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingTrack}
                onClick={() => void handleSaveManualTracking()}
                className="cursor-pointer rounded-lg bg-[color:var(--sll-b-brand)] px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-60"
              >
                {savingTrack ? 'Salvando...' : 'Salvar rastreio'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Excluir venda #{pick(deleteTarget, 'number') || String(deleteTarget.id).slice(0, 8)}
            </h3>

            <div className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
              <p>
                <strong>Cancelar:</strong> mantém a venda visível na lista como cancelada (fora do total vendido).
              </p>
              <p>
                <strong>Excluir:</strong> tira a venda da operação, dos relatórios e do DRE, mas guarda em <em>Vendas excluídas</em> para restaurar se precisar.
              </p>
            </div>

            <ul className="mt-3.5 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              <li>O estoque baixado desta venda volta automaticamente (sem duplicar).</li>
              <li>Vendas com <strong>NF-e autorizada</strong> ou <strong>etiqueta postada</strong> são bloqueados até o cancelamento.</li>
              {['paid', 'approved', 'pago', 'aprovado'].includes(String(deleteTarget.payment_status ?? '').toLowerCase()) && (
                <li className="text-amber-700 dark:text-amber-300">
                  <strong>Atenção (pagamento recebido):</strong> excluir não devolve o dinheiro ao cliente. Faça o estorno no gateway/PDV antes se necessário.
                </li>
              )}
              {deleteTarget.channel && !['manual', 'pdv', 'gestor', 'bling'].includes(String(deleteTarget.channel).toLowerCase()) && (
                <li className="text-sky-700 dark:text-sky-300">
                  <strong>Canal externo ({String(deleteTarget.channel)}):</strong> excluir no Gestor não cancela a venda na origem; ela continua existindo lá.
                </li>
              )}
            </ul>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1.5 block text-sm font-bold text-slate-800 dark:text-slate-100">Motivo da exclusão</label>
                <select
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value as 'teste' | 'duplicado' | 'erro' | 'outro')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="teste">Venda de teste</option>
                  <option value="duplicado">Venda duplicada</option>
                  <option value="erro">Erro de digitação</option>
                  <option value="outro">Outro motivo</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-bold text-slate-800 dark:text-slate-100">Observação (opcional)</label>
                <input
                  type="text"
                  value={deleteNote}
                  onChange={(e) => setDeleteNote(e.target.value)}
                  placeholder="Ex.: criado durante treinamento da equipe"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteTarget(null)}
                className={sllBtnGhost}
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={async () => {
                  setDeleteBusy(true);
                  try {
                    await softDeleteOrder(String(deleteTarget.id), deleteReason, deleteNote);
                    showSuccess('Venda excluída com segurança e estoque estornado.');
                    setDeleteTarget(null);
                    void load();
                  } catch (err: any) {
                    showError(err?.message || 'Não foi possível excluir a venda.');
                  } finally {
                    setDeleteBusy(false);
                  }
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deleteBusy && <Loader2 size={14} className="animate-spin" />}
                Confirmar exclusão
              </button>
            </div>
          </div>
        </div>
      )}    </div>
  );
}







































