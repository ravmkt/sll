import { maskEmail } from '../utils/privacy';
import { useShowMigrated } from '../context/ShowMigratedContext';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { KeyboardEvent } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, CheckCheck, Factory, Layers, Mail, MessageCircle, Navigation,
  PackageCheck, Printer, RefreshCw, Send, ShoppingCart, StickyNote, Tag, Truck, X, Pencil } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { supabase } from '@/lib/supabase';
import { SllField, SllFilterBar, SllSearch, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllPeriodFilter, PERIOD_ALL, periodRange } from '@/components/sll/SllPeriodFilter'; import type { PeriodValue } from '@/components/sll/SllPeriodFilter'; import { SllPager, SllTable } from '@/components/sll/SllTable';
import type { SllColumn } from '@/components/sll/SllTable';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import ChannelFavicon, { normChannel } from '../components/ChannelFavicon';
import DispatchDialog from '../components/DispatchDialog';
import OrderDetailDialog from '../components/OrderDetailDialog';
import { MeCartModal } from '../components/MeCartModal';
import UnifiedLabelsModal from '../components/UnifiedLabelsModal';
import BatchDispatchModal from '../components/BatchDispatchModal';
import PendingBatchesModal from '../components/PendingBatchesModal';
import { listMeCart } from '../services/etiquetas';
import { brl, fmtDate } from '../services/pedidos';
import {
  EXP_PAGE_SIZE, advanceOrders, cityUf, listExpedicao,
} from '../services/expedicao';
import type { AdvanceStatus, ExpRow, Stage } from '../services/expedicao';
import { buildPrintHtml } from '../services/expedicaoPrint';
import { carrierProps } from '../services/carrierStyle';
import { getShippingCatalog } from '../services/fretesCatalogo';
import type { PrintDoc, PrintPaper } from '../services/expedicaoPrint';
import { useGestorAccess } from '../hooks/useGestorAccess';
import OrderStatusTag, { resolveOrderStatus } from '../components/OrderStatusTag';
import { listOrderStatuses, setOrdersStatus } from '../services/orderStatuses';
import type { OrderStatus } from '../services/orderStatuses';

const sb: any = supabase;

type Row = ExpRow & { customer_phone?: string | null; customer_email?: string | null };

const STAGES: { key: Stage; label: string }[] = [
  { key: 'all', label: 'Todos' }, { key: 'pending', label: 'Novos' },
  { key: 'production', label: 'Produção' },
  { key: 'separating', label: 'Separação' },
  { key: 'ready', label: 'Pronto pra envio' },
  { key: 'shipped', label: 'Enviado' },
  { key: 'out_for_delivery', label: 'Saiu pra entrega' },
  { key: 'delivered', label: 'Entregues' },
  { key: 'completed', label: 'Finalizados' },
];

type BulkAction = { label: string; to: AdvanceStatus };

// Pedidos que nao podem ir para a etapa (ex.: balcao em Producao) sao ignorados pelo banco.
const BULK_ACTIONS: Partial<Record<Stage, BulkAction[]>> = {
  pending: [
    { label: 'Iniciar separação', to: 'separating' },
    { label: 'Enviar para produção', to: 'production' },
  ],
  production: [{ label: 'Iniciar separação', to: 'separating' }],
  separating: [
    { label: 'Pronto pra envio', to: 'ready' },
    { label: 'Entregue', to: 'delivered' },
  ],
  ready: [
    { label: 'Voltar para separação', to: 'separating' },
    { label: 'Entregue', to: 'delivered' },
  ],
  shipped: [
    { label: 'Saiu pra entrega', to: 'out_for_delivery' },
    { label: 'Entregue', to: 'delivered' },
  ],
  out_for_delivery: [{ label: 'Entregue', to: 'delivered' }],
};

const FINAL_ONLY: AdvanceStatus[] = ['out_for_delivery', 'delivered'];
const DISPATCH_STAGES: Stage[] = ['pending', 'production', 'separating', 'ready', 'shipped', 'out_for_delivery'];
const ALERT_STAGES: Stage[] = ['pending', 'production', 'separating', 'ready'];
const PRINT_PREF = 'sll.gestor.exp.print';

const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]';
const act =
  'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] transition-colors hover:bg-[color:var(--sll-b-brand-soft)] hover:text-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-40';
const actStrong = act + ' bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]';

const pillCls = (on: boolean) =>
  'inline-flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition ' +
  (on
    ? 'bg-[color:var(--sll-b-brand)] text-white'
    : 'border border-[color:var(--sll-b-brand-border)] text-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]');
const countCls = (on: boolean) =>
  'rounded-full px-1.5 text-xs font-bold ' + (on ? 'bg-white/25 text-white' : 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]');
const optionCls = (on: boolean) =>
  'flex w-full cursor-pointer items-center justify-between rounded-xl border bg-[color:var(--sll-b-bg-0)] px-4 py-3 text-left transition ' +
  (on
    ? 'border-[color:var(--sll-b-brand)] ring-2 ring-[color:var(--sll-b-brand-soft)]'
    : 'border-[color:var(--sll-b-card-bd)] hover:border-[color:var(--sll-b-brand)]');

// ---------- ordenacao por coluna ----------
type SortKey = 'num' | 'cli' | 'itens' | 'canal' | 'envio' | 'total';
type SortState = { key: SortKey; dir: 'asc' | 'desc' } | null;

const hoursSince = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? (Date.now() - t) / 3.6e6 : null;
};
const ageLabel = (h: number): string => (h < 1 ? 'agora' : h < 24 ? `há ${Math.floor(h)}h` : `há ${Math.floor(h / 24)}d`);

const shippingLabelOf = (r: Row): string | null => (r as Row & { shipping_label?: string | null }).shipping_label ?? null;
const carrierOf = (r: Row): string => {
  if (r.kind === 'counter') return 'Balcão';
  if (r.kind === 'pickup' && !shippingLabelOf(r)) return 'Retirada na loja';
  return shippingLabelOf(r) || r.shipping_provider || r.shipping_service || 'Sem transportadora';
};

const STAGE_LABEL_MAP: Record<Stage, string> = {
  all: 'Todos',
  pending: 'Novos',
  production: 'Produção',
  separating: 'Separação',
  ready: 'Pronto pra envio',
  shipped: 'Enviado',
  out_for_delivery: 'Saiu pra entrega',
  delivered: 'Entregues',
  completed: 'Finalizados',
};

const STAGE_BADGE_CLS: Record<Stage, string> = {
  all: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
  pending: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
  production: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  separating: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  ready: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
  shipped: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  out_for_delivery: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  delivered: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200',
  completed: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
};

const statusDisplayName = (s: Stage, list: OrderStatus[]): string => {
  if (s === 'all') return 'Todos';
  const hit = list.find((o) => !o.is_cancel && o.base_stage === s);
  return hit ? hit.name : STAGE_LABEL_MAP[s];
};

const statusPillStyle = (st: OrderStatus | undefined, active: boolean): React.CSSProperties | undefined => {
  if (!st || !st.color_hex) return undefined;
  return active
    ? { backgroundColor: st.color_hex, borderColor: st.color_hex, color: '#ffffff' }
    : { borderColor: st.color_hex, color: st.color_hex };
};

