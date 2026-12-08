import type { CepRange, ShippingOptionRow } from './logisticaFrete';

export interface SimpleQuote {
  key: string;
  title: string;
  subtitle: string;
  price: number;
  pickup: boolean;
  useIntegrationDays: boolean;
}

/** Faixas oficiais de CEP (5 primeiros digitos) por UF. */
const UF_RANGES: ReadonlyArray<readonly [number, number, string]> = [
  [1000, 19999, 'SP'], [20000, 28999, 'RJ'], [29000, 29999, 'ES'], [30000, 39999, 'MG'],
  [40000, 48999, 'BA'], [49000, 49999, 'SE'], [50000, 56999, 'PE'], [57000, 57999, 'AL'],
  [58000, 58999, 'PB'], [59000, 59999, 'RN'], [60000, 63999, 'CE'], [64000, 64999, 'PI'],
  [65000, 65999, 'MA'], [66000, 68899, 'PA'], [68900, 68999, 'AP'], [69000, 69299, 'AM'],
  [69300, 69399, 'RR'], [69400, 69899, 'AM'], [69900, 69999, 'AC'], [70000, 72799, 'DF'],
  [72800, 72999, 'GO'], [73000, 73699, 'DF'], [73700, 76799, 'GO'], [76800, 76999, 'RO'],
  [77000, 77999, 'TO'], [78000, 78899, 'MT'], [78900, 78999, 'RO'], [79000, 79999, 'MS'],
  [80000, 87999, 'PR'], [88000, 89999, 'SC'], [90000, 99999, 'RS'],
];

const onlyDigits = (v: string): string => v.replace(/\D/g, '');

export function ufFromCep(zip: string): string | null {
  const d = onlyDigits(zip);
  if (d.length < 5) return null;
  const prefix = Number(d.slice(0, 5));
  const hit = UF_RANGES.find(([from, to]) => prefix >= from && prefix <= to);
  return hit ? hit[2] : null;
}

/** Aceita {from,to} ou texto "00000-000 - 00000-000". Faixa invalida e ignorada. */
function parseRange(r: unknown): [number, number] | null {
  let a = '';
  let b = '';
  if (typeof r === 'string') {
    const d = onlyDigits(r);
    if (d.length !== 16) return null;
    a = d.slice(0, 8);
    b = d.slice(8);
  } else if (r && typeof r === 'object') {
    const o = r as { from?: unknown; to?: unknown };
    a = onlyDigits(String(o.from ?? ''));
    b = onlyDigits(String(o.to ?? ''));
    if (a === '' || b === '') return null;
    a = a.padEnd(8, '0');
    b = b.padEnd(8, '9');
  } else {
    return null;
  }
  const from = Number(a);
  const to = Number(b);
  return Number.isFinite(from) && Number.isFinite(to) ? [from, to] : null;
}

function inRanges(zip: string, ranges: ReadonlyArray<unknown> | undefined): boolean {
  if (!ranges || ranges.length === 0) return false;
  const z = Number(onlyDigits(zip).padEnd(8, '0'));
  return ranges.some((r) => {
    const p = parseRange(r);
    return p !== null && z >= p[0] && z <= p[1];
  });
}

const upper = (list: string[] | undefined): string[] => (list ?? []).map((s) => String(s).toUpperCase());

/** Regiao de atuacao + excecoes. Sem regiao definida = Todo o Brasil. */
export function optionServesZip(o: ShippingOptionRow, zip: string): boolean {
  const uf = ufFromCep(zip);
  if (uf && upper(o.except_states).includes(uf)) return false;
  if (inRanges(zip, o.except_cep_ranges)) return false;

  const mode = String(o.region_mode ?? '').toLowerCase();
  if (mode === 'all' || mode === 'brasil' || mode === 'brazil') return true;

  const states = upper(o.states);
  const ranges = o.cep_ranges ?? [];
  if (states.length === 0 && ranges.length === 0) return true;
  if (uf && states.includes(uf)) return true;
  return inRanges(zip, ranges);
}

function prazo(min: number | null | undefined, max: number | null | undefined): string {
  if (min == null && max == null) return '';
  if (min === max || max == null) return `${min} dia(s) úteis`;
  if (min == null) return `${max} dia(s) úteis`;
  return `${min} a ${max} dias úteis`;
}

function effectivePrice(o: ShippingOptionRow, now: Date): number {
  const promo = o.promo_amount;
  if (promo == null) return o.value;
  const starts = o.promo_starts_at ? new Date(o.promo_starts_at) : null;
  const ends = o.promo_ends_at ? new Date(o.promo_ends_at) : null;
  if (starts && now < starts) return o.value;
  if (ends && now > ends) return o.value;
  return promo;
}

export function quoteSimpleOptions(options: ShippingOptionRow[], zip: string, now: Date = new Date()): SimpleQuote[] {
  return options
    .filter((o) => o.active && o.label.trim() !== '' && optionServesZip(o, zip))
    .map((o, i) => {
      const pickup = o.kind === 'pickup' || !!(o.pickup_address && o.pickup_address.trim());
      const subtitle = pickup
        ? [o.pickup_address, o.pickup_hours].filter((s): s is string => !!s && s.trim() !== '').join(' · ') || 'Retirada na loja'
        : prazo(o.days_min, o.days_max) || 'Frete da loja';
      return {
        key: `simple:${o.id ?? i}`,
        title: o.label,
        subtitle,
        price: effectivePrice(o, now),
        pickup,
      };
    });
}