/**
 * Cor livre de status personalizado (dado do lojista, nao cor estrutural do app).
 * Aceita HEX (#f80 ou #rrggbb) e RGB (255,136,0 / rgb(255,136,0)).
 */
const clamp = (n: number): number => Math.max(0, Math.min(255, Math.round(n)));
const toHex2 = (n: number): string => clamp(n).toString(16).padStart(2, '0');

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`;
}

export function hexToRgb(hex: string): [number, number, number] | null {
  const h = normalizeHex(hex);
  if (!h) return null;
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

/** Retorna #rrggbb minusculo ou null se invalido. */
export function normalizeHex(input: string | null | undefined): string | null {
  const s = String(input ?? '').trim().toLowerCase();
  const m = s.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return `#${h}`;
}

/** Aceita HEX ou RGB e devolve #rrggbb, ou null. */
export function parseColorInput(input: string | null | undefined): string | null {
  const s = String(input ?? '').trim();
  if (!s) return null;
  const hex = normalizeHex(s);
  if (hex) return hex;
  const m = s.match(/^(?:rgb\(\s*)?(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*\)?$/i);
  if (!m) return null;
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if ([r, g, b].some((n) => n > 255)) return null;
  return rgbToHex(r, g, b);
}

/** Cor de texto com melhor contraste sobre o fundo (escuro ou claro). */
export function readableTextColor(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return 'inherit';
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.4 ? 'var(--sll-contrast-dark)' : 'var(--sll-contrast-light)';
}