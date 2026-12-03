// SLL-TRANSITIONS-V2
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronRight, Loader2, Pencil } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import OrderStatusTag from './OrderStatusTag';
import { listOrderStatuses } from '../services/orderStatuses';
import type { OrderStatus } from '../services/orderStatuses';
import {
  DEFAULT_TRANSITION, listStatusTransitions, saveStatusTransition, transitionKey,
} from '../services/statusTransitions';
import type { OrderType, StatusTransition, TransitionConfig } from '../services/statusTransitions';
import { GROUP_LABEL, chipsFor, groupedActions } from '../services/transitionActions';

const boxCls = 'rounded-xl border border-[color:var(--sll-tbl-border)]';
const lineCls = 'border-[color:var(--sll-tbl-border)]';
const iconBtn =
  'cursor-pointer rounded-lg p-1.5 text-[color:var(--sll-text-muted)] transition-colors hover:bg-[color:var(--sll-primary-soft)] hover:text-[color:var(--sll-primary)] disabled:cursor-not-allowed disabled:opacity-30';
const chipCls =
  'rounded-md border border-[color:var(--sll-tbl-border)] bg-[color:var(--sll-surface-2)] px-1.5 py-0.5 text-[11px] font-semibold text-[color:var(--sll-text-muted)]';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';
const rowCls =
  'flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-[color:var(--sll-tbl-border)] bg-[color:var(--sll-tbl-bg)] px-3 py-2 text-sm text-[color:var(--sll-text)]';

type Editing = { from: string; to: string; draft: TransitionConfig };

const cfgOf = (t: StatusTransition | undefined): TransitionConfig =>
  t
    ? {
        stock_action: t.stock_action, accounts_action: t.accounts_action,
        generate_invoice: t.generate_invoice, active: t.active, extra: { ...(t.extra ?? {}) },
      }
    : { ...DEFAULT_TRANSITION, extra: {} };

type Props = { type: OrderType };

