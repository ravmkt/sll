import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export const SUPPLY_UNITS = [
  { value: 'un', label: 'Unidade (un)', short: 'un' },
  { value: 'm', label: 'Metro (m)', short: 'm' },
  { value: 'cm', label: 'Centímetro (cm)', short: 'cm' },
  { value: 'kg', label: 'Quilograma (kg)', short: 'kg' },
  { value: 'g', label: 'Grama (g)', short: 'g' },
  { value: 'l', label: 'Litro (L)', short: 'L' },
  { value: 'ml', label: 'Mililitro (ml)', short: 'ml' },
  { value: 'rolo', label: 'Rolo / Bobina', short: 'rolo' },
  { value: 'folha', label: 'Folha / Placa', short: 'fl' },
];

export const SUPPLY_CATEGORIES = [
  'Tecido / Malha',
  'Aviamento (Botão, Zíper, Linha)',
  'Embalagem / Etiqueta',
  'Matéria-Prima / Ingrediente',
  'Essência / Frasco',
  'Componente / Peça',
  'Outros',
];

export interface SupplyItem {
  id: string;
  store_id: string;
  name: string;
  sku: string | null;
  category: string | null;
  unit: string;
  current_stock: number;
  min_stock: number;
  unit_cost: number;
  supplier_name: string | null;
  lead_time_days: number;
  notes: string | null;
  active: boolean;
  updated_at: string;
}

export interface SupplyForm {
  name: string;
  sku: string;
  category: string;
  unit: string;
  current_stock: string;
  min_stock: string;
  unit_cost: string;
  supplier_name: string;
  lead_time_days: string;
  notes: string;
}

export interface RecipeItem {
  id: string;
  store_id: string;
  product_id: string;
  variant_id: string | null;
  supply_id: string;
  qty_required: number;
}

export interface MtoProductRule {
  store_id: string;
  product_id: string;
  enabled: boolean;
  auto_deduct_on_sale: boolean;
  safety_buffer_units: number;
}

export interface VariantCapacity {
  variantId: string;
  variantLabel: string;
  sku: string;
  currentStoreStock: number;
  maxProducible: number;
  effectiveAvailable: number; // descontando reserva de segurança
  bottleneckSupplyName: string | null;
  bottleneckDetail: string | null;
  unitProductionCost: number;
  hasRecipe: boolean;
}

export const EMPTY_SUPPLY_FORM: SupplyForm = {
  name: '',
  sku: '',
  category: 'Matéria-Prima / Ingrediente',
  unit: 'un',
  current_stock: '0',
  min_stock: '10',
  unit_cost: '0',
  supplier_name: '',
  lead_time_days: '3',
  notes: '',
};

