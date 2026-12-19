import { useEffect, useState } from 'react';
import { Sparkles, TrendingDown } from 'lucide-react';
import { getShippingSavingsSummary, type ShippingSavingsSummary } from '../services/shippingMultiQuote';

interface ShippingSavingsCardProps {
  storeId: string;
  days?: number;
}

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function ShippingSavingsCard({ storeId, days = 30 }: ShippingSavingsCardProps) {
  const [summary, setSummary] = useState<ShippingSavingsSummary | null>(null);

  useEffect(() => {
    let active = true;
    if (!storeId) return;
    getShippingSavingsSummary(storeId, days)
      .then((s) => {
        if (active) setSummary(s);
      })
      .catch(() => {
        if (active) setSummary(null);
      });
    return () => {
      active = false;
    };
  }, [storeId, days]);

  if (!summary || summary.labels_with_baseline === 0) {
    return (
      <div className="rounded-xl border border-[color:var(--sll-b-border,var(--sll-border))] bg-[color:var(--sll-b-surface,var(--sll-surface))] p-4 text-xs text-[color:var(--sll-text-muted)]">
        <div className="mb-1 flex items-center gap-1.5 font-bold uppercase tracking-wide text-[color:var(--sll-text)]">
          <Sparkles size={14} className="text-[color:var(--sll-b-brand)]" />
          Dica do Noah · Multi-cotação de frete
        </div>
        Ainda não há etiquetas com comparativo da integradora padrão nos últimos {days} dias para calcular a economia real.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[color:var(--sll-b-brand)]">
            <TrendingDown size={14} />
            Economia real · últimos {days} dias
          </div>
          <div className="text-2xl font-black text-[color:var(--sll-text)]">
            {brl(summary.total_savings)}
          </div>
          <p className="text-xs text-[color:var(--sll-text-muted)]">
            Calculado sobre {summary.labels_with_baseline} etiquetas com base comparável na sua integradora padrão
            {summary.baseline_provider ? ` (${summary.baseline_provider})` : ''}.
            {summary.top_saving_provider && summary.top_saving_amount > 0
              ? ` Maior economia via ${summary.top_saving_provider} (${brl(summary.top_saving_amount)}).`
              : ''}
          </p>
        </div>
      </div>
    </div>
  );
}
