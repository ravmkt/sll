import { useState } from 'react';
import { cn } from '@/lib/utils';

type Props = { file: string; name: string; size?: number; className?: string };

/** Logo do gateway (public/assets/platforms/gate-*.png). Fundo fixo claro: logos de terceiros nao mudam com o tema. */
export default function GatewayLogo({ file, name, size = 48, className }: Props) {
  const [broken, setBroken] = useState(false);
  const box = { width: size, height: size };
  const base = 'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl';
  if (broken) {
    return (
      <span style={{ ...box, fontSize: Math.round(size * 0.4) }}
        className={cn(base, 'bg-[color:var(--sll-b-brand-soft)] font-bold uppercase text-[color:var(--sll-b-brand)]', className)}>
        {name.trim().charAt(0) || '?'}
      </span>
    );
  }
  return (
    <span style={box} className={cn(base, 'border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-carrier-white)] p-1', className)}>
      <img src={'/assets/platforms/' + file} alt={name} loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-contain" />
    </span>
  );
}