import React from 'react';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, ShoppingBag, Ticket, Wallet } from 'lucide-react';
import { SllCard } from '../../sll/SllCard';
import type { CashSessionSummary } from '../../../types/cashControl';
import { formatBRLFromCents } from '../../../services/gestor/caixa/cashFormat';

interface CashKpiGridProps {
  summary: CashSessionSummary | null;
  pendingDivergencesCount: number;
  loading: boolean;
}

export const CashKpiGrid: React.FC<CashKpiGridProps> = ({
  summary,
  pendingDivergencesCount,
  loading,
}) => {
  if (loading && !summary) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3, 4, 5, 6].map((idx) => (
          <div key={idx} className="h-28 animate-pulse rounded-xl bg-[color:var(--sll-surface-2)]" />
        ))}
      </div>
    );
  }

  const expectedCash = summary?.expected_cash_cents ?? 0;
  const totalIn = summary?.total_in_cents ?? 0;
  const totalOut = summary?.total_out_cents ?? 0;
  const salesTotal = summary?.sales_total_cents ?? 0;
  const salesCount = summary?.by_type?.sale?.count ?? 0;
  const avgTicket = salesCount > 0 ? Math.round(salesTotal / salesCount) : 0;

  return (
    <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-1 md:grid md:grid-cols-2 md:overflow-visible lg:grid-cols-3">
      <SllCard className="min-w-[270px] snap-start border-[color:var(--sll-b-brand-border)] md:min-w-0">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[color:var(--sll-muted)]">
              Saldo esperado em dinheiro
            </p>
            <p className="mt-2 text-2xl font-bold text-[color:var(--sll-b-brand)] sm:text-3xl">
              {formatBRLFromCents(expectedCash)}
            </p>
            <p className="mt-1 text-xs text-[color:var(--sll-muted)]">
              Abertura + entradas dinheiro − saídas dinheiro
            </p>
          </div>
          <span className="rounded-lg bg-[color:var(--sll-b-brand-soft)] p-2.5 text-[color:var(--sll-b-brand)]">
            <Wallet className="h-5 w-5" />
          </span>
        </div>
      </SllCard>

      <SllCard className="min-w-[270px] snap-start md:min-w-0">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[color:var(--sll-muted)]">Entradas do turno</p>
            <p className="mt-2 text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {formatBRLFromCents(totalIn)}
            </p>
          </div>
          <span className="rounded-lg bg-emerald-500/15 p-2 text-emerald-600">
            <ArrowDownLeft className="h-5 w-5" />
          </span>
        </div>
      </SllCard>

      <SllCard className="min-w-[270px] snap-start md:min-w-0">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[color:var(--sll-muted)]">Saídas do turno</p>
            <p className="mt-2 text-xl font-bold text-rose-600 dark:text-rose-400">
              {formatBRLFromCents(totalOut)}
            </p>
          </div>
          <span className="rounded-lg bg-rose-500/15 p-2 text-rose-600">
            <ArrowUpRight className="h-5 w-5" />
          </span>
        </div>
      </SllCard>

      <SllCard className="min-w-[270px] snap-start md:min-w-0">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[color:var(--sll-muted)]">
              Vendas (todas as formas)
            </p>
            <p className="mt-2 text-xl font-bold text-[color:var(--sll-text)]">
              {formatBRLFromCents(salesTotal)}
            </p>
            <p className="mt-1 text-xs text-[color:var(--sll-muted)]">
              Dinheiro compõe saldo físico; PIX/cartão ficam separados
            </p>
          </div>
          <span className="rounded-lg bg-[color:var(--sll-surface-2)] p-2 text-[color:var(--sll-text)]">
            <ShoppingBag className="h-5 w-5" />
          </span>
        </div>
      </SllCard>

      <SllCard className="min-w-[270px] snap-start md:min-w-0">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[color:var(--sll-muted)]">Ticket médio</p>
            <p className="mt-2 text-xl font-bold text-[color:var(--sll-text)]">
              {formatBRLFromCents(avgTicket)}
            </p>
            <p className="mt-1 text-xs text-[color:var(--sll-muted)]">{salesCount} venda(s) no turno</p>
          </div>
          <span className="rounded-lg bg-[color:var(--sll-surface-2)] p-2 text-[color:var(--sll-text)]">
            <Ticket className="h-5 w-5" />
          </span>
        </div>
      </SllCard>

      <SllCard className="min-w-[270px] snap-start md:min-w-0">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[color:var(--sll-muted)]">
              Divergências pendentes
            </p>
            <p className="mt-2 text-xl font-bold text-amber-600 dark:text-amber-400">
              {pendingDivergencesCount}
            </p>
            <p className="mt-1 text-xs text-[color:var(--sll-muted)]">Sessões aguardando aprovação</p>
          </div>
          <span className="rounded-lg bg-amber-500/15 p-2 text-amber-600">
            <AlertTriangle className="h-5 w-5" />
          </span>
        </div>
      </SllCard>
    </div>
  );
};
