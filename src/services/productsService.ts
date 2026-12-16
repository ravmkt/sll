import { supabase } from '@/lib/supabase';
import { fetchAllRowsParallel } from '@/lib/fetchAllRows';

const sb: any = supabase;

export interface CatalogProduct {
  id: string;
  store_id: string;
  name: string;
  price: number | null;
  sku: string | null;
  category: string | null;
  category_id?: string | null;
  channel_category?: string | null;
  image_url: string | null;
  product_url: string | null;
  link?: string | null;
  purchase_url?: string | null;
  active: boolean | null;
  origin: string | null;
  source_platform?: string | null;
  import_source?: string | null;
  extra_fields?: Record<string, any> | null;
  created_at: string | null;
}

export interface CatalogCategory {
  id: string;
  name: string;
  parent_id?: string | null;
  active?: boolean;
  unlinkedOnly?: boolean;
}

export interface ProductInput {
  name: string;
  category: string;
  price: number;
  product_url: string;
  image_url: string;
  active: boolean;
}

export interface ImportItem {
  name: string;
  price: number;
  product_url: string;
  image_url: string;
  category: string;
  sku: string;
  externalId: string;
  description: string;
}

export interface ImportSummary {
  imported: number;
  discarded: { name: string; sku: string; reason: string }[];
}

const COLS = 'id,store_id,name,price,sku,category,category_id,channel_category,image_url,product_url,link,purchase_url,active,origin,source_platform,import_source,extra_fields,created_at';
const INVALID_SKU = ['-', '—', 'N/A', 'NA', 'NULL', 'UNDEFINED'];

export const normalizeSku = (value: string): string => {
  const v = (value || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
  return !v || INVALID_SKU.includes(v) ? '' : v;
};

export const parsePrice = (value: unknown): number => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const cleaned = String(value ?? '').replace(/<[^>]*>/g, '').replace(/[^\d.,-]/g, '');
  if (!cleaned) return 0;
  const normalized = cleaned.includes(',') ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
};

async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  return fetchAllRowsParallel<T>(build);
}

export const listProducts = (storeId: string) =>
  fetchAll<CatalogProduct>((a, b) =>
    sb.from('products').select(COLS).eq('store_id', storeId).order('created_at', { ascending: false }).range(a, b));

export async function listLinkedProductIds(storeId: string): Promise<Set<string>> {
  const rows = await fetchAll<{ product_id: string | null }>((a, b) =>
    sb.schema('vidlytics').from('vid_videos').select('product_id').eq('store_id', storeId).not('product_id', 'is', null).range(a, b));
  return new Set(rows.map((r) => String(r.product_id)));
}
export async function saveProduct(storeId: string, input: ProductInput, id?: string): Promise<CatalogProduct> {
  const payload = {
    name: input.name.trim(),
    category: input.category || null,
    price: input.price,
    product_url: input.product_url.trim(),
    image_url: input.image_url,
    active: input.active,
    is_active: input.active,
    updated_at: new Date().toISOString(),
  };
  const q = id
    ? sb.from('products').update(payload).eq('id', id).eq('store_id', storeId)
    : sb.from('products').insert({ ...payload, store_id: storeId, origin: 'manual' });
  const { data, error } = await q.select(COLS).single();
  if (error) throw error;
  return data as CatalogProduct;
}

export async function setProductActive(storeId: string, id: string, active: boolean): Promise<void> {
  const { error } = await sb.from('products')
    .update({ active, is_active: active, updated_at: new Date().toISOString() })
    .eq('id', id).eq('store_id', storeId);
  if (error) throw error;
}

export async function deleteProducts(storeId: string, ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await sb.from('products').delete().eq('store_id', storeId).in('id', ids.slice(i, i + 100));
    if (error) throw error;
  }
}

export async function listCategories(storeId: string): Promise<CatalogCategory[]> {
  const { data, error } = await sb
    .from('product_categories')
    .select('id,name,parent_id,active')
    .eq('store_id', storeId)
    .order('name');
  if (error) throw error;

  const official: CatalogCategory[] = (data || []).map((r: any) => ({
    id: String(r.id),
    name: String(r.name),
    parent_id: r.parent_id ?? null,
    active: r.active !== false,
    unlinkedOnly: false,
  }));

  const knownKeys = new Set(official.map((c) => normCat(c.name)));
  const extraMap = new Map<string, string>();

  try {
    for (let from = 0; ; from += 1000) {
      const { data: prodRows, error: pErr } = await sb
        .from('products')
        .select('category,channel_category')
        .eq('store_id', storeId)
        .range(from, from + 999);
      if (pErr || !prodRows || prodRows.length === 0) break;
      for (const r of prodRows) {
        for (const raw of [r.category, r.channel_category]) {
          const clean = String(raw || '').trim();
          if (!clean) continue;
          const k = normCat(clean);
          if (k && !knownKeys.has(k) && !extraMap.has(k)) {
            extraMap.set(k, clean);
          }
        }
      }
      if (prodRows.length < 1000) break;
    }
  } catch {
    // fallback silencioso mantendo categorias oficiais
  }

  const unlinked: CatalogCategory[] = Array.from(extraMap.values())
    .sort((a, b) => a.localeCompare(b, 'pt-BR'))
    .map((name) => ({
      id: `raw:${name}`,
      name,
      parent_id: null,
      active: true,
      unlinkedOnly: true,
    }));

  return [...official, ...unlinked];
}

