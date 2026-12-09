import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';

const sb: any = supabase;

// ---------- Opcoes de frete (fixo, promocional, retirada) ----------
export type ShippingKind = 'fixed' | 'pickup';
export interface CepRange { from: string; to: string }

export interface ShippingOptionRow {
  id: string | null;
  label: string;
  value: number;
  active: boolean;
  kind?: ShippingKind;
  promo_amount?: number | null;
  promo_starts_at?: string | null;
  promo_ends_at?: string | null;
  days_min?: number | null;
  days_max?: number | null;
  use_integration_days?: boolean;
  pickup_address?: string | null;
  pickup_hours?: string | null;
  states?: string[];
  cep_ranges?: CepRange[];
  region_mode?: string | null;
  scope?: string | null;
  except_states?: string[];
  except_cep_ranges?: CepRange[];
}
export interface ShippingOptionsData { can_edit: boolean; options: ShippingOptionRow[] }

const num = (v: any): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

function normalize(data: any): ShippingOptionsData {
  const list: any[] = Array.isArray(data?.options) ? data.options : [];
  return {
    can_edit: data?.can_edit === true || data?.can_edit === 'true',
    options: list.map((o) => ({
      id: o?.id ? String(o.id) : null,
      label: String(o?.label ?? ''),
      value: Number(o?.value ?? 0),
      active: o?.active !== false,
      kind: o?.kind === 'pickup' ? 'pickup' : 'fixed',
      promo_amount: num(o?.promo_amount),
      promo_starts_at: o?.promo_starts_at ?? null,
      promo_ends_at: o?.promo_ends_at ?? null,
      days_min: num(o?.days_min),
      days_max: num(o?.days_max),
      use_integration_days: o?.use_integration_days === true,
      pickup_address: o?.pickup_address ?? null,
      pickup_hours: o?.pickup_hours ?? null,
      states: Array.isArray(o?.states) ? o.states.map(String) : [],
      cep_ranges: Array.isArray(o?.cep_ranges) ? o.cep_ranges : [],
      region_mode: o?.region_mode ? String(o.region_mode) : null,
      scope: o?.scope ? String(o.scope) : null,
      except_states: Array.isArray(o?.except_states) ? o.except_states.map(String) : [],
      except_cep_ranges: Array.isArray(o?.except_cep_ranges) ? o.except_cep_ranges : [],
    })),
  };
}

export async function listShippingOptions(storeId: string): Promise<ShippingOptionsData> {
  const { data, error } = await sb.rpc('gestor_shipping_options_list', { p_store: storeId });
  if (error) throw new Error(error.message);
  return normalize(data);
}

export async function saveShippingOptions(storeId: string, options: ShippingOptionRow[]): Promise<ShippingOptionsData> {
  const { data, error } = await sb.rpc('gestor_shipping_options_save', { p_store: storeId, p_options: options });
  if (error) throw new Error(error.message);
  return normalize(data);
}

/** Leitura para o PDV: qualquer membro ativo da loja recebe somente as opcoes ativas. */
export async function listPdvShippingOptions(storeId: string, channel?: string | null): Promise<ShippingOptionsData> {
  const { data, error } = await sb.rpc('gestor_shipping_options_pdv_list', { p_store: storeId, p_channel: channel ?? null });
  if (error) throw new Error(error.message);
  return normalize(data);
}
// ---------- Tabelas de frete por CEP e peso ----------
export interface ShippingTable {
  id: string;
  name: string;
  active: boolean;
  handling_days: number;
  origin_zip: string | null;
  extra_pct: number;
  rates: number;
  updated_at: string;
}
export interface ShippingTablesData { can_edit: boolean; tables: ShippingTable[] }

