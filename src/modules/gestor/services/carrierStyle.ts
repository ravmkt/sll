import type { CSSProperties } from 'react';

// Excecao documentada: cores de marca das transportadoras (identidade de terceiros).
// Todo o resto usa apenas tokens --sll-*. Ajuste as cores aqui.
type Brand = { test: RegExp; bg: string; fg: string; bd?: string };

const BRANDS: Brand[] = [
  { test: /correios|sedex|\bpac\b|mini envios/i, bg: '#FFCC00', fg: '#003DA5' },
  { test: /j\s?&\s?t|jt\s?express/i, bg: '#D6001C', fg: '#FFFFFF' },
  { test: /jadlog/i, bg: '#FFFFFF', fg: '#D40511', bd: '#D40511' },
  { test: /loggi/i, bg: '#1D6FF2', fg: '#FFFFFF' },
  { test: /total express/i, bg: '#F26F21', fg: '#FFFFFF' },
  { test: /melhor envio/i, bg: '#0D2C54', fg: '#FFFFFF' },
];

const BASE = 'inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold';
const DEFAULT_CLS = BASE + ' bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]';
const NEUTRAL_CLS = BASE + ' border border-[color:var(--sll-b-card-bd)] text-[color:var(--sll-b-tx-400)]';

export function carrierProps(label: string, hint?: string | null): { className: string; style?: CSSProperties } {
  if (/balc|retirada|sem transportadora/i.test(label)) return { className: NEUTRAL_CLS };
  const text = label + ' ' + (hint ?? '');
  const b = BRANDS.find((x) => x.test.test(text));
  if (!b) return { className: DEFAULT_CLS };
  return {
    className: BASE,
    style: { backgroundColor: b.bg, color: b.fg, border: b.bd ? '1px solid ' + b.bd : undefined },
  };
}