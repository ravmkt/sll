import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileText, Loader2, Printer, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllField, SllFilterBar, SllSearch, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllPeriodFilter, PERIOD_ALL, periodRange } from '@/components/sll/SllPeriodFilter';
import type { PeriodValue } from '@/components/sll/SllPeriodFilter';
import { SllPager, SllTable } from '@/components/sll/SllTable';
import type { SllColumn } from '@/components/sll/SllTable';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { ConfirmDangerModal } from '@/components/common/AppModal';
import { showError, showSuccess } from '@/utils/toast';
import OrderDetailDialog from '../components/OrderDetailDialog';
import OrderStatusBadge from '../components/OrderStatusBadge';
import OrderStatusTag, { resolveOrderStatus } from '../components/OrderStatusTag';
import { listOrderStatuses } from '../services/orderStatuses';
import type { OrderStatus } from '../services/orderStatuses';
import OrderStatusDialog from '../components/OrderStatusDialog';
import ReopenOrderDialog from '../components/ReopenOrderDialog';
import { NotaDetailModal, NotaRegisterModal, StatusBadge } from '../components/NotasModals';
import type { NfOrderPrefill } from '../components/NotasModals';
import { NF_STATUS_LABEL, activeNotasByOrder, fmtNumber } from '../services/notas';
import type { NfNota } from '../services/notas';
import ChannelFavicon, { resolveChannelKey } from '../components/ChannelFavicon';
import { useGestorAccess } from '../hooks/useGestorAccess';
import { useSellerOnly } from '@/hooks/useSellerOnly';
import {
  FULFILLMENT_LABEL, PAGE_SIZE, brl, customerName, fmtDate, fulfillmentOf, listOrders, orderFacets, pick,
} from '../services/pedidos';
import type { Row } from '../services/pedidos';
import { buildOrdersHtml, deleteOrders, fetchDetails } from '../services/pedidosBulk';
import type { PrintMode } from '../services/pedidosBulk';

const act =
  'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-[color:var(--sll-b-brand-soft)] hover:text-[color:var(--sll-b-brand)]';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]';
const actDone =
  'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-emerald-600 transition-colors hover:bg-emerald-50 dark:hover:bg-emerald-500/10';

function ChannelCell({ value }: { value: string | null }) {
  const raw = String(value || '').trim();
  if (!raw) return <span className="text-slate-300">-</span>;
  const x = raw.toLowerCase();
  const key = resolveChannelKey(x);
  if (key === 'pdv') {
    const suffix = x === 'pdv' ? '' : raw.replace(/^pdv[-_\s]*/i, '').trim();
    return (
      <span className="inline-flex items-center justify-center">
        <ChannelFavicon
          channel="pdv"
          labelOverride={suffix ? `PDV · ${suffix}` : 'PDV'}
          size={20}
        />
      </span>
    );
  }
  if (key) {
    return (
      <span className="inline-flex items-center justify-center">
        <ChannelFavicon channel={key} size={20} />
      </span>
    );
  }
  return (
    <span className="inline-flex items-center justify-center">
      <ChannelFavicon channel={raw} labelOverride={raw} size={20} />
    </span>
  );
}

const ORIGIN_META: Record<string, { label: string; cls: string }> = {
  balcao: {
    label: 'Balcão',
    cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25',
  },
  whatsapp: {
    label: 'WhatsApp',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  },
  live: {
    label: 'Live',
    cls: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/25',
  },
  evento: {
    label: 'Evento',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25',
  },
  online: {
    label: 'Loja Online',
    cls: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
  },
  migracao: {
    label: 'Migrado',
    cls: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  },
};

