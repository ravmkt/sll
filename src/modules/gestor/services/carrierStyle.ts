import type { CSSProperties } from 'react';

// Excecao documentada: cores de marca das transportadoras (identidade de terceiros).
// Todo o resto usa apenas tokens --sll-*. Ajuste as cores aqui.
// Usado na Expedicao e em Configuracoes > Logistica (Fretes e vinculos): mesma cor em todo lugar.
type Brand = { test: RegExp; bg: string; fg: string; bd?: string };

const BRANDS: Brand[] = [
  { test: /correios|sedex|\bpac\b|mini envios/i, bg: 'var(--sll-carrier-yellow)', fg: 'var(--sll-carrier-blue-dark)' },
  { test: /j\s?&\s?t|jt\s?express/i, bg: 'var(--sll-carrier-red)', fg: 'var(--sll-carrier-white)' },
  { test: /jadlog/i, bg: 'var(--sll-carrier-white)', fg: 'var(--sll-carrier-jadlog)', bd: 'var(--sll-carrier-jadlog)' },
  { test: /loggi/i, bg: 'var(--sll-carrier-loggi)', fg: 'var(--sll-carrier-white)' },
  { test: /total express/i, bg: 'var(--sll-carrier-orange)', fg: 'var(--sll-carrier-white)' },
  { test: /melhor envio/i, bg: 'var(--sll-carrier-navy)', fg: 'var(--sll-carrier-white)' },
];

const BASE = 'inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold';
// Frete simples (e qualquer frete proprio sem marca): azul da marca do tema.
const DEFAULT_CLS = BASE + ' bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]';
// Retirada: verde (token de sucesso), diferente do Frete simples.
const PICKUP_CLS =
  BASE + ' bg-[color:color-mix(in_srgb,var(--sll-success)_16%,transparent)] text-[color:var(--sll-success)]';
// Sem transportadora: neutro e apagado.
const NEUTRAL_CLS = BASE + ' border border-[color:var(--sll-b-card-bd)] text-[color:var(--sll-b-tx-400)] opacity-70';

export function carrierProps(label: string, hint?: string | null): { className: string; style?: CSSProperties } {
  if (/sem transportadora/i.test(label)) return { className: NEUTRAL_CLS };
  if (/retirada|balc/i.test(label)) return { className: PICKUP_CLS };
  if (/frete simples/i.test(label)) return { className: DEFAULT_CLS };
  const text = label + ' ' + (hint ?? '');
  const b = BRANDS.find((x) => x.test.test(text));
  if (!b) return { className: DEFAULT_CLS };
  return {
    className: BASE,
    style: { backgroundColor: b.bg, color: b.fg, border: b.bd ? '1px solid ' + b.bd : undefined },
  };
}