import { useMemo, useState } from 'react';
import { AlertTriangle, Award, Clock, MapPin, RefreshCw, Sparkles, Tag } from 'lucide-react';
import type { NormalizedQuote, ProviderQuoteError } from '../services/shippingMultiQuote';

interface MultiQuotePanelProps {
  quotes: NormalizedQuote[];
  errors?: ProviderQuoteError[];
  selectedKey: string | null;
  onSelect: (quote: NormalizedQuote) => void;
  onRefresh?: () => void;
  loading?: boolean;
  cached?: boolean;
  expiresAt?: string | null;
  baselineProvider?: string | null;
  maxDeliveryDays?: number | null;
  allowPromotionalInAuto?: boolean;
  onToggleAllowPromotional?: (value: boolean) => void;
  onChangeMaxDays?: (days: number | null) => void;
}

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const quoteKey = (q: NormalizedQuote) =>
  `${q.provider}:${q.service_code}:${q.service_name}`;

export function MultiQuotePanel({
  quotes,
  errors = [],
  selectedKey,
  onSelect,
  onRefresh,
  loading = false,
  cached = false,
  expiresAt,
  baselineProvider,
  maxDeliveryDays,
  allowPromotionalInAuto = false,
  onToggleAllowPromotional,
  onChangeMaxDays,
}: MultiQuotePanelProps) {
  const [sortBy, setSortBy] = useState<'price' | 'days'>('price');

  const sorted = useMemo(() => {
    const list = [...quotes];
    if (sortBy === 'days') {
      return list.sort((a, b) => a.delivery_days - b.delivery_days || a.price - b.price);
    }
    return list.sort((a, b) => a.price - b.price || a.delivery_days - b.delivery_days);
  }, [quotes, sortBy]);

  const expiresLabel = useMemo(() => {
    if (!expiresAt) return null;
    const d = new Date(expiresAt);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }, [expiresAt]);

  const selectedQuote = useMemo(
    () => sorted.find((q) => quoteKey(q) === selectedKey) ?? null,
    [sorted, selectedKey],
  );

  return (
    <div className="space-y-3 rounded-xl border border-[color:var(--sll-b-border,var(--sll-border))] bg-[color:var(--sll-b-surface,var(--sll-surface))] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-bold uppercase tracking-wide text-[color:var(--sll-text)]">
            Multi-cotação de frete
          </h3>
          {cached && (
            <span className="rounded-full border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--sll-b-brand)]">
              Cache curto
            </span>
          )}
          {expiresLabel && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[color:var(--sll-text-muted)]">
              <Clock size={12} /> Válida até {expiresLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSortBy('price')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
              sortBy === 'price'
                ? 'bg-[color:var(--sll-b-brand)] text-white'
                : 'border border-[color:var(--sll-b-border,var(--sll-border))] text-[color:var(--sll-text-muted)] hover:text-[color:var(--sll-text)]'
            }`}
          >
            Menor preço
          </button>
          <button
            type="button"
            onClick={() => setSortBy('days')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
              sortBy === 'days'
                ? 'bg-[color:var(--sll-b-brand)] text-white'
                : 'border border-[color:var(--sll-b-border,var(--sll-border))] text-[color:var(--sll-text-muted)] hover:text-[color:var(--sll-text)]'
            }`}
          >
            Menor prazo
          </button>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-md border border-[color:var(--sll-b-border,var(--sll-border))] px-2.5 py-1 text-xs font-semibold text-[color:var(--sll-text)] hover:bg-[color:var(--sll-b-brand-soft)] disabled:opacity-50"
            >
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
              Atualizar
            </button>
          )}
        </div>
      </div>

      {onChangeMaxDays && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[color:var(--sll-b-border,var(--sll-border))] px-3 py-2 text-xs">
          <label className="flex items-center gap-2 text-[color:var(--sll-text)]">
            <span className="font-semibold">Regra lote (mais barata até):</span>
            <input
              type="number"
              min={1}
              max={60}
              value={maxDeliveryDays ?? ''}
              onChange={(e) => {
                const v = Number(e.target.value);
                onChangeMaxDays(Number.isFinite(v) && v > 0 ? v : null);
              }}
              placeholder="X"
              className="w-16 rounded border border-[color:var(--sll-b-border,var(--sll-border))] bg-transparent px-2 py-0.5 text-center font-semibold text-[color:var(--sll-text)]"
            />
            <span className="text-[color:var(--sll-text-muted)]">dias úteis</span>
          </label>
          {onToggleAllowPromotional && (
            <label className="flex cursor-pointer items-center gap-1.5 text-[color:var(--sll-text-muted)]">
              <input
                type="checkbox"
                checked={allowPromotionalInAuto}
                onChange={(e) => onToggleAllowPromotional(e.target.checked)}
              />
              Permitir tarifa promocional no lote automático
            </label>
          )}
        </div>
      )}

      {errors.length > 0 && (
        <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-300">
          {errors.map((err) => (
            <div key={err.provider} className="flex items-center gap-1.5">
              <AlertTriangle size={13} className="shrink-0" />
              <span>
                <strong>{err.provider_label}:</strong> {err.message}
              </span>
            </div>
          ))}
        </div>
      )}

      {sorted.length === 0 ? (
        <div className="py-6 text-center text-xs text-[color:var(--sll-text-muted)]">
          {loading ? 'Cotando em paralelo nas integradoras...' : 'Nenhuma cotação disponível para esta base de peso/dimensões.'}
        </div>
      ) : (
        <div className="space-y-2">
          {sorted.map((q) => {
            const key = quoteKey(q);
            const active = key === selectedKey;
            const daysText = q.days_min !== q.days_max ? `${q.days_min} a ${q.days_max} dias úteis` : `${q.delivery_days} dias úteis`;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onSelect(q)}
                className={`w-full rounded-lg border p-3 text-left transition ${
                  active
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                    : 'border-[color:var(--sll-b-border,var(--sll-border))] hover:border-[color:var(--sll-b-brand-border)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-[color:var(--sll-text)]">
                        {q.carrier} · {q.service_name}
                      </span>
                      <span className="rounded border border-[color:var(--sll-b-border,var(--sll-border))] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[color:var(--sll-text-muted)]">
                        {q.provider_label}
                      </span>
                      {q.recommended && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--sll-b-brand)] px-2 py-0.5 text-[10px] font-bold text-white">
                          <Award size={10} /> Recomendado
                        </span>
                      )}
                      {q.is_promotional && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          <Tag size={10} /> {q.promo_condition || 'preço promocional — confira condições'}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[color:var(--sll-text-muted)]">
                      <span className="inline-flex items-center gap-1">
                        <Clock size={11} /> {daysText}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin size={11} /> {q.drop_off_location}
                      </span>
                    </div>
                  </div>

                  <div className="text-right">
                    {q.is_promotional && q.original_price != null && (
                      <div className="text-[11px] text-[color:var(--sll-text-muted)] line-through">
                        {brl(q.original_price)}
                      </div>
                    )}
                    <div className="text-base font-black text-[color:var(--sll-text)]">
                      {brl(q.price)}
                    </div>
                    {q.baseline_price != null && q.savings_amount != null && q.savings_amount > 0 && (
                      <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        Economia de {brl(q.savings_amount)} vs. padrão
                      </div>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {selectedQuote && selectedQuote.baseline_price != null && selectedQuote.savings_amount != null && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
          <Sparkles size={14} className="shrink-0" />
          <span>
            {selectedQuote.savings_amount > 0
              ? `Você economiza ${brl(selectedQuote.savings_amount)} comparado à sua integradora padrão (${baselineProvider || selectedQuote.baseline_provider}).`
              : `Opção selecionada está ${brl(Math.abs(selectedQuote.savings_amount))} ${selectedQuote.savings_amount === 0 ? 'igual à' : 'acima da'} sua integradora padrão.`}
          </span>
        </div>
      )}
    </div>
  );
}