function OriginCell({ r }: { r: Row }) {
  const srcMod = String(r.source_module ?? '').trim().toLowerCase();
  const rawOrigin = String(pick(r, 'origin', 'sale_origin') ?? '').trim().toLowerCase();
  const ch = String(r.channel ?? '').trim().toLowerCase();
  const isPdv = ch === 'pdv' || ch.startsWith('pdv-') || ch.startsWith('pdv ');

  const fromModule =
    srcMod === 'pdv_live' ? 'live'
    : srcMod === 'pdv_whatsapp' ? 'whatsapp'
    : srcMod === 'pdv_evento' ? 'evento'
    : srcMod === 'pdv' ? 'balcao'
    : (srcMod === 'migracao' || srcMod === 'bling' || srcMod === 'legado' || srcMod === 'tiny') ? 'migracao'
    : '';

  const key = fromModule || rawOrigin || (!isPdv && ch ? 'online' : 'balcao');
  const meta = ORIGIN_META[key] ?? {
    label: key ? key.charAt(0).toUpperCase() + key.slice(1) : 'Balcão',
    cls: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/25',
  };

  return (
    <span className={`inline-flex min-w-[5.25rem] items-center justify-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${meta.cls}`}>
      {meta.label}
    </span>
  );
}

const ORDER_PAGE_SIZES = [10, 20, 50, 100];

function OrderRefCell({ r }: { r: Row }) {
  return (
    <span className="font-bold whitespace-nowrap text-[color:var(--sll-p-text)]">
      #{pick(r, 'number', 'external_id')}
    </span>
  );
}

function DateStackCell({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-[color:var(--sll-b-tx-400)]">-</span>;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return <span className="text-[color:var(--sll-b-tx-400)]">-</span>;
  const dateStr = d.toLocaleDateString('pt-BR');
  const timeStr = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="flex flex-col items-center leading-tight whitespace-nowrap">
      <span className="text-xs font-semibold text-[color:var(--sll-p-text)]">{dateStr}</span>
      <span className="text-[11px] text-[color:var(--sll-b-tx-400)]">{timeStr}</span>
    </div>
  );
}

