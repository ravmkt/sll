import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowDownCircle, ArrowUpCircle, Boxes, CheckCircle2,
  ClipboardList, Factory, Hammer, Layers, Loader2, PackageCheck, Pencil,
  Plus, RefreshCw, Search, ShoppingCart, Sparkles, Trash2, XCircle,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, SllSearch, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { useGestorAccess } from '../hooks/useGestorAccess';
import { listGestorProducts, listGestorVariants } from '../services/gestor';
import type { GProduct, GVariant } from '../services/gestor';
import {
  EMPTY_SUPPLY_FORM, SUPPLY_CATEGORIES, SUPPLY_UNITS, computeVariantCapacity,
  deleteSupply, fmtQty, listAllRecipes, listMtoRules, listSupplies,
  moveSupplyStock, produceVariantUnits, removeRecipeItem, saveMtoRule,
  saveSupply, syncVariantStocksFromSupplies, upsertRecipeItem,
} from '../services/suprimentosConfig';
import type { MtoProductRule, RecipeItem, SupplyForm, SupplyItem } from '../services/suprimentosConfig';

type TabKey = 'insumos' | 'receitas' | 'sob_demanda' | 'compras';

const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function SuprimentosConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const { can } = useGestorAccess();
  const canEdit = can('configuracoes', 'editar');

  const [tab, setTab] = useState<TabKey>('insumos');
  const [loading, setLoading] = useState(true);

  // Dados principais
  const [supplies, setSupplies] = useState<SupplyItem[]>([]);
  const [products, setProducts] = useState<GProduct[]>([]);
  const [recipes, setRecipes] = useState<RecipeItem[]>([]);
  const [mtoRules, setMtoRules] = useState<Record<string, MtoProductRule>>({});

  // Aba 1: Insumos
  const [searchSupply, setSearchSupply] = useState('');
  const [filterLowOnly, setFilterLowOnly] = useState(false);
  const [supplyModalOpen, setSupplyModalOpen] = useState(false);
  const [editSupplyId, setEditSupplyId] = useState<string | null>(null);
  const [supplyForm, setSupplyForm] = useState<SupplyForm>(EMPTY_SUPPLY_FORM);
  const [savingSupply, setSavingSupply] = useState(false);

  // Modal de movimentação rápida de insumo (+ Compra / - Ajuste)
  const [moveTarget, setMoveTarget] = useState<SupplyItem | null>(null);
  const [moveType, setMoveType] = useState<'purchase' | 'adjustment' | 'loss'>('purchase');
  const [moveQty, setMoveQty] = useState('');
  const [moveNote, setMoveNote] = useState('');
  const [moveBusy, setMoveBusy] = useState(false);

  // Aba 2 & 3: Produto selecionado, variações e ficha técnica
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [productSearch, setProductSearch] = useState('');
  const [variants, setVariants] = useState<GVariant[]>([]);
  const [loadingVariants, setLoadingVariants] = useState(false);

  // Escopo da receita: 'all' (receita base para todas variações) ou variant.id
  const [recipeScope, setRecipeScope] = useState<string>('all');
  const [addSupplyId, setAddSupplyId] = useState<string>('');
  const [addReqQty, setAddReqQty] = useState<string>('');
  const [recipeBusy, setRecipeBusy] = useState(false);

  // Ações de Sob Demanda & Produção
  const [syncingStock, setSyncingStock] = useState(false);
  const [produceModal, setProduceModal] = useState<{ variantId: string; label: string; max: number } | null>(null);
  const [produceUnits, setProduceUnits] = useState('1');
  const [produceAddStock, setProduceAddStock] = useState(false);
  const [producing, setProducing] = useState(false);

  // Aba 4: Meta de produção para simulação de compras
  const [targetRestockMultiplier, setTargetRestockMultiplier] = useState('2');

  const loadBase = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const [supList, prodList, recList, mtoMap] = await Promise.all([
        listSupplies(storeId),
        listGestorProducts(storeId),
        listAllRecipes(storeId),
        listMtoRules(storeId),
      ]);
      setSupplies(supList);
      setProducts(prodList);
      setRecipes(recList);
      setMtoRules(mtoMap);

      setSelectedProductId((prev) => {
        if (prev && prodList.some((p) => p.id === prev)) return prev;
        const withRecipe = prodList.find((p) => recList.some((r) => r.product_id === p.id));
        return (withRecipe || prodList[0])?.id || '';
      });
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar suprimentos.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    if (!lojaLoading) void loadBase();
  }, [lojaLoading, loadBase]);

  // Carrega variações ao trocar o produto selecionado
  useEffect(() => {
    if (!selectedProductId) { setVariants([]); return; }
    let alive = true;
    setLoadingVariants(true);
    setRecipeScope('all');
    listGestorVariants(selectedProductId)
      .then((list) => { if (alive) setVariants(list); })
      .catch((e) => { if (alive) showError((e as Error).message); })
      .finally(() => { if (alive) setLoadingVariants(false); });
    return () => { alive = false; };
  }, [selectedProductId]);

  const supplyMap = useMemo(() => new Map(supplies.map((s) => [s.id, s])), [supplies]);

  const criticalSupplies = useMemo(
    () => supplies.filter((s) => s.current_stock <= s.min_stock),
    [supplies],
  );

  const filteredSupplies = useMemo(() => {
    const q = searchSupply.trim().toLowerCase();
    return supplies.filter((s) => {
      if (filterLowOnly && s.current_stock > s.min_stock) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.sku || '').toLowerCase().includes(q) ||
        (s.category || '').toLowerCase().includes(q) ||
        (s.supplier_name || '').toLowerCase().includes(q)
      );
    });
  }, [supplies, searchSupply, filterLowOnly]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q));
  }, [products, productSearch]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || null,
    [products, selectedProductId],
  );

  const currentProductRecipes = useMemo(
    () => recipes.filter((r) => r.product_id === selectedProductId),
    [recipes, selectedProductId],
  );

  const currentMto = useMemo(
    () => (selectedProductId ? mtoRules[selectedProductId] : undefined) || {
      store_id: storeId || '',
      product_id: selectedProductId,
      enabled: false,
      auto_deduct_on_sale: true,
      safety_buffer_units: 0,
    },
    [mtoRules, selectedProductId, storeId],
  );

  // Capacidade calculada para cada variação do produto selecionado
  const capacities = useMemo(() => {
    if (!selectedProductId) return [];
    const list = variants.length > 0
      ? variants
      : [{ id: selectedProductId, product_id: selectedProductId, sku: selectedProduct?.sku || '', title: 'Padrão', option_name: null, option_value: 'Padrão', price: selectedProduct?.price || 0, sale_price: null, image_url: null, stock: 0, position: 0 }];
    return list.map((v) =>
      computeVariantCapacity(v, currentProductRecipes, supplyMap, currentMto.safety_buffer_units),
    );
  }, [selectedProductId, selectedProduct, variants, currentProductRecipes, supplyMap, currentMto.safety_buffer_units]);

  // ---------- Handlers Insumos ----------
  const openNewSupply = () => {
    setEditSupplyId(null);
    setSupplyForm(EMPTY_SUPPLY_FORM);
    setSupplyModalOpen(true);
  };

  const openEditSupply = (s: SupplyItem) => {
    setEditSupplyId(s.id);
    setSupplyForm({
      name: s.name,
      sku: s.sku || '',
      category: s.category || 'Matéria-Prima / Ingrediente',
      unit: s.unit,
      current_stock: String(s.current_stock),
      min_stock: String(s.min_stock),
      unit_cost: String(s.unit_cost),
      supplier_name: s.supplier_name || '',
      lead_time_days: String(s.lead_time_days),
      notes: s.notes || '',
    });
    setSupplyModalOpen(true);
  };

  const handleSaveSupply = async () => {
    if (!storeId) return;
    setSavingSupply(true);
    try {
      await saveSupply(storeId, editSupplyId, supplyForm);
      showSuccess(editSupplyId ? 'Insumo atualizado.' : 'Insumo cadastrado.');
      setSupplyModalOpen(false);
      await loadBase();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSavingSupply(false);
    }
  };

  const handleDeleteSupply = async (s: SupplyItem) => {
    if (!storeId) return;
    try {
      await deleteSupply(storeId, s.id);
      showSuccess(`Insumo "${s.name}" removido.`);
      await loadBase();
    } catch (e) {
      showError((e as Error).message);
    }
  };

  const handleMoveSupply = async () => {
    if (!storeId || !moveTarget) return;
    const raw = Number(moveQty.replace(',', '.'));
    if (!Number.isFinite(raw) || raw <= 0) {
      showError('Informe uma quantidade válida maior que zero.');
      return;
    }
    const delta = moveType === 'loss' ? -raw : raw;
    setMoveBusy(true);
    try {
      await moveSupplyStock(storeId, moveTarget.id, moveType, delta, moveNote);
      showSuccess('Estoque do insumo atualizado.');
      setMoveTarget(null);
      setMoveQty('');
      setMoveNote('');
      await loadBase();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setMoveBusy(false);
    }
  };

  // ---------- Handlers Receita ----------
  const handleAddRecipeItem = async () => {
    if (!storeId || !selectedProductId) return;
    if (!addSupplyId) { showError('Selecione um insumo.'); return; }
    const qty = Number(addReqQty.replace(',', '.'));
    if (!Number.isFinite(qty) || qty <= 0) { showError('Informe a quantidade gasta por unidade fabricada.'); return; }

    setRecipeBusy(true);
    try {
      await upsertRecipeItem(
        storeId,
        selectedProductId,
        recipeScope === 'all' ? null : recipeScope,
        addSupplyId,
        qty,
      );
      showSuccess('Insumo vinculado à ficha técnica.');
      setAddReqQty('');
      const updatedRecipes = await listAllRecipes(storeId);
      setRecipes(updatedRecipes);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setRecipeBusy(false);
    }
  };

  const handleRemoveRecipeItem = async (id: string) => {
    if (!storeId) return;
    setRecipeBusy(true);
    try {
      await removeRecipeItem(storeId, id);
      const updatedRecipes = await listAllRecipes(storeId);
      setRecipes(updatedRecipes);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setRecipeBusy(false);
    }
  };

  // ---------- Handlers Sob Demanda & Produção ----------
  const handleToggleMto = async (enabled: boolean) => {
    if (!storeId || !selectedProductId) return;
    try {
      await saveMtoRule(storeId, selectedProductId, {
        enabled,
        auto_deduct_on_sale: currentMto.auto_deduct_on_sale,
        safety_buffer_units: currentMto.safety_buffer_units,
      });
      setMtoRules(await listMtoRules(storeId));
      showSuccess(enabled ? 'Modo Sob Demanda ativado para este produto!' : 'Modo Sob Demanda desativado.');
    } catch (e) {
      showError((e as Error).message);
    }
  };

  const handleSyncStoreStock = async () => {
    if (!storeId) return;
    setSyncingStock(true);
    try {
      const count = await syncVariantStocksFromSupplies(storeId, capacities);
      showSuccess(
        count > 0
          ? `${count} variação(ões) atualizada(s) na loja conforme os suprimentos disponíveis!`
          : 'O estoque das variações já está sincronizado com os suprimentos.',
      );
      setVariants(await listGestorVariants(selectedProductId));
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSyncingStock(false);
    }
  };

  const handleConfirmProduce = async () => {
    if (!storeId || !selectedProductId || !produceModal) return;
    const units = Math.round(Number(produceUnits));
    if (!Number.isFinite(units) || units <= 0) {
      showError('Informe quantas unidades foram produzidas.');
      return;
    }
    setProducing(true);
    try {
      await produceVariantUnits(storeId, selectedProductId, produceModal.variantId, units, produceAddStock);
      showSuccess(`Produção de ${units} un. registrada e insumos baixados do estoque!`);
      setProduceModal(null);
      await loadBase();
      if (selectedProductId) setVariants(await listGestorVariants(selectedProductId));
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setProducing(false);
    }
  };

  if (loading || lojaLoading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  const tabs: { key: TabKey; label: string; icon: any; badge?: number }[] = [
    { key: 'insumos', label: '1. Insumos & Estoque', icon: Boxes, badge: supplies.length },
    { key: 'receitas', label: '2. Ficha Técnica (Receita)', icon: Layers },
    { key: 'sob_demanda', label: '3. Sob Demanda (Disponibilidade)', icon: Factory },
    { key: 'compras', label: '4. Previsão de Compras', icon: ShoppingCart, badge: criticalSupplies.length || undefined },
  ];

  const scopedRecipes = currentProductRecipes.filter((r) =>
    recipeScope === 'all' ? r.variant_id === null : r.variant_id === recipeScope,
  );

  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Suprimentos & Produção Sob Demanda"
        subtitle="Controle matérias-primas, monte a receita de cada produto/tamanho e bloqueie variações sem insumo automaticamente."
        actions={
          canEdit ? (
            <button type="button" onClick={openNewSupply} className={sllBtnPrimary}>
              <Plus size={15} /> Novo insumo
            </button>
          ) : undefined
        }
      />

      {/* ==================== INDICADORES RÁPIDOS ==================== */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Insumos Cadastrados</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-800 dark:text-white">{supplies.length}</p>
          <p className="mt-0.5 text-xs text-slate-400">Tecidos, aviamentos, embalagens e matérias-primas</p>
        </div>

        <button
          type="button"
          onClick={() => { setTab('insumos'); setFilterLowOnly(true); }}
          className={cn(
            'cursor-pointer rounded-2xl border p-4 text-left shadow-sm transition',
            criticalSupplies.length > 0
              ? 'border-amber-300 bg-amber-50/70 dark:border-amber-700/50 dark:bg-amber-950/20'
              : 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-800/50 dark:bg-emerald-950/20',
          )}
        >
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">Alerta de Reposição</p>
          <p className={cn('mt-1 text-2xl font-extrabold', criticalSupplies.length > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400')}>
            {criticalSupplies.length} {criticalSupplies.length === 1 ? 'insumo' : 'insumos'}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {criticalSupplies.length > 0 ? 'Clique para ver o que está acabando' : 'Todos os suprimentos acima do mínimo'}
          </p>
        </button>

        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Produtos com Receita</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-800 dark:text-white">
            {new Set(recipes.map((r) => r.product_id)).size}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">Com composição de insumos configurada</p>
        </div>

        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Valor em Suprimentos</p>
          <p className="mt-1 text-2xl font-extrabold text-[color:var(--sll-b-brand)]">
            {brl(supplies.reduce((acc, s) => acc + s.current_stock * s.unit_cost, 0))}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">Capital imobilizado em matéria-prima</p>
        </div>
      </section>

      {/* ==================== NAVEGAÇÃO POR ABAS ==================== */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-700">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition',
                active
                  ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm'
                  : 'border border-slate-200 bg-[color:var(--sll-b-bg-0)] text-slate-600 hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:text-slate-300',
              )}
            >
              <Icon size={15} />
              <span>{t.label}</span>
              {t.badge !== undefined && (
                <span
                  className={cn(
                    'rounded-full px-2 py-0.2 text-[10px] font-extrabold',
                    active
                      ? 'bg-white/20 text-white'
                      : t.key === 'compras'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
                  )}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ==================== ABA 1: INSUMOS & ESTOQUE ==================== */}
      {tab === 'insumos' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
            <div className="min-w-[260px] flex-1">
              <SllSearch
                value={searchSupply}
                onChange={setSearchSupply}
                placeholder="Buscar insumo por nome, código, categoria ou fornecedor..."
              />
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold dark:border-slate-700">
              <input
                type="checkbox"
                className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                checked={filterLowOnly}
                onChange={(e) => setFilterLowOnly(e.target.checked)}
              />
              <span>Mostrar apenas abaixo do mínimo ({criticalSupplies.length})</span>
            </label>
          </div>

          {filteredSupplies.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-[color:var(--sll-b-bg-0)] p-10 text-center dark:border-slate-700">
              <Boxes size={34} className="mx-auto mb-2 text-slate-400" />
              <p className="text-sm font-extrabold text-slate-700 dark:text-slate-200">
                {supplies.length === 0
                  ? 'Nenhum insumo cadastrado ainda'
                  : 'Nenhum insumo encontrado com esse filtro'}
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
                Cadastre seus tecidos, botões, linhas, embalagens, frascos ou ingredientes para controlar o estoque e vincular às receitas dos produtos.
              </p>
              {canEdit && supplies.length === 0 && (
                <button type="button" onClick={openNewSupply} className={sllBtnPrimary + ' mt-4'}>
                  <Plus size={15} /> Cadastrar primeiro insumo
                </button>
              )}
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {filteredSupplies.map((s) => {
                const isZero = s.current_stock <= 0;
                const isLow = s.current_stock <= s.min_stock;
                const pct = s.min_stock > 0 ? Math.min(100, Math.round((s.current_stock / (s.min_stock * 2)) * 100)) : 100;
                return (
                  <div
                    key={s.id}
                    className={cn(
                      'flex flex-col justify-between rounded-2xl border p-4 shadow-sm transition',
                      isZero
                        ? 'border-rose-300 bg-rose-50/40 dark:border-rose-800/60 dark:bg-rose-950/20'
                        : isLow
                          ? 'border-amber-300 bg-amber-50/40 dark:border-amber-800/60 dark:bg-amber-950/20'
                          : 'border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)]',
                    )}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {s.category || 'Insumo'}
                          </span>
                          <h3 className="mt-1.5 text-sm font-extrabold text-slate-800 dark:text-white">{s.name}</h3>
                          {s.sku && <p className="font-mono text-[11px] text-slate-400">Cód: {s.sku}</p>}
                        </div>

                        {isZero ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-extrabold text-rose-700">
                            <XCircle size={11} /> Esgotado
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-800">
                            <AlertTriangle size={11} /> Comprar
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                            <CheckCircle2 size={11} /> OK
                          </span>
                        )}
                      </div>

                      <div className="mt-3 flex items-baseline justify-between">
                        <div>
                          <span className="text-xl font-black text-slate-800 dark:text-white">
                            {fmtQty(s.current_stock, s.unit)}
                          </span>
                          <span className="ml-2 text-[11px] text-slate-500">
                            (mín: {fmtQty(s.min_stock, s.unit)})
                          </span>
                        </div>
                        <span className="text-xs font-semibold text-slate-500">
                          {brl(s.unit_cost)} / {s.unit}
                        </span>
                      </div>

                      {/* Barra visual de nível */}
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all',
                            isZero ? 'bg-rose-500' : isLow ? 'bg-amber-500' : 'bg-emerald-500',
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      {s.supplier_name && (
                        <p className="mt-2 text-[11px] text-slate-500">
                          Fornecedor: <strong>{s.supplier_name}</strong> ({s.lead_time_days}d entrega)
                        </p>
                      )}
                    </div>

                    {canEdit && (
                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => { setMoveTarget(s); setMoveType('purchase'); setMoveQty(''); setMoveNote(''); }}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--sll-b-brand-soft)] px-3 py-1.5 text-xs font-bold text-[color:var(--sll-b-brand)] transition hover:opacity-80"
                        >
                          <ArrowUpCircle size={14} /> Movimentar estoque
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            title="Editar insumo"
                            onClick={() => openEditSupply(s)}
                            className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] dark:hover:bg-slate-800"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            title="Excluir insumo"
                            onClick={() => void handleDeleteSupply(s)}
                            className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== ABA 2: FICHA TÉCNICA (RECEITA) ==================== */}
      {tab === 'receitas' && (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Coluna Esquerda: Lista de Produtos */}
          <section className="space-y-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm lg:col-span-4">
            <h2 className="text-sm font-extrabold text-slate-800 dark:text-white">Escolha o Produto</h2>
            <SllSearch value={productSearch} onChange={setProductSearch} placeholder="Buscar produto..." />

            <div className="max-h-[55vh] space-y-1.5 overflow-y-auto pr-1">
              {filteredProducts.map((p) => {
                const active = p.id === selectedProductId;
                const count = recipes.filter((r) => r.product_id === p.id).length;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedProductId(p.id)}
                    className={cn(
                      'flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition',
                      active
                        ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                        : 'border-slate-100 hover:border-slate-300 dark:border-slate-800',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-extrabold text-slate-800 dark:text-slate-100">{p.name}</p>
                      {p.sku && <p className="font-mono text-[10px] text-slate-400">{p.sku}</p>}
                    </div>
                    {count > 0 && (
                      <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700">
                        {count} {count === 1 ? 'item' : 'itens'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Coluna Direita: Editor de Receita + Simulador de Capacidade */}
          <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm lg:col-span-8">
            {!selectedProduct ? (
              <p className="py-10 text-center text-xs text-slate-400">Selecione um produto à esquerda.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-800 dark:text-white">{selectedProduct.name}</h3>
                    <p className="text-xs text-slate-500">
                      Defina os suprimentos gastos para fabricar <strong>1 unidade</strong> deste produto (ou ajuste por tamanho/variação).
                    </p>
                  </div>
                </div>

                {/* Seletor de Escopo: Receita Base (Todos) ou Variação específica */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Aplicar receita em:
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setRecipeScope('all')}
                      className={cn(
                        'cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-bold transition',
                        recipeScope === 'all'
                          ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
                      )}
                    >
                      Todas as variações (Receita Base)
                    </button>
                    {variants.map((v) => {
                      const label = v.option_value || v.title || v.sku || 'Variação';
                      const hasOwn = currentProductRecipes.some((r) => r.variant_id === v.id);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setRecipeScope(v.id)}
                          className={cn(
                            'cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-bold transition',
                            recipeScope === v.id
                              ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
                          )}
                        >
                          {label} {hasOwn ? '•' : ''}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Dica: Coloque na <strong>Receita Base</strong> o que é igual em todos os tamanhos (ex: 5 botões, 10m de linha) e selecione cada <strong>Tamanho (P, M, G)</strong> apenas para o tecido que muda de metragem!
                  </p>
                </div>

                {/* Formulário para adicionar insumo na receita */}
                {canEdit && (
                  <div className="grid items-end gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-800/40 sm:grid-cols-12">
                    <div className="sm:col-span-6">
                      <SllField label="Insumo / Matéria-prima">
                        <select
                          className={sllFieldCls}
                          value={addSupplyId}
                          onChange={(e) => setAddSupplyId(e.target.value)}
                        >
                          <option value="">Selecione um insumo...</option>
                          {supplies.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} (Saldo: {fmtQty(s.current_stock, s.unit)})
                            </option>
                          ))}
                        </select>
                      </SllField>
                    </div>

                    <div className="sm:col-span-3">
                      <SllField label={`Qtd p/ 1 un. ${addSupplyId && supplyMap.get(addSupplyId) ? `(${supplyMap.get(addSupplyId)!.unit})` : ''}`}>
                        <input
                          className={sllFieldCls + ' font-mono'}
                          placeholder="Ex.: 1,5"
                          value={addReqQty}
                          onChange={(e) => setAddReqQty(e.target.value)}
                        />
                      </SllField>
                    </div>

                    <div className="sm:col-span-3">
                      <button
                        type="button"
                        disabled={recipeBusy}
                        onClick={() => void handleAddRecipeItem()}
                        className={sllBtnPrimary + ' w-full justify-center'}
                      >
                        {recipeBusy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
                        Adicionar
                      </button>
                    </div>
                  </div>
                )}

                {/* Itens da receita no escopo atual */}
                <div className="space-y-2">
                  <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                    {recipeScope === 'all'
                      ? 'Insumos da Receita Base (aplicados a todas as variações)'
                      : `Insumos específicos desta variação`}
                  </p>

                  {scopedRecipes.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400 dark:border-slate-700">
                      Nenhum insumo cadastrado neste nível ainda.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {scopedRecipes.map((r) => {
                        const sup = supplyMap.get(r.supply_id);
                        return (
                          <div
                            key={r.id}
                            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs dark:border-slate-700"
                          >
                            <div>
                              <span className="font-bold text-slate-800 dark:text-white">{sup?.name || 'Insumo'}</span>
                              <span className="ml-2 font-mono text-slate-500">
                                Consome <strong>{fmtQty(r.qty_required, sup?.unit || 'un')}</strong> por peça
                              </span>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="text-slate-500">
                                Custo: <strong>{brl((sup?.unit_cost || 0) * r.qty_required)}</strong>
                              </span>
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => void handleRemoveRecipeItem(r.id)}
                                  className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Simulador ao Vivo por Variação */}
                <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <Sparkles size={15} className="text-[color:var(--sll-b-brand)]" />
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Simulador Instantâneo — Quanto consigo fabricar hoje?
                    </h4>
                  </div>

                  {loadingVariants ? (
                    <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
                  ) : (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {capacities.map((cap) => (
                        <div
                          key={cap.variantId}
                          className={cn(
                            'rounded-xl border p-3 text-xs',
                            !cap.hasRecipe
                              ? 'border-slate-200 bg-slate-50/50 dark:border-slate-700'
                              : cap.maxProducible === 0
                                ? 'border-rose-300 bg-rose-50/60 dark:border-rose-800/60 dark:bg-rose-950/20'
                                : 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-800/50 dark:bg-emerald-950/20',
                          )}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-extrabold text-slate-800 dark:text-white">{cap.variantLabel}</span>
                            {cap.hasRecipe ? (
                              <span
                                className={cn(
                                  'rounded-full px-2.5 py-0.5 font-extrabold',
                                  cap.maxProducible === 0
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-emerald-100 text-emerald-700',
                                )}
                              >
                                {cap.maxProducible === 0 ? '0 un. (Falta insumo)' : `Faz até ${cap.maxProducible} un.`}
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400">Sem receita</span>
                            )}
                          </div>
                          {cap.hasRecipe && (
                            <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                              <p>Custo de fabricação: <strong>{brl(cap.unitProductionCost)}</strong> / un.</p>
                              {cap.bottleneckDetail && <p className="text-slate-500">{cap.bottleneckDetail}</p>}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* ==================== ABA 3: PRODUÇÃO SOB DEMANDA ==================== */}
      {tab === 'sob_demanda' && (
        <div className="space-y-4">
          <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-800 dark:text-white">
                  Venda Sob Demanda & Trava Automática de Variações
                </h2>
                <p className="text-xs text-slate-500">
                  Ideal para quem fabrica após o pedido: o SLL calcula quantas peças cada tamanho pode ser feito e desabilita na loja o tamanho que ficou sem matéria-prima.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  className={sllFieldCls + ' !w-64'}
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>

                {canEdit && selectedProductId && (
                  <button
                    type="button"
                    disabled={syncingStock}
                    onClick={() => void handleSyncStoreStock()}
                    className={sllBtnPrimary}
                  >
                    {syncingStock ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                    Sincronizar estoque na loja
                  </button>
                )}
              </div>
            </div>

            {selectedProduct && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-700 dark:bg-slate-800/40">
                <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-bold text-slate-800 dark:text-white">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                    checked={currentMto.enabled}
                    onChange={(e) => void handleToggleMto(e.target.checked)}
                  />
                  <span>Ativar produção sob demanda para "{selectedProduct.name}"</span>
                </label>

                <span className="text-xs text-slate-500">
                  {currentMto.enabled
                    ? 'Ativo: disponibilidade controlada pelos suprimentos.'
                    : 'Inativo: usando estoque físico tradicional.'}
                </span>
              </div>
            )}

            {/* Tabela de disponibilidade por variação */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-700">
                    <th className="py-2.5 pr-3">Variação / Tamanho</th>
                    <th className="px-3 py-2.5">Estoque na Loja</th>
                    <th className="px-3 py-2.5">Capacidade pelos Insumos</th>
                    <th className="px-3 py-2.5">Status na Loja</th>
                    <th className="px-3 py-2.5">Gargalo / Diagnóstico</th>
                    <th className="py-2.5 pl-3 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {capacities.map((cap) => {
                    const blocked = cap.hasRecipe && cap.effectiveAvailable <= 0;
                    return (
                      <tr key={cap.variantId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 pr-3 font-extrabold text-slate-800 dark:text-white">
                          {cap.variantLabel}
                          <span className="ml-2 font-mono text-[10px] font-normal text-slate-400">{cap.sku}</span>
                        </td>
                        <td className="px-3 py-3 font-mono font-bold">{cap.currentStoreStock} un.</td>
                        <td className="px-3 py-3 font-mono font-extrabold text-[color:var(--sll-b-brand)]">
                          {cap.hasRecipe ? `${cap.effectiveAvailable} un.` : '-'}
                        </td>
                        <td className="px-3 py-3">
                          {!cap.hasRecipe ? (
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-500">
                              Sem receita
                            </span>
                          ) : blocked ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-extrabold text-rose-700">
                              <XCircle size={11} /> Desabilitado na loja (0)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                              <CheckCircle2 size={11} /> Disponível ({cap.effectiveAvailable})
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-slate-500">{cap.bottleneckDetail || '-'}</td>
                        <td className="py-3 pl-3 text-right">
                          {canEdit && cap.hasRecipe && cap.maxProducible > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setProduceModal({ variantId: cap.variantId, label: cap.variantLabel, max: cap.maxProducible });
                                setProduceUnits('1');
                                setProduceAddStock(!currentMto.enabled);
                              }}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:text-slate-200"
                            >
                              <Hammer size={12} /> Produzir / Baixar insumo
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ==================== ABA 4: PREVISÃO DE COMPRAS ==================== */}
      {tab === 'compras' && (
        <div className="space-y-4">
          <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Lista Inteligente de Reposição</h2>
                <p className="text-xs text-slate-500">
                  Insumos que atingiram o estoque mínimo ou estão zerados e travando a produção da sua loja.
                </p>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-slate-500">Meta de reposição:</span>
                <select
                  className={sllFieldCls + ' !w-44'}
                  value={targetRestockMultiplier}
                  onChange={(e) => setTargetRestockMultiplier(e.target.value)}
                >
                  <option value="1">1× Estoque mínimo</option>
                  <option value="2">2× Estoque mínimo (Folga)</option>
                  <option value="3">3× Estoque mínimo (Segurança)</option>
                </select>
              </div>
            </div>

            {criticalSupplies.length === 0 ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-8 text-center dark:border-emerald-800/50 dark:bg-emerald-950/20">
                <PackageCheck size={32} className="mx-auto mb-2 text-emerald-600" />
                <p className="text-sm font-extrabold text-emerald-800 dark:text-emerald-300">
                  Tudo abastecido! Nenhum insumo abaixo do mínimo.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {criticalSupplies.map((s) => {
                  const mult = Number(targetRestockMultiplier || 2);
                  const target = Math.max(s.min_stock * mult, s.min_stock + 1);
                  const toBuy = Math.max(0, target - s.current_stock);
                  const estCost = toBuy * s.unit_cost;
                  return (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/40 px-4 py-3 text-xs dark:border-amber-800/50 dark:bg-amber-950/20"
                    >
                      <div>
                        <p className="text-sm font-extrabold text-slate-800 dark:text-white">{s.name}</p>
                        <p className="text-slate-500">
                          Atual: <strong className="text-rose-600">{fmtQty(s.current_stock, s.unit)}</strong> · Mínimo:{' '}
                          <strong>{fmtQty(s.min_stock, s.unit)}</strong>
                          {s.supplier_name ? ` · Fornecedor: ${s.supplier_name}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <p className="font-extrabold text-slate-800 dark:text-white">
                            Comprar: {fmtQty(toBuy, s.unit)}
                          </p>
                          <p className="text-slate-500">Estimado: {brl(estCost)}</p>
                        </div>

                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setMoveTarget(s);
                              setMoveType('purchase');
                              setMoveQty(String(toBuy));
                              setMoveNote('Reposição pela lista de compras');
                            }}
                            className={sllBtnPrimary + ' !py-2 !text-xs'}
                          >
                            <ClipboardList size={14} /> Dar entrada
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== MODAL: CADASTRAR / EDITAR INSUMO ==================== */}
      {supplyModalOpen && (
        <SllModal
          open
          onOpenChange={(o) => { if (!o && !savingSupply) setSupplyModalOpen(false); }}
          title={editSupplyId ? 'Editar insumo' : 'Novo insumo / matéria-prima'}
          footer={
            <>
              <button type="button" className={sllBtnGhost} disabled={savingSupply} onClick={() => setSupplyModalOpen(false)}>
                Cancelar
              </button>
              <button type="button" className={sllBtnPrimary} disabled={savingSupply} onClick={() => void handleSaveSupply()}>
                {savingSupply && <Loader2 size={15} className="animate-spin" />}
                Salvar insumo
              </button>
            </>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <SllField label="Nome do insumo *" className="sm:col-span-2">
              <input
                className={sllFieldCls}
                placeholder="Ex.: Tecido Gabardine Preto, Botão 4 furos, Frasco 200ml..."
                value={supplyForm.name}
                onChange={(e) => setSupplyForm({ ...supplyForm, name: e.target.value })}
              />
            </SllField>

            <SllField label="Categoria">
              <select
                className={sllFieldCls}
                value={supplyForm.category}
                onChange={(e) => setSupplyForm({ ...supplyForm, category: e.target.value })}
              >
                {SUPPLY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </SllField>

            <SllField label="Unidade de medida *">
              <select
                className={sllFieldCls}
                value={supplyForm.unit}
                onChange={(e) => setSupplyForm({ ...supplyForm, unit: e.target.value })}
              >
                {SUPPLY_UNITS.map((u) => (
                  <option key={u.value} value={u.value}>{u.label}</option>
                ))}
              </select>
            </SllField>

            <SllField label={`Estoque atual (${supplyForm.unit})`}>
              <input
                className={sllFieldCls + ' font-mono'}
                value={supplyForm.current_stock}
                onChange={(e) => setSupplyForm({ ...supplyForm, current_stock: e.target.value })}
              />
            </SllField>

            <SllField label={`Estoque mínimo de alerta (${supplyForm.unit})`}>
              <input
                className={sllFieldCls + ' font-mono'}
                value={supplyForm.min_stock}
                onChange={(e) => setSupplyForm({ ...supplyForm, min_stock: e.target.value })}
              />
            </SllField>

            <SllField label={`Custo unitário (R$ por ${supplyForm.unit})`}>
              <input
                className={sllFieldCls + ' font-mono'}
                value={supplyForm.unit_cost}
                onChange={(e) => setSupplyForm({ ...supplyForm, unit_cost: e.target.value })}
              />
            </SllField>

            <SllField label="Código / SKU interno (opcional)">
              <input
                className={sllFieldCls + ' font-mono'}
                value={supplyForm.sku}
                onChange={(e) => setSupplyForm({ ...supplyForm, sku: e.target.value })}
              />
            </SllField>

            <SllField label="Fornecedor principal (opcional)">
              <input
                className={sllFieldCls}
                placeholder="Ex.: Têxtil Curitiba"
                value={supplyForm.supplier_name}
                onChange={(e) => setSupplyForm({ ...supplyForm, supplier_name: e.target.value })}
              />
            </SllField>

            <SllField label="Prazo de entrega (dias)">
              <input
                className={sllFieldCls + ' font-mono'}
                value={supplyForm.lead_time_days}
                onChange={(e) => setSupplyForm({ ...supplyForm, lead_time_days: e.target.value })}
              />
            </SllField>
          </div>
        </SllModal>
      )}

      {/* ==================== MODAL: MOVIMENTAR ESTOQUE DE INSUMO ==================== */}
      {moveTarget && (
        <SllModal
          open
          onOpenChange={(o) => { if (!o && !moveBusy) setMoveTarget(null); }}
          title={`Movimentar — ${moveTarget.name}`}
          footer={
            <>
              <button type="button" className={sllBtnGhost} disabled={moveBusy} onClick={() => setMoveTarget(null)}>
                Cancelar
              </button>
              <button type="button" className={sllBtnPrimary} disabled={moveBusy} onClick={() => void handleMoveSupply()}>
                {moveBusy && <Loader2 size={15} className="animate-spin" />}
                Confirmar movimentação
              </button>
            </>
          }
        >
          <div className="space-y-3">
            <p className="text-xs text-slate-500">
              Saldo atual: <strong>{fmtQty(moveTarget.current_stock, moveTarget.unit)}</strong>
            </p>

            <div className="grid grid-cols-3 gap-2">
              {[
                { key: 'purchase' as const, label: '+ Entrada / Compra', icon: ArrowUpCircle },
                { key: 'adjustment' as const, label: '+ Ajuste / Sobra', icon: Plus },
                { key: 'loss' as const, label: '- Perda / Retalho', icon: ArrowDownCircle },
              ].map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setMoveType(opt.key)}
                    className={cn(
                      'flex cursor-pointer flex-col items-center gap-1 rounded-xl border p-2.5 text-center text-xs font-bold transition',
                      moveType === opt.key
                        ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                        : 'border-slate-200 dark:border-slate-700',
                    )}
                  >
                    <Icon size={16} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <SllField label={`Quantidade (${moveTarget.unit}) *`}>
              <input
                className={sllFieldCls + ' font-mono'}
                placeholder="Ex.: 25"
                value={moveQty}
                onChange={(e) => setMoveQty(e.target.value)}
              />
            </SllField>

            <SllField label="Observação (opcional)">
              <input
                className={sllFieldCls}
                placeholder="Ex.: NF 4520 Fornecedor"
                value={moveNote}
                onChange={(e) => setMoveNote(e.target.value)}
              />
            </SllField>
          </div>
        </SllModal>
      )}

      {/* ==================== MODAL: REGISTRAR PRODUÇÃO ==================== */}
      {produceModal && (
        <SllModal
          open
          onOpenChange={(o) => { if (!o && !producing) setProduceModal(null); }}
          title={`Produzir — ${produceModal.label}`}
          footer={
            <>
              <button type="button" className={sllBtnGhost} disabled={producing} onClick={() => setProduceModal(null)}>
                Cancelar
              </button>
              <button type="button" className={sllBtnPrimary} disabled={producing} onClick={() => void handleConfirmProduce()}>
                {producing && <Loader2 size={15} className="animate-spin" />}
                Confirmar produção
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <p className="text-xs text-slate-500">
              Capacidade máxima com os insumos atuais: <strong>{produceModal.max} unidade(s)</strong>. Ao confirmar, os insumos da receita serão descontados automaticamente.
            </p>

            <SllField label="Quantas unidades foram produzidas? *">
              <input
                type="number"
                min={1}
                max={produceModal.max}
                className={sllFieldCls + ' font-mono'}
                value={produceUnits}
                onChange={(e) => setProduceUnits(e.target.value)}
              />
            </SllField>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 p-3 text-xs font-semibold dark:border-slate-700">
              <input
                type="checkbox"
                className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                checked={produceAddStock}
                onChange={(e) => setProduceAddStock(e.target.checked)}
              />
              <span>Somar estas unidades ao estoque pronto da variação na loja</span>
            </label>
          </div>
        </SllModal>
      )}
    </div>
  );
}

