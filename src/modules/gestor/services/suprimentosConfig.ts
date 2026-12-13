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

export interface RegisteredSupplier {
  id: string;
  name: string;
  document: string | null;
  lead_time_days: number | null;
}

export interface SupplySupplierLink {
  id?: string;
  supplier_id: string;
  supplier_name?: string;
  supplier_sku: string;
  unit_cost: number;
  lead_time_days: number;
  is_primary: boolean;
}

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
  supplier_id: string | null;
  supplier_name: string | null;
  lead_time_days: number;
  suppliers: SupplySupplierLink[];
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
  suppliers: SupplySupplierLink[];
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

export interface EffectiveRecipeRow {
  supply_id: string;
  qty_required: number;
  source: 'base' | 'override';
  recipe_id: string; // ID do registro ativo (se override, é o da variação; se base, é o da base)
  base_qty?: number;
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
  effectiveAvailable: number;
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
  suppliers: [],
  notes: '',
};

const toNum = (v: string | number, fallback = 0): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  const n = Number(String(v ?? '').trim().replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
};

export function fmtQty(qty: number, unit: string): string {
  const formatted = Number(qty || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  return `${formatted} ${unit}`;
}

export async function listRegisteredSuppliers(storeId: string): Promise<RegisteredSupplier[]> {
  const { data, error } = await sb.rpc('gestor_suppliers', { p_store: storeId });
  if (error) throw new Error(error.message);
  return ((data || []) as any[])
    .filter((s) => s.active !== false)
    .map((s) => ({
      id: s.id,
      name: s.name,
      document: s.document ?? null,
      lead_time_days: s.lead_time_days ?? null,
    }));
}

export async function listSupplies(storeId: string, preloadedSuppliers?: RegisteredSupplier[]): Promise<SupplyItem[]> {
  const [supRes, linkRes, regSupList] = await Promise.all([
    sb
      .from('gestor_supplies')
      .select('id,store_id,name,sku,category,unit,current_stock,min_stock,unit_cost,supplier_id,supplier_name,lead_time_days,notes,active,updated_at')
      .eq('store_id', storeId)
      .eq('active', true)
      .order('name'),
    sb
      .from('gestor_supply_suppliers')
      .select('id,supply_id,supplier_id,supplier_sku,unit_cost,lead_time_days,is_primary')
      .eq('store_id', storeId),
    preloadedSuppliers ? Promise.resolve(preloadedSuppliers) : listRegisteredSuppliers(storeId).catch(() => [] as RegisteredSupplier[]),
  ]);
  if (supRes.error) throw new Error(supRes.error.message);

  const regMap = new Map(regSupList.map((s) => [s.id, s]));
  const linksBySupply = new Map<string, SupplySupplierLink[]>();

  for (const l of (linkRes.data || []) as any[]) {
    const supInfo = regMap.get(l.supplier_id);
    const arr = linksBySupply.get(l.supply_id) || [];
    arr.push({
      id: l.id,
      supplier_id: l.supplier_id,
      supplier_name: supInfo?.name || 'Fornecedor',
      supplier_sku: l.supplier_sku || '',
      unit_cost: Number(l.unit_cost ?? 0),
      lead_time_days: Number(l.lead_time_days ?? supInfo?.lead_time_days ?? 3),
      is_primary: Boolean(l.is_primary),
    });
    linksBySupply.set(l.supply_id, arr);
  }

  return ((supRes.data || []) as any[]).map((r) => {
    const links = (linksBySupply.get(r.id) || []).sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
    const primary = links.find((x) => x.is_primary) || links[0];
    return {
      ...r,
      current_stock: Number(r.current_stock ?? 0),
      min_stock: Number(r.min_stock ?? 0),
      unit_cost: Number(r.unit_cost ?? 0),
      lead_time_days: primary ? primary.lead_time_days : Number(r.lead_time_days ?? 3),
      supplier_id: primary ? primary.supplier_id : (r.supplier_id || null),
      supplier_name: primary ? primary.supplier_name || null : (r.supplier_name || null),
      suppliers: links,
    };
  });
}

export async function saveSupply(storeId: string, id: string | null, form: SupplyForm): Promise<string> {
  if (!form.name.trim()) throw new Error('Informe o nome do insumo.');

  const cleanLinks = form.suppliers.filter((s) => Boolean(s.supplier_id));
  if (cleanLinks.length > 0 && !cleanLinks.some((s) => s.is_primary)) {
    cleanLinks[0].is_primary = true;
  }
  const primary = cleanLinks.find((s) => s.is_primary) || cleanLinks[0];

  const payload = {
    store_id: storeId,
    name: form.name.trim(),
    sku: form.sku.trim() || null,
    category: form.category.trim() || null,
    unit: form.unit || 'un',
    current_stock: Math.max(0, toNum(form.current_stock, 0)),
    min_stock: Math.max(0, toNum(form.min_stock, 0)),
    unit_cost: Math.max(0, toNum(form.unit_cost, primary?.unit_cost || 0)),
    supplier_id: primary?.supplier_id || null,
    supplier_name: primary?.supplier_name || null,
    lead_time_days: primary ? Math.max(0, Math.round(primary.lead_time_days)) : 3,
    notes: form.notes.trim() || null,
    updated_at: new Date().toISOString(),
  };

  let supplyId = id;
  if (supplyId) {
    const { error } = await sb.from('gestor_supplies').update(payload).eq('id', supplyId).eq('store_id', storeId);
    if (error) throw new Error(error.message);
  } else {
    const { data, error } = await sb.from('gestor_supplies').insert(payload).select('id, current_stock').single();
    if (error) throw new Error(error.message);
    supplyId = data.id;
    if (Number(data.current_stock) > 0) {
      await sb.from('gestor_supply_movements').insert({
        store_id: storeId,
        supply_id: supplyId,
        type: 'adjustment',
        qty: Number(data.current_stock),
        balance_after: Number(data.current_stock),
        note: 'Saldo inicial cadastrado',
      });
    }
  }

  // Sincroniza múltiplos fornecedores vinculados ao insumo
  await sb.from('gestor_supply_suppliers').delete().eq('supply_id', supplyId).eq('store_id', storeId);
  if (cleanLinks.length > 0) {
    const rows = cleanLinks.map((l) => ({
      store_id: storeId,
      supply_id: supplyId,
      supplier_id: l.supplier_id,
      supplier_sku: l.supplier_sku.trim() || null,
      unit_cost: Math.max(0, toNum(l.unit_cost, 0)),
      lead_time_days: Math.max(0, Math.round(toNum(l.lead_time_days, 3))),
      is_primary: Boolean(l.is_primary),
    }));
    const { error: linkErr } = await sb.from('gestor_supply_suppliers').insert(rows);
    if (linkErr) throw new Error(linkErr.message);
  }

  return supplyId!;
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

// ---------- Fichas Técnicas (Receitas com Herança) ----------

export async function listAllRecipes(storeId: string): Promise<RecipeItem[]> {
  const { data, error } = await sb.from('gestor_product_recipes').select('id,store_id,product_id,variant_id,supply_id,qty_required').eq('store_id', storeId);
  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map((r) => ({
    ...r,
    qty_required: Number(r.qty_required),
  }));
}

/** Retorna a receita efetiva de uma variação já herdando os itens da Receita Base (variant_id = null). */
export function resolveEffectiveRecipeForVariant(
  productRecipes: RecipeItem[],
  variantId: string | null,
): EffectiveRecipeRow[] {
  if (!variantId) {
    return productRecipes
      .filter((r) => r.variant_id === null)
      .map((r) => ({
        supply_id: r.supply_id,
        qty_required: r.qty_required,
        source: 'base' as const,
        recipe_id: r.id,
      }));
  }

  const baseMap = new Map<string, RecipeItem>();
  for (const r of productRecipes) {
    if (r.variant_id === null) baseMap.set(r.supply_id, r);
  }

  const overrideMap = new Map<string, RecipeItem>();
  for (const r of productRecipes) {
    if (r.variant_id === variantId) overrideMap.set(r.supply_id, r);
  }

  const allSupplyIds = new Set<string>([...baseMap.keys(), ...overrideMap.keys()]);
  const out: EffectiveRecipeRow[] = [];

  for (const supId of allSupplyIds) {
    const ov = overrideMap.get(supId);
    const bs = baseMap.get(supId);
    if (ov) {
      out.push({
        supply_id: supId,
        qty_required: ov.qty_required,
        source: 'override',
        recipe_id: ov.id,
        base_qty: bs?.qty_required,
      });
    } else if (bs) {
      out.push({
        supply_id: supId,
        qty_required: bs.qty_required,
        source: 'base',
        recipe_id: bs.id,
      });
    }
  }
  return out;
}

export async function upsertRecipeItem(
  storeId: string,
  productId: string,
  variantId: string | null,
  supplyId: string,
  qtyRequired: number,
): Promise<void> {
  if (qtyRequired <= 0) throw new Error('A quantidade consumida deve ser maior que zero.');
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
  const { data, error } = await sb.from('gestor_mto_products').select('store_id,product_id,enabled,auto_deduct_on_sale,safety_buffer_units').eq('store_id', storeId);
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

export function computeVariantCapacity(
  variant: { id: string; option_value: string | null; title: string | null; sku: string; stock: number },
  productRecipes: RecipeItem[],
  supplyMap: Record<string, SupplyItem>,
  safetyBuffer = 0,
): VariantCapacity {
  const effectiveRows = resolveEffectiveRecipeForVariant(productRecipes, variant.id);
  const label = (variant.option_value || variant.title || variant.sku || 'Padrão').trim();

  if (effectiveRows.length === 0) {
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

  for (const row of effectiveRows) {
    const sup = supplyMap[row.supply_id];
    if (!sup) continue;
    totalCost += row.qty_required * sup.unit_cost;
    const possible = Math.floor((sup.current_stock + 1e-9) / row.qty_required);
    if (possible < minUnits) {
      minUnits = possible;
      bottleneckName = sup.name;
      bottleneckDetail =
        possible === 0
          ? `Falta ${sup.name} (precisa ${fmtQty(row.qty_required, sup.unit)}, tem ${fmtQty(sup.current_stock, sup.unit)})`
          : `Limitado por ${sup.name} (${fmtQty(sup.current_stock, sup.unit)} ÷ ${fmtQty(row.qty_required, sup.unit)})`;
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

// ---------- Parser de Planilha CSV (Insumos e Fichas Técnicas) ----------

export function parseCsvLines(rawText: string): string[][] {
  const lines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const sep = lines[0].includes(';') ? ';' : ',';
  return lines.map((line) =>
    line.split(sep).map((cell) => cell.replace(/^"(.*)"$/, '$1').trim()),
  );
}

