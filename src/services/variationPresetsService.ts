import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export interface VariationPreset {
  id: string;
  store_id: string;
  name: string;
  values: string[];
  position: number;
  active: boolean;
}

export async function listVariationPresets(storeId: string): Promise<VariationPreset[]> {
  const { data, error } = await sb
    .from('product_variation_presets')
    .select('id,store_id,name,values,position,active')
    .eq('store_id', storeId)
    .order('position', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as any[]).map((r) => ({
    id: String(r.id),
    store_id: String(r.store_id),
    name: String(r.name ?? ''),
    values: Array.isArray(r.values) ? r.values.map(String).filter(Boolean) : [],
    position: Number(r.position ?? 0),
    active: r.active !== false,
  }));
}

export async function saveVariationPreset(
  storeId: string,
  input: { id?: string; name: string; values: string[]; active?: boolean },
): Promise<void> {
  const name = input.name.trim();
  const values = Array.from(new Set(input.values.map((v) => v.trim()).filter(Boolean)));
  if (!name) throw new Error('Informe o nome do grupo de variação (ex.: Tamanho, Cor).');
  if (values.length === 0) throw new Error('Adicione ao menos uma opção de variação.');

  if (input.id) {
    const { error } = await sb
      .from('product_variation_presets')
      .update({
        name,
        values,
        active: input.active ?? true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', input.id)
      .eq('store_id', storeId);
    if (error) {
      throw new Error(error.code === '23505' ? 'Já existe uma variação pré-criada com esse nome.' : error.message);
    }
  } else {
    const { error } = await sb.from('product_variation_presets').insert({
      store_id: storeId,
      name,
      values,
      active: input.active ?? true,
    });
    if (error) {
      throw new Error(error.code === '23505' ? 'Já existe uma variação pré-criada com esse nome.' : error.message);
    }
  }
}

export async function deleteVariationPreset(storeId: string, id: string): Promise<void> {
  const { error } = await sb
    .from('product_variation_presets')
    .delete()
    .eq('id', id)
    .eq('store_id', storeId);
  if (error) throw new Error(error.message);
}
