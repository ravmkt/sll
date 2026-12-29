import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { SllModal, sllBtnGhost } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import {
  cancelPendingBatch,
  listPendingBatches,
  type PendingBatchRow,
} from '../services/batchExecution';

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const STATUS_LABEL: Record<string, string> = {
  draft: 'Rascunho',
  pending: 'Pendente',
  paused: 'Pausado (saldo — recarregue o saldo antes de retomar)',
  partial: 'Parcial',
  processing: 'Processando',
};

export default function PendingBatchesModal({
  open,
  onOpenChange,
  storeId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  storeId: string;
}) {
  const [rows, setRows] = useState<PendingBatchRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setRows(await listPendingBatches(storeId));
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao carregar lotes pendentes.');
    } finally {
      setHasLoaded(true);
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && storeId) void load();
    else if (!open) { setHasLoaded(false); setRows([]); }
  }, [open, storeId]);

  const handleCancel = async (id: string) => {
    try {
      await cancelPendingBatch(id);
      showSuccess('Lote cancelado.');
      void load();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao cancelar lote.');
    }
  };

  return (
    <SllModal
      open={open}
      onOpenChange={onOpenChange}
      title="Lotes pendentes"
      size="lg"
      footer={
        <div className="flex w-full justify-between">
          <button type="button" onClick={() => void load()} className={sllBtnGhost + ' inline-flex items-center gap-1.5 !px-3 !py-1.5 !text-xs'}>
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
          <button type="button" onClick={() => onOpenChange(false)} className={sllBtnGhost + ' !px-4 !py-1.5 !text-xs'}>
            Fechar
          </button>
        </div>
      }
    >
      {loading || !hasLoaded ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-[color:var(--sll-text-muted)]"><Loader2 size={20} className="animate-spin text-[color:var(--sll-b-brand)]" /> Carregando...</div>
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-[color:var(--sll-text-muted)]">
          Nenhum lote pendente ou pausado no momento.
        </p>
      ) : (
        <div className="divide-y divide-[color:var(--sll-border)] rounded-xl border border-[color:var(--sll-border)]">
          {rows.filter((r) => Number(r.item_count ?? 0) > 0).map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
              <div>
                <p className="font-bold text-[color:var(--sll-p-text)]">
                  Lote {r.id.slice(0, 8)} · {STATUS_LABEL[r.status] ?? r.status}
                </p>
                <p className="text-[color:var(--sll-text-muted)]">
                  {r.item_count} item(ns) · Emitidas: {r.emitted_count} · Pausadas: {r.paused_count} · Total {brl(r.total_price)} · Economia {brl(r.total_savings)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCancel(r.id)}
                className={sllBtnGhost + ' inline-flex items-center gap-1 !px-2.5 !py-1.5 !text-xs text-rose-600'}
              >
                <Trash2 size={13} /> Cancelar
              </button>
            </div>
          ))}
        </div>
      )}
    </SllModal>
  );
}

