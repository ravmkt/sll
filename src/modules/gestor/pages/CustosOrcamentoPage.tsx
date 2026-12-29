import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, FolderPlus, Loader2, Pencil, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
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

const DEFAULT_COST_CATEGORIES: { nome: string; cost_type: FinCostType }[] = [
  { nome: 'Ocupação', cost_type: 'fixo' },
  { nome: 'Pessoas', cost_type: 'fixo' },
  { nome: 'Operação', cost_type: 'variavel' },
  { nome: 'Marketing', cost_type: 'variavel' },
  { nome: 'Sistemas', cost_type: 'fixo' },
  { nome: 'Logística', cost_type: 'variavel' },
  { nome: 'Impostos e taxas', cost_type: 'imposto' },
  { nome: 'Financeiro', cost_type: 'variavel' },
  { nome: 'Outros', cost_type: 'outro' },
];

const ITEM_PRESETS: { label: string; cost_type: CostType; categoria: string }[] = [
  { label: 'Aluguel', cost_type: 'fixo', categoria: 'Ocupação' },
  { label: 'Condomínio / IPTU', cost_type: 'fixo', categoria: 'Ocupação' },
  { label: 'Luz', cost_type: 'variavel', categoria: 'Ocupação' },
  { label: 'Água', cost_type: 'variavel', categoria: 'Ocupação' },
  { label: 'Internet', cost_type: 'fixo', categoria: 'Ocupação' },
  { label: 'Folha / Salários', cost_type: 'fixo', categoria: 'Pessoas' },
  { label: 'Pró-labore', cost_type: 'fixo', categoria: 'Pessoas' },
  { label: 'Embalagens', cost_type: 'variavel', categoria: 'Operação' },
  { label: 'Tráfego pago (Ads)', cost_type: 'variavel', categoria: 'Marketing' },
  { label: 'ERP / Sistemas', cost_type: 'fixo', categoria: 'Sistemas' },
  { label: 'Correios / Transportadora', cost_type: 'variavel', categoria: 'Logística' },
  { label: 'Contabilidade', cost_type: 'fixo', categoria: 'Sistemas' },
];

