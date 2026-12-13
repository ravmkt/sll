import React from 'react';
import { ArrowDownCircle, ArrowUpCircle, Lock, PlusCircle, Receipt } from 'lucide-react';
import { SllButton } from '../../sll/SllButton';
import type { CashActionPermission, CashRegister, CashSession } from '../../../types/cashControl';
import { formatBRLFromCents, formatDurationFromSeconds } from '../../../services/gestor/caixa/cashFormat';

interface CashStatusBarProps {
  activeSession: CashSession | null;
  registers: CashRegister[];
  nowMs: number;
  can: (action: CashActionPermission) => boolean;
  onOpenModal: () => void;
  onSangriaModal: () => void;
  onSuprimentoModal: () => void;
  onExpenseModal: () => void;
  onCloseModal: () => void;
}

export const CashStatusBar: React.FC<CashStatusBarProps> = ({
  activeSession,
  registers,
  nowMs,
  can,
  onOpenModal,
  onSangriaModal,
  onSuprimentoModal,
  onExpenseModal,
  onCloseModal,
}) => {
  const register = activeSession
    ? registers.find((r) => r.id === activeSession.register_id)
    : undefined;

  const elapsedSeconds = activeSession
    ? Math.max(0, Math.floor((nowMs - new Date(activeSession.opened_at).getTime()) / 1000))
    : 0;

  return (
    <div
      aria-live="polite"
      className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)]/95 p-3.5 backdrop-blur"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        {activeSession ? (
          <>
            <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Aberto há {formatDurationFromSeconds(elapsedSeconds)}
            </span>
            <span className="text-sm font-medium text-[color:var(--sll-text)]">
              {register ? `${register.name} (${register.code})` : 'Caixa'} · Fundo {formatBRLFromCents(activeSession.opening_cents)}
            </span>
          </>
        ) : (
          <span className="inline-flex items-center gap-2 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            Nenhum caixa aberto no momento
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!activeSession && can('abrir') && (
          <SllButton
            type="button"
            onClick={onOpenModal}
            className="min-h-[44px] bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
            title="Abrir caixa (Alt+A)"
          >
            <PlusCircle className="mr-1.5 h-4 w-4" />
            Abrir caixa
          </SllButton>
        )}

        {activeSession && (
          <>
            {can('sangria') && (
              <SllButton type="button" variant="secondary" onClick={onSangriaModal} className="min-h-[44px]" title="Sangria (Alt+S)">
                <ArrowUpCircle className="mr-1.5 h-4 w-4 text-rose-600" />
                Sangria
              </SllButton>
            )}
            {can('suprimento') && (
              <SllButton type="button" variant="secondary" onClick={onSuprimentoModal} className="min-h-[44px]" title="Suprimento (Alt+P)">
                <ArrowDownCircle className="mr-1.5 h-4 w-4 text-emerald-600" />
                Suprimento
              </SllButton>
            )}
            {can('despesa') && (
              <SllButton type="button" variant="secondary" onClick={onExpenseModal} className="min-h-[44px]" title="Despesa (Alt+D)">
                <Receipt className="mr-1.5 h-4 w-4 text-rose-600" />
                Despesa
              </SllButton>
            )}
            {can('fechar') && (
              <SllButton
                type="button"
                onClick={onCloseModal}
                className="min-h-[44px] bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
                title="Fechar caixa (Alt+F)"
              >
                <Lock className="mr-1.5 h-4 w-4" />
                Fechar caixa
              </SllButton>
            )}
          </>
        )}
      </div>
    </div>
  );
};