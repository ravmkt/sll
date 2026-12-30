import { supabase } from '@/lib/supabase';
import { type ImportSummary, listCategories, matchCategory, normCat, normalizeSku } from '@/services/productsService';

const sb: any = supabase;

export interface YampiSku { id: string; sku: string; title: string; option: string; value: string; price: number; sale: number; stock: number; weight?: number; height?: number; width?: number; length?: number }
export interface YampiProduct {
  id: string; name: string; active: boolean; url: string; image: string; images: string[];
  description?: string; category: string; tier: 'tree' | 'root' | 'loose' | 'none'; loose: string[]; skus: YampiSku[];
}

const cleanDesc = (s?: string): string | null => {
  const v = (s ?? '')
    .replace(/<br\s*\/?>|<\/p>|<\/li>|<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 600);
  return v || null;
};

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.functions.invoke('yampi-import', { body });
  if (error) {
    let m = error.message as string;
    try { const j = await error.context.json(); if (j?.error) m = j.error; } catch { /* sem corpo */ }
    throw new Error(m);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

export const getYampiStatus = (storeId: string) => call<{ connected: boolean; alias?: string; gestor_master?: boolean }>({ action: 'status', store_id: storeId });
export const saveYampiCredentials = (storeId: string, alias: string, token: string, secret: string) =>
  call<{ ok: boolean }>({ action: 'save', store_id: storeId, alias, token, secret });
export const disconnectYampi = (storeId: string) => call<{ ok: boolean }>({ action: 'disconnect', store_id: storeId });
export const fetchYampi = (storeId: string) => call<{ products: YampiProduct[]; categories: number }>({ action: 'fetch', store_id: storeId });

async function pageAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

// Medidas da Yampi: peso em kg, dimensoes em cm. Valores fora dos limites do SLL sao ignorados.
const okRange = (n: number, a: number, b: number) => Number.isFinite(n) && n >= a && n <= b;

const variantMeasures = (s: YampiSku): Record<string, number> => {
  const o: Record<string, number> = {};
  const kg = Number(s.weight) || 0;
  const h = Number(s.height) || 0;
  const w = Number(s.width) || 0;
  const l = Number(s.length) || 0;
  if (okRange(kg, 0.001, 100)) o.weight_g = Math.round(kg * 1000);
  if (okRange(h, 0.1, 200)) o.height_cm = h;
  if (okRange(w, 0.1, 200)) o.width_cm = w;
  if (okRange(l, 0.1, 200)) o.length_cm = l;
  return o;
};

const productMeasures = (skus: YampiSku[]): Record<string, number> => {
  const o: Record<string, number> = {};
  const pick = (get: (s: YampiSku) => number | undefined, a: number, b: number): number | null => {
    for (const s of skus) { const n = Number(get(s)) || 0; if (okRange(n, a, b)) return n; }
    return null;
  };
  const kg = pick((s) => s.weight, 0.001, 100);
  const h = pick((s) => s.height, 0.1, 200);
  const w = pick((s) => s.width, 0.1, 200);
  const l = pick((s) => s.length, 0.1, 200);
  if (kg !== null) o.gross_weight_kg = kg;
  if (h !== null) o.height_cm = h;
  if (w !== null) o.width_cm = w;
  if (l !== null) o.depth_cm = l;
  return o;
};

// SKU do produto = prefixo comum dos SKUs das variacoes (ex.: CAL-CONF-BI-PR-MAR)
const baseSku = (skus: string[]): string => {
  if (skus.length <= 1) return skus[0] || '';
  let p = skus[0];
  for (const s of skus) while (p && !s.startsWith(p)) p = p.slice(0, -1);
  const b = p.replace(/[-_\s]+$/, '');
  return b.length >= 3 ? b : skus[0];
};

export async function importYampiProducts(
  storeId: string,
  items: YampiProduct[],
  onProgress?: (done: number, total: number) => void,
): Promise<ImportSummary> {
  const existing = await pageAll<{ sku: string | null; external_id: string | null; source_platform: string | null }>((a, b) =>
    sb.from('products').select('sku,external_id,source_platform').eq('store_id', storeId).range(a, b));
  const haveSku = new Set(existing.map((r) => (r.sku || '').trim().toLowerCase()).filter(Boolean));
  const haveExt = new Set(existing.filter((r) => r.source_platform === 'yampi').map((r) => r.external_id || ''));
  const catMap = new Map<string, string>((await listCategories(storeId)).map((c) => [normCat(c.name), c.name] as [string, string]));

  const now = new Date().toISOString();
  const discarded: ImportSummary['discarded'] = [];
  const rows: any[] = [];
  const variants = new Map<string, any[]>();
  const seen = new Set<string>();

  for (const p of items) {
    const skus = p.skus.map((s) => ({ ...s, sku: normalizeSku(s.sku) })).filter((s) => s.sku);
    if (!skus.length) { discarded.push({ name: p.name, sku: '', reason: 'Sem SKU' }); continue; }
    if (haveExt.has(p.id)) { discarded.push({ name: p.name, sku: '', reason: 'Já importado da Yampi' }); continue; }
    const base = baseSku(skus.map((s) => s.sku));
    const all = [base, ...skus.map((s) => s.sku)];
    const clash = all.find((s) => haveSku.has(s.toLowerCase()) || seen.has(s.toLowerCase()));
    if (clash) { discarded.push({ name: p.name, sku: clash, reason: 'SKU já existe no catálogo' }); continue; }
    all.forEach((s) => seen.add(s.toLowerCase()));

    const prices = skus.map((s) => s.price).filter((n) => n > 0);
    rows.push({
      store_id: storeId,
      name: p.name.trim(),
      price: prices.length ? Math.min(...prices) : 0,
      product_url: p.url,
      short_description: cleanDesc(p.description),
      image_url: p.image || '',
      images: p.images,
      category: matchCategory(p.category, catMap),
      sku: base,
      ...productMeasures(skus),
      external_id: p.id,
      active: p.active,
      is_active: p.active,
      origin: 'yampi',
      import_source: 'xml',
      source_platform: 'yampi',
      last_imported_at: now,
    });
    variants.set(p.id, skus.map((s, i) => ({
      store_id: storeId,
      external_id: s.id,
      sku: s.sku,
      title: s.title,
      option_name: s.option || null,
      option_value: s.value || null,
      price: s.price,
      sale_price: s.sale > 0 && s.sale < s.price ? s.sale : null,
      stock: s.stock,
      ...variantMeasures(s),
      position: i,
    })));
  }

  const pending: any[] = [];
  let imported = 0;
  const keep = (saved: { id: string; external_id: string }[]) => {
    for (const s of saved) for (const v of variants.get(s.external_id) || []) pending.push({ ...v, product_id: s.id });
    imported += saved.length;
  };

  for (let i = 0; i < rows.length; i += 50) {
    const batch = rows.slice(i, i + 50);
    const { data, error } = await sb.from('products').insert(batch).select('id,external_id');
    if (!error) keep(data || []);
    else {
      for (const r of batch) {
        const { data: one, error: e } = await sb.from('products').insert(r).select('id,external_id');
        if (e) discarded.push({ name: r.name, sku: r.sku, reason: e.message });
        else keep(one || []);
      }
    }
    onProgress?.(Math.min(i + 50, rows.length), rows.length);
  }

  for (let i = 0; i < pending.length; i += 500) {
    const { error } = await sb.from('product_variants').insert(pending.slice(i, i + 500));
    if (error) throw new Error(`Produtos importados, mas as variações falharam: ${error.message}`);
  }
  return { imported, discarded };
}

/* ===== Sincronizar tudo da Yampi (botao do Gestor) ===== */
export interface PullOptions {
  texts: boolean; media: boolean; prices: boolean; stock: boolean; measures: boolean;
  overwrite: boolean; createNew: boolean;
}
export interface PullSummary {
  created: number; products_updated: number; variants_updated: number; variants_added: number;
  not_found: number; failed: number; first_error: string | null;
  yampi_products: number; yampi_skus: number; yampi_with_weight: number; yampi_with_dims: number;
}

const descFull = (s?: string): string | null => {
  const v = (s ?? '')
    .replace(/<br\s*\/?>|<\/p>|<\/li>|<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return v || null;
};

const isBlank = (v: any): boolean =>
  v === null || v === undefined ||
  (typeof v === 'string' && !v.trim()) ||
  (typeof v === 'number' && !(v > 0)) ||
  (Array.isArray(v) && v.length === 0);

const sameVal = (a: any, b: any): boolean => {
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
  if (typeof b === 'number') return Number(a) === b;
  return String(a ?? '') === String(b ?? '');
};

// Regra: sem "sobrescrever", so preenche campo vazio. Com "sobrescrever", troca por valor diferente (nunca apaga com vazio).
function put(o: Record<string, any>, key: string, cur: any, next: any, overwrite: boolean, allowZero = false) {
  if (next === null || next === undefined) return;
  if (!allowZero && isBlank(next)) return;
  if (!overwrite && !isBlank(cur)) return;
  if (!sameVal(cur, next)) o[key] = next;
}

export async function pullYampiProducts(
  storeId: string,
  opts: PullOptions,
  onProgress?: (done: number, total: number, label: string) => void,
): Promise<PullSummary> {
  const ow = opts.overwrite;
  const connStatus = await getYampiStatus(storeId).catch(() => null);
  const keepStock = connStatus?.gestor_master === true;
  onProgress?.(0, 1, 'Lendo produtos da Yampi...');
  const { products: items } = await fetchYampi(storeId);

  const s: PullSummary = {
    created: 0, products_updated: 0, variants_updated: 0, variants_added: 0, not_found: 0, failed: 0, first_error: null,
    yampi_products: items.length, yampi_skus: 0, yampi_with_weight: 0, yampi_with_dims: 0,
  };
  for (const p of items) {
    for (const k of p.skus) {
      s.yampi_skus++;
      if (Number(k.weight) > 0) s.yampi_with_weight++;
      if (Number(k.height) > 0 && Number(k.width) > 0 && Number(k.length) > 0) s.yampi_with_dims++;
    }
  }
  const fail = (e: any) => { s.failed++; if (!s.first_error) s.first_error = String(e?.message ?? e); };

  if (opts.createNew) {
    onProgress?.(0, 1, 'Criando produtos novos...');
    const r = await importYampiProducts(storeId, items);
    s.created = r.imported;
  }

  const catMap = new Map<string, string>((await listCategories(storeId)).map((c) => [normCat(c.name), c.name] as [string, string]));
  const prods = await pageAll<any>((a, b) =>
    sb.from('products')
      .select('id,external_id,name,short_description,description,image_url,images,product_url,category,price,active,is_active,stock_qty,gross_weight_kg,width_cm,height_cm,depth_cm')
      .eq('store_id', storeId).eq('source_platform', 'yampi').order('id').range(a, b));
  const vars = await pageAll<any>((a, b) =>
    sb.from('product_variants')
      .select('id,product_id,external_id,sku,title,option_name,option_value,price,sale_price,stock,sync_hold_until,weight_g,height_cm,width_cm,length_cm')
      .eq('store_id', storeId).order('id').range(a, b));
  const byProd = new Map<string, any[]>();
  for (const v of vars) { const l = byProd.get(v.product_id) || []; l.push(v); byProd.set(v.product_id, l); }
  const remote = new Map<string, YampiProduct>(items.map((p) => [String(p.id), p] as [string, YampiProduct]));

  const now = new Date().toISOString();
  const jobs: (() => Promise<void>)[] = [];

  for (const p of prods) {
    const y = remote.get(String(p.external_id));
    if (!y) { s.not_found++; continue; }
    const local = byProd.get(p.id) || [];
    const po: Record<string, any> = {};

    if (opts.texts) {
      put(po, 'name', p.name, (y.name || '').trim(), ow);
      put(po, 'short_description', p.short_description, cleanDesc(y.description), ow);
      put(po, 'description', p.description, descFull(y.description), ow);
      put(po, 'category', p.category, matchCategory(y.category, catMap), ow);
      if (ow) { put(po, 'active', p.active, y.active, true, true); put(po, 'is_active', p.is_active, y.active, true, true); }
    }
    if (opts.media) {
      put(po, 'image_url', p.image_url, y.image, ow);
      put(po, 'images', p.images, y.images, ow);
      put(po, 'product_url', p.product_url, y.url, ow);
    }
    if (opts.prices) {
      const prices = y.skus.map((k) => k.price).filter((n) => n > 0);
      if (prices.length) put(po, 'price', p.price, Math.min(...prices), ow);
    }
    if (opts.stock && !keepStock) {
      put(po, 'stock_qty', p.stock_qty, y.skus.reduce((t, k) => t + (Number(k.stock) || 0), 0), ow, true);
    }
    if (opts.measures) {
      for (const [col, val] of Object.entries(productMeasures(y.skus))) put(po, col, p[col], val, ow);
    }
    if (Object.keys(po).length) {
      jobs.push(async () => {
        const { error } = await sb.from('products').update({ ...po, updated_at: now, last_synced_at: now }).eq('id', p.id);
        if (error) fail(error); else s.products_updated++;
      });
    }

    y.skus.forEach((k, i) => {
      const v = local.find((x) => String(x.external_id) === String(k.id));
      const sale = k.sale > 0 && k.sale < k.price ? k.sale : null;
      if (!v) {
        if (!opts.createNew) return;
        const sku = normalizeSku(k.sku);
        if (!sku) return;
        jobs.push(async () => {
          const { error } = await sb.from('product_variants').insert({
            store_id: storeId, product_id: p.id, external_id: k.id, sku, title: k.title,
            option_name: k.option || null, option_value: k.value || null,
            price: k.price, sale_price: sale, stock: k.stock, position: i, ...variantMeasures(k),
          });
          if (error) fail(error); else s.variants_added++;
        });
        return;
      }
      const vo: Record<string, any> = {};
      const hold = !!v.sync_hold_until && new Date(v.sync_hold_until).getTime() > Date.now();
      if (opts.texts) {
        put(vo, 'title', v.title, k.title, ow);
        put(vo, 'option_name', v.option_name, k.option || null, ow);
        put(vo, 'option_value', v.option_value, k.value || null, ow);
      }
      if (opts.prices && !hold) {
        put(vo, 'price', v.price, k.price, ow);
        if (sale !== null) put(vo, 'sale_price', v.sale_price, sale, ow);
        else if (ow && Number(v.sale_price) > 0) vo.sale_price = null;
      }
      if (opts.stock && !keepStock && !hold) put(vo, 'stock', v.stock, k.stock, ow, true);
      if (opts.measures) {
        for (const [col, val] of Object.entries(variantMeasures(k))) put(vo, col, v[col], val, ow);
      }
      if (Object.keys(vo).length) {
        jobs.push(async () => {
          const { error } = await sb.from('product_variants').update({ ...vo, updated_at: now }).eq('id', v.id);
          if (error) fail(error); else s.variants_updated++;
        });
      }
    });
  }

  for (let i = 0; i < jobs.length; i += 10) {
    await Promise.all(jobs.slice(i, i + 10).map((j) => j()));
    onProgress?.(Math.min(i + 10, jobs.length), jobs.length, 'Gravando alterações...');
  }
  return s;
}