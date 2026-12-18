import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Loader2, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import {
  deleteCostBudget, getPayablesByCategoryMonth, getTaxSettings, listCostBudgets,
  normCat, saveTaxSettings, upsertCostBudget, type CostBudgetItem, type CostType,
} from '../services/custosMetas';

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs';
const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function CustosOrcamentoPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [monthRef, setMonthRef] = useState(() => new Date().toISOString().slice(0, 7));
  const [items, setItems] = useState<CostBudgetItem[]>([]);
  const [realByCat, setRealByCat] = useState<Record<string, { label: string; real: number; count: number }>>({});
  const [existingCats, setExistingCats] = useState<string[]>([]);
  const [regime, setRegime] = useState('Simples Nacional');
  const [taxPct, setTaxPct] = useState('6');
  const [savingTax, setSavingTax] = useState(false);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [formType, setFormType] = useState<CostType>('fixo');
  const [formCat, setFormCat] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formVal, setFormVal] = useState('');
  const [savingItem, setSavingItem] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const [budgets, tax, pay] = await Promise.all([
        listCostBudgets(storeId),
        getTaxSettings(storeId),
        getPayablesByCategoryMonth(storeId, monthRef),
      ]);
      setItems(budgets);
      setRegime(tax.regime);
      setTaxPct(String(tax.aliquota_imposto_pct));
      setRealByCat(pay.byNormCat);
      setExistingCats(pay.distinctCategories);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar custos e orçamento.');
    } finally {
      setLoading(false);
    }
  }, [storeId, monthRef]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const openNew = () => {
    setEditingId(undefined);
    setFormType('variavel');
    setFormCat('');
    setFormDesc('');
    setFormVal('');
    setModalOpen(true);
  };

  const openEdit = (it: CostBudgetItem) => {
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
      showError('Preencha a categoria (igual à de Contas a pagar) e a descrição.');
      return;
    }
    setSavingItem(true);
    try {
      await upsertCostBudget(storeId, {
        id: editingId,
        cost_type: formType,
        categoria: formCat,
        descricao: formDesc,
        valor_previsto: Number(formVal.replace(',', '.') || 0),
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

  const handleDelete = async (id: string) => {
    if (!storeId) return;
    try {
      await deleteCostBudget(storeId, id);
      showSuccess('Custo removido.');
      await load();
    } catch (e) {
      showError((e as Error).message || 'Erro ao remover.');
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
    const groups = new Map<string, {
      key: string;
      categoria: string;
      tipo: string;
      descricoes: string[];
      previsto: number;
      real: number;
      lancamentos: number;
    }>();

    for (const it of items.filter((x) => x.ativo)) {
      const k = normCat(it.categoria);
      const cur = groups.get(k) ?? {
        key: k,
        categoria: it.categoria,
        tipo: it.cost_type === 'fixo' ? 'Fixo' : 'Variável',
        descricoes: [],
        previsto: 0,
        real: realByCat[k]?.real ?? 0,
        lancamentos: realByCat[k]?.count ?? 0,
      };
      cur.previsto += it.valor_previsto;
      if (!cur.descricoes.includes(it.descricao)) cur.descricoes.push(it.descricao);
      groups.set(k, cur);
    }

    for (const [k, r] of Object.entries(realByCat)) {
      if (!groups.has(k)) {
        groups.set(k, {
          key: k,
          categoria: r.label,
          tipo: 'Não orçado',
          descricoes: ['Lançado em Contas a pagar sem previsão'],
          previsto: 0,
          real: r.real,
          lancamentos: r.count,
        });
      }
    }

    const rows = Array.from(groups.values());
    const totFixoPrev = items.filter((x) => x.ativo && x.cost_type === 'fixo').reduce((a, b) => a + b.valor_previsto, 0);
    const totVarPrev = items.filter((x) => x.ativo && x.cost_type === 'variavel').reduce((a, b) => a + b.valor_previsto, 0);
    const totPrev = totFixoPrev + totVarPrev;
    const totReal = rows.reduce((a, b) => a + b.real, 0);

    return { rows, totFixoPrev, totVarPrev, totPrev, totReal };
  }, [items, realByCat]);

  return (
    <div className="space-y-5 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SllPageHeader
          className="mb-0"
          title="Custos e orçamento"
          subtitle="Cadastre custos fixos, variáveis e imposto para comparar Previsto × Real com Contas a pagar e alimentar o DRE."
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
          <button type="button" onClick={openNew} className={sllBtnPrimary}>
            <Plus size={15} /> Novo custo
          </button>
        </div>
      </div>

      {/* Resumo Previsto x Real */}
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

      {/* Imposto padrão da loja */}
      <div className={cardCls}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-bold text-[color:var(--sll-text)] text-lg font-bold tracking-tight text-[color:var(--sll-text)]">Imposto sobre faturamento</h2>
            <p className="text-xs text-[color:var(--sll-text-muted)]">
              Este percentual preenche automaticamente a linha de impostos no DRE da aba Decisão dos Relatórios.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <SllField label="Regime tributário" className="w-48">
              <input value={regime} onChange={(e) => setRegime(e.target.value)} className={sllFieldCls + ' !py-1.5 !text-xs'} />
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
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Tabela Previsto x Real por Categoria */}
          <div className={cardCls}>
            <h2 className="mb-1 font-bold text-[color:var(--sll-text)] text-lg font-bold tracking-tight text-[color:var(--sll-text)]">Previsto × Real por Categoria ({monthRef})</h2>
            <p className="mb-3 text-xs text-[color:var(--sll-text-muted)]">
              Cruza automaticamente cada categoria cadastrada com os títulos lançados em Contas a pagar no mês.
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
                    <tr><td colSpan={5} className="py-6 text-center text-[color:var(--sll-text-muted)]">Nenhum custo previsto ou lançado neste mês.</td></tr>
                  ) : comparison.rows.map((r) => {
                    const diff = r.real - r.previsto;
                    return (
                      <tr key={r.key}>
                        <td className="py-2">
                          <p className="font-bold text-[color:var(--sll-text)]">{r.categoria}</p>
                          <p className="text-[10px] text-[color:var(--sll-text-muted)]">{r.descricoes.join(', ')} ({r.lancamentos} lanç.)</p>
                        </td>
                        <td className="py-2 text-[color:var(--sll-text-muted)]">{r.tipo}</td>
                        <td className="py-2 text-right">{brl(r.previsto)}</td>
                        <td className="py-2 text-right font-bold">{brl(r.real)}</td>
                        <td className={cn('py-2 text-right font-bold', diff > 0 ? 'text-rose-600' : diff < 0 ? 'text-emerald-600' : 'text-[color:var(--sll-text-muted)]')}>
                          {diff > 0 ? `+${brl(diff)}` : brl(diff)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Lista de Custos Cadastrados */}
          <div className={cardCls}>
            <h2 className="mb-1 font-bold text-[color:var(--sll-text)] text-lg font-bold tracking-tight text-[color:var(--sll-text)]">Custos cadastrados ({items.length})</h2>
            <p className="mb-3 text-xs text-[color:var(--sll-text-muted)]">
              Use exatamente o mesmo nome de categoria usado em Contas a pagar (ex.: Luz, Aluguel, Embalagens).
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
                    <tr><td colSpan={4} className="py-6 text-center text-[color:var(--sll-text-muted)]">Clique em &ldquo;Novo custo&rdquo; para começar.</td></tr>
                  ) : items.map((it) => (
                    <tr key={it.id}>
                      <td className="py-2">
                        <p className="font-semibold text-[color:var(--sll-text)]">{it.descricao}</p>
                        <p className="text-[10px] text-[color:var(--sll-text-muted)]">Categoria: {it.categoria}</p>
                      </td>
                      <td className="py-2">
                        <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', it.cost_type === 'fixo' ? 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300')}>
                          {it.cost_type === 'fixo' ? 'Fixo' : 'Variável'}
                        </span>
                      </td>
                      <td className="py-2 text-right font-bold">{brl(it.valor_previsto)}</td>
                      <td className="py-2 text-right">
                        <div className="inline-flex gap-1">
                          <button type="button" onClick={() => openEdit(it)} className={sllBtnGhost + ' !p-1.5'} title="Editar"><Pencil size={13} /></button>
                          <button type="button" onClick={() => void handleDelete(it.id)} className={sllBtnGhost + ' !p-1.5 text-rose-600'} title="Excluir"><Trash2 size={13} /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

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
          <SllField label="Categoria (igual à de Contas a pagar)">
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
    </div>
  );
}

