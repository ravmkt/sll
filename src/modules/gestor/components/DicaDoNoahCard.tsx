import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BaseBadge } from './BaseBadge';

export type NoahTipKind = 'oportunidade' | 'atencao' | 'problema' | 'conquista';

export interface NoahTip {
  id: string;
  kind: NoahTipKind;
  title: string;
  summary: string;
  metrics?: string[];
  formula: string;
  baseLabel: string;
  n?: number;
  coveragePct?: number | null;
  includeLegacy?: boolean;
  impactScore?: number;
  ctaLabel?: string;
  onAction?: () => void;
}

const KIND_META: Record<
  NoahTipKind,
  { label: string; wrap: string; pill: string; img: string; cta: string }
> = {
  oportunidade: {
    label: 'Oportunidade',
    wrap: 'border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)]/50',
    pill: 'bg-[color:var(--sll-b-brand)] text-white',
    img: '/assets/noah-a1.png',
    cta: 'text-[color:var(--sll-b-brand)] hover:underline',
  },
  atencao: {
    label: 'Atenção',
    wrap: 'border-amber-200 bg-amber-50/70 dark:border-amber-800/60 dark:bg-amber-950/30',
    pill: 'bg-amber-600 text-white',
    img: '/assets/noah-pergunta.png',
    cta: 'text-amber-800 dark:text-amber-300 hover:underline',
  },
  problema: {
    label: 'Problema',
    wrap: 'border-rose-200 bg-rose-50/70 dark:border-rose-800/60 dark:bg-rose-950/30',
    pill: 'bg-rose-600 text-white',
    img: '/assets/noah-a3.png',
    cta: 'text-rose-700 dark:text-rose-300 hover:underline',
  },
  conquista: {
    label: 'Conquista',
    wrap: 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-800/60 dark:bg-emerald-950/30',
    pill: 'bg-emerald-600 text-white',
    img: '/assets/noah-a2.png',
    cta: 'text-emerald-700 dark:text-emerald-300 hover:underline',
  },
};

export function DicaDoNoahCard({
  tip,
  onDismiss,
  compact = false,
}: {
  tip: NoahTip;
  onDismiss?: (id: string, reason: 'done' | 'later') => void;
  compact?: boolean;
}) {
  const [showWhy, setShowWhy] = useState(false);
  const meta = KIND_META[tip.kind];

  return (
    <div className={cn('relative flex flex-col justify-between rounded-2xl border p-3.5 transition', meta.wrap)}>
      <div className="flex items-start gap-2.5">
        <img
          src={meta.img}
          alt="Noah"
          className={cn(
            'shrink-0 object-contain drop-shadow-sm',
            compact ? 'h-10 w-10' : 'h-12 w-12',
          )}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-extrabold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
              Dica do Noah
            </span>
            <span className={cn('rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase', meta.pill)}>
              {meta.label}
            </span>
          </div>
          <p className="mt-1 text-xs font-extrabold leading-snug text-[color:var(--sll-text)]">
            {tip.title}
          </p>
          <p className="mt-0.5 text-[11px] leading-snug text-[color:var(--sll-text-muted)]">
            {tip.summary}
          </p>
          {tip.metrics && tip.metrics.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {tip.metrics.map((m) => (
                <span
                  key={m}
                  className="rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[color:var(--sll-text)]"
                >
                  {m}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--sll-b-card-bd)]/70 pt-2">
        <BaseBadge
          source={tip.baseLabel}
          n={tip.n}
          coveragePct={tip.coveragePct}
          includeLegacy={tip.includeLegacy}
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowWhy((v) => !v)}
            className="inline-flex cursor-pointer items-center gap-0.5 text-[10px] font-semibold text-[color:var(--sll-text-muted)] hover:text-[color:var(--sll-text)]"
          >
            Por que? {showWhy ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
          </button>
          {tip.ctaLabel && tip.onAction && (
            <button
              type="button"
              onClick={tip.onAction}
              className={cn('cursor-pointer text-[11px] font-bold', meta.cta)}
            >
              {tip.ctaLabel} →
            </button>
          )}
        </div>
      </div>

      {showWhy && (
        <div className="mt-2 rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-2.5 py-1.5 text-[10px] text-[color:var(--sll-text-muted)]">
          <strong className="text-[color:var(--sll-text)]">Fórmula / regra:</strong> {tip.formula}
        </div>
      )}

      {onDismiss && (
        <div className="mt-2 flex items-center justify-end gap-2 text-[10px]">
          <button
            type="button"
            onClick={() => onDismiss(tip.id, 'done')}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-100/70 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
          >
            <Check size={10} /> Já fiz
          </button>
          <button
            type="button"
            onClick={() => onDismiss(tip.id, 'later')}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-[color:var(--sll-text-muted)] hover:bg-[color:var(--sll-b-bg-1)]"
          >
            <X size={10} /> Não agora
          </button>
        </div>
      )}
    </div>
  );
}
