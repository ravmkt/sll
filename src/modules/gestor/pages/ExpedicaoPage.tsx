import { useCallback, useEffect, useState } from 'react';
import { Loader2, Printer, Truck } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllFilterBar, SllSearch } from '@/components/sll/SllFilterBar';
import { SllPager, SllTable } from '@/components/sll/SllTable';
import type { SllColumn } from '@/components/sll/SllTable';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import DispatchDialog from '../components/DispatchDialog';
import { brl, fmtDate } from '../services/pedidos';
import {
  EXP_PAGE_SIZE, ExpRow, Stage, AdvanceStatus, advanceOrders, buildPickingHtml, cityUf, listExpedicao,
} from '../services/expedicao';
import { useGestorAccess } from '../hooks/useGestorAccess';

const STAGES: { key: Stage; label: string }[] = [
  { key: 'pending', label: 'A separar' },
  { key: 'production', label: 'Produção' },
  { key: 'separating', label: 'Separação' },
  { key: 'ready', label: 'Prontos' },
  { key: 'shipped', label: 'Enviados' },
  { key: 'out_for_delivery', label: 'Saiu para entrega' },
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

const PRINT_STAGES: Stage[] = ['pending', 'production', 'separating'];
const DISPATCH_STAGES: Stage[] = ['pending', 'production', 'separating', 'ready', 'shipped', 'out_for_delivery'];
const KIND_LABEL = { counter: 'Balcão', pickup: 'Retirada', shipping: '' } as const;

const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]';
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
const countCls = (on: boolean) =>
  'rounded-full px-1.5 text-xs font-bold ' + (on ? 'bg-white/25 text-white' : 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]');

