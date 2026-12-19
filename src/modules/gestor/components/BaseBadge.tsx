import { AlertTriangle, Database } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface BaseBadgeProps {
  source: string;
  n?: number;
  coveragePct?: number | null;
  includeLegacy?: boolean;
  suspectData?: boolean;
  suspectReason?: string;
  tone?: 'neutral' | 'warn' | 'brand';
  className?: string;
}

export function BaseBadge({
  source,
  n,
  coveragePct,
  includeLegacy,
  suspectData,
  suspectReason,
  tone = 'neutral',
  className,
}: BaseBadgeProps) {
  const parts: string[] = [source];
  if (typeof includeLegacy === 'boolean') {
    parts.push(includeLegacy ? 'base atual + histórico migrado' : 'base atual');
  }
  if (typeof n === 'number' && Number.isFinite(n)) {
    parts.push(`n=${n.toLocaleString('pt-BR')}`);
  }
  if (typeof coveragePct === 'number' && Number.isFinite(coveragePct)) {
    parts.push(`cob. ${coveragePct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
  }

  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1.5', className)}>
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold leading-tight',
          tone === 'warn' || suspectData
            ? 'border-amber-300/70 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300'
            : tone === 'brand'
              ? 'border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
              : 'border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-1)] text-[color:var(--sll-text-muted)]',
        )}
      >
        <Database size={10} className="shrink-0 opacity-75" />
        <span>{parts.join(' · ')}</span>
      </span>
      {suspectData && (
        <span
          title={suspectReason || 'Base migrada ou saldo-placeholder não conferido'}
          className="inline-flex items-center gap-1 rounded-full border border-rose-300/80 bg-rose-50 px-2 py-0.5 text-[10px] font-bold leading-tight text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <AlertTriangle size={10} className="shrink-0" />
          <span>valor suspeito/premissa não confirmada</span>
        </span>
      )}
    </span>
  );
}
