import { useEffect, useMemo, useState } from 'react';
import { Loader2, TrendingDown } from 'lucide-react';
import { getRealShippingSavings, type RealShippingSavingsSummary } from '../services/shippingSavings';

interface ShippingSavingsReportProps {
  storeId: string;
}

type Preset = '7d' | '30d' | '90d' | '365d' | 'custom';

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR');
};

export function ShippingSavingsReport({ storeId }: ShippingSavingsReportProps) {
  const [preset, setPreset] = useState<Preset>('30d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<RealShippingSavingsSummary | null>(null);

  const range = useMemo(() => {
    const now = new Date();
    if (preset === 'custom') {
      const start = customStart ? new Date(`${customStart}T00:00:00`).toISOString() : new Date(now.getTime() - 30 * 86400_000).toISOString();
      const end = customEnd ? new Date(`${customEnd}T23:59:59`).toISOString() : undefined;
      return { since: start, until: end };
    }
    const days = preset === '7d' ? 7 : preset === '30d' ? 30 : preset === '90d' ? 90 : 365;
    return { since: new Date(now.getTime() - days * 86400_000).toISOString(), until: undefined };
  }, [preset, customStart, customEnd]);

  useEffect(() => {
    let active = true;
    if (!storeId) { setSummary(null); setLoading(false); return; }
    setLoading(true);
    setSummary(null);
    getRealShippingSavings(storeId, range.since, range.until)
      .then((res) => {
        if (active) setSummary(res);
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
  }, [storeId, range.since, range.until]);

  const presets: { key: Preset; label: string }[] = [
    { key: '7d', label: '7 dias' },
    { key: '30d', label: '30 dias' },
    { key: '90d', label: '90 dias' },
    { key: '365d', label: '1 ano' },
    { key: 'custom', label: 'Personalizado' },
  ];

  const sameValue = summary ? Math.abs(summary.total_max - summary.total_min) < 0.01 : true;

  return (
    <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-[color:var(--sll-text)]">
            <TrendingDown size={16} className="text-[color:var(--sll-b-brand)]" />
            Economia real em fretes (comprados / despachados)
          </h3>
          <p className="text-xs text-[color:var(--sll-text-muted)]">
            Soma apenas fretes efetivamente comprados ou despachados — cotações abandonadas não entram no cálculo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[color:var(--sll-b-card-bd)] p-1">
          {presets.map((p) => {
            const on = preset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => setPreset(p.key)}
                className={
                  on
                    ? 'cursor-pointer rounded-lg bg-[color:var(--sll-b-brand)] px-2.5 py-1 text-[11px] font-bold text-white'
                    : 'cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[color:var(--sll-text-muted)] hover:text-[color:var(--sll-text)]'
                }
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 text-[color:var(--sll-text-muted)]">
            De:
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="rounded-lg border border-[color:var(--sll-b-card-bd)] bg-transparent px-2 py-1 text-[color:var(--sll-text)]"
            />
          </label>
          <label className="flex items-center gap-1.5 text-[color:var(--sll-text-muted)]">
            Até:
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="rounded-lg border border-[color:var(--sll-b-card-bd)] bg-transparent px-2 py-1 text-[color:var(--sll-text)]"
            />
          </label>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-[color:var(--sll-text-muted)]">
          <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /> Carregando...
        </div>
      ) : !summary || summary.count === 0 ? (
        <div className="rounded-xl border border-dashed border-[color:var(--sll-b-card-bd)] p-6 text-center text-xs text-[color:var(--sll-text-muted)]">
          Nenhum frete comprado ou despachado encontrado no período selecionado.
        </div>
      ) : (
        <>
          <div className="flex flex-col justify-between rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">
                  Economia de frete ({preset === 'custom' ? 'período personalizado' : preset === '7d' ? '7d' : preset === '30d' ? '30d' : preset === '90d' ? '90d' : '12m'})
                </p>
                <p className="mt-1 text-2xl font-black text-[color:var(--sll-text)]">
                  {sameValue
                    ? brl(summary.total_max)
                    : `${brl(summary.total_min)} a ${brl(summary.total_max)}`}
                </p>
                <p className="mt-1 text-xs text-[color:var(--sll-text-muted)]">
                  {summary.count.toLocaleString('pt-BR')} {summary.count === 1 ? 'etiqueta gerada' : 'etiquetas geradas'} · Total pago: <strong>{brl(summary.total_paid)}</strong>
                </p>
              </div>
              <TrendingDown size={18} className="shrink-0 text-[color:var(--sll-b-brand)]" />
            </div>
          </div>

          {summary.by_provider.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-3">
              {summary.by_provider.map((pv) => (
                <div key={pv.provider} className="rounded-xl border border-[color:var(--sll-b-card-bd)] p-3.5">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
                    {pv.provider}
                  </div>
                  <div className="mt-1 text-sm font-bold text-[color:var(--sll-text)]">
                    {brl(pv.savings_min)} a {brl(pv.savings_max)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[color:var(--sll-text-muted)]">
                    {pv.count} {pv.count === 1 ? 'envio' : 'envios'} · Pago: {brl(pv.paid)}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-[color:var(--sll-b-card-bd)] text-[11px] uppercase tracking-wide text-[color:var(--sll-text-muted)]">
                  <th className="py-2 pr-3">Data</th>
                  <th className="py-2 pr-3">Pedido</th>
                  <th className="py-2 pr-3">Integradora</th>
                  <th className="py-2 pr-3">Serviço</th>
                  <th className="py-2 pr-3 text-right">Pago</th>
                  <th className="py-2 pr-3 text-right">Concorrentes</th>
                  <th className="py-2 text-right">Economia real</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((r) => (
                  <tr key={r.id} className="border-b border-[color:var(--sll-b-card-bd)]/60">
                    <td className="py-2 pr-3 whitespace-nowrap">{fmtDate(r.dispatched_at)}</td>
                    <td className="py-2 pr-3 font-semibold">{r.order_number ? `#${r.order_number}` : '—'}</td>
                    <td className="py-2 pr-3">{r.provider}</td>
                    <td className="py-2 pr-3">{[r.carrier, r.service_name].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{brl(r.paid_price)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-[color:var(--sll-text-muted)]">
                      {r.min_competitor_price != null && r.max_competitor_price != null
                        ? `${brl(r.min_competitor_price)} – ${brl(r.max_competitor_price)}`
                        : '—'}
                    </td>
                    <td className="py-2 text-right font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {brl(r.savings_min_amount)} a {brl(r.savings_max_amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}