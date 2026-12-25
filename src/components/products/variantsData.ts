import { supabase } from '@/lib/supabase';
import { fetchAllRowsParallel } from '@/lib/fetchAllRows';

const sb: any = supabase;

export interface VariantRow {
  id: string;
  product_id: string;
  sku: string;
  title: string | null;
  option_name: string | null;
  option_value: string | null;
  price: number | null;
  stock: number;
  image_url?: string | null;
}

export async function listVariantsByProduct(storeId: string) {
  const rows = await fetchAllRowsParallel<any>((from, to) =>
    sb
      .from('product_variants')
      .select('id,product_id,sku,title,option_name,option_value,price,stock,position,image_url')
      .eq('store_id', storeId)
      .order('position', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to));
  const map = new Map();
  for (const v of rows) {
    const row: VariantRow = {
      id: v.id, product_id: v.product_id, sku: v.sku, title: v.title,
      option_name: v.option_name, option_value: v.option_value,
      price: v.price != null ? Number(v.price) : null, stock: Number(v.stock || 0), image_url: v.image_url || null,
    };
    map.set(row.product_id, [...(map.get(row.product_id) ?? []), row]);
  }
  return map;
}

export async function listVariantsForProducts(storeId: string, productIds: string[]) {
  const map = new Map();
  if (!productIds.length) return map;
  const { data, error } = await sb
    .from('product_variants')
    .select('id,product_id,sku,title,option_name,option_value,price,stock,position,image_url')
    .eq('store_id', storeId)
    .in('product_id', productIds)
    .order('position', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw new Error(error.message);
  for (const v of (data ?? []) as any[]) {
    const row: VariantRow = {
      id: v.id, product_id: v.product_id, sku: v.sku, title: v.title,
      option_name: v.option_name, option_value: v.option_value,
      price: v.price != null ? Number(v.price) : null, stock: Number(v.stock || 0), image_url: v.image_url || null,
    };
    map.set(row.product_id, [...(map.get(row.product_id) ?? []), row]);
  }
  return map;
}

export const variantLabel = (v: VariantRow) => v.option_value || v.title || v.sku;

export const hasRealVariants = (vs: VariantRow[] | undefined) =>
  !!vs && (vs.length > 1 || (vs.length === 1 && !!(vs[0].option_value || vs[0].option_name)));

export const effectiveVariantPrice = (v: VariantRow, parentPrice?: number | null): number => (v.price != null && v.price > 0 ? v.price : Number(parentPrice ?? 0));

