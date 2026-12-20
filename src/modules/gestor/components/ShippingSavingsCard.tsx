import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles, TrendingDown } from 'lucide-react';
import { getRealShippingSavings, type RealShippingSavingsSummary } from '../services/shippingSavings';

interface ShippingSavingsCardProps {
  storeId: string;
  days?: number;
  compact?: boolean;
  showLink?: boolean;
}

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function ShippingSavingsCard({
  storeId,
  days = 30,
  compact = false,
  showLink = true,
}: ShippingSavingsCardProps) {
  const [summary, setSummary] = useState<RealShippingSavingsSummary | null>(null);

  useEffect(() => {
    let active = true;
    if (!storeId) return;
    const since = new Date(Date.now() - days * 86400_000).toISOString();
    getRealShippingSavings(storeId, since)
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

  if (!summary || summary.count === 0) {
    return (
      <div className="rounded-xl border border-[color:var(--sll-b-border,var(--sll-border))] bg-[color:var(--sll-b-surface,var(--sll-surface))] p-4 text-xs text-[color:var(--sll-text-muted)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold uppercase tracking-wide text-[color:var(--sll-text)]">
            <Sparkles size={14} className="text-[color:var(--sll-b-brand)]" />
            Economia real de fretes · últimos {days} dias
          </div>
          {showLink && (
            <Link
              to="/dashboard/modules/gestor/relatorios?aba=fretes"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[color:var(--sll-b-brand)] hover:underline"
            >
              Ver relatório <ArrowRight size={12} />
            </Link>
          )}
        </div>
        <p className="mt-1">
          Ainda não há fretes comprados/despachados nos últimos {days} dias para calcular a economia real.
        </p>
      </div>
    );
  }

  const sameValue = Math.abs(summary.total_max - summary.total_min) < 0.01;

  return (
    <div className="rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[color:var(--sll-b-brand)]">
            <TrendingDown size={14} />
            Economia real de fretes · últimos {days} dias
          </div>
          <div className={compact ? 'text-xl font-black text-[color:var(--sll-text)]' : 'text-2xl font-black text-[color:var(--sll-text)]'}>
            {sameValue
              ? `Você economizou ${brl(summary.total_max)}`
              : `Você economizou de ${brl(summary.total_min)} até ${brl(summary.total_max)}`}
          </div>
          <p className="text-xs text-[color:var(--sll-text-muted)]">
            Baseado em <strong>{summary.count}</strong> {summary.count === 1 ? 'frete comprado/despachado' : 'fretes comprados/despachados'} (total pago: {brl(summary.total_paid)}).
          </p>
        </div>
        {showLink && (
          <Link
            to="/dashboard/modules/gestor/relatorios?aba=fretes"
            className="inline-flex items-center gap-1 rounded-lg border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-bg-0,transparent)] px-3 py-1.5 text-xs font-semibold text-[color:var(--sll-b-brand)] transition hover:opacity-80"
          >
            Ver detalhamento <ArrowRight size={13} />
          </Link>
        )}
      </div>
    </div>
  );
}