export default function StatusTransitionsSection({ type }: Props) {
  const { storeId, loading: lojaLoading } = useLoja();
  const [statuses, setStatuses] = useState<OrderStatus[]>([]);
  const [rows, setRows] = useState<Map<string, StatusTransition>>(new Map());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<Editing | null>(null);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    try {
      const [st, tr] = await Promise.all([
        listOrderStatuses(storeId, true, type),
        listStatusTransitions(storeId, type),
      ]);
      setStatuses(st);
      setRows(new Map(tr.map((t) => [transitionKey(t.from_status_id, t.to_status_id), t])));
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [storeId, type]);

  useEffect(() => { setEdit(null); setOpen(new Set()); setLoading(true); }, [type]);
  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const toggleOpen = (id: string) =>
    setOpen((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  const persist = async (from: string, to: string, cfg: TransitionConfig) => {
    if (!storeId) return;
    setBusy(true);
    try {
      await saveStatusTransition(storeId, type, from, to, cfg);
      showSuccess('Transição salva.');
      setEdit(null);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const groups = groupedActions(type);

  return (
    <div className="space-y-4">
      <p className="text-sm text-[color:var(--sll-text-muted)]">
        Para cada status de origem, defina o que acontece ao ir para outro status. As ações mudam conforme o tipo de pedido. Transição desativada deixa de ser sugerida, mas não bloqueia a mudança. As ações ficam salvas como configuração.
      </p>
      <div>
        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>
        ) : (
          <div className="space-y-2">
            {statuses.map((from) => {
              const isOpen = open.has(from.id);
              const targets = statuses.filter((s) => s.id !== from.id);
              const off = targets.filter((s) => rows.get(transitionKey(from.id, s.id))?.active === false).length;
              return (
                <div key={from.id} className={cn(boxCls, 'overflow-hidden')}>
                  <button
                    type="button" onClick={() => toggleOpen(from.id)}
                    className="flex w-full cursor-pointer items-center gap-3 bg-[color:var(--sll-tbl-head)] px-3 py-2.5 text-left transition-colors hover:bg-[color:var(--sll-primary-soft)]"
                  >
                    <span className="text-[color:var(--sll-text-muted)]">
                      {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </span>
                    <span className="sll-th">Quando estiver em</span>
                    <OrderStatusTag name={from.name} tone={from.tone} colorHex={from.color_hex} />
                    {off > 0 && <span className={chipCls}>{off} desativada(s)</span>}
                  </button>
                  {isOpen && (
                    <ul className={cn('divide-y divide-[color:var(--sll-tbl-divider)] border-t', lineCls)}>
                      {targets.map((to) => {
                        const t = rows.get(transitionKey(from.id, to.id));
                        const cfg = cfgOf(t);
                        const editing = edit?.from === from.id && edit.to === to.id;
                        return (
                          <li key={to.id}>
                            <div className="flex flex-wrap items-center gap-3 px-3 py-2">
                              <ArrowRight size={14} className="text-[color:var(--sll-text-muted)]" />
                              <div className={cn('w-44', !cfg.active && 'opacity-50')}>
                                <OrderStatusTag name={to.name} tone={to.tone} colorHex={to.color_hex} />
                              </div>
                              <div className="flex flex-1 flex-wrap gap-1.5">
                                {chipsFor(type, cfg).map((c) => <span key={c} className={chipCls}>{c}</span>)}
                              </div>
                              <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[color:var(--sll-text-muted)]">
                                <input
                                  type="checkbox" className={checkCls} checked={cfg.active} disabled={busy || !!edit}
                                  onChange={(e) => void persist(from.id, to.id, { ...cfg, active: e.target.checked })}
                                />
                                Ativa
                              </label>
                              <button
                                type="button" className={iconBtn} title="Editar transição" disabled={busy || !!edit}
                                onClick={() => setEdit({ from: from.id, to: to.id, draft: cfg })}
                              >
                                <Pencil size={16} />
                              </button>
                            </div>
                            {editing && edit && (
                              <div className={cn('space-y-4 border-t bg-[color:var(--sll-b-bg-50)] px-4 py-3', lineCls)}>
                                <p className="sll-card-title">Editar transição</p>
                                {groups.map(({ group, items }) => (
                                  <div key={group} className="space-y-2">
                                    <p className="sll-th">{GROUP_LABEL[group]}</p>
                                    <div className="grid gap-2 sm:grid-cols-2">
                                      {items.map((a) => (
                                        <label key={a.id} className={rowCls}>
                                          <span>
                                            <span className="block font-medium">{a.label}</span>
                                            <span className="block text-xs text-[color:var(--sll-text-muted)]">{a.hint}</span>
                                          </span>
                                          <input
                                            type="checkbox" className={checkCls} checked={a.get(edit.draft)}
                                            onChange={(e) => setEdit((prev) => (prev ? { ...prev, draft: a.set(prev.draft, e.target.checked) } : prev))}
                                          />
                                        </label>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                                <div className="space-y-2">
                                  <p className="sll-th">Status</p>
                                  <label className={rowCls}>
                                    <span className="font-medium">Transição ativa</span>
                                    <input
                                      type="checkbox" className={checkCls} checked={edit.draft.active}
                                      onChange={(e) => setEdit((prev) => (prev ? { ...prev, draft: { ...prev.draft, active: e.target.checked } } : prev))}
                                    />
                                  </label>
                                </div>
                                <div className="flex gap-2">
                                  <button type="button" className={sllBtnPrimary} disabled={busy} onClick={() => void persist(edit.from, edit.to, edit.draft)}>
                                    {busy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Salvar
                                  </button>
                                  <button type="button" className={sllBtnGhost} disabled={busy} onClick={() => setEdit(null)}>
                                    Cancelar
                                  </button>
                                </div>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}