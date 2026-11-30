import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export interface ShippingOptionRow { id: string | null; label: string; value: number; active: boolean }
export interface ShippingOptionsData { can_edit: boolean; options: ShippingOptionRow[] }

function normalize(data: any): ShippingOptionsData {
  const list: any[] = Array.isArray(data?.options) ? data.options : [];
  return {
    can_edit: data?.can_edit === true || data?.can_edit === 'true',
    options: list.map((o) => ({
      id: o?.id ? String(o.id) : null,
      label: String(o?.label ?? ''),
      value: Number(o?.value ?? 0),
      active: o?.active !== false,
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