const toNum = (v: string, fallback = 0): number => {
  const n = Number(String(v ?? '').trim().replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
};

export function fmtQty(qty: number, unit: string): string {
  const formatted = Number(qty || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  return `${formatted} ${unit}`;
}

export async function listSupplies(storeId: string): Promise<SupplyItem[]> {
  const { data, error } = await sb
    .from('gestor_supplies')
    .select('*')
    .eq('store_id', storeId)
    .eq('active', true)
    .order('name');
  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map((r) => ({
    ...r,
    current_stock: Number(r.current_stock ?? 0),
    min_stock: Number(r.min_stock ?? 0),
    unit_cost: Number(r.unit_cost ?? 0),
    lead_time_days: Number(r.lead_time_days ?? 3),
  }));
}

export async function saveSupply(storeId: string, id: string | null, form: SupplyForm): Promise<void> {
  if (!form.name.trim()) throw new Error('Informe o nome do insumo.');
  const payload = {
    store_id: storeId,
    name: form.name.trim(),
    sku: form.sku.trim() || null,
    category: form.category.trim() || null,
    unit: form.unit || 'un',
    current_stock: Math.max(0, toNum(form.current_stock, 0)),
    min_stock: Math.max(0, toNum(form.min_stock, 0)),
    unit_cost: Math.max(0, toNum(form.unit_cost, 0)),
    supplier_name: form.supplier_name.trim() || null,
    lead_time_days: Math.max(0, Math.round(toNum(form.lead_time_days, 3))),
    notes: form.notes.trim() || null,
    updated_at: new Date().toISOString(),
  };

  if (id) {
    const { error } = await sb.from('gestor_supplies').update(payload).eq('id', id).eq('store_id', storeId);
    if (error) throw new Error(error.message);
  } else {
    const { data, error } = await sb.from('gestor_supplies').insert(payload).select('id, current_stock').single();
    if (error) throw new Error(error.message);
    if (data && Number(data.current_stock) > 0) {
      await sb.from('gestor_supply_movements').insert({
        store_id: storeId,
        supply_id: data.id,
        type: 'adjustment',
        qty: Number(data.current_stock),
        balance_after: Number(data.current_stock),
        note: 'Saldo inicial cadastrado',
      });
    }
  }
}

export async function deleteSupply(storeId: string, id: string): Promise<void> {
  const { error } = await sb.from('gestor_supplies').update({ active: false }).eq('id', id).eq('store_id', storeId);
  if (error) throw new Error(error.message);
}

export async function moveSupplyStock(
  storeId: string,
  supplyId: string,
  type: 'purchase' | 'adjustment' | 'loss',
  deltaQty: number,
  note?: string,
): Promise<number> {
  const { data, error } = await sb.rpc('gestor_supply_move', {
    p_store: storeId,
    p_supply: supplyId,
    p_type: type,
    p_qty: deltaQty,
    p_note: note || null,
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

// ---------- Fichas Técnicas (Receitas) ----------

export async function listAllRecipes(storeId: string): Promise<RecipeItem[]> {
  const { data, error } = await sb
    .from('gestor_product_recipes')
    .select('*')
    .eq('store_id', storeId);
  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map((r) => ({
    ...r,
    qty_required: Number(r.qty_required),
  }));
}

export async function upsertRecipeItem(
  storeId: string,
  productId: string,
  variantId: string | null,
  supplyId: string,
  qtyRequired: number,
): Promise<void> {
  if (qtyRequired <= 0) throw new Error('A quantidade consumida deve ser maior que zero.');
  // Remove eventual registro anterior com mesma combinação (tratando variant_id null)
  let delQ = sb
    .from('gestor_product_recipes')
    .delete()
    .eq('store_id', storeId)
    .eq('product_id', productId)
    .eq('supply_id', supplyId);
  delQ = variantId ? delQ.eq('variant_id', variantId) : delQ.is('variant_id', null);
  await delQ;

  const { error } = await sb.from('gestor_product_recipes').insert({
    store_id: storeId,
    product_id: productId,
    variant_id: variantId,
    supply_id: supplyId,
    qty_required: qtyRequired,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
}

export async function removeRecipeItem(storeId: string, recipeId: string): Promise<void> {
  const { error } = await sb.from('gestor_product_recipes').delete().eq('id', recipeId).eq('store_id', storeId);
  if (error) throw new Error(error.message);
}

// ---------- Regras Sob Demanda (Make-to-Order) ----------

export async function listMtoRules(storeId: string): Promise<Record<string, MtoProductRule>> {
  const { data, error } = await sb.from('gestor_mto_products').select('*').eq('store_id', storeId);
  if (error) throw new Error(error.message);
  const out: Record<string, MtoProductRule> = {};
  for (const r of (data || []) as any[]) {
    out[r.product_id] = {
      store_id: r.store_id,
      product_id: r.product_id,
      enabled: Boolean(r.enabled),
      auto_deduct_on_sale: Boolean(r.auto_deduct_on_sale),
      safety_buffer_units: Number(r.safety_buffer_units ?? 0),
    };
  }
  return out;
}

export async function saveMtoRule(
  storeId: string,
  productId: string,
  patch: { enabled: boolean; auto_deduct_on_sale?: boolean; safety_buffer_units?: number },
): Promise<void> {
  const { error } = await sb.from('gestor_mto_products').upsert(
    {
      store_id: storeId,
      product_id: productId,
      enabled: patch.enabled,
      auto_deduct_on_sale: patch.auto_deduct_on_sale ?? true,
      safety_buffer_units: Math.max(0, Math.round(patch.safety_buffer_units ?? 0)),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'store_id,product_id' },
  );
  if (error) throw new Error(error.message);
}

/** Calcula quantas unidades de uma variação podem ser fabricadas agora e qual insumo é o gargalo. */
export function computeVariantCapacity(
  variant: { id: string; option_value: string | null; title: string | null; sku: string; stock: number },
  productRecipes: RecipeItem[],
  supplyMap: Map<string, SupplyItem>,
  safetyBuffer = 0,
): VariantCapacity {
  // Combina receita base do produto (variant_id === null) + receita específica da variação (sobrescreve o mesmo supply_id)
  const merged = new Map<string, number>();
  for (const r of productRecipes) {
    if (r.variant_id === null) merged.set(r.supply_id, r.qty_required);
  }
  for (const r of productRecipes) {
    if (r.variant_id === variant.id) merged.set(r.supply_id, r.qty_required);
  }

  const label = (variant.option_value || variant.title || variant.sku || 'Padrão').trim();

  if (merged.size === 0) {
    return {
      variantId: variant.id,
      variantLabel: label,
      sku: variant.sku || '-',
      currentStoreStock: Number(variant.stock ?? 0),
      maxProducible: 0,
      effectiveAvailable: 0,
      bottleneckSupplyName: null,
      bottleneckDetail: 'Sem ficha técnica configurada',
      unitProductionCost: 0,
      hasRecipe: false,
    };
  }

  let minUnits = Infinity;
  let bottleneckName: string | null = null;
  let bottleneckDetail: string | null = null;
  let totalCost = 0;

  for (const [supplyId, reqQty] of merged.entries()) {
    const sup = supplyMap.get(supplyId);
    if (!sup) continue;
    totalCost += reqQty * sup.unit_cost;
    const possible = Math.floor((sup.current_stock + 1e-9) / reqQty);
    if (possible < minUnits) {
      minUnits = possible;
      bottleneckName = sup.name;
      bottleneckDetail =
        possible === 0
          ? `Falta ${sup.name} (precisa ${fmtQty(reqQty, sup.unit)}, tem ${fmtQty(sup.current_stock, sup.unit)})`
          : `Limitado por ${sup.name} (${fmtQty(sup.current_stock, sup.unit)} ÷ ${fmtQty(reqQty, sup.unit)})`;
    }
  }

  const maxProd = Number.isFinite(minUnits) ? Math.max(0, minUnits) : 0;
  const effective = Math.max(0, maxProd - Math.max(0, safetyBuffer));

  return {
    variantId: variant.id,
    variantLabel: label,
    sku: variant.sku || '-',
    currentStoreStock: Number(variant.stock ?? 0),
    maxProducible: maxProd,
    effectiveAvailable: effective,
    bottleneckSupplyName: bottleneckName,
    bottleneckDetail,
    unitProductionCost: totalCost,
    hasRecipe: true,
  };
}

/** Atualiza o estoque das variações na loja de acordo com a capacidade real dos suprimentos (Sob Demanda). */
export async function syncVariantStocksFromSupplies(
  storeId: string,
  capacities: VariantCapacity[],
): Promise<number> {
  let updated = 0;
  for (const cap of capacities) {
    if (!cap.hasRecipe) continue;
    if (cap.currentStoreStock === cap.effectiveAvailable) continue;
    const { error } = await sb
      .from('product_variants')
      .update({ stock: cap.effectiveAvailable, updated_at: new Date().toISOString() })
      .eq('id', cap.variantId)
      .eq('store_id', storeId);
    if (error) throw new Error(error.message);
    updated++;
  }
  return updated;
}

/** Registra produção real e dá baixa automática nos insumos no banco. */
export async function produceVariantUnits(
  storeId: string,
  productId: string,
  variantId: string,
  units: number,
  addToVariantStock: boolean,
): Promise<void> {
  const { error } = await sb.rpc('gestor_produce_variant', {
    p_store: storeId,
    p_product: productId,
    p_variant: variantId,
    p_units: units,
    p_add_to_variant_stock: addToVariantStock,
  });
  if (error) throw new Error(error.message);
}



