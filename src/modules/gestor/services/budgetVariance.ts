import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type FinCostType = 'fixo' | 'variavel' | 'imposto' | 'outro';

export interface FinCategoryRecord {
  id: string;
  store_id: string;
  tipo: 'pagar' | 'receber';
  nome: string;
  cost_type: FinCostType;
  monthly_budget: number;
  ativo: boolean;
}

export interface BudgetOverrunBill {
  id: string;
  pessoa_nome: string;
  data_vencimento: string;
  valor_previsto: number;
  valor_pago: number;
  diff: number;
}

export interface BudgetOverrun3m {
  categoria: string;
  months: string[];
  totalOver: number;
  bills: BudgetOverrunBill[];
}

export const normFinCat = (nome: string): string =>
  String(nome || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

export async function listFinCategories(
  storeId: string,
  tipo: 'pagar' | 'receber',
): Promise<FinCategoryRecord[]> {
  const { data, error } = await sb
    .from('gestor_fin_categories')
    .select('id, store_id, tipo, nome, cost_type, monthly_budget, ativo')
    .eq('store_id', storeId)
    .eq('tipo', tipo)
    .order('nome', { ascending: true });
  if (error) return [];
  return (data ?? []).map((r: any) => ({
    ...r,
    monthly_budget: Number(r.monthly_budget || 0),
  }));
}

export async function upsertFinCategory(
  storeId: string,
  input: {
    id?: string;
    tipo: 'pagar' | 'receber';
    nome: string;
    cost_type: FinCostType;
    monthly_budget: number;
  },
): Promise<void> {
  const nome = input.nome.trim().replace(/\s+/g, ' ');
  if (!nome) throw new Error('Informe o nome da categoria.');
  if (input.id) {
    const { error } = await sb
      .from('gestor_fin_categories')
      .update({
        nome,
        cost_type: input.cost_type,
        monthly_budget: Math.max(0, Number(input.monthly_budget || 0)),
        updated_at: new Date().toISOString(),
      })
      .eq('id', input.id)
      .eq('store_id', storeId);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await sb
      .from('gestor_fin_categories')
      .insert({
        store_id: storeId,
        tipo: input.tipo,
        nome,
        cost_type: input.cost_type,
        monthly_budget: Math.max(0, Number(input.monthly_budget || 0)),
        ativo: true,
      });
    if (error) throw new Error(error.message);
  }
}

export async function deleteFinCategory(storeId: string, id: string): Promise<void> {
  const { error } = await sb
    .from('gestor_fin_categories')
    .delete()
    .eq('id', id)
    .eq('store_id', storeId);
  if (error) throw new Error(error.message);
}

/**
 * Retorna os 3 meses consecutivos mais recentes (ex.: ['2026-10', '2026-11', '2026-12']).
 */
function getLast3Months(): string[] {
  const now = new Date();
  const out: string[] = [];
  for (let i = 2; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    out.push(`${y}-${m}`);
  }
  return out;
}

/**
 * Detecta categorias de Contas a Pagar cujo realizado superou o orçamento mensal
 * em 3 meses consecutivos.
 */
export async function loadBudgetOverruns3m(storeId: string): Promise<BudgetOverrun3m[]> {
  const months = getLast3Months();
  const startDate = `${months[0]}-01`;

  const [catRes, budRes, lanRes] = await Promise.all([
    sb
      .from('gestor_fin_categories')
      .select('nome, monthly_budget, ativo')
      .eq('store_id', storeId)
      .eq('tipo', 'pagar'),
    sb
      .from('gestor_fin_cost_budgets')
      .select('categoria, valor_previsto, ativo')
      .eq('store_id', storeId),
    sb
      .from('gestor_fin_lancamentos')
      .select('id, pessoa_nome, categoria, data_vencimento, valor_documento, valor_previsto, valor_pago, situacao')
      .eq('store_id', storeId)
      .eq('tipo', 'pagar')
      .gte('data_vencimento', startDate),
  ]);

  const budgetMap = new Map<string, { label: string; budget: number }>();

  for (const c of catRes.data ?? []) {
    if (!c.ativo) continue;
    const b = Number(c.monthly_budget || 0);
    if (b <= 0) continue;
    const k = normFinCat(c.nome);
    budgetMap.set(k, { label: String(c.nome), budget: b });
  }

  for (const item of budRes.data ?? []) {
    if (!item.ativo) continue;
    const b = Number(item.valor_previsto || 0);
    if (b <= 0) continue;
    const k = normFinCat(item.categoria);
    const prev = budgetMap.get(k);
    if (prev) {
      prev.budget = Math.max(prev.budget, b);
    } else {
      budgetMap.set(k, { label: String(item.categoria), budget: b });
    }
  }

  if (budgetMap.size === 0) return [];

  const monthTotals = new Map<string, Map<string, number>>();
  const catBills = new Map<string, BudgetOverrunBill[]>();

  for (const lan of lanRes.data ?? []) {
    const sit = String(lan.situacao || '').toLowerCase();
    if (['cancelado', 'cancelada', 'canceled', 'excluido'].includes(sit)) continue;
    const venc = String(lan.data_vencimento || '').slice(0, 10);
    const ym = venc.slice(0, 7);
    if (!months.includes(ym)) continue;
    const catKey = normFinCat(lan.categoria || '');
    if (!budgetMap.has(catKey)) continue;

    const previsto = Number(lan.valor_previsto ?? lan.valor_documento ?? 0);
    const pago = Number(lan.valor_pago || 0) > 0 ? Number(lan.valor_pago) : previsto;

    const mMap = monthTotals.get(catKey) ?? new Map<string, number>();
    mMap.set(ym, (mMap.get(ym) ?? 0) + pago);
    monthTotals.set(catKey, mMap);

    const list = catBills.get(catKey) ?? [];
    list.push({
      id: String(lan.id),
      pessoa_nome: String(lan.pessoa_nome || 'Conta a pagar'),
      data_vencimento: venc,
      valor_previsto: previsto,
      valor_pago: pago,
      diff: pago - previsto,
    });
    catBills.set(catKey, list);
  }

  const results: BudgetOverrun3m[] = [];
  for (const [catKey, info] of budgetMap.entries()) {
    const mMap = monthTotals.get(catKey);
    if (!mMap) continue;
    const all3Over = months.every((ym) => (mMap.get(ym) ?? 0) > info.budget);
    if (!all3Over) continue;
    const totalOver = months.reduce((acc, ym) => acc + Math.max(0, (mMap.get(ym) ?? 0) - info.budget), 0);
    const bills = (catBills.get(catKey) ?? []).sort((a, b) => b.data_vencimento.localeCompare(a.data_vencimento));
    results.push({
      categoria: info.label,
      months,
      totalOver,
      bills,
    });
  }

  return results.sort((a, b) => b.totalOver - a.totalOver);
}
