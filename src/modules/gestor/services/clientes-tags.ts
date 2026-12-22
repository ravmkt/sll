import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type CustomerTag = { tag: string; customers: number };

export const DEFAULT_PROFESSION_TAGS = ['Médico(a)', 'Enfermeiro(a)', 'Dentista'];

function deletedProfKey(storeId: string) {
  return `sll_deleted_professions:${storeId}`;
}

function customProfKey(storeId: string) {
  return `sll_custom_professions:${storeId}`;
}

function getDeletedProfessions(storeId: string): Set<string> {
  try {
    const raw = localStorage.getItem(deletedProfKey(storeId));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map((x) => String(x).trim().toLowerCase()) : []);
  } catch {
    return new Set();
  }
}

function getCustomProfessions(storeId: string): string[] {
  try {
    const raw = localStorage.getItem(customProfKey(storeId));
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map((x) => String(x).trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function saveCustomProfessions(storeId: string, list: string[]) {
  try {
    localStorage.setItem(customProfKey(storeId), JSON.stringify(list));
  } catch { /* sem acesso ao storage */ }
}

function markProfessionDeleted(storeId: string, name: string) {
  try {
    const set = getDeletedProfessions(storeId);
    set.add(name.trim().toLowerCase());
    localStorage.setItem(deletedProfKey(storeId), JSON.stringify(Array.from(set)));
  } catch { /* sem acesso ao storage */ }
}

function unmarkProfessionDeleted(storeId: string, name: string) {
  try {
    const set = getDeletedProfessions(storeId);
    set.delete(name.trim().toLowerCase());
    localStorage.setItem(deletedProfKey(storeId), JSON.stringify(Array.from(set)));
  } catch { /* sem acesso ao storage */ }
}

export function addCustomProfession(storeId: string, name: string) {
  const next = name.trim();
  if (!next) return;
  unmarkProfessionDeleted(storeId, next);
  const current = getCustomProfessions(storeId);
  if (!current.some((x) => x.toLowerCase() === next.toLowerCase())) {
    saveCustomProfessions(storeId, [...current, next]);
  }
}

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
  const deleted = getDeletedProfessions(storeId);
  const custom = getCustomProfessions(storeId);
  const { data } = await sb
    .from('customers')
    .select('profession')
    .eq('store_id', storeId)
    .not('profession', 'is', null);

  const counts = new Map<string, number>();
  for (const def of DEFAULT_PROFESSION_TAGS) {
    if (!deleted.has(def.trim().toLowerCase())) counts.set(def, 0);
  }
  for (const c of custom) {
    if (!deleted.has(c.trim().toLowerCase()) && !counts.has(c)) counts.set(c, 0);
  }

  for (const row of (data || []) as Array<{ profession?: string | null }>) {
    const p = String(row.profession ?? '').trim();
    if (!p) continue;
    if (deleted.has(p.toLowerCase())) continue;
    counts.set(p, (counts.get(p) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function renameProfessionTag(storeId: string, oldName: string, newName: string): Promise<void> {
  const next = newName.trim();
  if (!next || next === oldName) return;

  // Salva o novo nome nas customizadas e remove o antigo antes de recarregar
  addCustomProfession(storeId, next);
  const custom = getCustomProfessions(storeId).filter((x) => x.toLowerCase() !== oldName.trim().toLowerCase());
  saveCustomProfessions(storeId, custom);
  markProfessionDeleted(storeId, oldName);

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
  markProfessionDeleted(storeId, name);
  const custom = getCustomProfessions(storeId).filter((x) => x.toLowerCase() !== name.trim().toLowerCase());
  saveCustomProfessions(storeId, custom);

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
