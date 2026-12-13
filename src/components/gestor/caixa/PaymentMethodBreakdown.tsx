import React from 'react';
import { SllCard } from '../../sll/SllCard';
import type { CashSessionSummary } from '../../../types/cashControl';
import { formatBRLFromCents, PAYMENT_METHOD_LABELS, PAYMENT_METHODS_LIST } from '../../../services/gestor/caixa/cashFormat';

interface PaymentMethodBreakdownProps {
  summary: CashSessionSummary | null;
}

export const PaymentMethodBreakdown: React.FC<PaymentMethodBreakdownProps> = ({ summary }) => {
  const settlementMap = new Map(
    (summary?.settlements ?? []).map((s) => [s.payment_method, s])
  );

  return (
    <SllCard>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="sll-section-title">Por forma de pagamento</h2>
        <span className="text-xs text-[color:var(--sll-muted)]">
          Saldo físico em caixa considera apenas Dinheiro
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[color:var(--sll-border)] text-xs text-[color:var(--sll-muted)]">
              <th className="py-2.5 pr-3 font-medium">Forma</th>
              <th className="px-3 py-2.5 text-right font-medium">Esperado</th>
              <th className="px-3 py-2.5 text-right font-medium">Contado</th>
              <th className="py-2.5 pl-3 text-right font-medium">Divergência</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[color:var(--sll-border)]">
            {PAYMENT_METHODS_LIST.map((method) => {
              const methodStats = summary?.by_payment_method?.[method];
              const expected =
                method === 'dinheiro'
                  ? summary?.expected_cash_cents ?? 0
                  : methodStats?.net_cents ?? 0;
              const settled = settlementMap.get(method);
              const counted = settled ? settled.counted_cents : null;
              const diff = settled ? settled.difference_cents : null;

              const diffBadgeClass =
                diff === null || diff === 0
                  ? 'text-emerald-700 bg-emerald-500/15 dark:text-emerald-300'
                  : Math.abs(diff) <= 2000
                    ? 'text-amber-800 bg-amber-500/15 dark:text-amber-300'
                    : 'text-rose-700 bg-rose-500/15 dark:text-rose-300';

              return (
                <tr key={method}>
                  <td className="py-2.5 pr-3 font-medium text-[color:var(--sll-text)]">
                    {PAYMENT_METHOD_LABELS[method]}
                  </td>
                  <td className="px-3 py-2.5 text-right text-[color:var(--sll-text)]">
                    {formatBRLFromCents(expected)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-[color:var(--sll-muted)]">
                    {counted === null ? '—' : formatBRLFromCents(counted)}
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    {diff === null ? (
                      <span className="text-xs text-[color:var(--sll-muted)]">—</span>
                    ) : (
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${diffBadgeClass}`}>
                        {diff === 0 ? 'Sem diferença' : formatBRLFromCents(diff)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </SllCard>
  );
};