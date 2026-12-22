import { supabase as sb } from '@/lib/supabase';

const KEY = 'sll_gestor_test_mode';

export function getTestMode(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setTestMode(active: boolean): void {
  try {
    if (active) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
    window.dispatchEvent(new CustomEvent('sll:test-mode-change', { detail: { active } }));
  } catch {
    // ignore storage errors
  }
}

export async function seedTestKit(storeId: string): Promise<{ ok: boolean; order_id?: string }> {
  const { data, error } = await sb.rpc('gestor_test_mode_seed', { p_store: storeId });
  if (error) throw error;
  return data;
}

export async function clearTestKit(storeId: string): Promise<{
  ok: boolean;
  orders_deleted: number;
  products_deleted: number;
  customers_deleted: number;
}> {
  const { data, error } = await sb.rpc('gestor_test_mode_clear', { p_store: storeId });
  if (error) throw error;
  return data;
}
