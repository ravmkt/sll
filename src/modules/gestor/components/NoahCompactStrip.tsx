import { ChevronRight, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { NoahTip, NoahTipKind } from './DicaDoNoahCard';

const KIND_STYLE: Record<NoahTipKind, { dot: string; border: string; badge: string; label: string; img: string }> = {
  oportunidade: {
    dot: 'bg-emerald-500',
    border: 'border-emerald-200 hover:border-emerald-400 dark:border-emerald-800/60',
    badge: 'bg-emerald-600 text-white',
    label: 'Oportunidade',
    img: '/assets/noah-a1.png',
  },
  atencao: {
    dot: 'bg-amber-500',
    border: 'border-amber-200 hover:border-amber-400 dark:border-amber-800/60',
    badge: 'bg-amber-600 text-white',
    label: 'Atenção',
    img: '/assets/noah-pergunta.png',
  },
  problema: {
    dot: 'bg-rose-500',
    border: 'border-rose-200 hover:border-rose-400 dark:border-rose-800/60',
    badge: 'bg-rose-600 text-white',
    label: 'Problema',
    img: '/assets/noah-a3.png',
  },
  conquista: {
    dot: 'bg-[color:var(--sll-b-brand)]',
    border: 'border-[color:var(--sll-b-brand-border)] hover:border-[color:var(--sll-b-brand)]',
    badge: 'bg-[color:var(--sll-b-brand)] text-white',
    label: 'Conquista',
    img: '/assets/noah-a2.png',
  },
};

export function NoahCompactStrip({
  tips,
  totalCount,
  onSelectTip,
  onViewAll,
  className,
}: {
  tips: NoahTip[];
  totalCount: number;
  onSelectTip: (tip: NoahTip) => void;
  onViewAll: () => void;
  className?: string;
}) {
  const shown = tips.slice(0, 3);
  if (shown.length === 0 && totalCount === 0) return null;

  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3 py-2.5 shadow-xs lg:flex-row lg:items-center print:border-slate-300',
        className,
      )}
    >
      <div className="flex shrink-0 items-center gap-2 pr-1">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
          <Sparkles size={14} />
        </span>
        <div className="leading-tight">
          <p className="text-[11px] font-black uppercase tracking-wide text-[color:var(--sll-text)]">
            Dicas do Noah
          </p>
          <p className="text-[10px] text-[color:var(--sll-text-muted)]">
            {shown.length > 0 ? `Top ${shown.length} desta aba` : 'Sem alertas aqui'}
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-0.5 lg:pb-0 [scrollbar-width:thin]">
        {shown.map((tip) => {
          const st = KIND_STYLE[tip.kind];
          return (
            <button
              key={tip.id}
              type="button"
              onClick={() => onSelectTip(tip)}
              className={cn(
                'group flex min-w-[220px] flex-1 cursor-pointer items-center gap-2.5 rounded-xl border bg-[color:var(--sll-b-bg-0)] px-2.5 py-2 text-left transition',
                st.border,
              )}
            >
              <img
                src={st.img}
                alt="Noah"
                className="h-8 w-8 shrink-0 object-contain drop-shadow-xs"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className={cn('rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase leading-none', st.badge)}>
                    {st.label}
                  </span>
                  {tip.includeLegacy && (
                    <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                      Migr.
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-xs font-extrabold text-[color:var(--sll-text)]">
                  {tip.title}
                </p>
                <p className="truncate text-[10px] text-[color:var(--sll-text-muted)]">
                  {tip.impactMonthly > 0
                    ? `Impacto ~R$ ${Math.round(tip.impactMonthly).toLocaleString('pt-BR')}/mês`
                    : tip.summary}
                </p>
              </div>
              <ChevronRight size={14} className="shrink-0 text-[color:var(--sll-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[color:var(--sll-b-brand)]" />
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onViewAll}
        className="shrink-0 cursor-pointer rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-3 py-2 text-[11px] font-extrabold text-[color:var(--sll-b-brand)] transition hover:bg-[color:var(--sll-b-brand)] hover:text-white print:hidden"
      >
        Ver todas ({totalCount})
      </button>
    </div>
  );
}
