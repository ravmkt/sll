import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type CostType = 'fixo' | 'variavel';

export interface CostBudgetItem {
  id: string;
  store_id: string;
  cost_type: CostType;
  categoria: string;
  descricao: string;
  valor_previsto: number;
  ativo: boolean;
}

export interface TaxSettings {
  store_id: string;
  regime: string;
  aliquota_imposto_pct: number;
}

export interface SalesGoal {
  id: string;
  store_id: string;
  month_ref: string;
  scope_type: 'loja' | 'vendedor';
  seller_id: string | null;
  seller_name: string | null;
  target_revenue: number;
  target_orders: number;
  include_legacy: boolean;
  notes: string | null;
}

export function normCat(s: string | null | undefined): string {
  return String(s ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export async function listCostBudgets(storeId: string): Promise<CostBudgetItem[]> {
  const { data, error } = await sb
    .from('gestor_fin_cost_budgets')
    .select('*')
    .eq('store_id', storeId)
    .order('cost_type', { ascending: true })
    .order('categoria', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((r: any) => ({
    ...r,
    valor_previsto: Number(r.valor_previsto || 0),
  }));
}

export async function upsertCostBudget(
  storeId: string,
  item: Omit<CostBudgetItem, 'id' | 'store_id'> & { id?: string },
): Promise<void> {
  const payload = {
    store_id: storeId,
    cost_type: item.cost_type,
    categoria: item.categoria.trim(),
    descricao: item.descricao.trim(),
    valor_previsto: Number(item.valor_previsto || 0),
    ativo: item.ativo !== false,
    updated_at: new Date().toISOString(),
  };
  if (item.id) {
    const { error } = await sb.from('gestor_fin_cost_budgets').update(payload).eq('id', item.id).eq('store_id', storeId);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await sb.from('gestor_fin_cost_budgets').insert(payload);
    if (error) throw new Error(error.message);
  }
}

export async function deleteCostBudget(storeId: string, id: string): Promise<void> {
  const { error } = await sb.from('gestor_fin_cost_budgets').delete().eq('id', id).eq('store_id', storeId);
  if (error) throw new Error(error.message);
}

export async function getTaxSettings(storeId: string): Promise<TaxSettings> {
  const { data, error } = await sb
    .from('gestor_fin_tax_settings')
    .select('*')
    .eq('store_id', storeId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return {
    store_id: storeId,
    regime: data?.regime || 'Simples Nacional',
    aliquota_imposto_pct: Number(data?.aliquota_imposto_pct ?? 0),
  };
}

export async function saveTaxSettings(storeId: string, regime: string, aliquotaPct: number): Promise<void> {
  const { error } = await sb.from('gestor_fin_tax_settings').upsert({
    store_id: storeId,
    regime: regime.trim() || 'Simples Nacional',
    aliquota_imposto_pct: Math.max(0, Number(aliquotaPct || 0)),
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
}

export async function getPayablesByCategoryMonth(
  storeId: string,
  monthRef: string,
): Promise<{ byNormCat: Record<string, { label: string; real: number; count: number }>; distinctCategories: string[] }> {
  const [y, m] = monthRef.split('-').map(Number);
  const start = `${monthRef}-01`;
  const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;

  const { data, error } = await sb
    .from('gestor_fin_lancamentos')
    .select('categoria, valor_documento, valor_pago, situacao, data_vencimento, data_competencia')
    .eq('store_id', storeId)
    .in('tipo', ['pagar', 'saida', 'debito', 'd'])
    .gte('data_vencimento', start)
    .lt('data_vencimento', nextMonth);

  if (error) throw new Error(error.message);

  const byNormCat: Record<string, { label: string; real: number; count: number }> = {};
  const catSet = new Set<string>();

  for (const row of data ?? []) {
    const sit = String(row.situacao || '').toLowerCase();
    if (['cancelado', 'cancelada', 'canceled', 'excluido'].includes(sit)) continue;
    const rawCat = String(row.categoria || '').trim() || 'Sem categoria';
    catSet.add(rawCat);
    const key = normCat(rawCat);
    const val = Number(row.valor_pago || 0) > 0 ? Number(row.valor_pago) : Number(row.valor_documento || 0);
    if (!byNormCat[key]) byNormCat[key] = { label: rawCat, real: 0, count: 0 };
    byNormCat[key].real += val;
    byNormCat[key].count += 1;
  }

  return { byNormCat, distinctCategories: Array.from(catSet).sort((a, b) => a.localeCompare(b, 'pt-BR')) };
}

export async function listSalesGoals(storeId: string, monthRef: string): Promise<SalesGoal[]> {
  const { data, error } = await sb
    .from('gestor_sales_goals')
    .select('*')
    .eq('store_id', storeId)
    .eq('month_ref', monthRef)
    .order('scope_type', { ascending: true })
    .order('seller_name', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((g: any) => ({
    ...g,
    target_revenue: Number(g.target_revenue || 0),
    target_orders: Number(g.target_orders || 0),
  }));
}

export async function upsertSalesGoal(
  storeId: string,
  goal: Omit<SalesGoal, 'id' | 'store_id'> & { id?: string },
): Promise<void> {
  const payload = {
    store_id: storeId,
    month_ref: goal.month_ref,
    scope_type: goal.scope_type,
    seller_id: goal.scope_type === 'vendedor' ? goal.seller_id : null,
    seller_name: goal.scope_type === 'vendedor' ? goal.seller_name : null,
    target_revenue: Math.max(0, Number(goal.target_revenue || 0)),
    target_orders: Math.max(0, Math.round(Number(goal.target_orders || 0))),
    include_legacy: goal.include_legacy === true,
    notes: goal.notes?.trim() || null,
    updated_at: new Date().toISOString(),
  };
  if (goal.id) {
    const { error } = await sb.from('gestor_sales_goals').update(payload).eq('id', goal.id).eq('store_id', storeId);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await sb.from('gestor_sales_goals').insert(payload);
    if (error) throw new Error(error.message);
  }
}

export async function deleteSalesGoal(storeId: string, id: string): Promise<void> {
  const { error } = await sb.from('gestor_sales_goals').delete().eq('id', id).eq('store_id', storeId);
  if (error) throw new Error(error.message);
}

export async function getMonthOrdersActuals(
  storeId: string,
  monthRef: string,
  includeLegacy: boolean,
): Promise<{
  totalRevenue: number;
  totalOrders: number;
  bySeller: Record<string, { revenue: number; orders: number }>;
}> {
  const [y, m] = monthRef.split('-').map(Number);
  const start = `${monthRef}-01T00:00:00-03:00`;
  const nextMonth = m === 12 ? `${y + 1}-01-01T00:00:00-03:00` : `${y}-${String(m + 1).padStart(2, '0')}-01T00:00:00-03:00`;

  const { data, error } = await sb
    .from('orders')
    .select('total, channel, seller_id, canceled_at, status')
    .eq('store_id', storeId)
    .gte('created_at', start)
    .lt('created_at', nextMonth);

  if (error) throw new Error(error.message);

  let totalRevenue = 0;
  let totalOrders = 0;
  const bySeller: Record<string, { revenue: number; orders: number }> = {};

  for (const o of data ?? []) {
    if (o.canceled_at) continue;
    const st = String(o.status || '').toLowerCase();
    if (st === 'canceled' || st === 'cancelled') continue;
    const ch = String(o.channel || '').trim().toLowerCase();
    if (!includeLegacy && (ch === 'bling' || ch === 'legado')) continue;

    const val = Number(o.total || 0);
    totalRevenue += val;
    totalOrders += 1;

    const sk = o.seller_id || 'sem-vendedor';
    if (!bySeller[sk]) bySeller[sk] = { revenue: 0, orders: 0 };
    bySeller[sk].revenue += val;
    bySeller[sk].orders += 1;
  }

  return { totalRevenue, totalOrders, bySeller };
}