export async function addCategory(storeId: string, name: string): Promise<CatalogCategory> {
  const { data, error } = await sb.from('product_categories')
    .insert({ store_id: storeId, name: name.trim() }).select('id,name').single();
  if (error) throw new Error(error.code === '23505' ? 'Essa categoria já existe.' : error.message);
  return data;
}

export async function renameCategory(storeId: string, id: string, oldName: string, newName: string): Promise<void> {
  const name = newName.trim();
  const { error } = await sb.from('product_categories').update({ name }).eq('id', id).eq('store_id', storeId);
  if (error) throw new Error(error.code === '23505' ? 'Essa categoria já existe.' : error.message);
  const { error: e2 } = await sb.from('products').update({ category: name }).eq('store_id', storeId).eq('category', oldName);
  if (e2) throw e2;
}

export async function deleteCategory(storeId: string, id: string): Promise<void> {
  const { error } = await sb.from('product_categories').delete().eq('id', id).eq('store_id', storeId);
  if (error) throw error;
}

export async function ensureCategories(storeId: string, names: string[]): Promise<void> {
  const unique = Array.from(new Set(names.map(n => n.trim()).filter(Boolean)));
  if (!unique.length) return;
  await sb.from('product_categories')
    .upsert(unique.map(name => ({ store_id: storeId, name })), { onConflict: 'store_id,name', ignoreDuplicates: true });
}

export async function importProducts(
  storeId: string,
  items: ImportItem[],
  origin: 'xml' | 'planilha',
  onProgress?: (done: number, total: number) => void,
): Promise<ImportSummary> {
  const existingRows = await fetchAll<{ sku: string | null }>((a, b) =>
    sb.from('products').select('sku').eq('store_id', storeId).not('sku', 'is', null).range(a, b));
  const existing = new Set(existingRows.map(r => (r.sku || '').trim().toLowerCase()).filter(Boolean));
  const cats = await listCategories(storeId);
  const catMap = new Map<string, string>(cats.map(c => [normCat(c.name), c.name] as [string, string]));

  const now = new Date().toISOString();
  const seen = new Set<string>();
  const rows: any[] = [];
  const discarded: ImportSummary['discarded'] = [];

  for (const it of items) {
    const sku = normalizeSku(it.sku);
    const key = sku.toLowerCase();
    if (!sku) { discarded.push({ name: it.name, sku: '', reason: 'Sem SKU' }); continue; }
    if (seen.has(key)) { discarded.push({ name: it.name, sku, reason: 'SKU repetido no arquivo' }); continue; }
    seen.add(key);
    if (existing.has(key)) { discarded.push({ name: it.name, sku, reason: 'Já existe no catálogo' }); continue; }
    rows.push({
      store_id: storeId,
      name: it.name.trim(),
      price: it.price,
      product_url: it.product_url,
      image_url: it.image_url || '',
      images: it.image_url ? [it.image_url] : [],
      category: matchCategory(it.category, catMap),
      sku,
      external_id: it.externalId || null,
      xml_id: it.externalId || null,
      short_description: it.description || null,
      active: true,
      is_active: true,
      origin,
      import_source: origin,
      last_imported_at: now,
    });
  }

  let imported = 0;
  for (let i = 0; i < rows.length; i += 100) {
    const batch = rows.slice(i, i + 100);
    const { error } = await sb.from('products').insert(batch);
    if (!error) {
      imported += batch.length;
    } else {
      for (const r of batch) {
        const { error: e } = await sb.from('products').insert(r);
        if (e) discarded.push({ name: r.name, sku: r.sku, reason: e.message });
        else imported++;
      }
    }
    onProgress?.(Math.min(i + 100, rows.length), rows.length);
  }

  return { imported, discarded };
}

