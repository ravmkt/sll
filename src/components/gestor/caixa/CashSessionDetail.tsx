import React, { useEffect, useState } from 'react';
import { CheckCircle2, Printer, RotateCcw, X } from 'lucide-react';
import { SllButton } from '../../sll/SllButton';
import type { CashSession, CashSessionSummary } from '../../../types/cashControl';
import {
  formatBRLFromCents,
  formatDateTimeSP,
  PAYMENT_METHOD_LABELS,
  SESSION_STATUS_LABELS,
} from '../../../services/gestor/caixa/cashFormat';
import {
  approveSessionDivergenceRpc,
  getCashSessionSummary,
  reopenOrCancelSessionRpc,
} from '../../../services/gestor/caixa/cashService';
import { openSessionClosingPrintWindow } from '../../../services/gestor/caixa/cashExport';

interface CashSessionDetailProps {
  session: CashSession | null;
  storeName: string;
  registerName: string;
  canApprove: boolean;
  canReopen: boolean;
  onClose: () => void;
  onUpdated: () => void;
}

export const CashSessionDetail: React.FC<CashSessionDetailProps> = ({
  session,
  storeName,
  registerName,
  canApprove,
  canReopen,
  onClose,
  onUpdated,
}) => {
  const [summary, setSummary] = useState<CashSessionSummary | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    void getCashSessionSummary(session.id).then(setSummary).catch(() => setSummary(null));
  }, [session]);

  if (!session) return null;

  const handleApprove = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      await approveSessionDivergenceRpc({ storeId: session.store_id, sessionId: session.id, notes: reason || null });
      onUpdated();
      onClose();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Falha ao aprovar.');
    } finally {
      setBusy(false);
    }
  };

  const handleReopenOrCancel = async (mode: 'reopen' | 'cancel') => {
    if (!reason.trim()) {
      setErrMsg('Informe o motivo obrigatório.');
      return;
    }
    setBusy(true);
    setErrMsg(null);
    try {
      await reopenOrCancelSessionRpc({ storeId: session.store_id, sessionId: session.id, mode, reason: reason.trim() });
      onUpdated();
      onClose();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Falha na operação.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label="Espelho do fechamento">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[color:var(--sll-border)] pb-3">
          <div>
            <h2 className="text-lg font-bold text-[color:var(--sll-text)]">
              Espelho da sessão — {SESSION_STATUS_LABELS[session.status]}
            </h2>
            <p className="text-xs text-[color:var(--sll-muted)]">
              {registerName} · Aberta em {formatDateTimeSP(session.opened_at)}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-[color:var(--sll-muted)]" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-[color:var(--sll-border)] p-3">
              <span className="text-xs text-[color:var(--sll-muted)]">Abertura</span>
              <p className="font-bold text-[color:var(--sll-text)]">{formatBRLFromCents(session.opening_cents)}</p>
            </div>
            <div className="rounded-lg border border-[color:var(--sll-border)] p-3">
              <span className="text-xs text-[color:var(--sll-muted)]">Esperado</span>
              <p className="font-bold text-[color:var(--sll-text)]">{session.expected_cents == null ? '—' : formatBRLFromCents(session.expected_cents)}</p>
            </div>
            <div className="rounded-lg border border-[color:var(--sll-border)] p-3">
              <span className="text-xs text-[color:var(--sll-muted)]">Contado</span>
              <p className="font-bold text-[color:var(--sll-text)]">{session.counted_cents == null ? '—' : formatBRLFromCents(session.counted_cents)}</p>
            </div>
            <div className="rounded-lg border border-[color:var(--sll-border)] p-3">
              <span className="text-xs text-[color:var(--sll-muted)]">Divergência</span>
              <p className="font-bold text-rose-600">{session.difference_cents == null ? '—' : formatBRLFromCents(session.difference_cents)}</p>
            </div>
          </div>

          {session.difference_reason && (
            <p className="rounded-lg bg-[color:var(--sll-surface-2)] p-3 text-xs text-[color:var(--sll-text)]">
              <strong>Justificativa:</strong> {session.difference_reason}
            </p>
          )}

          {summary && summary.settlements.length > 0 && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[color:var(--sll-border)] text-[color:var(--sll-muted)]">
                  <th className="py-2">Forma</th>
                  <th className="py-2 text-right">Esperado</th>
                  <th className="py-2 text-right">Contado</th>
                  <th className="py-2 text-right">Divergência</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--sll-border)]">
                {summary.settlements.map((st) => (
                  <tr key={st.payment_method}>
                    <td className="py-2 font-medium">{PAYMENT_METHOD_LABELS[st.payment_method]}</td>
                    <td className="py-2 text-right">{formatBRLFromCents(st.expected_cents)}</td>
                    <td className="py-2 text-right">{formatBRLFromCents(st.counted_cents)}</td>
                    <td className="py-2 text-right">{formatBRLFromCents(st.difference_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {(canApprove || canReopen) && (
            <div className="space-y-3 rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] p-4">
              <label className="block text-xs font-medium text-[color:var(--sll-muted)]">
                Motivo / observação de governança
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Obrigatório para reabrir ou cancelar sessão"
                className="min-h-[44px] w-full rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] px-3 text-sm text-[color:var(--sll-text)]"
              />
              {errMsg && <p className="text-xs text-rose-600">{errMsg}</p>}
              <div className="flex flex-wrap gap-2">
                {canApprove && session.approval_required && (
                  <SllButton type="button" disabled={busy} onClick={() => void handleApprove()} className="min-h-[44px]">
                    <CheckCircle2 className="mr-1.5 h-4 w-4" />
                    Aprovar divergência crítica
                  </SllButton>
                )}
                {canReopen && (session.status === 'closed' || session.status === 'divergent') && (
                  <SllButton type="button" variant="secondary" disabled={busy} onClick={() => void handleReopenOrCancel('reopen')} className="min-h-[44px]">
                    <RotateCcw className="mr-1.5 h-4 w-4" />
                    Reabrir sessão
                  </SllButton>
                )}
                {canReopen && session.status === 'open' && (
                  <SllButton type="button" variant="secondary" disabled={busy} onClick={() => void handleReopenOrCancel('cancel')} className="min-h-[44px]">
                    Cancelar sessão aberta
                  </SllButton>
                )}
              </div>
            </div>
          )}

          <div className="flex justify-between pt-2">
            {summary && (
              <SllButton
                type="button"
                variant="secondary"
                onClick={() => openSessionClosingPrintWindow({ storeName, registerName, session, summary })}
                className="min-h-[44px]"
              >
                <Printer className="mr-1.5 h-4 w-4" />
                Exportar PDF
              </SllButton>
            )}
            <SllButton type="button" variant="secondary" onClick={onClose} className="min-h-[44px]">
              Fechar
            </SllButton>
          </div>
        </div>
      </div>
    </div>
  );
};