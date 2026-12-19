import { AlertTriangle } from 'lucide-react';

export const SUSPECT_VALUE_LABEL = 'valor suspeito/premissa não confirmada';

type Props = {
  reason?: string;
  className?: string;
  compact?: boolean;
};

/**
 * Selo padrão da trava anti-placeholder.
 * Valores marcados com este selo não devem entrar em manchetes (hero KPIs) nem em cálculos de impacto.
 */
export function SuspectValueBadge({ reason, className = '', compact = false }: Props) {
  return (
    <span
      title={reason || SUSPECT_VALUE_LABEL}
      className={[
        'inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 font-semibold text-amber-700 dark:text-amber-300',
        compact ? 'px-1.5 py-0.5 text-[10px] leading-tight' : 'px-2 py-0.5 text-[11px] leading-tight',
        className,
      ].join(' ')}
    >
      <AlertTriangle className={compact ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} />
      <span>{SUSPECT_VALUE_LABEL}</span>
    </span>
  );
}
