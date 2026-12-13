import React, { useState } from 'react';
import { Printer, X } from 'lucide-react';
import { SllButton } from '../../sll/SllButton';
import type { CashPaymentMethod, CashSession, CashSessionSummary } from '../../../types/cashControl';
import {
  formatBRLFromCents,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS_LIST,
} from '../../../services/gestor/caixa/cashFormat';
import { closeCashSessionRpc, getCashSessionSummary, uploadCashReceipt } from '../../../services/gestor/caixa/cashService';
import { openSessionClosingPrintWindow } from '../../../services/gestor/caixa/cashExport';

interface CashCloseModalProps {
  open: boolean;
  storeName: string;
  registerName: string;
  session: CashSession | null;
  onClose: () => void;
  onClosed: () => void;
}

export const CashCloseModal: React.FC<CashCloseModalProps> = ({
  open,
  storeName,
  registerName,
  session,
  onClose,
  onClosed,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [counts, setCounts] = useState<Record<CashPaymentMethod, string>>({
    dinheiro: '',
    pix: '',
    debito: '',
    credito: '',
    credito_parcelado: '',
    boleto: '',
    vale: '',
    outro: '',
  });
  const [reason, setReason] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [closedSummary, setClosedSummary] = useState<CashSessionSummary | null>(null);
  const [closedSession, setClosedSession] = useState<CashSession | null>(null);

  if (!open || !session) return null;

  const parseCents = (raw: string): number => {
    const cleaned = raw.replace(/\./g, '').replace(',', '.').replace(/[^0-9.]/g, '');
    const num = Number(cleaned);
    return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) : 0;
  };

  const settlementsPayload = PAYMENT_METHODS_LIST.map((pm) => ({
    payment_method: pm,
    counted_cents: parseCents(counts[pm]),
  }));

  const totalCountedCents = settlementsPayload.reduce((acc, s) => acc + s.counted_cents, 0);

  const handleConfirmClose = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      let receiptUrl: string | null = null;
      if (file) {
        receiptUrl = await uploadCashReceipt({ storeId: session.store_id, file });
      }
      const updated = await closeCashSessionRpc({
        storeId: session.store_id,
        sessionId: session.id,
        settlements: settlementsPayload,
        differenceReason: reason.trim() || null,
        receiptUrl,
      });
      const sum = await getCashSessionSummary(session.id);
      setClosedSession(updated);
      setClosedSummary(sum);
      setStep(3);
      onClosed();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao fechar caixa.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Fechamento cego de caixa"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[color:var(--sll-border)] pb-3">
          <div>
            <h2 className="text-lg font-bold text-[color:var(--sll-text)]">
              Fechamento de caixa — Passo {step} de 3
            </h2>
            <p className="text-xs text-[color:var(--sll-muted)]">
              Conferência cega: digite o valor contado sem visualização prévia do esperado.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-[color:var(--sll-muted)]" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>

        {step === 1 && (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {PAYMENT_METHODS_LIST.map((pm) => (
                <div key={pm}>
                  <label className="block text-xs font-medium text-[color:var(--sll-muted)]">
                    {PAYMENT_METHOD_LABELS[pm]} (R$)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={counts[pm]}
                    onChange={(e) => setCounts((prev) => ({ ...prev, [pm]: e.target.value }))}
                    placeholder="0,00"
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] px-3 text-sm font-semibold text-[color:var(--sll-text)]"
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-[color:var(--sll-border)] pt-4">
              <span className="text-sm font-semibold text-[color:var(--sll-text)]">
                Total contado: {formatBRLFromCents(totalCountedCents)}
              </span>
              <SllButton
                type="button"
                onClick={() => setStep(2)}
                className="min-h-[44px] bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
              >
                Avançar para justificativa
              </SllButton>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-[color:var(--sll-text)]">
              Total informado na contagem: <strong>{formatBRLFromCents(totalCountedCents)}</strong>. Caso haja qualquer
              divergência em relação ao sistema, informe a justificativa obrigatória.
            </p>
            <div>
              <label className="block text-xs font-medium text-[color:var(--sll-muted)]">
                Justificativa (obrigatória se divergência &gt; R$ 0,00)
              </label>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Descreva o motivo de eventual sobra ou falta..."
                className="mt-1 w-full rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] p-3 text-sm text-[color:var(--sll-text)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[color:var(--sll-muted)]">Anexar comprovante (opcional)</label>
              <input
                type="file"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="mt-1 block w-full text-xs text-[color:var(--sll-muted)]"
              />
            </div>
            {errorMsg && (
              <div role="alert" className="rounded-lg bg-rose-500/15 p-3 text-xs font-medium text-rose-700 dark:text-rose-300">
                {errorMsg}
              </div>
            )}
            <div className="flex justify-between pt-2">
              <SllButton type="button" variant="secondary" onClick={() => setStep(1)} className="min-h-[44px]">
                Voltar
              </SllButton>
              <SllButton
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmClose()}
                className="min-h-[44px] bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
              >
                {submitting ? 'Fechando sessão...' : 'Confirmar fechamento'}
              </SllButton>
            </div>
          </div>
        )}

        {step === 3 && closedSession && closedSummary && (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] p-4 text-sm">
              <p className="font-bold text-[color:var(--sll-text)]">Sessão encerrada com sucesso</p>
              <p className="mt-1 text-[color:var(--sll-muted)]">
                Contado total: <strong>{formatBRLFromCents(closedSession.counted_cents ?? 0)}</strong> · Divergência total:{' '}
                <strong>{formatBRLFromCents(closedSession.difference_cents ?? 0)}</strong>
              </p>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <SllButton
                type="button"
                variant="secondary"
                onClick={() =>
                  openSessionClosingPrintWindow({
                    storeName,
                    registerName,
                    session: closedSession,
                    summary: closedSummary,
                  })
                }
                className="min-h-[44px]"
              >
                <Printer className="mr-1.5 h-4 w-4" />
                Imprimir / Exportar PDF
              </SllButton>
              <SllButton
                type="button"
                onClick={() => {
                  setStep(1);
                  onClose();
                }}
                className="min-h-[44px] bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
              >
                Concluir
              </SllButton>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};