const SORTERS: Record<SortKey, (r: Row) => string | number> = {
  num: (r) => Number(r.number) || 0,
  cli: (r) => String(r.customer_name || '').toLowerCase(),
  itens: (r) => r.items.reduce((s, i) => s + Number(i.qty || 0), 0),
  canal: (r) => String(r.channel || '').toLowerCase(),
  envio: (r) => carrierOf(r).toLowerCase(),
  total: (r) => Number(r.total) || 0,
};

function SortHead({ label, k, sort, onSort }: { label: string; k: SortKey; sort: SortState; onSort: (k: SortKey) => void }) {
  const on = sort?.key === k;
  const Icon = !on ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(k)}
      title={on ? (sort.dir === 'asc' ? 'Ordenado crescente (clique para decrescente)' : 'Ordenado decrescente (clique para crescente)') : 'Ordenar'}
      className={
        'inline-flex w-full cursor-pointer items-center justify-center gap-1 [font:inherit] [letter-spacing:inherit] [text-transform:inherit] transition-colors hover:text-[color:var(--sll-b-brand)] ' +
        (on ? 'text-[color:var(--sll-b-brand)]' : '')
      }
    >
      {label}
      <Icon size={12} className={on ? '' : 'opacity-40'} />
    </button>
  );
}

const dupKey = (r: Row): string | null => {
  const name = String(r.customer_name || '').trim().toLowerCase();
  if (!name || r.kind !== 'shipping' || !r.address) return null;
  return name + '|' + JSON.stringify(r.address);
};

function ChannelCell({ value }: { value: string | null }) {
  const x = String(value || '').toLowerCase();
  const key = normChannel(x);
  if (key) return <span className="inline-flex" title={x}><ChannelFavicon channel={key} size={18} /></span>;
  if (x === 'pdv' || x.startsWith('pdv-')) return <span className="text-xs text-[color:var(--sll-b-tx-400)]">PDV</span>;
  return <span className="text-xs text-[color:var(--sll-b-tx-400)]">{value || '-'}</span>;
}

function loadPrintPref(): { doc: PrintDoc; paper: PrintPaper } {
  try {
    const j = JSON.parse(localStorage.getItem(PRINT_PREF) || '{}') as { doc?: string; paper?: string };
    return { doc: j.doc === 'orders' ? 'orders' : 'consolidated', paper: j.paper === 'thermal' ? 'thermal' : 'a4' };
  } catch {
    return { doc: 'consolidated', paper: 'a4' };
  }
}

const waPhone = (raw: string | null | undefined): string => {
  const d = String(raw ?? '').replace(/\D/g, '');
  if (d.length < 10) return '';
  return d.startsWith('55') && d.length >= 12 ? d : '55' + d;
};

const trackingMessage = (r: Row): string => {
  const first = String(r.customer_name || '').trim().split(' ')[0];
  const stLabel = r.stage ? STAGE_LABEL_MAP[r.stage] : 'Em expedição';
  const lines = [
    `Olá${first ? ', ' + first : ''}! Seguem os dados de envio do seu pedido *#${r.number}*:`,
    `• Status: ${stLabel}`,
    `• Transportadora: ${shippingLabelOf(r) || r.shipping_provider || r.shipping_service || '-'}`,
  ];
  if (r.tracking_code) lines.push(`• Código de rastreio: ${r.tracking_code}`);
  if (r.tracking_url) lines.push(`• Acompanhe: ${r.tracking_url}`);
  return lines.join('\n');
};

const methodColors: Record<string, string> = {};