function normTables(data: any): ShippingTablesData {
  const list: any[] = Array.isArray(data?.tables) ? data.tables : [];
  return {
    can_edit: data?.can_edit === true,
    tables: list.map((t) => ({
      id: String(t.id),
      name: String(t.name ?? ''),
      active: t.active !== false,
      handling_days: Number(t.handling_days ?? 0),
      origin_zip: t.origin_zip ? String(t.origin_zip) : null,
      extra_pct: Number(t.extra_pct ?? 0),
      rates: Number(t.rates ?? 0),
      updated_at: String(t.updated_at ?? ''),
    })),
  };
}

export async function listShippingTables(storeId: string): Promise<ShippingTablesData> {
  const { data, error } = await sb.rpc('gestor_shipping_tables_list', { p_store: storeId });
  if (error) throw new Error(error.message);
  return normTables(data);
}

export async function saveShippingTable(
  storeId: string,
  table: {
    id?: string | null;
    name: string;
    active?: boolean;
    handling_days?: number;
    origin_zip?: string | null;
    extra_pct?: number;
  },
): Promise<ShippingTablesData> {
  const { data, error } = await sb.rpc('gestor_shipping_table_save', { p_store: storeId, p_table: table });
  if (error) throw new Error(error.message);
  return normTables(data);
}

export async function deleteShippingTable(storeId: string, id: string): Promise<ShippingTablesData> {
  const { data, error } = await sb.rpc('gestor_shipping_table_delete', { p_store: storeId, p_id: id });
  if (error) throw new Error(error.message);
  return normTables(data);
}

export interface RateImportRow {
  cep_from: string; cep_to: string; weight_min: string; weight_max: string;
  price: string; days_min: string; days_max: string;
}
export interface RateImportResult {
  ok: boolean; imported: number; error_count: number; errors: { line: number; message: string }[];
}

export async function importShippingRates(
  storeId: string, tableId: string, rows: RateImportRow[], replace = true,
): Promise<RateImportResult> {
  const { data, error } = await sb.rpc('gestor_shipping_table_import', {
    p_store: storeId, p_table: tableId, p_rows: rows, p_replace: replace,
  });
  if (error) throw new Error(error.message);
  return {
    ok: data?.ok === true,
    imported: Number(data?.imported ?? 0),
    error_count: Number(data?.error_count ?? 0),
    errors: Array.isArray(data?.errors) ? data.errors : [],
  };
}

export interface ShippingRateLine {
  cep_from: string; cep_to: string; weight_min_g: number; weight_max_g: number | null;
  price: number; days_min: number | null; days_max: number | null;
}

export async function listShippingRates(
  storeId: string, tableId: string, opts: { limit?: number; offset?: number; cep?: string } = {},
): Promise<{ total: number; rows: ShippingRateLine[] }> {
  const { data, error } = await sb.rpc('gestor_shipping_table_rates', {
    p_store: storeId, p_table: tableId, p_limit: opts.limit ?? 50, p_offset: opts.offset ?? 0, p_cep: opts.cep ?? null,
  });
  if (error) throw new Error(error.message);
  return {
    total: Number(data?.total ?? 0),
    rows: (Array.isArray(data?.rows) ? data.rows : []).map((r: any) => ({
      cep_from: String(r.cep_from), cep_to: String(r.cep_to),
      weight_min_g: Number(r.weight_min_g ?? 0), weight_max_g: num(r.weight_max_g),
      price: Number(r.price ?? 0), days_min: num(r.days_min), days_max: num(r.days_max),
    })),
  };
}

// ---------- Leitura de planilha CSV/XLSX (no navegador) ----------
const HEADERS: Record<keyof RateImportRow, string[]> = {
  cep_from: ['cepinicial', 'cepinicio', 'cepde', 'cepfrom', 'cepi'],
  cep_to: ['cepfinal', 'cepfim', 'cepate', 'cepto', 'cepf'],
  weight_min: ['pesominkg', 'pesominimokg', 'pesominimo', 'pesomin', 'pesode', 'pesoinicial'],
  weight_max: ['pesomaxkg', 'pesomaximokg', 'pesomaximo', 'pesomax', 'pesoate', 'pesofinal'],
  price: ['preco', 'valor', 'valorfrete', 'frete', 'price'],
  days_min: ['prazomin', 'prazominimo', 'diasmin', 'diasminimo'],
  days_max: ['prazomax', 'prazomaximo', 'diasmax', 'diasmaximo', 'prazo', 'dias'],
};

