import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';

type Props = {
  provider?: string;
  file?: string;
  name: string;
  /** Lado da caixa quadrada. No modo bare vira a ALTURA do logo. */
  size?: number;
  className?: string;
  /** Logo solto (sem caixa nem borda), para titulos de modal. Sem arquivo, mostra o nome em texto. */
  bare?: boolean;
};

const BASE = `${import.meta.env.BASE_URL}assets/platforms/`;

export default function GatewayLogo({ provider, file, name, size = 52, className, bare = false }: Props) {
  const candidates = useMemo(() => {
    const slug = (provider ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const given = file ? file.split('/').pop() : undefined;
    const list = [slug && `gate-${slug}.png`, given, slug && `${slug}.png`].filter((x): x is string => !!x);
    return Array.from(new Set(list));
  }, [provider, file]);

  const [idx, setIdx] = useState(0);
  useEffect(() => { setIdx(0); }, [candidates]);

  const box = { width: size, height: size };
  const src = candidates[idx];

  if (!src) {
    if (bare) {
      return <span className={cn('text-lg font-extrabold text-[color:var(--sll-p-text)]', className)}>{name}</span>;
    }
    return (
      <div
        style={box}
        className={cn('flex shrink-0 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-lg font-extrabold text-[color:var(--sll-b-brand)]', className)}
        aria-label={name}
      >
        {name.trim().charAt(0).toUpperCase()}
      </div>
    );
  }

  if (bare) {
    return (
      <img
        src={`${BASE}${src}`}
        alt={name}
        draggable={false}
        onError={() => setIdx((i) => i + 1)}
        style={{ height: size }}
        className={cn('w-auto max-w-[12rem] object-contain', className)}
      />
    );
  }

  return (
    <div
      style={box}
      className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-tbl-bg)] p-1.5', className)}
    >
      <img
        src={`${BASE}${src}`}
        alt={name}
        loading="lazy"
        draggable={false}
        onError={() => setIdx((i) => i + 1)}
        className="h-full w-full object-contain"
      />
    </div>
  );
}