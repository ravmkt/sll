import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Factory, Layers, Printer, StickyNote, Truck } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllField, SllFilterBar, SllSearch, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllPager, SllTable } from '@/components/sll/SllTable';
import type { SllColumn } from '@/components/sll/SllTable';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import ChannelFavicon, { normChannel } from '../components/ChannelFavicon';
import DispatchDialog from '../components/DispatchDialog';
import { brl, fmtDate } from '../services/pedidos';
import {
  EXP_PAGE_SIZE, advanceOrders, cityUf, listExpedicao,
} from '../services/expedicao';
import type { AdvanceStatus, ExpRow, Stage } from '../services/expedicao';
import { buildPrintHtml } from '../services/expedicaoPrint';
import type { PrintDoc, PrintPaper } from '../services/expedicaoPrint';
import { useGestorAccess } from '../hooks/useGestorAccess';

const STAGE_LABEL: Record<Stage, string> = {
  pending: 'A separar',
  production: 'Produção',
  separating: 'Separação',
  ready: 'Prontos',
  shipped: 'Enviados',
  out_for_delivery: 'Saiu para entrega',
  delivered: 'Entregues',
  completed: 'Finalizados',
};

const GROUPS: { key: string; label: string; stages: Stage[] }[] = [
  { key: 'new', label: 'Novos', stages: ['pending'] },
  { key: 'prod', label: 'Produção / Separação', stages: ['production', 'separating'] },
  { key: 'ready', label: 'Prontos para envio', stages: ['ready'] },
  { key: 'sent', label: 'Despachados', stages: ['shipped', 'out_for_delivery', 'delivered'] },
  { key: 'done', label: 'Finalizados', stages: ['completed'] },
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
    { label: 'Marcar como pronto', to: 'ready' },
    { label: 'Marcar como entregue', to: 'delivered' },
  ],
  ready: [
    { label: 'Voltar para separação', to: 'separating' },
    { label: 'Marcar como entregue', to: 'delivered' },
  ],
  shipped: [
    { label: 'Saiu para entrega', to: 'out_for_delivery' },
    { label: 'Marcar como entregue', to: 'delivered' },
  ],
  out_for_delivery: [{ label: 'Marcar como entregue', to: 'delivered' }],
};

const DISPATCH_STAGES: Stage[] = ['pending', 'production', 'separating', 'ready', 'shipped', 'out_for_delivery'];
const ALERT_STAGES: Stage[] = ['pending', 'production', 'separating', 'ready'];
const PRINT_PREF = 'sll.gestor.exp.print';

const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]';
const act =
  'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] transition-colors hover:bg-[color:var(--sll-b-brand-soft)] hover:text-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-50';
const rowBtn =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-50';
const rowBtnPrimary = rowBtn + ' bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]';
const rowBtnGhost =
  rowBtn + ' border border-[color:var(--sll-b-brand-border)] text-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]';

const pillCls = (on: boolean) =>
  'inline-flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition ' +
  (on
    ? 'bg-[color:var(--sll-b-brand)] text-white'
    : 'border border-[color:var(--sll-b-brand-border)] text-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]');
const chipCls = (on: boolean) =>
  'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition ' +
  (on
    ? 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)] ring-1 ring-[color:var(--sll-b-brand-border)]'
    : 'text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-b-brand-soft)]');
const countCls = (on: boolean) =>
  'rounded-full px-1.5 text-xs font-bold ' + (on ? 'bg-white/25 text-white' : 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]');
const optionCls = (on: boolean) =>
  'flex w-full cursor-pointer items-center justify-between rounded-xl border bg-[color:var(--sll-b-bg-0)] px-4 py-3 text-left transition ' +
  (on
    ? 'border-[color:var(--sll-b-brand)] ring-2 ring-[color:var(--sll-b-brand-soft)]'
    : 'border-[color:var(--sll-b-card-bd)] hover:border-[color:var(--sll-b-brand)]');

const H = (t: string) => <div className="w-full text-center">{t}</div>;