const slug = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Excel remove zeros a esquerda do CEP: completa ate 8 digitos.
const padCep = (v: string) => {
  const d = v.replace(/\D/g, '');
  return d.length > 0 && d.length < 8 ? d.padStart(8, '0') : d;
};

function decodeText(buf: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const delim = [';', '\t', ','].map((d) => ({ d, n: first.split(d).length })).sort((a, b) => b.n - a.n)[0].d;
  const out: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  const flush = () => { row.push(cur); cur = ''; if (row.some((x) => x.trim() !== '')) out.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; flush(); }
    else cur += c;
  }
  if (cur !== '' || row.length) flush();
  return out;
}

export async function parseRatesFile(file: File): Promise<RateImportRow[]> {
  const isCsv = /\.(csv|txt)$/i.test(file.name);
  let grid: any[][];
  if (isCsv) {
    grid = parseCsv(decodeText(await file.arrayBuffer()));
  } else {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', raw: false });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) throw new Error('A planilha está vazia.');
    grid = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '', blankrows: false });
  }
  if (grid.length < 2) throw new Error('A planilha precisa de cabeçalho e ao menos uma linha.');

  const head = grid[0].map((h) => slug(String(h)));
  const idx = {} as Record<keyof RateImportRow, number>;
  (Object.keys(HEADERS) as (keyof RateImportRow)[]).forEach((k) => {
    idx[k] = head.findIndex((h) => HEADERS[k].includes(h));
  });
  const missing = (['cep_from', 'cep_to', 'price'] as const).filter((k) => idx[k] < 0);
  if (missing.length) {
    throw new Error('Colunas obrigatórias não encontradas: cep_inicial, cep_final e preco. Baixe o modelo.');
  }

  const get = (row: any[], k: keyof RateImportRow) => (idx[k] >= 0 ? String(row[idx[k]] ?? '').trim() : '');
  return grid.slice(1).map((row) => ({
    cep_from: padCep(get(row, 'cep_from')),
    cep_to: padCep(get(row, 'cep_to')),
    weight_min: get(row, 'weight_min'),
    weight_max: get(row, 'weight_max'),
    price: get(row, 'price'),
    days_min: get(row, 'days_min'),
    days_max: get(row, 'days_max'),
  }));
}

export function ratesTemplateCsv(): string {
  return [
    'cep_inicial;cep_final;peso_min_kg;peso_max_kg;preco;prazo_min;prazo_max',
    '01000000;05999999;0;1;18,90;2;4',
    '01000000;05999999;1;5;24,90;2;4',
    '80000000;82999999;0;5;29,90;4;7',
  ].join('\r\n');
}

