import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { useLoja } from '@/contexts/LojaContext';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { listOrderStatuses, setOrdersStatus } from '../services/orderStatuses';
import type { OrderStatus } from '../services/orderStatuses';
import { isTransitionSuggested, listStatusTransitions, transitionKey } from '../services/statusTransitions';
import type { StatusTransition } from '../services/statusTransitions';
import OrderStatusTag from './OrderStatusTag';

const sb: any = supabase;

type Props = { ids: string[] | null; onClose: () => void; onDone: () => void };

export default function OrderStatusDialog({ ids, onClose, onDone }: Props) {
  const { storeId } = useLoja();
  const [statuses, setStatuses] = useState<OrderStatus[]>([]);
  const [origins, setOrigins] = useState<(string | null)[]>([]);
  const [rules, setRules] = useState<Map<string, StatusTransition>>(new Map());
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [statusId, setStatusId] = useState('');
  const [busy, setBusy] = useState(false);
  const open = !!ids;

  useEffect(() => {
    if (!open) { setHasLoaded(false); setStatuses([]); return; }
    if (!storeId || !ids) return;
    let alive = true;
    setStatusId('');
    setShowAll(false);
    setLoading(true);

    const loadStatuses = listOrderStatuses(storeId, true);
    // Falha nas transicoes ou na origem nao impede a troca: apenas nao filtra.
    const loadRules = listStatusTransitions(storeId, 'sale').catch(() => [] as StatusTransition[]);
    const loadOrigins = (async (): Promise<(string | null)[]> => {
      try {
        const { data, error } = await sb.from('orders').select('id, order_status_id').eq('store_id', storeId).in('id', ids);
        if (error) return [];
        const byId = new Map<string, string | null>((data ?? []).map((r: { id: string; order_status_id: string | null }) => [r.id, r.order_status_id]));
        return ids.map((id) => byId.get(id) ?? null);
      } catch {
        return [];
      }
    })();

    Promise.all([loadStatuses, loadRules, loadOrigins])
      .then(([l, tr, orig]) => {
        if (!alive) return;
        setStatuses(l.filter((s) => !s.is_cancel));
        setRules(new Map(tr.map((t) => [transitionKey(t.from_status_id, t.to_status_id), t])));
        setOrigins(orig);
      })
      .catch((e: Error) => { if (alive) showError(e.message); })
      .finally(() => { if (alive) { setHasLoaded(true); setLoading(false); } });
    return () => { alive = false; };
  }, [open, storeId, ids]);

  // Esconde so quando TODOS os pedidos tem origem conhecida e a transicao esta desativada para todas elas.
  const hidden = useMemo(() => {
    const out = new Set<string>();
    if (origins.length === 0 || origins.some((o) => !o)) return out;
    const from = [...new Set(origins as string[])];
    for (const s of statuses) {
      if (from.every((f) => !isTransitionSuggested(rules, f, s.id))) out.add(s.id);
    }
    return out;
  }, [origins, statuses, rules]);

  const visible = showAll ? statuses : statuses.filter((s) => !hidden.has(s.id));

  const submit = async () => {
    if (!ids?.length || !storeId || !statusId) return;
    const picked = statuses.find((s) => s.id === statusId);
    setBusy(true);
    try {
      const r = await setOrdersStatus(storeId, ids, statusId);
      if (r.updated) showSuccess(`${r.updated} pedido(s) alterado(s) para "${picked?.name ?? ''}".`);
      if (r.failed.length) {
        const f = r.failed[0];
        showError(`${r.failed.length} pedido(s) não alterado(s). Pedido #${f.number}: ${f.reason}`);
      }
      onDone();
      onClose();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SllModal
      open={open}
      onOpenChange={(o) => { if (!o && !busy) onClose(); }}
      title="Alterar status"
      size="md"
      footer={(
        <>
          <button type="button" disabled={busy} onClick={onClose} className={sllBtnGhost}>Cancelar</button>
          <button type="button" disabled={busy || !statusId} onClick={() => void submit()} className={sllBtnPrimary}>
            {busy && <Loader2 size={15} className="animate-spin" />}Alterar
          </button>
        </>
      )}
    >
      <p className="mb-3 text-sm text-[color:var(--sll-text-muted)]">
        Novo status para <strong className="text-[color:var(--sll-text)]">{ids?.length ?? 0}</strong> pedido(s). Pedidos cancelados não são alterados. Para cancelar, use a ação de cancelamento do pedido.
      </p>
      {loading || !hasLoaded ? (
        <div className="flex items-center justify-center gap-2 py-6 text-xs text-[color:var(--sll-text-muted)]"><Loader2 size={18} className="animate-spin" /> Carregando...</div>
      ) : statuses.length === 0 ? (
        <p className="py-4 text-center text-sm text-[color:var(--sll-text-muted)]">Nenhum status ativo cadastrado.</p>
      ) : (
        <div className="space-y-2">
          {visible.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStatusId(s.id)}
              className={cn(
                'flex w-full cursor-pointer items-center justify-between rounded-xl border bg-[color:var(--sll-surface)] px-4 py-3 text-left transition',
                statusId === s.id
                  ? 'border-[color:var(--sll-b-brand)] ring-2 ring-[color:var(--sll-b-brand-soft)]'
                  : 'border-[color:var(--sll-border)] hover:border-[color:var(--sll-b-brand)]',
                showAll && hidden.has(s.id) && 'opacity-60',
              )}
            >
              <span className="flex items-center gap-2">
                <OrderStatusTag name={s.name} tone={s.tone} colorHex={s.color_hex} />
                {showAll && hidden.has(s.id) && (
                  <span className="text-[11px] text-[color:var(--sll-text-muted)]">não sugerido</span>
                )}
              </span>
              {statusId === s.id && <span className="text-xs font-bold text-[color:var(--sll-b-brand)]">Selecionado</span>}
            </button>
          ))}
          {hidden.size > 0 && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="cursor-pointer text-sm font-semibold text-[color:var(--sll-b-brand)] hover:underline"
            >
              {showAll ? 'Mostrar só os sugeridos' : `Mostrar ${hidden.size} status não sugerido(s)`}
            </button>
          )}
        </div>
      )}
    </SllModal>
  );
}