export function normCat(v: string): string {
  return (v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function categoryLeaf(v: string): string {
  const parts = (v || '').split('>').map(s => s.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

export function matchCategory(raw: string | null | undefined, map: Map<string, string>): string | null {
  if (!raw) return null;
  return map.get(normCat(raw)) ?? map.get(normCat(categoryLeaf(raw))) ?? null;
}
export interface ProductMetrics {
  total: number;
  active: number;
  inactive: number;
  linked: number;
  nostock: number;
}

export interface ProductPageQuery {
  page: number;
  pageSize: number;
  search?: string;
  category?: string;
  status?: 'all' | 'active' | 'inactive';
  origin?: string;
  onlyIds?: string[] | null;
  sortKey?: 'name' | 'price' | 'category' | 'origin' | 'active' | 'stock' | null;
  asc?: boolean;
}

export async function getProductsMetrics(storeId: string): Promise<ProductMetrics> {
  const { data, error } = await sb.rpc('gestor_products_metrics', { p_store: storeId });
  if (error) throw error;
  const d = (data ?? {}) as Record<string, unknown>;
  return {
    total: Number(d.total ?? 0),
    active: Number(d.active ?? 0),
    inactive: Number(d.inactive ?? 0),
    linked: Number(d.linked ?? 0),
    nostock: Number(d.nostock ?? 0),
  };
}

export async function listProductsPage(
  storeId: string,
  q: ProductPageQuery,
): Promise<{ items: CatalogProduct[]; total: number }> {
  if (q.onlyIds && q.onlyIds.length === 0) {
    return { items: [], total: 0 };
  }

  let query = sb
    .from('products')
    .select(COLS, { count: 'exact' })
    .eq('store_id', storeId);

  const term = (q.search || '').trim();
  if (term) {
    const safe = term.replace(/[%_,]/g, ' ').trim();
    if (safe) {
      query = query.or(`name.ilike.%${safe}%,sku.ilike.%${safe}%`);
    }
  }

  if (q.category && q.category !== 'all') {
    if (q.category === 'none') {
      query = query.is('category_id', null).is('category', null);
    } else if (q.category.startsWith('cat:')) {
      const rawVal = q.category.slice(4);
      const sepIdx = rawVal.indexOf(':');
      const catId = sepIdx >= 0 ? rawVal.slice(0, sepIdx) : rawVal;
      const catName = sepIdx >= 0 ? rawVal.slice(sepIdx + 1) : '';
      if (catName) {
        const safeName = catName.replace(/[,()]/g, ' ').trim();
        query = query.or(`category_id.eq.${catId},category.ilike.${safeName}`);
      } else {
        query = query.eq('category_id', catId);
      }
    } else if (q.category.startsWith('raw:')) {
      const rawName = q.category.slice(4).replace(/[,()]/g, ' ').trim();
      query = query.or(`category.eq.${rawName},channel_category.eq.${rawName}`);
    } else {
      query = query.eq('category', q.category);
    }
  }
  if (q.status === 'active') {
    query = query.eq('active', true);
  } else if (q.status === 'inactive') {
    query = query.eq('active', false);
  }
  if (q.origin && q.origin !== 'all') {
    if (q.origin === 'bling' || q.origin === 'tiny') {
      query = query.eq('source_platform', q.origin);
    } else if (q.origin === 'manual') {
      query = query.or('origin.eq.manual,and(origin.is.null,source_platform.is.null)');
    } else {
      query = query.or(`origin.eq.${q.origin},source_platform.eq.${q.origin}`);
    }
  }
  if (q.onlyIds && q.onlyIds.length > 0) {
    query = query.in('id', q.onlyIds.slice(0, 500));
  }

  const sortCol =
    q.sortKey === 'name' || q.sortKey === 'price' || q.sortKey === 'category' || q.sortKey === 'origin' || q.sortKey === 'active'
      ? q.sortKey
      : 'created_at';
  const ascending = q.sortKey ? Boolean(q.asc) : false;

  const from = Math.max(0, (q.page - 1) * q.pageSize);
  const to = from + q.pageSize - 1;

  const { data, error, count } = await query
    .order(sortCol, { ascending })
    .range(from, to);

  if (error) throw error;
  return { items: (data || []) as CatalogProduct[], total: Number(count ?? 0) };
}

export async function listStockFilterProductIds(
  storeId: string,
  mode: 'with' | 'without' | 'nocontrol',
): Promise<string[]> {
  if (mode === 'nocontrol') {
    const { data: prods, error: e1 } = await sb
      .from('products')
      .select('id')
      .eq('store_id', storeId)
      .limit(2000);
    if (e1) throw e1;
    const { data: vars, error: e2 } = await sb
      .from('product_variants')
      .select('product_id')
      .eq('store_id', storeId)
      .limit(5000);
    if (e2) throw e2;
    const withVar = new Set((vars || []).map((v: any) => String(v.product_id)));
    return (prods || []).map((p: any) => String(p.id)).filter((id: string) => !withVar.has(id));
  }

  const stockMap = new Map<string, number>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from('product_variants')
      .select('product_id,stock')
      .eq('store_id', storeId)
      .range(from, from + 999);
    if (error) throw error;
    for (const r of data || []) {
      const pid = String(r.product_id);
      stockMap.set(pid, (stockMap.get(pid) || 0) + Number(r.stock || 0));
    }
    if (!data || data.length < 1000) break;
  }
  const out: string[] = [];
  stockMap.forEach((qty, pid) => {
    if (mode === 'with' ? qty > 0 : qty <= 0) out.push(pid);
  });
  return out;
}


