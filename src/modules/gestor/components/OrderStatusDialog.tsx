import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { listOrderStatuses, setOrdersStatus } from '../services/orderStatuses';
import type { OrderStatus } from '../services/orderStatuses';
import OrderStatusTag from './OrderStatusTag';

type Props = { ids: string[] | null; onClose: () => void; onDone: () => void };

export default function OrderStatusDialog({ ids, onClose, onDone }: Props) {
  const { storeId } = useLoja();
  const [statuses, setStatuses] = useState<OrderStatus[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusId, setStatusId] = useState('');
  const [busy, setBusy] = useState(false);
  const open = !!ids;

  useEffect(() => {
    if (!open || !storeId) return;
    let alive = true;
    setStatusId('');
    setLoading(true);
    listOrderStatuses(storeId, true)
      .then((l) => { if (alive) setStatuses(l.filter((s) => !s.is_cancel)); })
      .catch((e: Error) => { if (alive) showError(e.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [open, storeId]);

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
      {loading ? (
        <div className="flex justify-center py-6 text-[color:var(--sll-text-muted)]"><Loader2 size={20} className="animate-spin" /></div>
      ) : statuses.length === 0 ? (
        <p className="py-4 text-center text-sm text-[color:var(--sll-text-muted)]">Nenhum status ativo cadastrado.</p>
      ) : (
        <div className="space-y-2">
          {statuses.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStatusId(s.id)}
              className={cn(
                'flex w-full cursor-pointer items-center justify-between rounded-xl border bg-[color:var(--sll-surface)] px-4 py-3 text-left transition',
                statusId === s.id
                  ? 'border-[color:var(--sll-b-brand)] ring-2 ring-[color:var(--sll-b-brand-soft)]'
                  : 'border-[color:var(--sll-border)] hover:border-[color:var(--sll-b-brand)]',
              )}
            >
              <OrderStatusTag name={s.name} tone={s.tone} colorHex={s.color_hex} />
              {statusId === s.id && <span className="text-xs font-bold text-[color:var(--sll-b-brand)]">Selecionado</span>}
            </button>
          ))}
        </div>
      )}
    </SllModal>
  );
}