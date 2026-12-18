import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, FolderPlus, Loader2, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import {
  deleteCostBudget,
  getPayablesByCategoryMonth,
  getTaxSettings,
  listCostBudgets,
  normCat,
  saveTaxSettings,
  upsertCostBudget,
  type CostBudgetItem,
  type CostType,
} from '../services/custosMetas';
import {
  deleteFinCategory,
  listFinCategories,
  upsertFinCategory,
  type FinCategoryRecord,
  type FinCostType,
} from '../services/budgetVariance';

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs';
const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const COST_TYPE_META: Record<FinCostType, { label: string; cls: string }> = {
  fixo: {
    label: 'Fixo',
    cls: 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]',
  },
  variavel: {
    label: 'Variável',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  },
  imposto: {
    label: 'Imposto',
    cls: 'bg-violet-100 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300',
  },
  outro: {
    label: 'Outro',
    cls: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
};

export default function CustosOrcamentoPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [monthRef, setMonthRef] = useState(() => new Date().toISOString().slice(0, 7));
  const [items, setItems] = useState<CostBudgetItem[]>([]);
  const [categories, setCategories] = useState<FinCategoryRecord[]>([]);
  const [realByCat, setRealByCat] = useState<Record<string, { label: string; real: number; count: number }>>({});
  const [existingCats, setExistingCats] = useState<string[]>([]);
  const [regime, setRegime] = useState('Simples Nacional');
  const [taxPct, setTaxPct] = useState('6');
  const [savingTax, setSavingTax] = useState(false);
  const [loading, setLoading] = useState(true);

  // Modal de Custo
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [formType, setFormType] = useState<CostType>('fixo');
  const [formCat, setFormCat] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formVal, setFormVal] = useState('');
  const [savingItem, setSavingItem] = useState(false);

  // Modal de Categoria
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | undefined>(undefined);
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<FinCostType>('fixo');
  const [catBudget, setCatBudget] = useState('');
  const [savingCat, setSavingCat] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [budgets, tax, pay, cats] = await Promise.all([
        listCostBudgets(storeId),
        getTaxSettings(storeId),
        getPayablesByCategoryMonth(storeId, monthRef),
        listFinCategories(storeId, 'pagar'),
      ]);
      setItems(budgets);
      setCategories(cats);
      setRegime(tax.regime);
      setTaxPct(String(tax.aliquota_imposto_pct));
      setRealByCat(pay.byNormCat);
      setExistingCats(Array.from(new Set([...cats.map((c) => c.nome), ...pay.distinctCategories])));
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar custos e orçamento.');
    } finally {
      setLoading(false);
    }
  }, [storeId, monthRef]);

  useEffect(() => {
    if (!lojaLoading) void load();
  }, [lojaLoading, load]);

  const openNewCost = () => {
    setEditingId(undefined);
    setFormType('fixo');
    setFormCat(categories[0]?.nome || '');
    setFormDesc('');
    setFormVal('');
    setModalOpen(true);
  };

  const openEditCost = (it: CostBudgetItem) => {
    setEditingId(it.id);
    setFormType(it.cost_type);
    setFormCat(it.categoria);
    setFormDesc(it.descricao);
    setFormVal(String(it.valor_previsto));
    setModalOpen(true);
  };

  const handleSaveItem = async () => {
    if (!storeId) return;
    if (!formCat.trim() || !formDesc.trim()) {
      showError('Preencha a categoria e a descrição do custo.');
      return;
    }
    setSavingItem(true);
    try {
      const val = Number(formVal.replace(',', '.') || 0);
      await upsertCostBudget(storeId, {
        id: editingId,
        cost_type: formType,
        categoria: formCat.trim(),
        descricao: formDesc.trim(),
        valor_previsto: val,
        ativo: true,
      });
      showSuccess(editingId ? 'Custo atualizado.' : 'Custo cadastrado.');
      setModalOpen(false);
      await load();
    } catch (e) {
      showError((e as Error).message || 'Erro ao salvar custo.');
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteCost = async (id: string) => {
    if (!storeId) return;
    try {
      await deleteCostBudget(storeId, id);
      showSuccess('Custo removido.');
      await load();
    } catch (e) {
      showError((e as Error).message || 'Erro ao remover custo.');
    }
  };

  const openNewCat = () => {
    setEditingCatId(undefined);
    setCatName('');
    setCatType('fixo');
    setCatBudget('');
    setCatModalOpen(true);
  };

  const openEditCat = (c: FinCategoryRecord) => {
    setEditingCatId(c.id);
    setCatName(c.nome);
    setCatType(c.cost_type);
    setCatBudget(String(c.monthly_budget || 0));
    setCatModalOpen(true);
  };

  const handleSaveCat = async () => {
    if (!storeId) return;
    if (!catName.trim()) {
      showError('Informe o nome da categoria.');
      return;
    }
    setSavingCat(true);
    try {
      await upsertFinCategory(storeId, {
        id: editingCatId,
        tipo: 'pagar',
        nome: catName.trim(),
        cost_type: catType,
        monthly_budget: Number(catBudget.replace(',', '.') || 0),
      });
      showSuccess(editingCatId ? 'Categoria atualizada.' : 'Categoria criada.');
      setCatModalOpen(false);
      await load();
    } catch (e) {
      showError((e as Error).message || 'Erro ao salvar categoria.');
    } finally {
      setSavingCat(false);
    }
  };

  const handleDeleteCat = async (id: string) => {
    if (!storeId) return;
    try {
      await deleteFinCategory(storeId, id);
      showSuccess('Categoria removida.');
      await load();
    } catch (e) {
      showError((e as Error).message || 'Erro ao remover categoria.');
    }
  };

  const handleSaveTax = async () => {
    if (!storeId) return;
    setSavingTax(true);
    try {
      await saveTaxSettings(storeId, regime, Number(taxPct.replace(',', '.') || 0));
      showSuccess('Imposto salvo e sincronizado com o DRE dos Relatórios.');
    } catch (e) {
      showError((e as Error).message || 'Erro ao salvar imposto.');
    } finally {
      setSavingTax(false);
    }
  };

  const comparison = useMemo(() => {
    const catTypeByNorm = new Map<string, FinCostType>();
    const groups = new Map<string, {
      key: string;
      categoria: string;
      tipo: FinCostType | 'nao_orcado';
      descricoes: string[];
      previsto: number;
      real: number;
      lancamentos: number;
    }>();

    for (const c of categories.filter((x) => x.ativo)) {
      const k = normCat(c.nome);
      catTypeByNorm.set(k, c.cost_type);
      groups.set(k, {
        key: k,
        categoria: c.nome,
        tipo: c.cost_type,
        descricoes: [],
        previsto: Number(c.monthly_budget || 0),
        real: realByCat[k]?.real ?? 0,
        lancamentos: realByCat[k]?.count ?? 0,
      });
    }

    for (const it of items.filter((x) => x.ativo)) {
      const k = normCat(it.categoria);
      const existing = groups.get(k);
      if (existing) {
        if (existing.previsto <= 0) existing.previsto = it.valor_previsto;
        else if (!categories.some((c) => normCat(c.nome) === k && c.monthly_budget > 0)) {
          existing.previsto += it.valor_previsto;
        }
        if (!existing.descricoes.includes(it.descricao)) existing.descricoes.push(it.descricao);
      } else {
        groups.set(k, {
          key: k,
          categoria: it.categoria,
          tipo: it.cost_type,
          descricoes: [it.descricao],
          previsto: it.valor_previsto,
          real: realByCat[k]?.real ?? 0,
          lancamentos: realByCat[k]?.count ?? 0,
        });
      }
    }

    for (const [k, r] of Object.entries(realByCat)) {
      if (!groups.has(k)) {
        groups.set(k, {
          key: k,
          categoria: r.label,
          tipo: catTypeByNorm.get(k) ?? 'nao_orcado',
          descricoes: ['Lançado em Contas a pagar sem previsão'],
          previsto: 0,
          real: r.real,
          lancamentos: r.count,
        });
      }
    }

    const rows = Array.from(groups.values()).sort((a, b) => b.real - a.real || b.previsto - a.previsto);
    const totFixoPrev = rows.filter((r) => r.tipo === 'fixo').reduce((a, b) => a + b.previsto, 0);
    const totVarPrev = rows.filter((r) => r.tipo === 'variavel').reduce((a, b) => a + b.previsto, 0);
    const totImpPrev = rows.filter((r) => r.tipo === 'imposto').reduce((a, b) => a + b.previsto, 0);
    const totPrev = rows.reduce((a, b) => a + b.previsto, 0);
    const totReal = rows.reduce((a, b) => a + b.real, 0);

    return { rows, totFixoPrev, totVarPrev, totImpPrev, totPrev, totReal };
  }, [categories, items, realByCat]);

  return (
    <div className="space-y-5 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SllPageHeader
          className="mb-0"
          title="Custos e orçamento"
          subtitle="Categorize custos fixos, variáveis e impostos, defina o orçamento mensal e acompanhe Previsto × Realizado."
        />
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={monthRef}
            onChange={(e) => setMonthRef(e.target.value)}
            className={sllFieldCls + ' !w-40 !py-2 !text-xs'}
          />
          <Link to="/dashboard/modules/gestor/contas-a-pagar" className={sllBtnGhost}>
            Contas a pagar <ArrowUpRight size={14} />
          </Link>
          <button type="button" onClick={openNewCat} className={sllBtnGhost}>
            <FolderPlus size={15} /> Nova categoria
          </button>
          <button type="button" onClick={openNewCost} className={sllBtnPrimary}>
            <Plus size={15} /> Novo custo
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={cardCls}>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Custos fixos (previsto)</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight text-[color:var(--sll-text)]">{brl(comparison.totFixoPrev)}</p>
        </div>
        <div className={cardCls}>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Custos variáveis (previsto)</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight text-[color:var(--sll-text)]">{brl(comparison.totVarPrev)}</p>
        </div>
        <div className={cardCls}>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Total previsto ({monthRef})</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight text-[color:var(--sll-b-brand)]">{brl(comparison.totPrev)}</p>
        </div>
        <div className={cardCls}>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Total real (Contas a pagar)</p>
          <p className={cn('mt-1.5 text-2xl font-bold tabular-nums tracking-tight', comparison.totReal > comparison.totPrev && comparison.totPrev > 0 ? 'text-rose-600' : 'text-emerald-600')}>
            {brl(comparison.totReal)}
          </p>
        </div>
      </div>

      {/* Imposto sobre faturamento */}
      <div className={cardCls}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-bold tracking-tight text-[color:var(--sll-text)]">Imposto sobre faturamento</h2>
            <p className="text-xs text-[color:var(--sll-text-muted)]">
              Alimenta automaticamente a linha de impostos no DRE da aba Decisão dos Relatórios.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <SllField label="Regime tributário" className="w-48">
              <select value={regime} onChange={(e) => setRegime(e.target.value)} className={sllFieldCls + ' !py-1.5 !text-xs'}>
                <option value="MEI">MEI</option>
                <option value="Simples Nacional">Simples Nacional</option>
                <option value="Lucro Presumido">Lucro Presumido</option>
                <option value="Lucro Real">Lucro Real</option>
              </select>
            </SllField>
            <SllField label="Alíquota média (%)" className="w-36">
              <input type="number" step="0.1" value={taxPct} onChange={(e) => setTaxPct(e.target.value)} className={sllFieldCls + ' !py-1.5 !text-xs'} />
            </SllField>
            <button type="button" onClick={() => void handleSaveTax()} disabled={savingTax} className={sllBtnPrimary + ' !py-2 !text-xs'}>
              <Save size={14} /> {savingTax ? 'Salvando...' : 'Salvar imposto'}
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
        </div>
      ) : (
        <>
          {/* Categorias tipadas (fixo / variavel / imposto / outro) */}
          <div className={cardCls}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold tracking-tight text-[color:var(--sll-text)]">
                  Categorias de custos e orçamento ({categories.length})
                </h2>
                <p className="text-xs text-[color:var(--sll-text-muted)]">
                  Classifique cada categoria como Fixo, Variável, Imposto ou Outro e defina o teto mensal para a Dica do Noah (alerta após 3 meses estourados).
                </p>
              </div>
              <button type="button" onClick={openNewCat} className={sllBtnGhost + ' !py-1.5 !text-xs'}>
                <FolderPlus size={14} /> Adicionar categoria
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[color:var(--sll-b-card-bd)] text-left text-[color:var(--sll-text-muted)]">
                    <th className="py-2">Categoria</th>
                    <th className="py-2">Tipo</th>
                    <th className="py-2 text-right">Orçamento mensal</th>
                    <th className="py-2 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--sll-b-card-bd)]/60">
                  {categories.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-[color:var(--sll-text-muted)]">
                        Nenhuma categoria cadastrada ainda. Clique em &ldquo;Adicionar categoria&rdquo; para classificar seus custos.
                      </td>
                    </tr>
                  ) : (
                    categories.map((c) => {
                      const meta = COST_TYPE_META[c.cost_type] ?? COST_TYPE_META.outro;
                      return (
                        <tr key={c.id}>
                          <td className="py-2 font-semibold text-[color:var(--sll-text)]">{c.nome}</td>
                          <td className="py-2">
                            <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', meta.cls)}>
                              {meta.label}
                            </span>
                          </td>
                          <td className="py-2 text-right font-bold tabular-nums">{brl(c.monthly_budget)}</td>
                          <td className="py-2 text-right">
                            <div className="inline-flex gap-1">
                              <button type="button" onClick={() => openEditCat(c)} className={sllBtnGhost + ' !p-1.5'} title="Editar categoria">
                                <Pencil size={13} />
                              </button>
                              <button type="button" onClick={() => void handleDeleteCat(c.id)} className={sllBtnGhost + ' !p-1.5 text-rose-600'} title="Excluir categoria">
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Previsto x Realizado */}
            <div className={cardCls}>
              <h2 className="mb-1 text-base font-bold tracking-tight text-[color:var(--sll-text)]">
                Previsto × Realizado por Categoria ({monthRef})
              </h2>
              <p className="mb-3 text-xs text-[color:var(--sll-text-muted)]">
                Cruza cada categoria e custo previsto com os títulos de Contas a pagar do mês.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[color:var(--sll-b-card-bd)] text-left text-[color:var(--sll-text-muted)]">
                      <th className="py-2">Categoria</th>
                      <th className="py-2">Tipo</th>
                      <th className="py-2 text-right">Previsto</th>
                      <th className="py-2 text-right">Real</th>
                      <th className="py-2 text-right">Diferença</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--sll-b-card-bd)]/60">
                    {comparison.rows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-[color:var(--sll-text-muted)]">
                          Nenhum custo previsto ou lançado neste mês.
                        </td>
                      </tr>
                    ) : (
                      comparison.rows.map((r) => {
                        const diff = r.real - r.previsto;
                        const label =
                          r.tipo === 'nao_orcado'
                            ? 'Não orçado'
                            : (COST_TYPE_META[r.tipo]?.label ?? 'Outro');
                        return (
                          <tr key={r.key}>
                            <td className="py-2">
                              <p className="font-bold text-[color:var(--sll-text)]">{r.categoria}</p>
                              <p className="text-[10px] text-[color:var(--sll-text-muted)]">
                                {r.descricoes.length > 0 ? r.descricoes.join(', ') : 'Orçamento da categoria'} ({r.lancamentos} lanç.)
                              </p>
                            </td>
                            <td className="py-2 text-[color:var(--sll-text-muted)]">{label}</td>
                            <td className="py-2 text-right tabular-nums">{brl(r.previsto)}</td>
                            <td className="py-2 text-right font-bold tabular-nums">{brl(r.real)}</td>
                            <td
                              className={cn(
                                'py-2 text-right font-bold tabular-nums',
                                diff > 0 ? 'text-rose-600' : diff < 0 ? 'text-emerald-600' : 'text-[color:var(--sll-text-muted)]',
                              )}
                            >
                              {diff > 0 ? `+${brl(diff)}` : brl(diff)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Custos discriminados */}
            <div className={cardCls}>
              <h2 className="mb-1 text-base font-bold tracking-tight text-[color:var(--sll-text)]">
                Custos cadastrados ({items.length})
              </h2>
              <p className="mb-3 text-xs text-[color:var(--sll-text-muted)]">
                Cadastre cada despesa fixa ou variável recorrente (ex.: Aluguel, Luz, Sistemas, Embalagens).
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[color:var(--sll-b-card-bd)] text-left text-[color:var(--sll-text-muted)]">
                      <th className="py-2">Descrição / Categoria</th>
                      <th className="py-2">Tipo</th>
                      <th className="py-2 text-right">Valor mensal</th>
                      <th className="py-2 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--sll-b-card-bd)]/60">
                    {items.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-[color:var(--sll-text-muted)]">
                          Clique em &ldquo;Novo custo&rdquo; para começar.
                        </td>
                      </tr>
                    ) : (
                      items.map((it) => (
                        <tr key={it.id}>
                          <td className="py-2">
                            <p className="font-semibold text-[color:var(--sll-text)]">{it.descricao}</p>
                            <p className="text-[10px] text-[color:var(--sll-text-muted)]">Categoria: {it.categoria}</p>
                          </td>
                          <td className="py-2">
                            <span
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[10px] font-bold',
                                it.cost_type === 'fixo' ? COST_TYPE_META.fixo.cls : COST_TYPE_META.variavel.cls,
                              )}
                            >
                              {it.cost_type === 'fixo' ? 'Fixo' : 'Variável'}
                            </span>
                          </td>
                          <td className="py-2 text-right font-bold tabular-nums">{brl(it.valor_previsto)}</td>
                          <td className="py-2 text-right">
                            <div className="inline-flex gap-1">
                              <button type="button" onClick={() => openEditCost(it)} className={sllBtnGhost + ' !p-1.5'} title="Editar">
                                <Pencil size={13} />
                              </button>
                              <button type="button" onClick={() => void handleDeleteCost(it.id)} className={sllBtnGhost + ' !p-1.5 text-rose-600'} title="Excluir">
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Modal de Custo */}
      <SllModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editingId ? 'Editar custo previsto' : 'Novo custo previsto'}
        size="md"
        footer={
          <div className="flex w-full justify-end gap-2">
            <button type="button" onClick={() => setModalOpen(false)} className={sllBtnGhost}>Cancelar</button>
            <button type="button" onClick={() => void handleSaveItem()} disabled={savingItem} className={sllBtnPrimary}>
              {savingItem ? 'Salvando...' : 'Salvar'}
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <SllField label="Tipo de custo">
            <select className={sllFieldCls} value={formType} onChange={(e) => setFormType(e.target.value as CostType)}>
              <option value="fixo">Custo Fixo (ex.: Aluguel, Internet, Pró-labore)</option>
              <option value="variavel">Custo Variável (ex.: Luz, Embalagens, Comissão extra)</option>
            </select>
          </SllField>
          <SllField label="Categoria">
            <input
              list="sll-fin-cats"
              value={formCat}
              onChange={(e) => setFormCat(e.target.value)}
              placeholder="Ex.: Energia Elétrica"
              className={sllFieldCls}
            />
            <datalist id="sll-fin-cats">
              {existingCats.map((c) => <option key={c} value={c} />)}
            </datalist>
          </SllField>
          <SllField label="Descrição do item">
            <input
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              placeholder="Ex.: Conta de Luz da loja"
              className={sllFieldCls}
            />
          </SllField>
          <SllField label="Valor mensal previsto (R$)">
            <input
              type="number"
              step="0.01"
              value={formVal}
              onChange={(e) => setFormVal(e.target.value)}
              placeholder="300,00"
              className={sllFieldCls}
            />
          </SllField>
        </div>
      </SllModal>

      {/* Modal de Categoria */}
      <SllModal
        open={catModalOpen}
        onOpenChange={setCatModalOpen}
        title={editingCatId ? 'Editar categoria de custo' : 'Nova categoria de custo'}
        size="md"
        footer={
          <div className="flex w-full justify-end gap-2">
            <button type="button" onClick={() => setCatModalOpen(false)} className={sllBtnGhost}>Cancelar</button>
            <button type="button" onClick={() => void handleSaveCat()} disabled={savingCat} className={sllBtnPrimary}>
              {savingCat ? 'Salvando...' : 'Salvar categoria'}
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <SllField label="Nome da categoria">
            <input
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Ex.: Aluguel, Embalagens, Impostos..."
              className={sllFieldCls}
            />
          </SllField>
          <SllField label="Tipo de custo">
            <select className={sllFieldCls} value={catType} onChange={(e) => setCatType(e.target.value as FinCostType)}>
              <option value="fixo">Fixo</option>
              <option value="variavel">Variável</option>
              <option value="imposto">Imposto</option>
              <option value="outro">Outro</option>
            </select>
          </SllField>
          <SllField label="Orçamento mensal (R$)">
            <input
              type="number"
              step="0.01"
              value={catBudget}
              onChange={(e) => setCatBudget(e.target.value)}
              placeholder="0,00"
              className={sllFieldCls}
            />
          </SllField>
        </div>
      </SllModal>
    </div>
  );
}
