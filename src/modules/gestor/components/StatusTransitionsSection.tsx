import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronRight, Loader2, Pencil, X } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { sllBtnPrimary } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import OrderStatusTag from './OrderStatusTag';
import { listOrderStatuses } from '../services/orderStatuses';
import type { OrderStatus } from '../services/orderStatuses';
import {
  DEFAULT_TRANSITION, ORDER_TYPES, listStatusTransitions, saveStatusTransition, transitionKey,
} from '../services/statusTransitions';
import type { OrderType, StatusTransition, TransitionConfig } from '../services/statusTransitions';

const iconBtn =
  'cursor-pointer rounded-lg p-1.5 text-[color:var(--sll-text-muted)] transition-colors hover:bg-[color:var(--sll-primary-soft)] hover:text-[color:var(--sll-primary)] disabled:cursor-not-allowed disabled:opacity-30';
const chipCls =
  'rounded-md border border-[color:var(--sll-border)] px-1.5 py-0.5 text-[11px] font-semibold text-[color:var(--sll-text-muted)]';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]';

type Editing = { from: string; to: string; draft: TransitionConfig };

const cfgOf = (t: StatusTransition | undefined): TransitionConfig =>
  t
    ? {
        stock_action: t.stock_action, accounts_action: t.accounts_action,
        generate_invoice: t.generate_invoice, active: t.active,
      }
    : { ...DEFAULT_TRANSITION };

const chipsOf = (c: TransitionConfig): string[] => {
  const out: string[] = [];
  if (c.stock_action === 'post') out.push('Lança estoque');
  if (c.stock_action === 'reverse') out.push('Estorna estoque');
  if (c.accounts_action === 'post') out.push('Lança contas');
  if (c.accounts_action === 'reverse') out.push('Estorna contas');
  if (c.generate_invoice) out.push('Gera nota fiscal');
  return out;
};

export default function StatusTransitionsSection() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [type, setType] = useState<OrderType>('sale');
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
        listOrderStatuses(storeId, true),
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

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const changeType = (t: OrderType) => {
    if (t === type) return;
    setEdit(null);
    setLoading(true);
    setType(t);
  };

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

  const patchDraft = (p: Partial<TransitionConfig>) =>
    setEdit((e) => (e ? { ...e, draft: { ...e.draft, ...p } } : e));

  const switches = (d: TransitionConfig) => [
    { label: 'Estornar estoque', on: d.stock_action === 'reverse', set: (v: boolean) => patchDraft({ stock_action: v ? 'reverse' : 'none' }) },
    { label: 'Lançar estoque', on: d.stock_action === 'post', set: (v: boolean) => patchDraft({ stock_action: v ? 'post' : 'none' }) },
    { label: 'Estornar contas', on: d.accounts_action === 'reverse', set: (v: boolean) => patchDraft({ accounts_action: v ? 'reverse' : 'none' }) },
    { label: 'Lançar contas', on: d.accounts_action === 'post', set: (v: boolean) => patchDraft({ accounts_action: v ? 'post' : 'none' }) },
    { label: 'Gerar nota fiscal', on: d.generate_invoice, set: (v: boolean) => patchDraft({ generate_invoice: v }) },
    { label: 'Ativar transição', on: d.active, set: (v: boolean) => patchDraft({ active: v }) },
  ];

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-bold text-[color:var(--sll-text)]">Transições de status</h2>
        <p className="text-sm text-[color:var(--sll-text-muted)]">
          Para cada status de origem, defina o que acontece ao ir para outro status. Transição desativada deixa de ser sugerida, mas não bloqueia a mudança. As ações de estoque, contas e nota fiscal ficam salvas como configuração.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-[color:var(--sll-border)]">
        {ORDER_TYPES.map((t) => (
          <button
            key={t.value} type="button" onClick={() => changeType(t.value)}
            className={cn(
              'cursor-pointer border-b-2 px-3 py-2 text-sm font-semibold transition-colors',
              type === t.value
                ? 'border-[color:var(--sll-b-brand)] text-[color:var(--sll-text)]'
                : 'border-transparent text-[color:var(--sll-text-muted)] hover:text-[color:var(--sll-text)]',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>
      ) : (
        <div className="space-y-2">
          {statuses.map((from) => {
            const isOpen = open.has(from.id);
            const targets = statuses.filter((s) => s.id !== from.id);
            const off = targets.filter((s) => rows.get(transitionKey(from.id, s.id))?.active === false).length;
            return (
              <div key={from.id} className="rounded-xl border border-[color:var(--sll-border)]">
                <button
                  type="button" onClick={() => toggleOpen(from.id)}
                  className="flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left"
                >
                  {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <span className="text-xs font-semibold uppercase text-[color:var(--sll-text-muted)]">Quando estiver em</span>
                  <OrderStatusTag name={from.name} tone={from.tone} colorHex={from.color_hex} />
                  {off > 0 && <span className={chipCls}>{off} desativada(s)</span>}
                </button>
                {isOpen && (
                  <ul>
                    {targets.map((to) => {
                      const t = rows.get(transitionKey(from.id, to.id));
                      const cfg = cfgOf(t);
                      const editing = edit?.from === from.id && edit.to === to.id;
                      return (
                        <li key={to.id} className="border-t border-[color:var(--sll-border)]">
                          <div className="flex flex-wrap items-center gap-3 px-3 py-2">
                            <ArrowRight size={14} className="text-[color:var(--sll-text-muted)]" />
                            <div className={cn('w-44', !cfg.active && 'opacity-50')}>
                              <OrderStatusTag name={to.name} tone={to.tone} colorHex={to.color_hex} />
                            </div>
                            <div className="flex flex-1 flex-wrap gap-1.5">
                              {chipsOf(cfg).map((c) => <span key={c} className={chipCls}>{c}</span>)}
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
                            <div className="space-y-3 border-t border-[color:var(--sll-border)] px-4 py-3">
                              <p className="text-sm font-bold text-[color:var(--sll-text)]">Editar transição</p>
                              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                {switches(edit.draft).map((s) => (
                                  <label key={s.label} className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-[color:var(--sll-border)] px-3 py-2 text-sm text-[color:var(--sll-text)]">
                                    {s.label}
                                    <input type="checkbox" className={checkCls} checked={s.on} onChange={(e) => s.set(e.target.checked)} />
                                  </label>
                                ))}
                              </div>
                              <div className="flex gap-2">
                                <button type="button" className={sllBtnPrimary} disabled={busy} onClick={() => void persist(edit.from, edit.to, edit.draft)}>
                                  {busy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Salvar
                                </button>
                                <button type="button" className={iconBtn} title="Cancelar" disabled={busy} onClick={() => setEdit(null)}>
                                  <X size={16} />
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
    </section>
  );
}