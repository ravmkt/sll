import React from 'react';
import { ArrowUpDown, Copy, Eye } from 'lucide-react';
import { SllCard } from '../../sll/SllCard';
import { SllButton } from '../../sll/SllButton';
import type { CashMovement } from '../../../types/cashControl';
import {
  formatBRLFromCents,
  formatDateTimeSP,
  MOVEMENT_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
} from '../../../services/gestor/caixa/cashFormat';

interface CashMovementsTableProps {
  items: CashMovement[];
  totalCount: number;
  sumInCents: number;
  sumOutCents: number;
  page: number;
  pageSize?: number;
  sortBy: 'created_at' | 'amount_cents' | 'type' | 'payment_method';
  sortDir: 'asc' | 'desc';
  onSort: (col: 'created_at' | 'amount_cents' | 'type' | 'payment_method') => void;
  onPageChange: (nextPage: number) => void;
  onSelectMovement: (m: CashMovement) => void;
}

export const CashMovementsTable: React.FC<CashMovementsTableProps> = ({
  items,
  totalCount,
  sumInCents,
  sumOutCents,
  page,
  pageSize = 50,
  sortBy,
  sortDir,
  onSort,
  onPageChange,
  onSelectMovement,
}) => {
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  if (items.length === 0) {
    return (
      <SllCard>
        <p className="py-8 text-center text-sm text-[color:var(--sll-muted)]">
          Nenhum movimento encontrado para os filtros selecionados.
        </p>
      </SllCard>
    );
  }

  return (
    <div className="space-y-4">
      {/* Mobile: lista de cards */}
      <div className="space-y-3 md:hidden">
        {items.map((m) => (
          <SllCard key={m.id}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs text-[color:var(--sll-muted)]">{formatDateTimeSP(m.created_at)}</p>
                <p className="mt-0.5 font-semibold text-[color:var(--sll-text)]">{m.description}</p>
                <p className="mt-1 text-xs text-[color:var(--sll-muted)]">
                  {MOVEMENT_TYPE_LABELS[m.type]} · {PAYMENT_METHOD_LABELS[m.payment_method]}
                </p>
              </div>
              <span
                className={`text-sm font-bold ${
                  m.direction === 'in' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {m.direction === 'in' ? '+' : '−'} {formatBRLFromCents(m.amount_cents)}
              </span>
            </div>
            <div className="mt-3 flex justify-end">
              <SllButton type="button" variant="secondary" onClick={() => onSelectMovement(m)} className="min-h-[44px]">
                <Eye className="mr-1.5 h-4 w-4" />
                Detalhes
              </SllButton>
            </div>
          </SllCard>
        ))}
      </div>

      {/* Desktop/Tablet: tabela paginada */}
      <SllCard className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[color:var(--sll-border)] text-xs text-[color:var(--sll-muted)]">
                <th className="py-2.5 pr-3">
                  <button type="button" onClick={() => onSort('created_at')} className="inline-flex items-center gap-1 font-medium">
                    Data/hora <ArrowUpDown className="h-3.5 w-3.5" />
                  </button>
                </th>
                <th className="px-3 py-2.5">
                  <button type="button" onClick={() => onSort('type')} className="inline-flex items-center gap-1 font-medium">
                    Tipo <ArrowUpDown className="h-3.5 w-3.5" />
                  </button>
                </th>
                <th className="px-3 py-2.5 font-medium">Descrição</th>
                <th className="px-3 py-2.5">
                  <button type="button" onClick={() => onSort('payment_method')} className="inline-flex items-center gap-1 font-medium">
                    Forma <ArrowUpDown className="h-3.5 w-3.5" />
                  </button>
                </th>
                <th className="px-3 py-2.5 text-right font-medium">Entrada</th>
                <th className="px-3 py-2.5 text-right font-medium">Saída</th>
                <th className="px-3 py-2.5 font-medium">Pedido</th>
                <th className="py-2.5 pl-3 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--sll-border)]">
              {items.map((m) => (
                <tr key={m.id} className="hover:bg-[color:var(--sll-surface-2)]/50">
                  <td className="whitespace-nowrap py-2.5 pr-3 text-xs text-[color:var(--sll-muted)]">
                    {formatDateTimeSP(m.created_at)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs font-semibold text-[color:var(--sll-text)]">
                    {MOVEMENT_TYPE_LABELS[m.type]}
                  </td>
                  <td className="px-3 py-2.5 text-[color:var(--sll-text)]">{m.description}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs text-[color:var(--sll-muted)]">
                    {PAYMENT_METHOD_LABELS[m.payment_method]}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                    {m.direction === 'in' ? formatBRLFromCents(m.amount_cents) : '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-rose-600 dark:text-rose-400">
                    {m.direction === 'out' ? formatBRLFromCents(m.amount_cents) : '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-[color:var(--sll-muted)]">
                    {m.order_id ? `#${m.order_id.slice(0, 8)}` : '—'}
                  </td>
                  <td className="whitespace-nowrap py-2.5 pl-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSelectMovement(m)}
                        className="rounded-lg p-2 text-[color:var(--sll-muted)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-text)]"
                        aria-label="Ver detalhe"
                        title="Ver detalhe"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      {m.receipt_url && (
                        <button
                          type="button"
                          onClick={() => void navigator.clipboard?.writeText(m.receipt_url ?? '')}
                          className="rounded-lg p-2 text-[color:var(--sll-muted)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-text)]"
                          aria-label="Copiar comprovante"
                          title="Copiar comprovante"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--sll-border)] pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-4 text-[color:var(--sll-text)]">
            <span>Entradas: <strong className="text-emerald-600">{formatBRLFromCents(sumInCents)}</strong></span>
            <span>Saídas: <strong className="text-rose-600">{formatBRLFromCents(sumOutCents)}</strong></span>
            <span>Líquido: <strong>{formatBRLFromCents(sumInCents - sumOutCents)}</strong></span>
            <span className="text-[color:var(--sll-muted)]">Ordenação: {sortBy} ({sortDir})</span>
          </div>
          <div className="flex items-center gap-2">
            <SllButton
              type="button"
              variant="secondary"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              className="min-h-[36px] px-3"
            >
              Anterior
            </SllButton>
            <span className="text-[color:var(--sll-muted)]">
              Página {page} de {totalPages}
            </span>
            <SllButton
              type="button"
              variant="secondary"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
              className="min-h-[36px] px-3"
            >
              Próxima
            </SllButton>
          </div>
        </div>
      </SllCard>
    </div>
  );
};