function ShippingCell({ r }: { r: Row }) {
  const provider = String(r.shipping_provider ?? '').trim();
  const service = String(r.shipping_service ?? '').trim();
  const cost = Number(r.shipping_cost ?? 0);
  const label = [provider, service].filter(Boolean).join(' · ');
  const sub = 'text-[11px] text-[color:var(--sll-b-tx-400)]';
  const main = 'text-xs font-semibold text-slate-700 dark:text-slate-200';
  if (/retir/i.test(service) || /retir/i.test(provider)) {
    return <div className="flex justify-center"><span className={main}>Retirada</span></div>;
  }
  if (r.free_shipping) {
    return (
      <div className="flex flex-col items-center text-center leading-tight">
        <div className={main}>Frete grátis</div>
        {label && <div className={sub}>{label}</div>}
      </div>
    );
  }
  if (!label && cost <= 0) return <div className="flex justify-center"><span className="text-slate-300">-</span></div>;
  return (
    <div className="flex flex-col items-center text-center leading-tight">
      <div className={main}>{label || 'Frete'}</div>
      {cost > 0 && <div className={sub}>{brl(cost)}</div>}
    </div>
  );
}
export default function OrdersPage() {
  const { can: allow } = useGestorAccess();
  const { storeId, loading: lojaLoading } = useLoja();
  const canEdit = allow('pedidos', 'editar');
  const { isSeller, loading: sellerLoading } = useSellerOnly();
  const canDelete = allow('pedidos', 'excluir') && !isSeller && !sellerLoading;
  const canSeeNf = allow('notas_fiscais', 'ver');
  const canCreateNf = allow('notas_fiscais', 'criar');

  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [fulfillment, setFulfillment] = useState('');
  const [channel, setChannel] = useState('');
  const [period, setPeriod] = useState<PeriodValue>(PERIOD_ALL);
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({ key: 'data', dir: 'desc' });
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZE);
  const [channels, setChannels] = useState<string[]>([]);
  const [detail, setDetail] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [statusIds, setStatusIds] = useState<string[] | null>(null);
  const [nfQueue, setNfQueue] = useState<{ items: NfOrderPrefill[]; index: number; skipped: number } | null>(null);
  const [nfBusy, setNfBusy] = useState(false);
  const [nfNotes, setNfNotes] = useState<Map<string, NfNota>>(new Map());
  const [nfDetail, setNfDetail] = useState<string | null>(null);
  const [nfTick, setNfTick] = useState(0);
  const [printing, setPrinting] = useState(false);
  const [printIds, setPrintIds] = useState<string[] | null>(null);
  const [printMode, setPrintMode] = useState<PrintMode>('page');
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [reopenRow, setReopenRow] = useState<{ id: string; label: string } | null>(null);
  const [statuses, setStatuses] = useState<OrderStatus[]>([]);

  const range = useMemo(() => periodRange(period), [period]);

  useEffect(() => {
    const t = setTimeout(() => { setQuery(search); setPage(0); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!storeId) return;
    orderFacets(storeId).then((f) => setChannels(f.channel)).catch(() => undefined);
    listOrderStatuses(storeId).then(setStatuses).catch(() => undefined);
  }, [storeId]);

  useEffect(() => { setSelected(new Set()); }, [query, fulfillment, channel, range.from, range.to]);

  const reload = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const r = await listOrders(storeId, { search: query, payment: '', fulfillment, channel, page, pageSize, sort: sort.key, dir: sort.dir, from: range.from, to: range.to });
      setRows(r.rows);
      setTotal(r.total);
    } catch (e) {
      console.error('[Gestor]', e);
      showError(e instanceof Error && e.message ? `Erro ao carregar pedidos: ${e.message}` : 'Erro ao carregar pedidos.');
    } finally {
      setLoading(false);
    }
  }, [storeId, query, fulfillment, channel, page, pageSize, sort, range.from, range.to]);

  useEffect(() => { if (!lojaLoading) void reload(); }, [lojaLoading, reload]);

  useEffect(() => {
    if (!storeId || !canSeeNf || rows.length === 0) { setNfNotes(new Map()); return; }
    let alive = true;
    activeNotasByOrder(storeId, rows.map((r) => r.id as string))
      .then((m) => { if (alive) setNfNotes(m); })
      .catch(() => { if (alive) setNfNotes(new Map()); });
    return () => { alive = false; };
  }, [storeId, rows, canSeeNf, nfTick]);

  const startNf = async (ids: string[]) => {
    if (!storeId || nfBusy) return;
    setNfBusy(true);
    try {
      const [details, existing] = await Promise.all([fetchDetails(ids), activeNotasByOrder(storeId, ids)]);
      const items: NfOrderPrefill[] = details
        .filter((d) => !d.order.canceled_at && !existing.has(d.order.id))
        .map((d) => ({
          id: d.order.id as string,
          label: `#${pick(d.order, 'number', 'external_id') ?? ''}`,
          name: customerName(d.order, d.customer),
          document: String(pick(d.customer, 'document', 'cpf', 'cnpj') ?? ''),
          total: Number(d.order.total || 0),
          channel: String(d.order.channel || ''),
        }));
      const skipped = ids.length - items.length;
      if (items.length === 0) { showError('Nenhum pedido elegível: todos estão cancelados ou já têm nota fiscal.'); return; }
      setNfQueue({ items, index: 0, skipped });
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setNfBusy(false);
    }
  };

  const nextNf = () =>
    setNfQueue((q) => (q && q.index + 1 < q.items.length ? { ...q, index: q.index + 1 } : null));

  const pages = Math.max(1, Math.ceil(total / pageSize));

  const pageIds = rows.map((r) => r.id as string);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const someOnPage = pageIds.some((id) => selected.has(id));
  const toggleRow = (id: string) =>
    setSelected((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const togglePage = () =>
    setSelected((p) => {
      const n = new Set(p);
      if (allOnPage) pageIds.forEach((id) => n.delete(id)); else pageIds.forEach((id) => n.add(id));
      return n;
    });

  const needSelection = () => {
    if (selected.size === 0) { showError('Marque ao menos um pedido na lista.'); return true; }
    return false;
  };

  // "Alterar status" com pedido cancelado selecionado abre o modal de reabertura
  const openStatusFromSelection = () => {
    if (needSelection()) return;
    const ids = [...selected];
    const canceled = rows.filter((r) => selected.has(r.id) && r.canceled_at);
    if (canceled.length === 0) { setStatusIds(ids); return; }
    if (canceled.length !== ids.length) {
      showError('Selecione só pedidos cancelados (para reabrir) ou só pedidos ativos (para alterar o status).');
      return;
    }
    if (canceled.length > 1) { showError('Reabra um pedido cancelado por vez.'); return; }
    const r = canceled[0];
    setReopenRow({ id: r.id, label: '#' + String(pick(r, 'number', 'external_id') ?? '') });
  };

  const printOrders = async (ids: string[], mode: PrintMode = 'page') => {
    const w = window.open('', '_blank');
    if (!w) { showError('Libere os pop-ups para imprimir.'); return; }
    w.document.write('<p style="font-family:Arial;padding:24px">Preparando impressão...</p>');
    setPrinting(true);
    try {
      const list = await fetchDetails(ids);
      if (list.length === 0) throw new Error('Não foi possível carregar os pedidos para impressão.');
      w.document.open();
      w.document.write(buildOrdersHtml(list, mode));
      w.document.close();
      w.focus();
      w.print();
    } catch (e) {
      w.close();
      showError((e as Error).message);
    } finally {
      setPrinting(false);
    }
  };

  const requestPrint = (ids: string[]) => {
    if (ids.length > 1) { setPrintMode('page'); setPrintIds(ids); } else void printOrders(ids);
  };

  const confirmDelete = async () => {
    if (!deleteIds?.length || !canDelete) { setDeleteIds(null); return; }
    setDeleting(true);
    try {
      const n = await deleteOrders(deleteIds);
      showSuccess(`${n} pedido(s) excluído(s).`);
      setSelected((p) => { const s = new Set(p); deleteIds.forEach((id) => s.delete(id)); return s; });
      const wasLastPage = rows.length <= deleteIds.length && page > 0;
      setDeleteIds(null);
      if (wasLastPage) setPage((p) => p - 1); else await reload();
    } catch (e) {
      showError((e as Error).message);
      setDeleteIds(null);
    } finally {
      setDeleting(false);
    }
  };

  const slot = 'flex h-8 w-8 items-center justify-center';
  const H = (t: string) => <div className="w-full text-center">{t}</div>;

  const onSort = (key: string) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'cli' || key === 'canal' || key === 'origem' || key === 'status' ? 'asc' : 'desc' },
    );
    setPage(0);
  };

  const sortedRows = useMemo(() => {
    const mul = sort.dir === 'asc' ? 1 : -1;
    const statusText = (r: Row) => {
      const stage = fulfillmentOf(r);
      const st = resolveOrderStatus(r, statuses, stage);
      return st ? st.name : stage;
    };
    const freteVal = (r: Row) =>
      [r.shipping_provider, r.shipping_service, r.free_shipping ? 'gratis' : ''].filter(Boolean).join(' ').toLowerCase();
    const totalVal = (r: Row) =>
      Number(r.paid_total ?? (Number(r.total || 0) + Number(r.interest_total || 0)));

    return [...rows].sort((a, b) => {
      switch (sort.key) {
        case 'num': {
          const na = Number(pick(a, 'number', 'external_id') ?? 0);
          const nb = Number(pick(b, 'number', 'external_id') ?? 0);
          if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return (na - nb) * mul;
          return String(pick(a, 'number', 'external_id') ?? '').localeCompare(String(pick(b, 'number', 'external_id') ?? ''), 'pt-BR', { numeric: true }) * mul;
        }
        case 'data': {
          const da = new Date(String(pick(a, 'created_at', 'ordered_at') ?? 0)).getTime() || 0;
          const db = new Date(String(pick(b, 'created_at', 'ordered_at') ?? 0)).getTime() || 0;
          return (da - db) * mul;
        }
        case 'cli':
          return customerName(a, a.customer).localeCompare(customerName(b, b.customer), 'pt-BR') * mul;
        case 'canal':
          return String(a.channel ?? '').localeCompare(String(b.channel ?? ''), 'pt-BR') * mul;
        case 'origem':
          return String(a.source_module ?? pick(a, 'origin', 'sale_origin') ?? '').localeCompare(String(b.source_module ?? pick(b, 'origin', 'sale_origin') ?? ''), 'pt-BR') * mul;
        case 'status':
          return statusText(a).localeCompare(statusText(b), 'pt-BR') * mul;
        case 'frete':
          return freteVal(a).localeCompare(freteVal(b), 'pt-BR') * mul;
        case 'total':
          return (totalVal(a) - totalVal(b)) * mul;
        case 'nf': {
          const nfa = nfNotes.get(a.id)?.status ?? '';
          const nfb = nfNotes.get(b.id)?.status ?? '';
          return nfa.localeCompare(nfb, 'pt-BR') * mul;
        }
        default:
          return 0;
      }
    });
  }, [rows, sort, statuses, nfNotes]);

  const columns: SllColumn<Row>[] = [
    {
      key: 'sel', align: 'center', className: 'w-10',
      header: (
        <label className="flex cursor-pointer items-center justify-center p-1" title="Selecionar todos desta página">
          <input type="checkbox" className={checkCls} checked={allOnPage} ref={(el) => { if (el) el.indeterminate = someOnPage && !allOnPage; }} onChange={togglePage} />
        </label>
      ),
      render: (r) => (
        <label className="flex cursor-pointer items-center justify-center p-1" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" className={checkCls} checked={selected.has(r.id)} onChange={() => toggleRow(r.id)} />
        </label>
      ),
    },
    { key: 'num', sortKey: 'num', header: 'Pedido', align: 'center', className: 'w-20', render: (r) => <OrderRefCell r={r} /> },
    { key: 'data', sortKey: 'data', header: 'Data', align: 'center', className: 'w-24', render: (r) => <DateStackCell value={pick(r, 'created_at', 'ordered_at')} /> },
    { key: 'cli', sortKey: 'cli', header: 'Nome', align: 'left', className: 'min-w-[11rem]', render: (r) => <span className="block truncate text-sm font-semibold text-[color:var(--sll-p-text)]" title={customerName(r, r.customer)}>{customerName(r, r.customer)}</span> },
    { key: 'canal', sortKey: 'canal', header: 'Canal', align: 'center', className: 'w-16', render: (r) => <ChannelCell value={r.channel} /> },
    { key: 'origem', sortKey: 'origem', header: 'Origem', align: 'center', className: 'w-28', render: (r) => <OriginCell r={r} /> },
    {
      key: 'status', sortKey: 'status', header: 'Status', align: 'center',
      render: (r) => {
        const stage = fulfillmentOf(r);
        const st = resolveOrderStatus(r, statuses, stage);
        if (st) return <OrderStatusTag name={st.name} tone={st.tone} colorHex={st.color_hex} />;
        return <OrderStatusBadge status={stage} pickup={r.shipping_service === undefined ? undefined : /retir/i.test(String(r.shipping_service ?? ''))} />;
      },
    },
    { key: 'frete', sortKey: 'frete', header: 'Frete', align: 'center', render: (r) => <ShippingCell r={r} /> },
    { key: 'total', sortKey: 'total', header: 'Total', align: 'center', render: (r) => <span className="font-mono font-bold" title={Number(r.interest_total || 0) > 0 ? `Inclui ${brl(r.interest_total)} de juros` : undefined}>{brl(Number(r.paid_total ?? (Number(r.total || 0) + Number(r.interest_total || 0))))}</span> },
    {
      key: 'nf', sortKey: 'nf', header: 'NF', align: 'center', className: 'w-28',
      render: (r) => {
        const nf = nfNotes.get(r.id);
        if (!nf) return <span className="text-slate-300">-</span>;
        return (
          <button type="button" title="Abrir nota fiscal" aria-label="Abrir nota fiscal" onClick={(e) => { e.stopPropagation(); setNfDetail(nf.id); }} className="cursor-pointer rounded-full transition-opacity hover:opacity-80">
            <StatusBadge s={nf.status} />
          </button>
        );
      },
    },
    {
      key: 'acoes', header: H('Ações'), align: 'center', className: 'w-44',
      render: (r) => (
        <div className="grid grid-cols-[repeat(4,2rem)] justify-center gap-1" onClick={(e) => e.stopPropagation()}>
          <span className={slot}>
            <button type="button" title="Imprimir pedido" aria-label="Imprimir pedido" onClick={() => void printOrders([r.id])} className={act}><Printer size={16} /></button>
          </span>
          <span className={slot}>
            {nfNotes.get(r.id) ? (
                  canSeeNf && (
                    <button
                      type="button"
                      title={`Nota fiscal ${fmtNumber(nfNotes.get(r.id)!)} (${NF_STATUS_LABEL[nfNotes.get(r.id)!.status]})`}
                      aria-label="Ver nota fiscal"
                      onClick={() => setNfDetail(nfNotes.get(r.id)!.id)}
                      className={actDone}
                    ><FileText size={16} /></button>
                  )
                ) : (
                  canCreateNf && !r.canceled_at && (
                    <button type="button" title="Registrar nota fiscal" aria-label="Registrar nota fiscal" onClick={() => void startNf([r.id])} className={act}><FileText size={16} /></button>
                  )
                )}
          </span>
          <span className={slot}>
            {canEdit && r.canceled_at && (
              <button
                type="button"
                title="Reabrir pedido"
                aria-label="Reabrir pedido"
                onClick={() => setReopenRow({ id: r.id, label: '#' + String(pick(r, 'number', 'external_id') ?? '') })}
                className={act}
              ><RotateCcw size={16} /></button>
            )}
            {canEdit && !r.canceled_at && (
              <button type="button" title="Alterar status" aria-label="Alterar status" onClick={() => setStatusIds([r.id])} className={act}><RefreshCw size={16} /></button>
            )}
          </span>
          <span className={slot}>
            {canDelete && (
              <button
                type="button"
                title="Excluir pedido"
                aria-label="Excluir pedido"
                onClick={() => setDeleteIds([r.id])}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
              >
                <Trash2 size={16} />
              </button>
            )}
          </span>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Pedidos</h1>
          <p className="text-sm text-slate-500">Todos os canais em uma lista.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={printing} onClick={() => { if (!needSelection()) requestPrint([...selected]); }} className={sllBtnGhost}>
            {printing ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />} Imprimir selecionados
          </button>
          {canCreateNf && (
            <button type="button" disabled={nfBusy} onClick={() => { if (!needSelection()) void startNf([...selected]); }} className={sllBtnGhost}>
              {nfBusy ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />} Registrar nota fiscal
            </button>
          )}
          {canEdit && (
            <button type="button" onClick={openStatusFromSelection} className={sllBtnPrimary}>
              <RefreshCw size={16} /> Alterar status
            </button>
          )}
        </div>
      </div>

      <SllFilterBar>
        <SllSearch value={search} onChange={setSearch} placeholder="Número, cliente, e-mail ou SKU" />
        <SllPeriodFilter value={period} onChange={(v) => { setPeriod(v); setPage(0); }} />
        <SllField label="Status" className="w-48">
          <select value={fulfillment} onChange={(e) => { setFulfillment(e.target.value); setPage(0); }} className={sllFieldCls + ' cursor-pointer'}>
            <option value="">Todos os status</option>
            {Object.entries(FULFILLMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </SllField>
        <SllField label="Canal" className="w-44">
          <select value={channel} onChange={(e) => { setChannel(e.target.value); setPage(0); }} className={sllFieldCls + ' cursor-pointer'}>
            <option value="">Todos os canais</option>
            {channels.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </SllField>
      </SllFilterBar>

      <div
        aria-live="polite"
        className={`flex h-11 items-center justify-between gap-2 rounded-xl border px-4 text-sm ${
          selected.size > 0
            ? 'border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)]'
            : 'border-[color:var(--sll-b-card-bd)] text-[color:var(--sll-b-tx-400)]'
        }`}
      >
        {selected.size > 0 ? (
          <>
            <span><b>{selected.size}</b> pedido(s) selecionado(s)</span>
            <button type="button" onClick={() => setSelected(new Set())} className="cursor-pointer font-semibold text-[color:var(--sll-b-brand)] hover:underline">Limpar seleção</button>
          </>
        ) : (
          <span>Nenhum pedido selecionado</span>
        )}
      </div>

      <SllTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        sort={sort}
        onSort={onSort}
        onRowClick={(r) => setDetail(r.id)}
        loading={loading}
        empty="Nenhum pedido encontrado."
        minWidth="64rem"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-xs font-medium text-[color:var(--sll-b-tx-400)]">
          Linhas por página
          <div className="w-24">
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(0);
              }}
              className={sllFieldCls + ' cursor-pointer'}
            >
              {ORDER_PAGE_SIZES.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </div>
        </label>
        <SllPager page={page} pages={pages} total={total} noun="pedido(s)" onPage={setPage} />
      </div>

      {storeId && <OrderDetailDialog storeId={storeId} orderId={detail} onClose={() => setDetail(null)} onChanged={() => void reload()} />}

      <ReopenOrderDialog
        storeId={storeId ?? ''}
        orderId={reopenRow?.id ?? null}
        label={reopenRow?.label ?? ''}
        onClose={() => setReopenRow(null)}
        onDone={() => { void reload(); }}
      />

      <OrderStatusDialog ids={statusIds} onClose={() => setStatusIds(null)} onDone={() => { setSelected(new Set()); void reload(); }} />

      <ConfirmDangerModal
        open={!!deleteIds}
        title={deleteIds && deleteIds.length > 1 ? 'EXCLUIR PEDIDOS' : 'EXCLUIR PEDIDO'}
        itemName={
          deleteIds && deleteIds.length === 1
            ? `Pedido #${pick(rows.find((r) => r.id === deleteIds[0]) ?? {}, 'number', 'external_id') ?? ''}`
            : `${deleteIds?.length ?? 0} pedidos`
        }
        message={'Esta ação é irreversível. ' + (deleteIds && deleteIds.length > 1 ? 'Os pedidos e seus itens serão removidos permanentemente.' : 'O pedido e seus itens serão removidos permanentemente.') + ' O estoque não é devolvido: se o pedido já baixou estoque, cancele-o antes de excluir.'}
        busy={deleting}
        onClose={() => { if (!deleting) setDeleteIds(null); }}
        onConfirm={() => void confirmDelete()}
      />

      <SllModal
        open={!!printIds}
        onOpenChange={(o) => { if (!o) setPrintIds(null); }}
        title="Imprimir pedidos"
        size="md"
        footer={(
          <>
            <button type="button" onClick={() => setPrintIds(null)} className={sllBtnGhost}>Cancelar</button>
            <button
              type="button"
              onClick={() => { const ids = printIds ?? []; setPrintIds(null); void printOrders(ids, printMode); }}
              className={sllBtnPrimary}
            >
              <Printer size={16} /> Imprimir
            </button>
          </>
        )}
      >
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">
          Como imprimir os <strong>{printIds?.length ?? 0}</strong> pedidos selecionados?
        </p>
        <div className="space-y-2">
          {([
            { key: 'page', label: 'Uma por folha', hint: 'Cada pedido começa em uma folha nova.' },
            { key: 'flow', label: 'Corrido', hint: 'Os pedidos seguem um após o outro, aproveitando a folha.' },
          ] as { key: PrintMode; label: string; hint: string }[]).map((o) => (
            <button
              key={o.key}
              type="button"
              onClick={() => setPrintMode(o.key)}
              className={`flex w-full cursor-pointer items-center justify-between rounded-xl border bg-white px-4 py-3 text-left transition dark:bg-slate-800 ${
                printMode === o.key
                  ? 'border-[color:var(--sll-b-brand)] ring-2 ring-[color:var(--sll-b-brand-soft)]'
                  : 'border-slate-200 hover:border-[color:var(--sll-b-brand)] dark:border-slate-700'
              }`}
            >
              <span>
                <span className="block text-sm font-bold text-slate-800 dark:text-white">{o.label}</span>
                <span className="block text-xs text-slate-500">{o.hint}</span>
              </span>
              {printMode === o.key && <span className="text-xs font-bold text-[color:var(--sll-b-brand)]">Selecionado</span>}
            </button>
          ))}
        </div>
      </SllModal>

      {nfQueue && storeId && (
        <NotaRegisterModal
          key={nfQueue.items[nfQueue.index].id}
          storeId={storeId}
          order={nfQueue.items[nfQueue.index]}
          step={`Pedido ${nfQueue.index + 1} de ${nfQueue.items.length}${nfQueue.skipped ? ` · ${nfQueue.skipped} ignorado(s) (cancelado ou já com nota)` : ''}`}
          onSaved={() => setNfTick((n) => n + 1)}
          onNext={nextNf}
          onSkip={nfQueue.index < nfQueue.items.length - 1 ? nextNf : undefined}
          onClose={() => setNfQueue(null)}
        />
      )}

      {nfDetail && (
        <NotaDetailModal
          notaId={nfDetail}
          canEdit={allow('notas_fiscais', 'editar')}
          onClose={() => setNfDetail(null)}
          onChanged={() => setNfTick((n) => n + 1)}
        />
      )}
    </div>
  );
}