export function downloadRatesTemplateXlsx(): void {
  const rows = [
    ['cep_inicial', 'cep_final', 'peso_min_kg', 'peso_max_kg', 'preco', 'prazo_min', 'prazo_max'],
    ['01000000', '05999999', 0, 1, 18.9, 2, 4],
    ['01000000', '05999999', 1, 5, 24.9, 2, 4],
    ['80000000', '82999999', 0, 5, 29.9, 4, 7],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Modelo Frete');
  XLSX.writeFile(wb, 'modelo-frete-planilha.xlsx');
}

// ---------- Frete gratis ----------
export interface FreeShippingRule {
  id: string | null; name: string; active: boolean; min_order: number;
  states: string[]; cep_ranges: CepRange[]; option_ids: string[]; exclude_product_ids: string[];
  starts_at: string | null; ends_at: string | null;
}
export interface FreeShippingData { can_edit: boolean; rules: FreeShippingRule[] }

function normFree(data: any): FreeShippingData {
  const list: any[] = Array.isArray(data?.rules) ? data.rules : [];
  return {
    can_edit: data?.can_edit === true,
    rules: list.map((r) => ({
      id: r.id ? String(r.id) : null, name: String(r.name ?? ''), active: r.active !== false,
      min_order: Number(r.min_order ?? 0),
      states: Array.isArray(r.states) ? r.states.map(String) : [],
      cep_ranges: Array.isArray(r.cep_ranges) ? r.cep_ranges : [],
      option_ids: Array.isArray(r.option_ids) ? r.option_ids.map(String) : [],
      exclude_product_ids: Array.isArray(r.exclude_product_ids) ? r.exclude_product_ids.map(String) : [],
      starts_at: r.starts_at ?? null, ends_at: r.ends_at ?? null,
    })),
  };
}

export async function listFreeShippingRules(storeId: string): Promise<FreeShippingData> {
  const { data, error } = await sb.rpc('gestor_shipping_free_list', { p_store: storeId });
  if (error) throw new Error(error.message);
  return normFree(data);
}

export async function listPdvFreeShippingRules(storeId: string): Promise<FreeShippingRule[]> {
  const { data, error } = await sb.rpc('gestor_shipping_free_pdv_list', { p_store: storeId });
  if (error) throw new Error(error.message);
  return normFree(data).rules;
}

export async function saveFreeShippingRules(storeId: string, rules: FreeShippingRule[]): Promise<FreeShippingData> {
  const { data, error } = await sb.rpc('gestor_shipping_free_save', { p_store: storeId, p_rules: rules });
  if (error) throw new Error(error.message);
  return normFree(data);
}

// ---------- Ajustes gerais ----------
export interface ShippingSettings {
  can_edit: boolean; handling_days: number; round_up: boolean; sort_by: 'price' | 'days' | 'manual';
}

function normSettings(data: any): ShippingSettings {
  return {
    can_edit: data?.can_edit === true,
    handling_days: Number(data?.handling_days ?? 0),
    round_up: data?.round_up === true,
    sort_by: data?.sort_by === 'days' || data?.sort_by === 'manual' ? data.sort_by : 'price',
  };
}

export async function getShippingSettings(storeId: string): Promise<ShippingSettings> {
  const { data, error } = await sb.rpc('gestor_shipping_settings_get', { p_store: storeId });
  if (error) throw new Error(error.message);
  return normSettings(data);
}

export async function saveShippingSettings(
  storeId: string, s: Pick<ShippingSettings, 'handling_days' | 'round_up' | 'sort_by'>,
): Promise<ShippingSettings> {
  const { data, error } = await sb.rpc('gestor_shipping_settings_save', { p_store: storeId, p_data: s });
  if (error) throw new Error(error.message);
  return normSettings(data);
}

export async function getPdvShippingSettings(storeId: string): Promise<Omit<ShippingSettings, 'can_edit'>> {
  const res = await sb.rpc('gestor_shipping_settings_pdv_get', { p_store: storeId });
  const raw = res.error
    ? (await sb.rpc('gestor_shipping_settings_get', { p_store: storeId }))
    : res;
  if (raw.error) throw new Error(raw.error.message);
  const d = raw.data ?? {};
  const s = d?.sort_by === 'days' || d?.sort_by === 'manual' ? d.sort_by : 'price';
  return {
    handling_days: Number(d?.handling_days ?? 0),
    round_up: d?.round_up === true,
    sort_by: s,
    blocked_regions: Array.isArray(d?.blocked_regions) ? d.blocked_regions.map(String) : [],
    blocked_states: Array.isArray(d?.blocked_states) ? d.blocked_states.map(String) : [],
    blocked_cep_ranges: Array.isArray(d?.blocked_cep_ranges) ? d.blocked_cep_ranges : [],
    block_message: String(d?.block_message ?? ''),
  };
}