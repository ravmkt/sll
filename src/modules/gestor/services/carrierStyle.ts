import type { CSSProperties } from 'react';

type Brand = { test: RegExp; bg: string; fg: string; bd?: string };

const BRANDS: Brand[] = [
  { test: /correios|sedex|\bpac\b|mini envios/i, bg: 'var(--sll-carrier-yellow)', fg: 'var(--sll-carrier-blue-dark)' },
  { test: /j\s?&\s?t|jt\s?express/i, bg: 'var(--sll-carrier-red)', fg: 'var(--sll-carrier-white)' },
  { test: /jadlog/i, bg: 'var(--sll-carrier-white)', fg: 'var(--sll-carrier-jadlog)', bd: 'var(--sll-carrier-jadlog)' },
  { test: /loggi/i, bg: 'var(--sll-carrier-loggi)', fg: 'var(--sll-carrier-white)' },
  { test: /total express/i, bg: 'var(--sll-carrier-orange)', fg: 'var(--sll-carrier-white)' },
  { test: /melhor envio/i, bg: 'var(--sll-carrier-navy)', fg: 'var(--sll-carrier-white)' },
];

export const SERVICE_COLOR_PRESETS: { label: string; hex: string }[] = [
  { label: 'Automático', hex: '' },
  { label: 'Vermelho (J&T)', hex: '#dc2626' },
  { label: 'Amarelo (Correios)', hex: '#facc15' },
  { label: 'Azul Royal', hex: '#2563eb' },
  { label: 'Verde (Retirada)', hex: '#16a34a' },
  { label: 'Laranja', hex: '#ea580c' },
  { label: 'Roxo', hex: '#7c3aed' },
  { label: 'Marinho', hex: '#1e3a8a' },
  { label: 'Cinza Grafite', hex: '#334155' },
];

const BASE = 'inline-flex min-w-[10.5rem] items-center justify-center whitespace-nowrap rounded-full px-3 py-0.5 text-[11px] font-bold';
const DEFAULT_CLS = BASE + ' bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]';
const PICKUP_CLS =
  BASE + ' bg-[color:color-mix(in_srgb,var(--sll-success)_16%,transparent)] text-[color:var(--sll-success)]';
const NEUTRAL_CLS = BASE + ' border border-[color:var(--sll-b-card-bd)] text-[color:var(--sll-b-tx-400)] opacity-70';

function contrastText(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#ffffff';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 155 ? '#0f172a' : '#ffffff';
}

export function carrierProps(
  label: string,
  hint?: string | null,
  customColor?: string | null,
): { className: string; style?: CSSProperties } {
  const c = (customColor ?? '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(c)) {
    return {
      className: BASE,
      style: {
        backgroundColor: c,
        color: contrastText(c),
        border: c.toLowerCase() === '#ffffff' ? '1px solid #cbd5e1' : undefined,
      },
    };
  }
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