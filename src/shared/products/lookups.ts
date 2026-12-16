import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export interface Warehouse {
  id: string;
  name: string;
  kind: string;
  is_ecommerce: boolean;
  active: boolean;
}

export interface ProductWarehouseOption {
  warehouse_id: string;
  name: string;
  kind: string;
  is_ecommerce: boolean;
  enabled: boolean;
  qty: number;
}

export async function createCategory(storeId: string, name: string): Promise<string> {
  const { data, error } = await sb.rpc('gestor_category_save', {
    p_store: storeId, p_name: name, p_id: null, p_parent: null, p_active: true,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function createBrand(storeId: string, name: string): Promise<string> {
  const { data, error } = await sb.rpc('gestor_brand_save', {
    p_store: storeId, p_name: name, p_id: null, p_active: true,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function listWarehouses(storeId: string): Promise<Warehouse[]> {
  const { data, error } = await sb.rpc('gestor_warehouses', { p_store: storeId });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? (data as Warehouse[]) : [];
}

export async function saveWarehouse(
  storeId: string, name: string, kind: string, id: string | null, active: boolean,
): Promise<void> {
  const { error } = await sb.rpc('gestor_warehouse_save', {
    p_store: storeId, p_name: name, p_kind: kind, p_id: id, p_active: active,
  });
  if (error) throw new Error(error.message);
}

export async function listProductWarehouses(
  storeId: string,
  productId: string,
): Promise<ProductWarehouseOption[]> {
  const { data, error } = await sb.rpc('gestor_product_warehouses', {
    p_store: storeId,
    p_product: productId,
  });
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : []).map((r: any) => ({
    warehouse_id: String(r.warehouse_id),
    name: String(r.name ?? ''),
    kind: String(r.kind ?? 'physical'),
    is_ecommerce: Boolean(r.is_ecommerce),
    enabled: Boolean(r.enabled),
    qty: Number(r.qty ?? 0),
  }));
}

export async function toggleProductWarehouse(
  storeId: string,
  productId: string,
  warehouseId: string,
  enabled: boolean,
): Promise<void> {
  const { error } = await sb.rpc('gestor_product_warehouse_toggle', {
    p_store: storeId,
    p_product: productId,
    p_warehouse: warehouseId,
    p_enabled: enabled,
  });
  if (error) throw new Error(error.message);
}

export async function listAllProductWarehouses(
  storeId: string,
): Promise<{ product_id: string; warehouse_id: string }[]> {
  const { data, error } = await sb.rpc('gestor_store_product_warehouses', {
    p_store: storeId,
  });
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : []).map((r: any) => ({
    product_id: String(r.product_id),
    warehouse_id: String(r.warehouse_id),
  }));
}

