import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { SllButton } from '../../sll/SllButton';
import type { CashRegister, CashSession } from '../../../types/cashControl';
import { formatBRLFromCents, generateIdempotencyKey } from '../../../services/gestor/caixa/cashFormat';
import { openCashSessionRpc } from '../../../services/gestor/caixa/cashService';

interface CashOpenModalProps {
  open: boolean;
  storeId: string;
  registers: CashRegister[];
  lastSessions: CashSession[];
  onClose: () => void;
  onOpened: () => void;
}

export const CashOpenModal: React.FC<CashOpenModalProps> = ({
  open,
  storeId,
  registers,
  lastSessions,
  onClose,
  onOpened,
}) => {
  const [registerId, setRegisterId] = useState<string>(registers[0]?.id ?? '');
  const [reaisInput, setReaisInput] = useState<string>('0,00');
  const [notes, setNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const targetRegId = registerId || registers[0]?.id || '';
    if (!targetRegId) return;
    if (!registerId) setRegisterId(targetRegId);

    const lastClosed = lastSessions.find(
      (s) => s.register_id === targetRegId && (s.status === 'closed' || s.status === 'divergent')
    );
    const suggestedCents = lastClosed?.counted_cents ?? registers.find((r) => r.id === targetRegId)?.default_opening_cents ?? 0;
    setReaisInput((suggestedCents / 100).toFixed(2).replace('.', ','));
  }, [registerId, registers, lastSessions]);

  if (!open) return null;

  const parseReaisToCents = (val: string): number => {
    const normalized = val.replace(/\./g, '').replace(',', '.').replace(/[^0-9.]/g, '');
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed) || parsed < 0) return -1;
    return Math.round(parsed * 100);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!registerId) {
      setErrorMsg('Selecione um caixa físico.');
      return;
    }
    const openingCents = parseReaisToCents(reaisInput);
    if (openingCents < 0) {
      setErrorMsg('Informe um valor inicial válido.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await openCashSessionRpc({
        storeId,
        registerId,
        openingCents,
        notes,
        idempotencyKey: generateIdempotencyKey(`open-${registerId}`),
      });
      onOpened();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao abrir caixa.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label="Abrir caixa">
      <div className="w-full max-w-md rounded-2xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[color:var(--sll-border)] pb-3">
          <h2 className="text-lg font-bold text-[color:var(--sll-text)]">Abrir sessão de caixa</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-[color:var(--sll-muted)]" aria-label="Fechar modal">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[color:var(--sll-muted)]">Caixa físico</label>
            <select
              value={registerId}
              onChange={(e) => setRegisterId(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] px-3 text-sm text-[color:var(--sll-text)]"
            >
              {registers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[color:var(--sll-muted)]">
              Valor inicial / fundo de troco (R$)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={reaisInput}
              onChange={(e) => setReaisInput(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] px-3 text-base font-semibold text-[color:var(--sll-text)]"
            />
            <p className="mt-1 text-xs text-[color:var(--sll-muted)]">
              Sugerido com base no último fechamento: {formatBRLFromCents(Math.max(0, parseReaisToCents(reaisInput)))}
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-[color:var(--sll-muted)]">Observação (opcional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Turno da manhã"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] px-3 text-sm text-[color:var(--sll-text)]"
            />
          </div>

          {errorMsg && (
            <div role="alert" className="rounded-lg bg-rose-500/15 p-3 text-xs font-medium text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <SllButton type="button" variant="secondary" onClick={onClose} className="min-h-[44px]">
              Cancelar
            </SllButton>
            <SllButton
              type="submit"
              disabled={submitting}
              className="min-h-[44px] bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
            >
              {submitting ? 'Abrindo...' : 'Confirmar abertura'}
            </SllButton>
          </div>
        </form>
      </div>
    </div>
  );
};