const hoursSince = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? (Date.now() - t) / 3.6e6 : null;
};
const ageLabel = (h: number): string => (h < 1 ? 'agora' : h < 24 ? `há ${Math.floor(h)}h` : `há ${Math.floor(h / 24)}d`);

const carrierOf = (r: ExpRow): string => {
  if (r.kind === 'counter') return 'Balcão';
  if (r.kind === 'pickup') return 'Retirada na loja';
  return r.shipping_provider || r.shipping_service || 'Sem transportadora';
};

const dupKey = (r: ExpRow): string | null => {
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

export default function ExpedicaoPage() {
  const { can: allow } = useGestorAccess();
  const { storeId, loading: lojaLoading } = useLoja();
  const [stage, setStage] = useState<Stage>('pending');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<ExpRow[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Partial<Record<Stage, number>>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dispatchRow, setDispatchRow] = useState<ExpRow | null>(null);
  const [carrier, setCarrier] = useState('');
  const [printOpen, setPrintOpen] = useState(false);
  const [printDoc, setPrintDoc] = useState<PrintDoc>(() => loadPrintPref().doc);
  const [printPaper, setPrintPaper] = useState<PrintPaper>(() => loadPrintPref().paper);

  const searchBox = useRef<HTMLDivElement>(null);
  const scanRef = useRef<string | null>(null);
  const scanHandler = useRef<(r: ExpRow) => void>(() => undefined);

  const canEdit = allow('expedicao', 'editar');

  useEffect(() => {
    const t = setTimeout(() => { setQuery(search); setPage(0); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => { setCarrier(''); }, [stage]);

  const reload = useCallback(async (silent = false) => {
    if (!storeId) { setLoading(false); return; }
    if (!silent) setLoading(true);
    try {
      const r = await listExpedicao(storeId, stage, query, page);
      setRows(r.rows);
      setTotal(r.total);
      setCounts(r.counts || {});
      setSelected((prev) => (silent ? new Set([...prev].filter((id) => r.rows.some((x) => x.id === id))) : new Set()));
      if (scanRef.current) {
        const q = scanRef.current;
        scanRef.current = null;
        const hit = r.rows.find((x) => String(x.number) === q);
        if (hit) scanHandler.current(hit);
      }
    } catch (e) {
      console.error('[Gestor]', e);
      if (!silent) showError('Erro ao carregar a expedição.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [storeId, stage, query, page]);

  useEffect(() => { if (!lojaLoading) void reload(); }, [lojaLoading, reload]);

  // contadores quase em tempo real: a cada 60 s e ao voltar para a aba
  useEffect(() => {
    if (lojaLoading) return;
    const tick = () => { if (document.visibilityState === 'visible' && !dispatchRow && !printOpen) void reload(true); };
    const id = setInterval(tick, 60000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [lojaLoading, reload, dispatchRow, printOpen]);

  // atalhos: "/" foca a busca, Esc limpa a selecao
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
      if (e.key === '/' && !typing) {
        e.preventDefault();
        searchBox.current?.querySelector('input')?.focus();
      } else if (e.key === 'Escape' && !typing && !dispatchRow && !printOpen) {
        setSelected(new Set());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatchRow, printOpen]);

  const carriers = useMemo(() => [...new Set(rows.map(carrierOf))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [rows]);
  const visible = useMemo(() => (carrier ? rows.filter((r) => carrierOf(r) === carrier) : rows), [rows, carrier]);

  const dups = useMemo(() => {
    const m = new Map<string, ExpRow[]>();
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

  const toggle = (id: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const toggleAll = () => setSelected(allChecked ? new Set() : new Set(pageIds));

  async function advance(status: AdvanceStatus, ids: string[] = [...selected]) {
    if (ids.length === 0) { showError('Marque ao menos um pedido na lista.'); return; }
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

  const handleScan = (r: ExpRow) => {
    if (canEdit && r.kind === 'shipping' && DISPATCH_STAGES.includes(stage)) setDispatchRow(r);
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

  const rowAction = (r: ExpRow) => {
    if (!canEdit) return null;
    if (r.kind !== 'shipping') {
      if (stage === 'pending') {
        return <button type="button" disabled={busy} onClick={() => void advance('separating', [r.id])} className={rowBtnPrimary}>Iniciar separação</button>;
      }
      if (stage === 'separating' || stage === 'ready') {
        return <button type="button" disabled={busy} onClick={() => void advance('delivered', [r.id])} className={rowBtnPrimary}>Marcar como entregue</button>;
      }
      return null;
    }
    if (!DISPATCH_STAGES.includes(stage)) return null;
    const editing = stage === 'shipped' || stage === 'out_for_delivery';
    return (
      <button type="button" onClick={() => setDispatchRow(r)} className={editing ? rowBtnGhost : rowBtnPrimary}>
        <Truck size={14} /> {editing ? 'Editar envio' : 'Despachar'}
      </button>
    );
  };

  const columns: SllColumn<ExpRow>[] = [
    {
      key: 'sel', align: 'center', className: 'w-10',
      header: (
        <label className="flex cursor-pointer items-center justify-center p-1" title="Selecionar todos desta página">
          <input type="checkbox" className={checkCls} checked={allChecked} ref={(el) => { if (el) el.indeterminate = someChecked && !allChecked; }} onChange={toggleAll} />
        </label>
      ),
      render: (r) => (
        <label className="flex cursor-pointer items-center justify-center p-1" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" className={checkCls} checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Selecionar pedido ${r.number}`} />
        </label>
      ),
    },
    {
      key: 'num', header: H('Pedido'), align: 'center',
      render: (r) => {
        const h = ALERT_STAGES.includes(stage) ? hoursSince(r.paid_at || r.created_at) : null;
        const tone = h == null ? '' : h >= 48
          ? 'border-[color:var(--sll-danger)] text-[color:var(--sll-danger)]'
          : h >= 24
            ? 'border-[color:var(--sll-warning)] text-[color:var(--sll-warning)]'
            : 'border-[color:var(--sll-b-card-bd)] text-[color:var(--sll-b-tx-400)]';
        return (
          <div className="flex flex-col items-center gap-1">
            <span className="inline-flex items-center gap-1 font-bold text-[color:var(--sll-p-text)]">
              #{r.number}
              {r.internal_note && <span title={r.internal_note} className="text-[color:var(--sll-warning)]"><StickyNote size={14} /></span>}
            </span>
            {h != null && <span className={'rounded-full border px-2 py-0.5 text-[10px] font-bold ' + tone} title={fmtDate(r.paid_at || r.created_at)}>{ageLabel(h)}</span>}
            {h == null && <span className="text-[11px] text-[color:var(--sll-b-tx-400)]">{fmtDate(r.paid_at || r.created_at)}</span>}
          </div>
        );
      },
    },
    {
      key: 'cli', header: H('Cliente'), align: 'left',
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
    {
      key: 'itens', header: H('Itens'), align: 'left',
      render: (r) => {
        const qty = r.items.reduce((s, i) => s + Number(i.qty || 0), 0);
        const tip = r.items.map((i) => `${i.qty}x ${i.sku || i.name}`).join('\n');
        return (
          <div className="text-xs" title={tip}>
            <div className="font-bold text-[color:var(--sll-p-text)]">{r.items.length} item(ns) · {qty} un.</div>
            {r.items.slice(0, 2).map((i, idx) => (
              <div key={idx} className="text-[color:var(--sll-b-tx-400)]">{i.qty}x {i.sku || i.name}</div>
            ))}
            {r.items.length > 2 && <div className="text-[color:var(--sll-b-tx-400)]">+{r.items.length - 2}</div>}
          </div>
        );
      },
    },
    { key: 'canal', header: H('Canal'), align: 'center', className: 'w-16', render: (r) => <ChannelCell value={r.channel} /> },
    {
      key: 'envio', header: H('Frete'), align: 'center',
      render: (r) => {
        const auto = r.tracked && (stage === 'shipped' || stage === 'out_for_delivery');
        return (
          <div className="text-xs">
            <span className="inline-flex whitespace-nowrap rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-brand)]">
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
    { key: 'total', header: H('Total'), align: 'center', render: (r) => <span className="font-mono font-bold">{brl(r.total)}</span> },
    {
      key: 'acoes', header: H('Ações'), align: 'center', className: 'w-64',
      render: (r) => (
        <div className="flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
          <button type="button" title="Imprimir pedido" aria-label="Imprimir pedido" onClick={() => openPrint([r.id])} className={act}><Printer size={16} /></button>
          {canEdit && r.kind === 'shipping' && stage === 'pending' && (
            <button type="button" title="Mandar para produção" aria-label="Mandar para produção" disabled={busy} onClick={() => void advance('production', [r.id])} className={act}><Factory size={16} /></button>
          )}
          {rowAction(r)}
        </div>
      ),
    },
  ];

  const bulk = BULK_ACTIONS[stage] ?? [];
  const activeGroup = GROUPS.find((g) => g.stages.includes(stage)) ?? GROUPS[0];
  const groupCount = (stages: Stage[]) => stages.reduce((s, k) => s + (counts[k] ?? 0), 0);
  const visibleGroups = GROUPS.filter((g) => g.key !== 'done' || groupCount(g.stages) > 0 || stage === 'completed');

  return (
    <div className={'space-y-4 ' + (selected.size > 0 ? 'pb-20' : '')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Expedição</h1>
          <p className="text-sm text-[color:var(--sll-b-tx-400)]">
            Pedidos pagos e não cancelados. Atalhos: <b>/</b> busca · <b>Enter</b> com o número do pedido abre o despacho · <b>Esc</b> limpa a seleção.
          </p>
        </div>
        <button type="button" disabled={visible.length === 0} onClick={() => openPrint()} className={sllBtnGhost}>
          <Printer size={16} /> Imprimir{selected.size ? ` (${selected.size})` : ''}
        </button>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {visibleGroups.map((g) => {
            const on = activeGroup.key === g.key;
            return (
              <button
                key={g.key}
                type="button"
                className={pillCls(on)}
                onClick={() => { setStage(g.stages.includes(stage) ? stage : g.stages[0]); setPage(0); }}
              >
                {g.label} <span className={countCls(on)}>{groupCount(g.stages)}</span>
              </button>
            );
          })}
        </div>
        {activeGroup.stages.length > 1 && (
          <div className="flex flex-wrap gap-1">
            {activeGroup.stages.map((s) => (
              <button key={s} type="button" className={chipCls(stage === s)} onClick={() => { setStage(s); setPage(0); }}>
                {STAGE_LABEL[s]} <b>{counts[s] ?? 0}</b>
              </button>
            ))}
          </div>
        )}
      </div>

      <SllFilterBar>
        <div ref={searchBox} onKeyDown={onSearchKey} className="contents">
          <SllSearch value={search} onChange={setSearch} placeholder="Pedido, cliente, SKU ou rastreio (bipe e dê Enter)" />
        </div>
        <SllField label="Frete / transportadora" className="w-56">
          <select value={carrier} onChange={(e) => setCarrier(e.target.value)} className={sllFieldCls + ' cursor-pointer'}>
            <option value="">Todos</option>
            {carriers.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </SllField>
      </SllFilterBar>

      <SllTable
        columns={columns}
        rows={visible}
        rowKey={(r) => r.id}
        loading={loading}
        empty="Nenhum pedido nesta etapa."
        minWidth="68rem"
      />

      <SllPager page={page} pages={pages} total={total} noun="pedido(s)" onPage={setPage} />

      {selected.size > 0 && (
        <div className="fixed bottom-4 left-1/2 z-40 flex max-w-[95vw] -translate-x-1/2 flex-wrap items-center gap-2 rounded-2xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-bg-0)] px-4 py-2 shadow-lg">
          <span className="text-sm"><b>{selected.size}</b> selecionado(s)</span>
          <button type="button" onClick={() => openPrint()} className={sllBtnGhost}><Printer size={16} /> Imprimir</button>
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

      <DispatchDialog row={dispatchRow} onClose={() => setDispatchRow(null)} onDone={() => void reload()} />
    </div>
  );
}