const H = (t: string) => <div className="w-full text-center">{t}</div>;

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

  const canEdit = allow('expedicao', 'editar');

  useEffect(() => {
    const t = setTimeout(() => { setQuery(search); setPage(0); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const reload = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const r = await listExpedicao(storeId, stage, query, page);
      setRows(r.rows);
      setTotal(r.total);
      setCounts(r.counts || {});
      setSelected(new Set());
    } catch (e) {
      console.error('[Gestor]', e);
      showError('Erro ao carregar a expedição.');
    } finally {
      setLoading(false);
    }
  }, [storeId, stage, query, page]);

  useEffect(() => { if (!lojaLoading) void reload(); }, [lojaLoading, reload]);

  const pages = Math.max(1, Math.ceil(total / EXP_PAGE_SIZE));
  const pageIds = rows.map((r) => r.id);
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

  function print() {
    const list = rows.filter((r) => selected.has(r.id));
    const target = list.length ? list : rows;
    if (target.length === 0) return;
    const w = window.open('', '_blank');
    if (!w) { showError('Libere os pop-ups para imprimir.'); return; }
    w.document.write(buildPickingHtml(target));
    w.document.close();
    w.focus();
    w.print();
  }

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
        <Truck size={14} /> {editing ? 'Editar envio' : 'Enviar'}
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
      render: (r) => (
        <div>
          <span className="font-bold text-slate-800 dark:text-white">#{r.number}</span>
          <div className="text-xs text-slate-500">{r.channel || '-'}</div>
        </div>
      ),
    },
    { key: 'pago', header: H('Pago em'), align: 'center', render: (r) => <span className="text-slate-500">{fmtDate(r.paid_at || r.created_at)}</span> },
    { key: 'cli', header: H('Cliente'), align: 'left', render: (r) => <span className="text-sm font-semibold text-slate-800 dark:text-white">{r.customer_name || '-'}</span> },
    { key: 'dest', header: H('Destino'), align: 'center', render: (r) => <span className="text-slate-600 dark:text-slate-300">{r.kind === 'shipping' ? cityUf(r.address) : '-'}</span> },
    {
      key: 'itens', header: H('Itens'), align: 'left',
      render: (r) => {
        const qty = r.items.reduce((s, i) => s + Number(i.qty || 0), 0);
        return (
          <div className="text-xs">
            <div className="font-bold text-slate-800 dark:text-white">{qty} un.</div>
            {r.items.slice(0, 3).map((i, idx) => (
              <div key={idx} className="text-slate-500">{i.qty}x {i.sku || i.name}</div>
            ))}
            {r.items.length > 3 && <div className="text-slate-500">+{r.items.length - 3}</div>}
          </div>
        );
      },
    },
    {
      key: 'envio', header: H('Envio'), align: 'center',
      render: (r) => {
        const auto = r.tracked && (stage === 'shipped' || stage === 'out_for_delivery');
        return (
          <div className="text-xs">
            {r.kind !== 'shipping' && (
              <span className="inline-flex whitespace-nowrap rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-brand)]">
                {KIND_LABEL[r.kind]}
              </span>
            )}
            {r.kind === 'shipping' && <div className="font-semibold text-slate-700 dark:text-slate-200">{r.shipping_provider || r.shipping_service || '-'}</div>}
            {r.tracking_code && (
              r.tracking_url
                ? <a href={r.tracking_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-[color:var(--sll-b-brand)] underline">{r.tracking_code}</a>
                : <span className="text-slate-500">{r.tracking_code}</span>
            )}
            {auto && <div className="text-slate-500">Etapas seguem o rastreio</div>}
          </div>
        );
      },
    },
    { key: 'total', header: H('Total'), align: 'center', render: (r) => <span className="font-mono font-bold">{brl(r.total)}</span> },
    {
      key: 'acoes', header: H('Ações'), align: 'center', className: 'w-44',
      render: (r) => <div className="flex justify-center" onClick={(e) => e.stopPropagation()}>{rowAction(r)}</div>,
    },
  ];

  const bulk = BULK_ACTIONS[stage] ?? [];
  const visibleStages = STAGES.filter((s) => s.key !== 'completed' || (counts.completed ?? 0) > 0 || stage === 'completed');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Expedição</h1>
          <p className="text-sm text-slate-500">
            Pedidos pagos e não cancelados. Balcão e retirada: Separação → Entregue. Envio: Produção → Separação → Pronto → Enviado → Saiu para entrega → Entregue.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {PRINT_STAGES.includes(stage) && (
            <button type="button" disabled={rows.length === 0} onClick={print} className={sllBtnGhost}>
              <Printer size={16} /> Lista de separação{selected.size ? ` (${selected.size})` : ''}
            </button>
          )}
          {canEdit && bulk.map((b, i) => (
            <button key={b.label} type="button" disabled={busy} onClick={() => void advance(b.to)} className={i === 0 ? sllBtnPrimary : sllBtnGhost}>
              {busy && <Loader2 size={16} className="animate-spin" />}{b.label}{selected.size ? ` (${selected.size})` : ''}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {visibleStages.map((s) => {
          const on = stage === s.key;
          return (
            <button key={s.key} type="button" className={pillCls(on)} onClick={() => { setStage(s.key); setPage(0); }}>
              {s.label} <span className={countCls(on)}>{counts[s.key] ?? 0}</span>
            </button>
          );
        })}
      </div>

      <SllFilterBar>
        <SllSearch value={search} onChange={setSearch} placeholder="Pedido, cliente, SKU ou rastreio" />
      </SllFilterBar>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-4 py-2 text-sm">
          <span><b>{selected.size}</b> pedido(s) selecionado(s)</span>
          <button type="button" onClick={() => setSelected(new Set())} className="cursor-pointer font-semibold text-[color:var(--sll-b-brand)] hover:underline">Limpar seleção</button>
        </div>
      )}

      <SllTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        empty="Nenhum pedido nesta etapa."
        minWidth="64rem"
      />

      <SllPager page={page} pages={pages} total={total} noun="pedido(s)" onPage={setPage} />

      <DispatchDialog row={dispatchRow} onClose={() => setDispatchRow(null)} onDone={reload} />
    </div>
  );
}