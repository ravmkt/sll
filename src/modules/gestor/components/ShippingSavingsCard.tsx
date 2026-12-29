import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles, TrendingDown } from 'lucide-react';
import { getRealShippingSavings, type RealShippingSavingsSummary } from '../services/shippingSavings';

interface ShippingSavingsCardProps {
  storeId: string;
  days?: number;
  compact?: boolean;
  showLink?: boolean;
  variant?: 'banner' | 'home';
}

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function ShippingSavingsCard({
  storeId,
  days = 30,
  compact = false,
  showLink = true,
  variant = 'banner',
}: ShippingSavingsCardProps) {
  const [summary, setSummary] = useState<RealShippingSavingsSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    if (!storeId) { setSummary(null); setLoading(false); return; }
    setLoading(true);
    setSummary(null);
    const since = new Date(Date.now() - days * 86400_000).toISOString();
    getRealShippingSavings(storeId, since)
      .then((s) => {
        if (active) setSummary(s);
      })
      .catch(() => {
        if (active) setSummary(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [storeId, days]);

  const sameValue = summary ? Math.abs(summary.total_max - summary.total_min) < 0.01 : true;

  if (variant === 'home') {
    const count = summary?.count ?? 0;
    return (
      <div className="flex flex-col justify-between rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">
              Economia de frete ({days}d)
            </p>
            <p className="mt-1 text-2xl font-black text-[color:var(--sll-text)]">
              {loading
                ? '—'
                : !summary || count === 0
                  ? brl(0)
                  : sameValue
                    ? brl(summary.total_max)
                    : `${brl(summary.total_min)} a ${brl(summary.total_max)}`}
            </p>
            <p className="mt-1 text-xs text-[color:var(--sll-text-muted)]">
              {loading
                ? 'Carregando...'
                : count === 0
                  ? `Nenhuma etiqueta gerada nos últimos ${days} dias`
                  : `${count.toLocaleString('pt-BR')} ${count === 1 ? 'etiqueta gerada' : 'etiquetas geradas'}`}
            </p>
          </div>
          <TrendingDown size={18} className="shrink-0 text-[color:var(--sll-b-brand)]" />
        </div>

        <div className="mt-3 pt-2 border-t border-[color:var(--sll-b-card-bd)]/60">
          <Link
            to="/dashboard/modules/gestor/relatorios?aba=fretes"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline"
          >
            Ver relatório completo <ArrowRight size={13} />
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-[color:var(--sll-b-border,var(--sll-border))] bg-[color:var(--sll-b-surface,var(--sll-surface))] p-4 text-xs text-[color:var(--sll-text-muted)]">
        Carregando...
      </div>
    );
  }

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