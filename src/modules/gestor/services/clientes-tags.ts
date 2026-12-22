import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type CustomerTag = { tag: string; customers: number };

export const DEFAULT_PROFESSION_TAGS = ['Médico(a)', 'Enfermeiro(a)', 'Dentista'];

export async function listCustomerTags(storeId: string): Promise<CustomerTag[]> {
  const { data, error } = await sb.rpc('gestor_customer_tags', { p_store: storeId });
  if (error) throw new Error(error.message);
  return (data || []) as CustomerTag[];
}

export async function setCustomerTags(customerId: string, tags: string[]): Promise<void> {
  const { error } = await sb.from('customers').update({ tags, updated_at: new Date().toISOString() }).eq('id', customerId);
  if (error) throw new Error(error.message);
}

export async function applyTagsByPurchase(storeId: string): Promise<number> {
  const { data, error } = await sb.rpc('gestor_customer_tags_apply', { p_store: storeId });
  if (error) throw new Error(error.message);
  return Number(data || 0);
}

export async function listProfessionTags(storeId: string): Promise<Array<{ name: string; count: number }>> {
  const { data } = await sb
    .from('customers')
    .select('profession')
    .eq('store_id', storeId)
    .not('profession', 'is', null);

  const counts = new Map<string, number>();
  for (const def of DEFAULT_PROFESSION_TAGS) counts.set(def, 0);

  for (const row of (data || []) as Array<{ profession?: string | null }>) {
    const p = String(row.profession ?? '').trim();
    if (!p) continue;
    counts.set(p, (counts.get(p) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function renameProfessionTag(storeId: string, oldName: string, newName: string): Promise<void> {
  const next = newName.trim();
  if (!next || next === oldName) return;
  const { data } = await sb
    .from('customers')
    .select('id, tags')
    .eq('store_id', storeId)
    .eq('profession', oldName);

  for (const row of (data || []) as Array<{ id: string; tags?: string[] | null }>) {
    const tags = Array.isArray(row.tags) ? row.tags : [];
    const updatedTags = Array.from(
      new Set(tags.map((t) => (t.trim().toLowerCase() === oldName.trim().toLowerCase() ? next : t)))
    );
    await sb
      .from('customers')
      .update({ profession: next, tags: updatedTags, updated_at: new Date().toISOString() })
      .eq('id', row.id);
  }
}

export async function deleteProfessionTag(storeId: string, name: string): Promise<void> {
  const { data } = await sb
    .from('customers')
    .select('id, tags')
    .eq('store_id', storeId)
    .eq('profession', name);

  for (const row of (data || []) as Array<{ id: string; tags?: string[] | null }>) {
    const tags = Array.isArray(row.tags) ? row.tags : [];
    const updatedTags = tags.filter((t) => t.trim().toLowerCase() !== name.trim().toLowerCase());
    await sb
      .from('customers')
      .update({ profession: null, tags: updatedTags, updated_at: new Date().toISOString() })
      .eq('id', row.id);
  }
}