const COST_TYPE_META: Record<FinCostType, { label: string; hint: string; cls: string }> = {
  fixo: {
    label: 'Fixo',
    hint: 'Valor igual ou parecido todo mês, mesmo se vender menos (ex.: aluguel, internet, sistemas).',
    cls: 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]',
  },
  variavel: {
    label: 'Variável',
    hint: 'Muda conforme uso ou volume de vendas (ex.: luz, embalagens, frete, tráfego pago).',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  },
  imposto: {
    label: 'Imposto',
    hint: 'Tributos e guias sobre faturamento ou operação (ex.: DAS, ICMS, taxas fiscais).',
    cls: 'bg-violet-100 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300',
  },
  outro: {
    label: 'Outro',
    hint: 'Despesas eventuais que não se encaixam nos grupos acima.',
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
  const [seedingCats, setSeedingCats] = useState(false);
  const [groupView, setGroupView] = useState<'categoria' | 'tipo'>('categoria');
  const [loading, setLoading] = useState(true);

  // Modal de Custo
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [formType, setFormType] = useState<CostType>('fixo');
  const [formCat, setFormCat] = useState('Ocupação');
  const [formDesc, setFormDesc] = useState('');
  const [formVal, setFormVal] = useState('');
  const [formDueDay, setFormDueDay] = useState('10');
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
      setExistingCats(
        Array.from(
          new Set([
            ...DEFAULT_COST_CATEGORIES.map((d) => d.nome),
            ...cats.map((c) => c.nome),
            ...pay.distinctCategories,
          ]),
        ),
      );
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar custos e orçamento.');
    } finally {
      setLoading(false);
    }
  }, [storeId, monthRef]);

  useEffect(() => {
    if (!lojaLoading) void load();
  }, [lojaLoading, load]);

  const handleSeedDefaults = async () => {
    if (!storeId) return;
    setSeedingCats(true);
    try {
      const existingNorm = new Set(categories.map((c) => normCat(c.nome)));
      let added = 0;
      for (const def of DEFAULT_COST_CATEGORIES) {
        if (existingNorm.has(normCat(def.nome))) continue;
        await upsertFinCategory(storeId, {
          tipo: 'pagar',
          nome: def.nome,
          cost_type: def.cost_type,
          monthly_budget: 0,
        });
        added += 1;
      }
      if (added > 0) showSuccess(`${added} categoria(s) padrão adicionada(s).`);
      else showSuccess('Todas as categorias padrão já estão cadastradas.');
      await load();
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar categorias padrão.');
    } finally {
      setSeedingCats(false);
    }
  };

  const applyPreset = (desc: string) => {
    setFormDesc(desc);
    const match = ITEM_PRESETS.find((p) => normCat(p.label) === normCat(desc));
    if (match) {
      setFormType(match.cost_type);
      setFormCat(match.categoria);
    }
  };

  const openNewCost = () => {
    setEditingId(undefined);
    setFormType('fixo');
    setFormCat(categories[0]?.nome || 'Ocupação');
    setFormDesc('');
    setFormVal('');
    setFormDueDay('10');
    setModalOpen(true);
  };

  const openEditCost = (it: CostBudgetItem) => {
    setEditingId(it.id);
    setFormType(it.cost_type);
    setFormCat(it.categoria);
    setFormDesc(it.descricao);
    setFormVal(String(it.valor_previsto));
    setFormDueDay(String((it as any).dia_vencimento || 10));
    setModalOpen(true);
  };

  const handleSaveItem = async () => {
    if (!storeId) return;
    if (!formCat.trim() || !formDesc.trim()) {
      showError('Preencha o nome e a categoria do custo.');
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
      // Garantir que a categoria exista em gestor_fin_categories com o tipo escolhido
      if (!categories.some((c) => normCat(c.nome) === normCat(formCat))) {
        await upsertFinCategory(storeId, {
          tipo: 'pagar',
          nome: formCat.trim(),
          cost_type: formType,
          monthly_budget: 0,
        }).catch(() => undefined);
      }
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

    // Soma os custos discriminados (Aluguel fixo + Luz variável dentro de Ocupação)
    const itemsByCatSum = new Map<string, number>();
    for (const it of items.filter((x) => x.ativo)) {
      const k = normCat(it.categoria);
      itemsByCatSum.set(k, (itemsByCatSum.get(k) ?? 0) + Number(it.valor_previsto || 0));
      const existing = groups.get(k);
      if (existing) {
        if (!existing.descricoes.includes(it.descricao)) existing.descricoes.push(it.descricao);
      } else {
        groups.set(k, {
          key: k,
          categoria: it.categoria,
          tipo: it.cost_type,
          descricoes: [it.descricao],
          previsto: Number(it.valor_previsto || 0),
          real: realByCat[k]?.real ?? 0,
          lancamentos: realByCat[k]?.count ?? 0,
        });
      }
    }

    for (const [k, sumItems] of itemsByCatSum.entries()) {
      const g = groups.get(k);
      if (g) g.previsto = Math.max(g.previsto, sumItems);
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

    const byCategory = Array.from(groups.values()).sort((a, b) => b.real - a.real || b.previsto - a.previsto);

    // Agrupamento por TIPO (fixo / variável / imposto / outro)
    const typeMap = new Map<string, { key: string; label: string; previsto: number; real: number; lancamentos: number }>([
      ['fixo', { key: 'fixo', label: 'Custos Fixos', previsto: 0, real: 0, lancamentos: 0 }],
      ['variavel', { key: 'variavel', label: 'Custos Variáveis', previsto: 0, real: 0, lancamentos: 0 }],
      ['imposto', { key: 'imposto', label: 'Impostos', previsto: 0, real: 0, lancamentos: 0 }],
      ['outro', { key: 'outro', label: 'Outros', previsto: 0, real: 0, lancamentos: 0 }],
    ]);

    for (const it of items.filter((x) => x.ativo)) {
      const slot = typeMap.get(it.cost_type) ?? typeMap.get('outro')!;
      slot.previsto += Number(it.valor_previsto || 0);
    }
    for (const r of byCategory) {
      const slotKey = r.tipo === 'nao_orcado' ? 'outro' : r.tipo;
      const slot = typeMap.get(slotKey) ?? typeMap.get('outro')!;
      slot.real += r.real;
      slot.lancamentos += r.lancamentos;
    }

    const byType = Array.from(typeMap.values());
    const totFixoPrev = items.filter((x) => x.ativo && x.cost_type === 'fixo').reduce((a, b) => a + b.valor_previsto, 0);
    const totVarPrev = items.filter((x) => x.ativo && x.cost_type === 'variavel').reduce((a, b) => a + b.valor_previsto, 0);
    const totPrev = byCategory.reduce((a, b) => a + b.previsto, 0);
    const totReal = byCategory.reduce((a, b) => a + b.real, 0);

    return { byCategory, byType, totFixoPrev, totVarPrev, totPrev, totReal };
  }, [categories, items, realByCat]);

  return (
    <div className="space-y-5 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SllPageHeader
          className="mb-0"
          title="Custos e orçamento"
          subtitle="Cadastre custos fixos, variáveis e impostos por categoria padrão (ex.: Aluguel = fixo/Ocupação, Luz = variável/Ocupação) para alimentar o DRE."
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

      {/* Imposto */}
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
          {/* Categorias padrão editáveis */}
          <div className={cardCls}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold tracking-tight text-[color:var(--sll-text)]">
                  Categorias de custos ({categories.length})
                </h2>
                <p className="text-xs text-[color:var(--sll-text-muted)]">
                  Lista padrão editável: Ocupação, Pessoas, Operação, Marketing, Sistemas, Logística, Impostos e taxas, Financeiro e Outros.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={seedingCats} onClick={() => void handleSeedDefaults()} className={sllBtnGhost + ' !py-1.5 !text-xs'}>
                  <Sparkles size={14} /> {seedingCats ? 'Carregando...' : 'Carregar categorias padrão'}
                </button>
                <button type="button" onClick={openNewCat} className={sllBtnGhost + ' !py-1.5 !text-xs'}>
                  <FolderPlus size={14} /> Adicionar
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[color:var(--sll-b-card-bd)] text-left text-[color:var(--sll-text-muted)]">
                    <th className="py-2">Categoria</th>
                    <th className="py-2">Tipo padrão</th>
                    <th className="py-2 text-right">Orçamento mensal</th>
                    <th className="py-2 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--sll-b-card-bd)]/60">
                  {loading ? (
                    <tr><td colSpan={4} className="py-6 text-center text-[color:var(--sll-text-muted)]">Carregando...</td></tr>
                  ) : categories.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-[color:var(--sll-text-muted)]">
                        Clique em &ldquo;Carregar categorias padrão&rdquo; para criar as 9 categorias recomendadas em 1 clique.
                      </td>
                    </tr>
                  ) : (
                    categories.map((c) => {
                      const meta = COST_TYPE_META[c.cost_type] ?? COST_TYPE_META.outro;
                      return (
                        <tr key={c.id}>
                          <td className="py-2 font-semibold text-[color:var(--sll-text)]">{c.nome}</td>
                          <td className="py-2">
                            <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', meta.cls)}>{meta.label}</span>
                          </td>
                          <td className="py-2 text-right font-bold tabular-nums">{brl(c.monthly_budget)}</td>
                          <td className="py-2 text-right">
                            <div className="inline-flex gap-1">
                              <button type="button" onClick={() => openEditCat(c)} className={sllBtnGhost + ' !p-1.5'} title="Editar"><Pencil size={13} /></button>
                              <button type="button" onClick={() => void handleDeleteCat(c.id)} className={sllBtnGhost + ' !p-1.5 text-rose-600'} title="Excluir"><Trash2 size={13} /></button>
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
            {/* Previsto x Realizado por Categoria e por Tipo */}
            <div className={cardCls}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold tracking-tight text-[color:var(--sll-text)]">
                    Previsto × Realizado ({monthRef})
                  </h2>
                  <p className="text-xs text-[color:var(--sll-text-muted)]">
                    Alterne entre agrupamento por categoria ou por tipo de custo.
                  </p>
                </div>
                <div className="inline-flex rounded-xl border border-[color:var(--sll-b-card-bd)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setGroupView('categoria')}
                    className={cn(
                      'cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-bold',
                      groupView === 'categoria' ? 'bg-[color:var(--sll-b-brand)] text-white' : 'text-[color:var(--sll-text-muted)]',
                    )}
                  >
                    Por Categoria
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupView('tipo')}
                    className={cn(
                      'cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-bold',
                      groupView === 'tipo' ? 'bg-[color:var(--sll-b-brand)] text-white' : 'text-[color:var(--sll-text-muted)]',
                    )}
                  >
                    Por Tipo
                  </button>
                </div>
              </div>

              {groupView === 'categoria' ? (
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
                      {loading ? (
                        <tr><td colSpan={5} className="py-6 text-center text-[color:var(--sll-text-muted)]">Carregando...</td></tr>
                      ) : comparison.byCategory.length === 0 ? (
                        <tr><td colSpan={5} className="py-6 text-center text-[color:var(--sll-text-muted)]">Nenhum custo previsto ou lançado neste mês.</td></tr>
                      ) : comparison.byCategory.map((r) => {
                        const diff = r.real - r.previsto;
                        const label = r.tipo === 'nao_orcado' ? 'Não orçado' : (COST_TYPE_META[r.tipo]?.label ?? 'Outro');
                        return (
                          <tr key={r.key}>
                            <td className="py-2">
                              <p className="font-bold text-[color:var(--sll-text)]">{r.categoria}</p>
                              <p className="text-[10px] text-[color:var(--sll-text-muted)]">{r.descricoes.length > 0 ? r.descricoes.join(', ') : 'Orçamento da categoria'} ({r.lancamentos} lanç.)</p>
                            </td>
                            <td className="py-2 text-[color:var(--sll-text-muted)]">{label}</td>
                            <td className="py-2 text-right tabular-nums">{brl(r.previsto)}</td>
                            <td className="py-2 text-right font-bold tabular-nums">{brl(r.real)}</td>
                            <td className={cn('py-2 text-right font-bold tabular-nums', diff > 0 ? 'text-rose-600' : diff < 0 ? 'text-emerald-600' : 'text-[color:var(--sll-text-muted)]')}>
                              {diff > 0 ? `+${brl(diff)}` : brl(diff)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[color:var(--sll-b-card-bd)] text-left text-[color:var(--sll-text-muted)]">
                        <th className="py-2">Tipo de custo</th>
                        <th className="py-2 text-right">Previsto</th>
                        <th className="py-2 text-right">Real</th>
                        <th className="py-2 text-right">Diferença</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[color:var(--sll-b-card-bd)]/60">
                      {comparison.byType.map((t) => {
                        const diff = t.real - t.previsto;
                        return (
                          <tr key={t.key}>
                            <td className="py-2 font-bold text-[color:var(--sll-text)]">{t.label}</td>
                            <td className="py-2 text-right tabular-nums">{brl(t.previsto)}</td>
                            <td className="py-2 text-right font-bold tabular-nums">{brl(t.real)}</td>
                            <td className={cn('py-2 text-right font-bold tabular-nums', diff > 0 ? 'text-rose-600' : diff < 0 ? 'text-emerald-600' : 'text-[color:var(--sll-text-muted)]')}>
                              {diff > 0 ? `+${brl(diff)}` : brl(diff)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Custos discriminados */}
            <div className={cardCls}>
              <h2 className="mb-1 text-base font-bold tracking-tight text-[color:var(--sll-text)]">
                Custos cadastrados ({items.length})
              </h2>
              <p className="mb-3 text-xs text-[color:var(--sll-text-muted)]">
                Ex.: Aluguel = fixo / Ocupação; Luz = variável / Ocupação.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[color:var(--sll-b-card-bd)] text-left text-[color:var(--sll-text-muted)]">
                      <th className="py-2">Item / Categoria</th>
                      <th className="py-2">Tipo</th>
                      <th className="py-2 text-right">Valor mensal</th>
                      <th className="py-2 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--sll-b-card-bd)]/60">
                    {items.length === 0 ? (
                      <tr><td colSpan={4} className="py-6 text-center text-[color:var(--sll-text-muted)]">Clique em &ldquo;Novo custo&rdquo; para começar.</td></tr>
                    ) : items.map((it) => (
                      <tr key={it.id}>
                        <td className="py-2">
                          <p className="font-semibold text-[color:var(--sll-text)]">{it.descricao}</p>
                          <p className="text-[10px] text-[color:var(--sll-text-muted)]">Categoria: {it.categoria}</p>
                        </td>
                        <td className="py-2">
                          <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', it.cost_type === 'fixo' ? COST_TYPE_META.fixo.cls : COST_TYPE_META.variavel.cls)}>
                            {it.cost_type === 'fixo' ? 'Fixo' : 'Variável'}
                          </span>
                        </td>
                        <td className="py-2 text-right font-bold tabular-nums">{brl(it.valor_previsto)}</td>
                        <td className="py-2 text-right">
                          <div className="inline-flex gap-1">
                            <button type="button" onClick={() => openEditCost(it)} className={sllBtnGhost + ' !p-1.5'} title="Editar"><Pencil size={13} /></button>
                            <button type="button" onClick={() => void handleDeleteCost(it.id)} className={sllBtnGhost + ' !p-1.5 text-rose-600'} title="Excluir"><Trash2 size={13} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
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
          <SllField label="Nome do custo (ex.: Aluguel, Luz, Internet)">
            <input
              list="sll-cost-presets"
              value={formDesc}
              onChange={(e) => applyPreset(e.target.value)}
              placeholder="Ex.: Aluguel"
              className={sllFieldCls}
            />
            <datalist id="sll-cost-presets">
              {ITEM_PRESETS.map((p) => <option key={p.label} value={p.label} />)}
            </datalist>
          </SllField>

          <SllField label="Tipo de custo">
            <select className={sllFieldCls} value={formType} onChange={(e) => setFormType(e.target.value as CostType)}>
              <option value="fixo">Fixo</option>
              <option value="variavel">Variável</option>
            </select>
            <p className="mt-1 text-[11px] text-[color:var(--sll-text-muted)]">
              {COST_TYPE_META[formType].hint}
            </p>
          </SllField>

          <SllField label="Categoria">
            <input
              list="sll-fin-cats"
              value={formCat}
              onChange={(e) => setFormCat(e.target.value)}
              placeholder="Ex.: Ocupação"
              className={sllFieldCls}
            />
            <datalist id="sll-fin-cats">
              {existingCats.map((c) => <option key={c} value={c} />)}
            </datalist>
          </SllField>

          <div className="grid grid-cols-2 gap-3">
            <SllField label="Valor previsto mensal (R$)">
              <input
                type="number"
                step="0.01"
                value={formVal}
                onChange={(e) => setFormVal(e.target.value)}
                placeholder="300,00"
                className={sllFieldCls}
              />
            </SllField>
            <SllField label="Dia de vencimento">
              <input
                type="number"
                min={1}
                max={31}
                value={formDueDay}
                onChange={(e) => setFormDueDay(e.target.value)}
                className={sllFieldCls}
              />
            </SllField>
          </div>
        </div>
      </SllModal>

      {/* Modal de Categoria */}
      <SllModal
        open={catModalOpen}
        onOpenChange={setCatModalOpen}
        title={editingCatId ? 'Editar categoria' : 'Nova categoria de custo'}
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
            <input value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="Ex.: Ocupação, Marketing..." className={sllFieldCls} />
          </SllField>
          <SllField label="Tipo padrão">
            <select className={sllFieldCls} value={catType} onChange={(e) => setCatType(e.target.value as FinCostType)}>
              <option value="fixo">Fixo</option>
              <option value="variavel">Variável</option>
              <option value="imposto">Imposto</option>
              <option value="outro">Outro</option>
            </select>
            <p className="mt-1 text-[11px] text-[color:var(--sll-text-muted)]">
              {COST_TYPE_META[catType].hint}
            </p>
          </SllField>
          <SllField label="Orçamento mensal (R$)">
            <input type="number" step="0.01" value={catBudget} onChange={(e) => setCatBudget(e.target.value)} placeholder="0,00" className={sllFieldCls} />
          </SllField>
        </div>
      </SllModal>
    </div>
  );
}
