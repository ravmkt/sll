import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export interface SupplierOption {
  id: string;
  name: string;
  active?: boolean;
}

/** Lista fornecedores cadastrados no Gestor via RPC oficial (com fallback no schema erp). */
export async function listSupplierOptions(storeId: string): Promise<SupplierOption[]> {
  try {
    const { data, error } = await sb.rpc('gestor_suppliers', { p_store: storeId });
    if (!error && Array.isArray(data)) {
      return (data as Record<string, unknown>[])
        .filter((s) => s.active !== false)
        .map((s) => ({
          id: String(s.id),
          name: String(s.name ?? s.trade_name ?? s.legal_name ?? 'Sem nome'),
          active: s.active !== false,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    }
  } catch {
    /* segue para fallback */
  }

  const { data, error } = await sb.schema('erp').from('suppliers').select('*').eq('store_id', storeId);
  if (error) return [];
  return (data ?? [])
    .filter((s: Record<string, unknown>) => s.active !== false)
    .map((s: Record<string, unknown>) => ({
      id: String(s.id),
      name: String(s.name ?? s.trade_name ?? s.legal_name ?? s.company_name ?? 'Sem nome'),
      active: s.active !== false,
    }))
    .sort((a: SupplierOption, b: SupplierOption) => a.name.localeCompare(b.name, 'pt-BR'));
}