export default function ExpedicaoPage() {
  const { can: allow } = useGestorAccess();
  const { storeId, loading: lojaLoading } = useLoja();
  const [unifiedOpen, setUnifiedOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const alertaParam = searchParams.get('alerta');
  const [stage, setStage] = useState<Stage>(() =>
    alertaParam === 'atraso' ? 'shipped' : alertaParam === 'aguardando_envio' ? 'all' : 'all'
  );

  useEffect(() => {
    if (alertaParam === 'atraso') {
      setStage('shipped');
      setPage(0);
    } else if (alertaParam === 'aguardando_envio') {
      setStage('all');
      setPage(0);
    }
  }, [alertaParam]);

  const clearAlertFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('alerta');
    setSearchParams(next, { replace: true });
    setStage('all');
    setPage(0);
  };
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Partial<Record<Stage, number>>>({});
  const [loading, setLoading] = useState(true);
  const [loadedStoreId, setLoadedStoreId] = useState<string | null>(null);
  const [statusCountsLoadedStoreId, setStatusCountsLoadedStoreId] = useState<string | null>(null);
  const [statusesLoadedStoreId, setStatusesLoadedStoreId] = useState<string | null>(null);
  const prevStoreIdRef = useRef<string | null>(null);
  const statusReqRef = useRef(0);

  useEffect(() => {
    if (prevStoreIdRef.current !== storeId) {
      prevStoreIdRef.current = storeId ?? null;
      statusReqRef.current += 1;
      setRows([]);
      setTotal(0);
      setCounts({});
      setCarrierList([]);
      setOrderStatuses([]);
      setStatusCounts({});
      setSelected(new Set());
      setLoadedStoreId(null);
      setStatusesLoadedStoreId(null);
      setStatusCountsLoadedStoreId(null);
      setLoading(true);
    }
  }, [storeId]);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [dispatchRow, setDispatchRow] = useState<Row | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartCount, setCartCount] = useState(0);
  const [carrier, setCarrier] = useState(''); const [period, setPeriod] = useState<PeriodValue>(PERIOD_ALL); const [carrierList, setCarrierList] = useState<string[]>([]);
  const [printOpen, setPrintOpen] = useState(false);
  const [printDoc, setPrintDoc] = useState<PrintDoc>(() => loadPrintPref().doc);
  const [printPaper, setPrintPaper] = useState<PrintPaper>(() => loadPrintPref().paper);
  const [sort, setSort] = useState<SortState>(null);
  const [canFinalize, setCanFinalize] = useState(false);
  const [sendRow, setSendRow] = useState<Row | null>(null);
  const [viaWhats, setViaWhats] = useState(true);
  const [viaEmail, setViaEmail] = useState(false);
  const [sendMsg, setSendMsg] = useState('');
  const [statusModal, setStatusModal] = useState<{ mode: 'single' | 'selected' | 'by_stage'; row?: Row } | null>(null);
  const [statusFrom, setStatusFrom] = useState<Stage>('ready');
  const [statusTo, setStatusTo] = useState<AdvanceStatus>('delivered');
  const [orderStatuses, setOrderStatuses] = useState<OrderStatus[]>([]);
  const [statusIdByOrder, setStatusIdByOrder] = useState<Map<string, string | null>>(new Map());
  const [selectedStatusId, setSelectedStatusId] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [statusFromId, setStatusFromId] = useState('');

  const searchBox = useRef<HTMLDivElement>(null);
  const scanRef = useRef<string | null>(null);
  const scanHandler = useRef<(r: Row) => void>(() => undefined);
  const reloadReqRef = useRef(0);

  const canEdit = allow('expedicao', 'editar'); const rowStage = (r: Row): Stage => (stage === 'all' ? (r.stage ?? 'pending') : stage);

  // Saiu pra entrega / Entregue: so dono e administradores (o banco tambem valida)
  useEffect(() => {
    if (!storeId) return;
    let alive = true;
    (async () => {
      try {
        const { data, error } = await sb.rpc('gestor_expedicao_can_finalize', { p_store: storeId });
        if (!alive) return;
        setCanFinalize(!error && data === true);
      } catch {
        if (alive) setCanFinalize(false);
      }
    })();
    return () => { alive = false; };
  }, [storeId]);

  useEffect(() => {
    const t = setTimeout(() => { setQuery(search); setPage(0); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const range = useMemo(() => periodRange(period), [period]);
  const { showMigrated } = useShowMigrated();

    const reload = useCallback(async (silent = false) => {
    const reqId = ++reloadReqRef.current;
    if (!storeId) {
      if (!lojaLoading) {
        setLoadedStoreId('');
        setStatusCountsLoadedStoreId('');
        setLoading(false);
      }
      return;
    }
    if (!silent) setLoading(true);
    try {
      if (alertaParam === 'atraso') {
        const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString();
        const [shippedRes, outRes, delayedIdsRes] = await Promise.all([
          listExpedicao(storeId, 'shipped', query, 0, { from: range.from, to: range.to, carrier }),
          listExpedicao(storeId, 'out_for_delivery', query, 0, { from: range.from, to: range.to, carrier }),
          sb
            .from('orders')
            .select('id')
            .eq('store_id', storeId)
            .not('paid_at', 'is', null)
            .is('canceled_at', null)
            .in('fulfillment_status', ['shipped', 'out_for_delivery'])
            .lt('updated_at', sevenDaysAgo).or(showMigrated ? 'id.not.is.null' : 'source_module.is.null,source_module.neq.migracao'),
        ]);
        const delayedIds = new Set(((delayedIdsRes.data ?? []) as { id: string }[]).map((x) => String(x.id)));
        const merged = [...(shippedRes.rows as Row[]), ...(outRes.rows as Row[])].filter((x) =>
          delayedIds.has(String(x.id))
        );
        if (reqId !== reloadReqRef.current) return;
        const start = page * EXP_PAGE_SIZE;
        setRows(merged.slice(start, start + EXP_PAGE_SIZE));
        setTotal(merged.length);
        setCounts(shippedRes.counts || {});
        setCarrierList(shippedRes.carriers ?? []);
        setSelected((prev) => (silent ? new Set([...prev].filter((id) => merged.some((x) => x.id === id))) : new Set()));
        return;
      }

      if (alertaParam === 'aguardando_envio') {
        const stagesToShip: Stage[] = ['pending', 'production', 'separating', 'ready'];
        const results = await Promise.all(
          stagesToShip.map((st) => listExpedicao(storeId, st, query, 0, { from: range.from, to: range.to, carrier }))
        );
        const merged = results.flatMap((res, idx) =>
          (res.rows as Row[]).map((row) => ({ ...row, stage: row.stage ?? stagesToShip[idx] }))
        );
        if (reqId !== reloadReqRef.current) return;
        const start = page * EXP_PAGE_SIZE;
        setRows(merged.slice(start, start + EXP_PAGE_SIZE));
        setTotal(merged.length);
        setCounts(results[0]?.counts || {});
        setCarrierList(results[0]?.carriers ?? []);
        setSelected((prev) => (silent ? new Set([...prev].filter((id) => merged.some((x) => x.id === id))) : new Set()));
        return;
      }

            const selectedStatusObj = statusFilter !== 'all' ? orderStatuses.find((o) => o.id === statusFilter) : undefined;
      const effectiveStage: Stage =
        statusFilter !== 'all'
          ? (selectedStatusObj?.base_stage === 'completed' ? 'completed' : 'all')
          : stage;
      let r = await listExpedicao(storeId, effectiveStage, query, statusFilter !== 'all' ? 0 : page, { from: range.from, to: range.to, carrier });
      let list = r.rows as Row[];

      if (statusFilter !== 'all') {
        const allRows: Row[] = [...list];
        if (r.total > EXP_PAGE_SIZE) {
          const maxPages = Math.min(20, Math.ceil(r.total / EXP_PAGE_SIZE));
          const pagePromises = Array.from({ length: maxPages - 1 }, (_, i) =>
            listExpedicao(storeId, effectiveStage, query, i + 1, { from: range.from, to: range.to, carrier })
          );
          const nextPages = await Promise.all(pagePromises);
          for (const nextRes of nextPages) allRows.push(...(nextRes.rows as Row[]));
        }
        const ids = allRows.map((x) => x.id);
        const idToStatus = new Map<string, string | null>();
        for (let i = 0; i < ids.length; i += 200) {
          const slice = ids.slice(i, i + 200);
          const { data: ordData } = await sb
            .from('orders')
            .select('id, order_status_id')
            .eq('store_id', storeId)
            .in('id', slice);
          for (const od of ordData ?? []) idToStatus.set(String(od.id), od.order_status_id ?? null);
        }
        const filteredByStatus = allRows.filter((x) => {
          const oid = idToStatus.get(x.id) ?? null;
          if (oid === statusFilter) return true;
          const resolved = resolveOrderStatus(
            { order_status_id: oid, shipping_service: x.shipping_service },
            orderStatuses,
            x.stage ?? 'pending',
          );
          return resolved?.id === statusFilter;
        });
        const start = page * EXP_PAGE_SIZE;
        list = filteredByStatus.slice(start, start + EXP_PAGE_SIZE);
        r = { ...r, total: filteredByStatus.length, rows: list };
      }
      let visibleTotal = r.total;
      if (!showMigrated && list.length > 0) {
        const pageIds = list.map((x) => x.id);
        const legIds = new Set<string>();
        for (let i = 0; i < pageIds.length; i += 200) {
          const slice = pageIds.slice(i, i + 200);
          const { data: origRows } = await sb
            .from('orders')
            .select('id, source_module')
            .eq('store_id', storeId)
            .in('id', slice);
          for (const od of origRows ?? []) {
            if (String(od.source_module ?? '').trim().toLowerCase() === 'migracao') {
              legIds.add(String(od.id));
            }
          }
        }
        if (legIds.size > 0) {
          list = list.filter((x) => !legIds.has(String(x.id)));
          const { count: totalMigrado } = await sb.from('orders').select('id', { count: 'exact', head: true }).eq('store_id', storeId).eq('source_module', 'migracao');
    visibleTotal = Math.max(0, r.total - (totalMigrado ?? legIds.size));
        }
      }
      if (reqId !== reloadReqRef.current) return;
      setRows(list);
      setTotal(visibleTotal);
      setCounts(r.counts || {}); setCarrierList(r.carriers ?? []);
      setSelected((prev) => (silent ? new Set([...prev].filter((id) => list.some((x) => x.id === id))) : new Set()));
      if (scanRef.current) {
        const q = scanRef.current;
        scanRef.current = null;
        const hit = list.find((x) => String(x.number) === q);
        if (hit) scanHandler.current(hit);
      }
    } catch (e) {
      console.error('[Gestor]', e);
      if (!silent) showError('Erro ao carregar a expedição.');
    } finally {
      if (!silent && reqId === reloadReqRef.current) {
        setLoadedStoreId(storeId);
        setLoading(false);
      }
    }
  }, [storeId, lojaLoading, stage, statusFilter, orderStatuses, query, page, carrier, range.from, range.to, alertaParam, showMigrated]);

  useEffect(() => { if (!lojaLoading) void reload(); }, [lojaLoading, reload]);

  useEffect(() => {
    if (!storeId || !canEdit) return;
    let alive = true;
    listMeCart(storeId)
      .then((r) => { if (alive) setCartCount(r.items.length); })
      .catch(() => { /* silencioso se Melhor Envio nao estiver conectado */ });
    return () => { alive = false; };
  }, [storeId, canEdit]);

  // Contagem real por order_status_id para o filtro de Status
  const loadStatusCounts = useCallback(async () => {
    if (!storeId) return;
    const statusReq = ++statusReqRef.current;
    try {
      const { data } = await sb
        .from('orders')
        .select('order_status_id, fulfillment_status, shipping_service, payment_status')
        .eq('store_id', storeId)
        .not('paid_at', 'is', null)
        .is('canceled_at', null)
        .or(showMigrated ? 'id.not.is.null' : 'source_module.is.null,source_module.neq.migracao');
      const map: Record<string, number> = { all: (data ?? []).length };
      for (const r of data ?? []) {
        const rs = (r.fulfillment_status || 'pending') as string;
        const resolved = resolveOrderStatus(
          { order_status_id: r.order_status_id ?? null, shipping_service: r.shipping_service, payment_status: r.payment_status },
          orderStatuses,
          rs,
        );
        const key = resolved?.id || r.order_status_id;
        if (key) map[key] = (map[key] ?? 0) + 1;
      }
      if (statusReq !== statusReqRef.current) return;
      setStatusCounts(map);
      setStatusCountsLoadedStoreId(storeId);
    } catch {
      /* mantém contagem anterior */
    }
  }, [storeId, orderStatuses, showMigrated]);

  useEffect(() => {
    if (orderStatuses.length > 0) void loadStatusCounts();
  }, [orderStatuses, loadStatusCounts, rows]);

  // Status oficiais configurados em Configurações > Status de pedido
  useEffect(() => {
    if (!storeId) return;
    let alive = true;
    listOrderStatuses(storeId, true, 'sale')
      .then((list) => {
        if (alive) {
          setOrderStatuses(list.filter((s) => !s.is_cancel));
          setStatusesLoadedStoreId(storeId);
        }
      })
      .catch(() => {
        if (alive) {
          setOrderStatuses([]);
          setStatusesLoadedStoreId(storeId);
        }
      });
    return () => { alive = false; };
  }, [storeId]);

  // Busca order_status_id real dos pedidos exibidos na página
  useEffect(() => {
    if (!storeId || rows.length === 0) {
      setStatusIdByOrder(new Map());
      return;
    }
    let alive = true;
    const ids = rows.map((r) => r.id);
    sb.from('orders')
      .select('id, order_status_id')
      .eq('store_id', storeId)
      .in('id', ids)
      .then(({ data }: { data?: { id: string; order_status_id: string | null }[] }) => {
        if (!alive) return;
        const m = new Map<string, string | null>();
        for (const r of data ?? []) m.set(String(r.id), r.order_status_id ?? null);
        setStatusIdByOrder(m);
      })
      .catch(() => {
        if (alive) setStatusIdByOrder(new Map());
      });
    return () => { alive = false; };
  }, [storeId, rows]);

  // contadores quase em tempo real: a cada 60 s e ao voltar para a aba
  useEffect(() => {
    if (lojaLoading) return;
    const tick = () => { if (document.visibilityState === 'visible' && !dispatchRow && !printOpen && !sendRow) void reload(true); };
    const id = setInterval(tick, 60000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [lojaLoading, reload, dispatchRow, printOpen, sendRow]);

  // atalhos: "/" foca a busca, Esc limpa a selecao
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
      if (e.key === '/' && !typing) {
        e.preventDefault();
        searchBox.current?.querySelector('input')?.focus();
      } else if (e.key === 'Escape' && !typing && !dispatchRow && !printOpen && !sendRow) {
        setSelected(new Set());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatchRow, printOpen, sendRow]);

  // abre o modal de rastreio com canais e mensagem padrao
  useEffect(() => {
    if (!sendRow) return;
    const hasPhone = !!waPhone(sendRow.customer_phone);
    const hasMail = !!String(sendRow.customer_email ?? '').trim();
    setViaWhats(hasPhone);
    setViaEmail(!hasPhone && hasMail);
    setSendMsg(trackingMessage(sendRow));
  }, [sendRow]);

  const onSort = (k: SortKey) =>
    setSort((cur) => (cur?.key === k ? { key: k, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: 'asc' }));

  const carriers = carrierList;

  const visible = useMemo(() => {
    const filtered = carrier ? rows.filter((r) => carrierOf(r) === carrier) : rows;
    if (!sort) return filtered;
    const get = SORTERS[sort.key];
    const mul = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const x = get(a);
      const y = get(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'pt-BR', { numeric: true });
      return c * mul;
    });
  }, [rows, carrier, sort]);

  const dups = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of rows) {
      const k = dupKey(r);
      if (k) m.set(k, [...(m.get(k) ?? []), r]);
    }
    return m;
  }, [rows]);

  const pages = Math.max(1, Math.ceil(total / EXP_PAGE_SIZE));
  const pageIds = visible.map((r) => r.id);
  const allChecked = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const someChecked = pageIds.some((id) => selected.has(id));

  const toggle = (id: string, shiftKey = false) => {
    if (shiftKey && lastSelectedId) {
      const a = pageIds.indexOf(lastSelectedId);
      const b = pageIds.indexOf(id);
      if (a !== -1 && b !== -1) {
        const [start, end] = a < b ? [a, b] : [b, a];
        const rangeIds = pageIds.slice(start, end + 1);
        setSelected((prev) => {
          const next = new Set(prev);
          const shouldSelect = !prev.has(id);
          for (const rid of rangeIds) {
            if (shouldSelect) next.add(rid);
            else next.delete(rid);
          }
          return next;
        });
        setLastSelectedId(id);
        return;
      }
    }
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
    setLastSelectedId(id);
  };
  const toggleAll = () => setSelected(allChecked ? new Set() : new Set(pageIds));

  async function advance(status: AdvanceStatus, ids: string[] = [...selected]) {
    if (ids.length === 0) { showError('Marque ao menos um pedido na lista.'); return; }
    if (FINAL_ONLY.includes(status) && !canFinalize) { showError('Somente o dono e os administradores marcam esta etapa.'); return; }
    setBusy(true);
    try {
      const n = await advanceOrders(ids, status);
      const skipped = ids.length - n;
      if (n === 0) showError('Nenhum pedido selecionado pode ir para esta etapa.');
      else showSuccess(`${n} pedido(s) atualizado(s).${skipped > 0 ? ` ${skipped} ignorado(s): a etapa não vale para o tipo ou depende do rastreio.` : ''}`);
      await reload();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const STAGE_TO_ADVANCE_OPTIONS: { value: AdvanceStatus; label: string }[] = [
    { value: 'pending', label: 'Novos' },
    { value: 'production', label: 'Produção' },
    { value: 'separating', label: 'Separação' },
    { value: 'ready', label: 'Pronto pra envio' },
    ...(canFinalize
      ? [
          { value: 'out_for_delivery' as AdvanceStatus, label: 'Saiu pra entrega' },
          { value: 'delivered' as AdvanceStatus, label: 'Entregues' },
        ]
      : []),
  ];

  function openStatusModal(mode: 'single' | 'selected' | 'by_stage', row?: Row) {
    const baseStage = row ? rowStage(row) : (stage === 'all' ? 'pending' : stage);
    setStatusFrom(baseStage === 'all' || baseStage === 'completed' ? 'ready' : baseStage);
    const defaultNext: AdvanceStatus =
      baseStage === 'pending' ? 'production'
        : baseStage === 'production' ? 'separating'
          : baseStage === 'separating' ? 'ready'
            : baseStage === 'ready' && canFinalize ? 'out_for_delivery'
              : canFinalize ? 'delivered' : 'production';
    setStatusTo(defaultNext);
    if (row) {
      const resolved = resolveOrderStatus(
        { order_status_id: statusIdByOrder.get(row.id) ?? null, shipping_service: row.shipping_service },
        orderStatuses,
        rowStage(row),
      );
      setSelectedStatusId(resolved?.id ?? '');
    } else {
      setSelectedStatusId('');
      setStatusFromId(statusFilter !== 'all' ? statusFilter : (orderStatuses[0]?.id ?? ''));
    }
    setStatusModal({ mode, row });
  }

  async function submitStatusModal() {
    if (!statusModal || !storeId) return;

    // Quando há status oficiais configurados e um foi selecionado, usa setOrdersStatus (inclui voltar para Em produção)
    if (orderStatuses.length > 0 && selectedStatusId) {
      const picked = orderStatuses.find((s) => s.id === selectedStatusId);
      setBusy(true);
      try {
        let targetIds: string[] = [];
        if (statusModal.mode === 'single' && statusModal.row) {
          targetIds = [statusModal.row.id];
        } else if (statusModal.mode === 'selected') {
          targetIds = [...selected];
        } else {
          if (!statusFromId) {
            showError('Selecione o status de origem.');
            setBusy(false);
            return;
          }
          const { data: srcOrders } = await sb
            .from('orders')
            .select('id, order_status_id, fulfillment_status, shipping_service, payment_status')
            .eq('store_id', storeId)
            .not('paid_at', 'is', null)
            .is('canceled_at', null);
          targetIds = Array.from(
            new Set(
              (srcOrders ?? [])
                .filter((x: any) => {
                  const rs = String(x.fulfillment_status || 'pending');
                  const resolved = resolveOrderStatus(
                    {
                      order_status_id: x.order_status_id ?? null,
                      shipping_service: x.shipping_service,
                      payment_status: x.payment_status,
                    },
                    orderStatuses,
                    rs,
                  );
                  return (resolved?.id || x.order_status_id) === statusFromId;
                })
                .map((x: { id: string }) => String(x.id)),
            ),
          );
        }

        if (targetIds.length === 0) {
          showError('Nenhum pedido encontrado para alterar.');
          return;
        }

        const r = await setOrdersStatus(storeId, targetIds, selectedStatusId);
        if (r.updated > 0) {
          showSuccess(`${r.updated} pedido(s) alterado(s) para "${picked?.name ?? ''}".`);
        }
        if (r.failed.length > 0) {
          const f = r.failed[0];
          showError(`${r.failed.length} pedido(s) não alterado(s). Pedido #${f.number}: ${f.reason}`);
        }
        setStatusModal(null);
        await reload();
      } catch (e) {
        showError((e as Error).message);
      } finally {
        setBusy(false);
      }
      return;
    }

    showError('Selecione um status para aplicar.');
  }

  function openPrint(ids?: string[]) {
    if (ids) setSelected(new Set(ids));
    if (visible.length === 0) { showError('Não há pedidos para imprimir.'); return; }
    setPrintOpen(true);
  }

  function doPrint() {
    const list = visible.filter((r) => selected.has(r.id));
    const target = list.length ? list : visible;
    if (target.length === 0) return;
    const w = window.open('', '_blank');
    if (!w) { showError('Libere os pop-ups para imprimir.'); return; }
    try { localStorage.setItem(PRINT_PREF, JSON.stringify({ doc: printDoc, paper: printPaper })); } catch { /* sem storage */ }
    w.document.write(buildPrintHtml(target, printDoc, printPaper));
    w.document.close();
    w.focus();
    w.print();
    setPrintOpen(false);
  }

  function doSendTracking() {
    if (!sendRow) return;
    if (!viaWhats && !viaEmail) { showError('Escolha WhatsApp e/ou e-mail.'); return; }
    if (!sendMsg.trim()) { showError('A mensagem está vazia.'); return; }
    const phone = waPhone(sendRow.customer_phone);
    const mail = String(sendRow.customer_email ?? '').trim();
    if (viaWhats && !phone) { showError('Cliente sem WhatsApp válido.'); return; }
    if (viaEmail && !mail) { showError('Cliente sem e-mail.'); return; }
    if (viaWhats) window.open(`https://wa.me/${phone}?text=${encodeURIComponent(sendMsg)}`, '_blank', 'noopener');
    if (viaEmail) {
      const subject = `Seu pedido #${sendRow.number} foi enviado`;
      window.location.href = `mailto:${mail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(sendMsg)}`;
    }
    showSuccess('Mensagem aberta para envio.');
    setSendRow(null);
  }

  const handleScan = (r: Row) => {
    if (canEdit && r.kind === 'shipping' && DISPATCH_STAGES.includes(rowStage(r))) setDispatchRow(r);
    else {
      setSelected((s) => new Set(s).add(r.id));
      showSuccess(`Pedido #${r.number} selecionado.`);
    }
  };
  scanHandler.current = handleScan;

  // leitor de codigo de barras: digita o numero do pedido e envia Enter
  const onSearchKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter') return;
    const q = search.trim().replace(/^#/, '');
    if (!q) return;
    const hit = rows.find((r) => String(r.number) === q);
    if (hit) { handleScan(hit); setSearch(''); return; }
    scanRef.current = q;
    setQuery(search.trim());
    setPage(0);
  };

  // acao rapida de avancar etapa (somente icone)
  const quickAdvance = (r: Row) => { const stage = rowStage(r);
    if (!canEdit) return null;
    if (r.kind !== 'shipping') {
      if (stage === 'pending') {
        return ;
      }
      if ((stage === 'separating' || stage === 'ready') && canFinalize) {
        return <button type="button" title="Entregue" aria-label="Entregue" disabled={busy} onClick={() => void advance('delivered', [r.id])} className={actStrong}><CheckCheck size={16} /></button>;
      }
      return null;
    }
    if (r.tracked || !canFinalize) return null;
    if (stage === 'shipped') {
      return (
        <>
          <button type="button" title="Saiu pra entrega" aria-label="Saiu pra entrega" disabled={busy} onClick={() => void advance('out_for_delivery', [r.id])} className={act}><Navigation size={16} /></button>
          <button type="button" title="Entregue" aria-label="Entregue" disabled={busy} onClick={() => void advance('delivered', [r.id])} className={actStrong}><CheckCheck size={16} /></button>
        </>
      );
    }
    if (stage === 'out_for_delivery') {
      return <button type="button" title="Entregue" aria-label="Entregue" disabled={busy} onClick={() => void advance('delivered', [r.id])} className={actStrong}><CheckCheck size={16} /></button>;
    }
    return null;
  };

  const sh = (label: string, k: SortKey) => <SortHead label={label} k={k} sort={sort} onSort={onSort} />;
  const plain = (t: string) => <div className="w-full text-center">{t}</div>;

  const columns: SllColumn<Row>[] = [
    {
      key: 'sel', align: 'center', className: 'w-10',
      header: (
        <label className="flex cursor-pointer items-center justify-center p-1" title="Selecionar todos desta página">
          <input type="checkbox" className={checkCls} checked={allChecked} ref={(el) => { if (el) el.indeterminate = someChecked && !allChecked; }} onChange={toggleAll} />
        </label>
      ),
      render: (r) => (
        <label className="flex cursor-pointer items-center justify-center p-1" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" className={checkCls} checked={selected.has(r.id)} onChange={(e) => toggle(r.id, (e.nativeEvent as MouseEvent).shiftKey)} aria-label={`Selecionar pedido ${r.number}`} />
        </label>
      ),
    },
    {
      key: 'num', header: sh('Pedido', 'num'), align: 'center',
      render: (r) => {
        const h = ALERT_STAGES.includes(rowStage(r)) ? hoursSince(r.paid_at || r.created_at) : null;
        const tone = h == null ? '' : h >= 48
          ? 'border-[color:var(--sll-danger)] text-[color:var(--sll-danger)]'
          : h >= 24
            ? 'border-[color:var(--sll-warning)] text-[color:var(--sll-warning)]'
            : 'border-[color:var(--sll-b-card-bd)] text-[color:var(--sll-b-tx-400)]';
        return (
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setDetailOrderId(r.id); }}
              title="Abrir resumo e editar pedido"
              className="inline-flex items-center gap-1 font-bold text-[color:var(--sll-p-text)] hover:text-[color:var(--sll-b-brand)] hover:underline cursor-pointer"
            >
              #{r.number}
              {r.internal_note && <span title={r.internal_note} className="text-[color:var(--sll-warning)]"><StickyNote size={14} /></span>}
            </button>
            {h != null && <span className={'rounded-full border px-2 py-0.5 text-[10px] font-bold ' + tone} title={fmtDate(r.paid_at || r.created_at)}>{ageLabel(h)}</span>}
            {h == null && <span className="text-[11px] text-[color:var(--sll-b-tx-400)]">{fmtDate(r.paid_at || r.created_at)}</span>}
          </div>
        );
      },
    },
    {
      key: 'cli', header: sh('Cliente', 'cli'), align: 'left',
      render: (r) => {
        const k = dupKey(r);
        const others = k ? (dups.get(k) ?? []).filter((x) => x.id !== r.id) : [];
        return (
          <div>
            <div className="text-sm font-semibold text-[color:var(--sll-p-text)]">{r.customer_name || '-'}</div>
            {r.kind === 'shipping' && <div className="text-xs text-[color:var(--sll-b-tx-400)]">{cityUf(r.address)}</div>}
            {others.length > 0 && (
              <span
                title={`Este cliente tem outro pedido aberto para o mesmo endereço: ${others.map((o) => '#' + o.number).join(', ')}. Dá para agrupar o frete.`}
                className="mt-1 inline-flex items-center gap-1 rounded-full bg-[color:var(--sll-b-brand-soft)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-brand)]"
              >
                <Layers size={11} /> +{others.length} pedido(s)
              </span>
            )}
          </div>
        );
      },
    },
    { key: 'canal', header: sh('Canal', 'canal'), align: 'center', className: 'w-16', render: (r) => <ChannelCell value={r.channel} /> },
    {
      key: 'status',
      header: plain('Status'),
      align: 'center',
      render: (r) => {
        const rs = rowStage(r);
        const st = resolveOrderStatus(
          { order_status_id: statusIdByOrder.get(r.id) ?? null, shipping_service: r.shipping_service },
          orderStatuses,
          rs,
        );
        if (st) {
          return <OrderStatusTag name={st.name} tone={st.tone} colorHex={st.color_hex} />;
        }
        return (
          <span className={'inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold ' + STAGE_BADGE_CLS[rs]}>
            {STAGE_LABEL_MAP[rs]}
          </span>
        );
      },
    },
    {
      key: 'envio', header: sh('Frete', 'envio'), align: 'center',
      render: (r) => {
        const rs = rowStage(r); const auto = r.tracked && (rs === 'shipped' || rs === 'out_for_delivery');
        return (
          <div className="text-xs">
            <span {...carrierProps(carrierOf(r), r.shipping_service, methodColors[carrierOf(r).trim().toLowerCase()] ?? methodColors[(r.shipping_service ?? '').trim().toLowerCase()])}>
              {carrierOf(r)}
            </span>
            {r.kind === 'shipping' && r.shipping_provider && r.shipping_service && (
              <div className="mt-0.5 text-[color:var(--sll-b-tx-400)]">{r.shipping_service}</div>
            )}
            {r.tracking_code && (
              <div>
                {r.tracking_url
                  ? <a href={r.tracking_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-[color:var(--sll-b-brand)] underline">{r.tracking_code}</a>
                  : <span className="text-[color:var(--sll-b-tx-400)]">{r.tracking_code}</span>}
              </div>
            )}
            {auto && <div className="text-[color:var(--sll-b-tx-400)]">Etapas seguem o rastreio</div>}
          </div>
        );
      },
    },
    { key: 'total', header: sh('Total', 'total'), align: 'center', render: (r) => <span className="font-mono font-bold">{brl(r.total)}</span> },
    {
      key: 'acoes', header: plain('Ações'), align: 'center', className: 'w-52',
      render: (r) => {
        const isShip = r.kind === 'shipping';
        const rs = rowStage(r);
        const editing = rs === 'shipped' || rs === 'out_for_delivery';
        const phone = waPhone(r.customer_phone);
        return (
          <div className="flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
            <button type="button" title="Editar pedido" aria-label="Editar pedido" onClick={(e) => { e.stopPropagation(); setDetailOrderId(r.id); }} className={act}><Pencil size={15} /></button>
          <button
              type="button"
              title="Imprimir"
              aria-label="Imprimir"
              onClick={() => openPrint([r.id])}
              className={act}
            >
              <Printer size={16} />
            </button>
            <button
              type="button"
              title={phone ? 'Enviar dados do envio por WhatsApp' : 'Cliente sem WhatsApp cadastrado'}
              aria-label="Enviar dados do envio por WhatsApp"
              onClick={() => setSendRow({ ...r, stage: rs })}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-emerald-600 transition-colors hover:bg-emerald-500/10 dark:text-emerald-400"
            >
              <MessageCircle size={16} />
            </button>
            {canEdit && isShip && (
              <button
                type="button"
                title="Emitir etiqueta / editar envio"
                aria-label="Emitir etiqueta"
                onClick={() => setDispatchRow(r)}
                className={act}
              >
                <Tag size={16} />
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                title="Alterar status"
                aria-label="Alterar status"
                disabled={busy}
                onClick={() => openStatusModal('single', r)}
                className={act}
              >
                <RefreshCw size={16} />
              </button>
            )}
            {quickAdvance(r)}
          </div>
        );
      },
    },
  ];

  const isExpLoading = loading || lojaLoading || (Boolean(storeId) && loadedStoreId !== storeId);
  const isStatusCountsLoading = lojaLoading || (Boolean(storeId) && (statusesLoadedStoreId !== storeId || (orderStatuses.length > 0 && statusCountsLoadedStoreId !== storeId)));
  const bulk = (BULK_ACTIONS[stage] ?? []).filter((b) => canFinalize || !FINAL_ONLY.includes(b.to));
  const visibleStages = STAGES.filter((s) => s.key !== 'completed' || (counts.completed ?? 0) > 0 || stage === 'completed');

  const stageItems = useMemo(() => {
    const base = visibleStages.map((s) => {
      const matched = s.key === 'all' ? undefined : orderStatuses.find((o) => !o.is_cancel && o.base_stage === s.key);
      return {
        key: s.key,
        label: s.key === 'all' ? 'Todos' : (matched?.name ?? s.label),
        status: matched,
        count: counts[s.key] ?? 0,
      };
    });
    return base;
  }, [visibleStages, orderStatuses, counts]);

  return (
    <div className={'space-y-4 ' + (selected.size > 0 ? 'pb-20' : '')}>
      <div className="flex flex-wrap items-center justify-between gap-3 lg:flex-nowrap">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--sll-text)]">Expedição</h1>

        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 whitespace-nowrap sm:flex-nowrap">
          {canEdit && (
            <button
              type="button"
              disabled={busy}
              onClick={() => openStatusModal(selected.size > 0 ? 'selected' : 'by_stage')}
              className={`${sllBtnGhost} min-w-[11.75rem] justify-center`}
            >
              <RefreshCw size={16} className="shrink-0" />
              <span>Alterar status</span>
              <span className={`inline-block min-w-[2.25rem] text-left tabular-nums ${selected.size > 0 ? '' : 'invisible'}`}>
                ({selected.size})
              </span>
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                const picked = visible.find((r) => selected.has(r.id) && r.kind === 'shipping');
                if (picked) {
                  setDispatchRow(picked);
                  return;
                }
                const firstShip = visible.find((r) => r.kind === 'shipping');
                if (!firstShip) {
                  showError('Nenhum pedido de envio disponível nesta página para emitir etiqueta.');
                  return;
                }
                setDispatchRow(firstShip);
              }}
              className={sllBtnPrimary}
            >
              <Tag size={16} /> Emitir etiqueta
            </button>
          )}
          {canEdit && (
            <>
          <>
          <button
            type="button"
            onClick={() => setUnifiedOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] px-3 text-xs font-semibold text-[color:var(--sll-b-tx-100)] transition hover:border-[color:var(--sll-b-brand)]"
          >
            <Printer size={14} /> Etiquetas em lote
          </button>
          <button type="button" onClick={() => setPendingOpen(true)} className={sllBtnGhost + ' inline-flex items-center gap-1.5'}>
            Lotes pendentes
          </button>
          <button type="button" disabled={selected.size === 0} onClick={() => setBatchOpen(true)} className={sllBtnPrimary + ' inline-flex items-center gap-1.5 disabled:opacity-50'}>
            Otimizar e preparar lote ({selected.size})
          </button>
          <button
              type="button"
              onClick={() => setCartOpen(true)}
              className={sllBtnGhost}
            >
              <ShoppingCart size={16} className="shrink-0" />
              <span>Carrinho{cartCount > 0 ? ` (${cartCount})` : ''}</span>
            </button>
          </>
          </>
          )}
          <button
            type="button"
            disabled={visible.length === 0}
            onClick={() => openPrint()}
            className={`${sllBtnGhost} min-w-[9.75rem] justify-center`}
          >
            <Printer size={16} className="shrink-0" />
            <span>Imprimir</span>
            <span className={`inline-block min-w-[2.25rem] text-left tabular-nums ${selected.size > 0 ? '' : 'invisible'}`}>
              ({selected.size})
            </span>
          </button>
        </div>
      </div>

            {alertaParam && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-4 py-3 text-sm">
          <div className="flex items-center gap-2.5 text-[color:var(--sll-text)]">
            <AlertTriangle size={17} className="shrink-0 text-[color:var(--sll-b-brand)]" />
            <span>
              {alertaParam === 'atraso'
                ? 'Filtro do alerta ativo: exibindo apenas entregas em trânsito há mais de 7 dias com possível atraso.'
                : 'Filtro do alerta ativo: exibindo apenas pedidos pagos aguardando separação ou envio.'}
            </span>
          </div>
          <button
            type="button"
            onClick={clearAlertFilter}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[color:var(--sll-b-brand)] px-3 py-1.5 text-xs font-bold text-[color:var(--sll-on-primary)] transition hover:bg-[color:var(--sll-b-brand-hover)]"
          >
            <X size={14} /> Ver todos os pedidos
          </button>
        </div>
      )}


      <SllFilterBar>
        <div ref={searchBox} onKeyDown={onSearchKey} className="contents">
          <SllSearch value={search} onChange={setSearch} placeholder="Pedido, cliente, SKU ou rastreio (bipe e dê Enter)" />
        </div>
        <SllPeriodFilter value={period} onChange={(v) => { setPeriod(v); setPage(0); }} />
        <SllField label="Status" className="w-56">
          <select
            value={statusFilter}
            onChange={(e) => {
              const v = e.target.value;
              if (alertaParam) {
                const next = new URLSearchParams(searchParams);
                next.delete('alerta');
                setSearchParams(next, { replace: true });
              }
              setStatusFilter(v);
              setStage('all');
              setPage(0);
            }}
            className={sllFieldCls + ' cursor-pointer'}
          >
            <option value="all">Todos ({isExpLoading || isStatusCountsLoading ? '—' : Math.max(Number(statusCounts.all ?? 0), Number(counts.all ?? 0), rows.length)})</option>
            {orderStatuses.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({isStatusCountsLoading ? '—' : (statusCounts[s.id] ?? 0)})
              </option>
            ))}
          </select>
        </SllField>
        <SllField label="Frete / transportadora" className="w-56">
          <select value={carrier} onChange={(e) => { setCarrier(e.target.value); setPage(0); }} className={sllFieldCls + ' cursor-pointer'}>
            <option value="">Todos</option>
            {carriers.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </SllField>
      </SllFilterBar>

      <SllTable
        columns={columns}
        rows={isExpLoading ? [] : visible}
        rowKey={(r) => r.id}
        loading={isExpLoading}
        empty="Nenhum pedido nesta etapa."
        minWidth="68rem"
      />

      {!isExpLoading && <SllPager page={page} pages={pages} total={total} noun="pedido(s)" onPage={setPage} />}

      {selected.size > 0 && (
        <div className="fixed bottom-4 left-1/2 z-40 flex max-w-[95vw] -translate-x-1/2 flex-wrap items-center gap-2 rounded-2xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-bg-0)] px-4 py-2 shadow-lg">
          <span className="text-sm"><b>{selected.size}</b> selecionado(s)</span>
          <button type="button" onClick={() => openPrint()} className={sllBtnGhost}><Printer size={16} /> Imprimir</button>
          {canEdit && (<button type="button" disabled={busy} onClick={() => openStatusModal('selected')} className={sllBtnGhost}><RefreshCw size={16} /> Alterar status</button>)}
          {canEdit && bulk.map((b, i) => (
            <button key={b.label} type="button" disabled={busy} onClick={() => void advance(b.to)} className={i === 0 ? sllBtnPrimary : sllBtnGhost}>
              {b.label}
            </button>
          ))}
          <button type="button" onClick={() => setSelected(new Set())} className="cursor-pointer text-sm font-semibold text-[color:var(--sll-b-brand)] hover:underline">Limpar</button>
        </div>
      )}

      <SllModal
        open={printOpen}
        onOpenChange={setPrintOpen}
        title="Imprimir"
        size="md"
        footer={(
          <>
            <button type="button" onClick={() => setPrintOpen(false)} className={sllBtnGhost}>Cancelar</button>
            <button type="button" onClick={doPrint} className={sllBtnPrimary}><Printer size={16} /> Imprimir</button>
          </>
        )}
      >
        <p className="mb-3 text-sm">
          {selected.size > 0 ? <><b>{selected.size}</b> pedido(s) selecionado(s).</> : <>Nenhum pedido marcado: serão impressos os <b>{visible.length}</b> pedidos desta página.</>}
        </p>
        <div className="space-y-2">
          {([
            { key: 'consolidated', label: 'Lista de separação consolidada', hint: 'Soma os itens iguais de todos os pedidos (ex.: 5x Camiseta Preta M).' },
            { key: 'orders', label: 'Pedidos individuais', hint: 'Um pedido por página, com cliente, destino, observação e itens.' },
          ] as { key: PrintDoc; label: string; hint: string }[]).map((o) => (
            <button key={o.key} type="button" onClick={() => setPrintDoc(o.key)} className={optionCls(printDoc === o.key)}>
              <span>
                <span className="block text-sm font-bold">{o.label}</span>
                <span className="block text-xs text-[color:var(--sll-b-tx-400)]">{o.hint}</span>
              </span>
              {printDoc === o.key && <span className="text-xs font-bold text-[color:var(--sll-b-brand)]">Selecionado</span>}
            </button>
          ))}
        </div>
        <p className="mb-2 mt-4 text-xs font-bold uppercase tracking-wide text-[color:var(--sll-b-tx-400)]">Papel</p>
        <div className="grid grid-cols-2 gap-2">
          {([
            { key: 'a4', label: 'A4' },
            { key: 'thermal', label: 'Bobina 80 mm' },
          ] as { key: PrintPaper; label: string }[]).map((o) => (
            <button key={o.key} type="button" onClick={() => setPrintPaper(o.key)} className={optionCls(printPaper === o.key) + ' justify-center text-sm font-bold'}>
              {o.label}
            </button>
          ))}
        </div>
      </SllModal>

      <SllModal
        open={!!sendRow}
        onOpenChange={(o) => { if (!o) setSendRow(null); }}
        title={`Enviar rastreio · pedido #${sendRow?.number ?? ''}`}
        size="md"
        footer={(
          <>
            <button type="button" onClick={() => setSendRow(null)} className={sllBtnGhost}>Cancelar</button>
            <button type="button" onClick={doSendTracking} className={sllBtnPrimary}><Send size={16} /> Enviar</button>
          </>
        )}
      >
        {sendRow && (
          <div className="space-y-3">
            <p className="text-sm">
              Cliente: <b>{sendRow.customer_name || '-'}</b>
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!waPhone(sendRow.customer_phone)}
                onClick={() => setViaWhats((v) => !v)}
                className={optionCls(viaWhats) + ' justify-center gap-2 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50'}
              >
                <MessageCircle size={16} /> WhatsApp
              </button>
              <button
                type="button"
                disabled={!String(sendRow.customer_email ?? '').trim()}
                onClick={() => setViaEmail((v) => !v)}
                className={optionCls(viaEmail) + ' justify-center gap-2 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50'}
              >
                <Mail size={16} /> E-mail
              </button>
            </div>
            <p className="text-xs text-[color:var(--sll-b-tx-400)]">
              {waPhone(sendRow.customer_phone) ? 'WhatsApp cadastrado no pedido.' : 'Cliente sem WhatsApp cadastrado.'}
              {' · '}
              {String(sendRow.customer_email ?? '').trim() ? `E-mail: ${maskEmail(sendRow.customer_email)}` : 'Cliente sem e-mail cadastrado.'}
            </p>
            <SllField label="Mensagem" className="w-full">
              <textarea className={sllFieldCls} rows={6} value={sendMsg} onChange={(e) => setSendMsg(e.target.value)} />
            </SllField>
            <p className="text-xs text-[color:var(--sll-b-tx-400)]">O WhatsApp e o app de e-mail abrem com a mensagem pronta; você confirma o envio lá.</p>
          </div>
        )}
      </SllModal>

      <SllModal
        open={!!statusModal}
        onOpenChange={(o) => { if (!o && !busy) setStatusModal(null); }}
        title={
          statusModal?.mode === 'single'
            ? `Alterar status · pedido #${statusModal.row?.number ?? ''}`
            : statusModal?.mode === 'selected'
              ? `Alterar status de ${selected.size} selecionado(s)`
              : 'Alterar status em lote'
        }
        size="md"
        footer={(
          <>
            <button type="button" disabled={busy} onClick={() => setStatusModal(null)} className={sllBtnGhost}>Cancelar</button>
            <button type="button" disabled={busy} onClick={() => void submitStatusModal()} className={sllBtnPrimary}>
              <RefreshCw size={16} className={busy ? 'animate-spin' : ''} /> Aplicar status
            </button>
          </>
        )}
      >
        {statusModal && (
          <div className="space-y-4">
            {statusModal.mode === 'single' && statusModal.row && (
              <p className="text-sm">
                Pedido <b>#{statusModal.row.number}</b> · Cliente: <b>{statusModal.row.customer_name || '-'}</b>
              </p>
            )}
            {statusModal.mode === 'selected' && (
              <p className="text-sm">
                Os <b>{selected.size}</b> pedido(s) selecionado(s) serão movidos para o status escolhido abaixo.
              </p>
            )}
            {statusModal.mode === 'by_stage' && (
              <>
                <p className="text-sm text-[color:var(--sll-b-tx-400)]">
                  Nenhum pedido marcado. Escolha o status de origem para mover todos os pedidos dele para o novo status:
                </p>
                <SllField label="Mover pedidos que estão em">
                  <select
                    value={statusFromId}
                    onChange={(e) => setStatusFromId(e.target.value)}
                    className={sllFieldCls + ' cursor-pointer'}
                  >
                    <option value="">Selecione o status de origem...</option>
                    {orderStatuses.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({isStatusCountsLoading ? '—' : (statusCounts[s.id] ?? 0)})
                      </option>
                    ))}
                  </select>
                </SllField>
              </>
            )}

            <div className="space-y-2">
              <div className="text-xs font-bold text-[color:var(--sll-text-muted)]">Novo status</div>
              {orderStatuses.length > 0 ? (
                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {orderStatuses.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedStatusId(s.id)}
                      className={optionCls(selectedStatusId === s.id) + ' !py-2.5'}
                    >
                      <OrderStatusTag name={s.name} tone={s.tone} colorHex={s.color_hex} />
                      {selectedStatusId === s.id && (
                        <span className="text-xs font-bold text-[color:var(--sll-b-brand)]">Selecionado</span>
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[color:var(--sll-b-tx-400)]">Nenhum status ativo encontrado.</p>
              )}
            </div>

            <p className="text-xs text-[color:var(--sll-b-tx-400)]">
              Pedidos que não permitirem a transição (por tipo de entrega ou rastreio automático) serão ignorados automaticamente.
            </p>
          </div>
        )}
      </SllModal>

      <DispatchDialog row={dispatchRow} onClose={() => setDispatchRow(null)} onDone={() => void reload()} />
      {storeId && (
        <>
          <MeCartModal
          open={cartOpen}
          storeId={storeId}
          onClose={() => setCartOpen(false)}
          onChanged={setCartCount}
        />
          <UnifiedLabelsModal open={unifiedOpen} storeId={storeId} onClose={() => setUnifiedOpen(false)} />
          <PendingBatchesModal open={pendingOpen} onOpenChange={setPendingOpen} storeId={storeId} />
          <OrderDetailDialog
            storeId={storeId}
            orderId={detailOrderId}
            onClose={() => setDetailOrderId(null)}
            onChanged={() => void reload()}
          />
          <BatchDispatchModal
            open={batchOpen}
            onOpenChange={setBatchOpen}
            storeId={storeId}
            orderIds={[...selected]}
            onCompleted={() => { setSelected(new Set()); void reload(); }}
            onOpenUnifiedPrint={() => setUnifiedOpen(true)}
          />
        </>
      )}
    </div>
  );
}












