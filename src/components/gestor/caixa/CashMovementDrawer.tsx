import React, { useState } from 'react';
import { Copy, RotateCcw, X } from 'lucide-react';
import { SllButton } from '../../sll/SllButton';
import type { CashMovement } from '../../../types/cashControl';
import {
  formatBRLFromCents,
  formatDateTimeSP,
  generateIdempotencyKey,
  MOVEMENT_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
} from '../../../services/gestor/caixa/cashFormat';
import { createCashMovementRpc } from '../../../services/gestor/caixa/cashService';

interface CashMovementDrawerProps {
  movement: CashMovement | null;
  canAdjust: boolean;
  isSessionOpen: boolean;
  onClose: () => void;
  onReversed: () => void;
}

export const CashMovementDrawer: React.FC<CashMovementDrawerProps> = ({
  movement,
  canAdjust,
  isSessionOpen,
  onClose,
  onReversed,
}) => {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  if (!movement) return null;

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setErrMsg('Informe o motivo do estorno.');
      return;
    }
    setSubmitting(true);
    setErrMsg(null);
    try {
      await createCashMovementRpc({
        storeId: movement.store_id,
        sessionId: movement.session_id,
        type: 'estorno',
        direction: movement.direction === 'in' ? 'out' : 'in',
        paymentMethod: movement.payment_method,
        amountCents: movement.amount_cents,
        description: `Estorno (${MOVEMENT_TYPE_LABELS[movement.type]}): ${reason.trim()}`,
        reversesMovementId: movement.id,
        idempotencyKey: generateIdempotencyKey(`estorno-${movement.id}`),
      });
      setReason('');
      onReversed();
      onClose();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Erro ao estornar movimento.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50" role="dialog" aria-modal="true" aria-label="Detalhe do movimento">
      <div className="flex h-full w-full max-w-md flex-col justify-between overflow-y-auto bg-[color:var(--sll-surface)] p-6 shadow-xl">
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-[color:var(--sll-border)] pb-3">
            <h3 className="text-lg font-semibold text-[color:var(--sll-text)]">Detalhe do movimento</h3>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-[color:var(--sll-muted)] hover:bg-[color:var(--sll-surface-2)]"
              aria-label="Fechar detalhe"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <dl className="space-y-2.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-[color:var(--sll-muted)]">Tipo</dt>
              <dd className="font-medium text-[color:var(--sll-text)]">{MOVEMENT_TYPE_LABELS[movement.type]}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[color:var(--sll-muted)]">Valor</dt>
              <dd className={`font-bold ${movement.direction === 'in' ? 'text-emerald-600' : 'text-rose-600'}`}>
                {movement.direction === 'in' ? '+' : '−'} {formatBRLFromCents(movement.amount_cents)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[color:var(--sll-muted)]">Forma</dt>
              <dd className="text-[color:var(--sll-text)]">{PAYMENT_METHOD_LABELS[movement.payment_method]}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[color:var(--sll-muted)]">Data/Hora</dt>
              <dd className="text-[color:var(--sll-text)]">{formatDateTimeSP(movement.created_at)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[color:var(--sll-muted)]">Descrição</dt>
              <dd className="max-w-[240px] text-right text-[color:var(--sll-text)]">{movement.description}</dd>
            </div>
            {movement.order_id && (
              <div className="flex justify-between">
                <dt className="text-[color:var(--sll-muted)]">Pedido vinculado</dt>
                <dd className="font-mono text-xs text-[color:var(--sll-text)]">{movement.order_id}</dd>
              </div>
            )}
          </dl>

          <div className="flex flex-wrap gap-2 pt-2">
            {movement.receipt_url && (
              <SllButton
                type="button"
                variant="secondary"
                onClick={() => void navigator.clipboard?.writeText(movement.receipt_url ?? '')}
                className="min-h-[44px]"
              >
                <Copy className="mr-1.5 h-4 w-4" />
                Copiar comprovante
              </SllButton>
            )}
          </div>

          {canAdjust && isSessionOpen && movement.type !== 'abertura' && movement.type !== 'fechamento' && (
            <form onSubmit={handleReverse} className="mt-4 space-y-3 rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] p-4">
              <p className="text-sm font-semibold text-[color:var(--sll-text)]">Estornar movimento (gera contra-lançamento)</p>
              <label className="block text-xs text-[color:var(--sll-muted)]">
                Motivo do estorno
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ex.: Lançamento duplicado no balcão"
                  className="mt-1 w-full rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] px-3 py-2 text-sm text-[color:var(--sll-text)]"
                />
              </label>
              {errMsg && <p className="text-xs text-rose-600">{errMsg}</p>}
              <SllButton
                type="submit"
                disabled={submitting}
                className="min-h-[44px] w-full bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
              >
                <RotateCcw className="mr-1.5 h-4 w-4" />
                {submitting ? 'Registrando estorno...' : 'Confirmar estorno'}
              </SllButton>
            </form>
          )}
        </div>

        <div className="pt-4">
          <SllButton type="button" variant="secondary" onClick={onClose} className="min-h-[44px] w-full">
            Fechar
          </SllButton>
        </div>
      </div>
    </div>
  );
};