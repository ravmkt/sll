import { maskDocument } from '../utils/privacy';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowDownCircle, ArrowUpCircle, Boxes, Check, CheckCircle2,
  ClipboardList, Download, ExternalLink, Factory, FileSpreadsheet, Hammer,
  Layers, Loader2, PackageCheck, Pencil, Plus, RefreshCw, RotateCcw,
  ShoppingCart, Sparkles, Star, Trash2, Upload, XCircle,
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
  deleteSupply, fmtQty, listAllRecipes, listMtoRules, listRegisteredSuppliers,
  listSupplies, moveSupplyStock, parseCsvLines, produceVariantUnits,
  removeRecipeItem, resolveEffectiveRecipeForVariant, saveMtoRule, saveSupply,
  syncVariantStocksFromSupplies, upsertRecipeItem,
} from '../services/suprimentosConfig';
import type {
  EffectiveRecipeRow, MtoProductRule, RecipeItem, RegisteredSupplier,
  SupplyForm, SupplyItem, SupplySupplierLink,
} from '../services/suprimentosConfig';

type TabKey = 'insumos' | 'receitas' | 'sob_demanda' | 'compras';

const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function SuprimentosConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const { can } = useGestorAccess();
  const canEdit = can('configuracoes', 'editar');

  const [tab, setTab] = useState<TabKey>('insumos');
  const [loading, setLoading] = useState(true);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  const [supplies, setSupplies] = useState<SupplyItem[]>([]);
  const [registeredSuppliers, setRegisteredSuppliers] = useState<RegisteredSupplier[]>([]);
  const [products, setProducts] = useState<GProduct[]>([]);
  const [recipes, setRecipes] = useState<RecipeItem[]>([]);
  const [mtoRules, setMtoRules] = useState<Record<string, MtoProductRule>>({});

  // Aba 1: Insumos
  const [searchSupply, setSearchSupply] = useState('');
  const [filterLowOnly, setFilterLowOnly] = useState(false);
  const [supplyModalOpen, setSupplyModalOpen] = useState(false);
  const [editSupplyId, setEditSupplyId] = useState<string | null>(null);
  const [supplyForm, setSupplyForm] = useState<SupplyForm>(EMPTY_SUPPLY_FORM);
  const [pickSupplierId, setPickSupplierId] = useState('');
  const [savingSupply, setSavingSupply] = useState(false);

  // Modal de movimentação rápida
  const [moveTarget, setMoveTarget] = useState<SupplyItem | null>(null);
  const [moveType, setMoveType] = useState<'purchase' | 'adjustment' | 'loss'>('purchase');
  const [moveQty, setMoveQty] = useState('');
  const [moveNote, setMoveNote] = useState('');
  const [moveBusy, setMoveBusy] = useState(false);

  // Modal Importar / Exportar Planilha CSV
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [sheetMode, setSheetMode] = useState<'supplies' | 'recipes'>('supplies');
  const [sheetBusy, setSheetBusy] = useState(false);
  const csvFileRef = useRef<HTMLInputElement>(null);

  // Aba 2 & 3: Produto e Variações
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [productSearch, setProductSearch] = useState('');
  const [variants, setVariants] = useState<GVariant[]>([]);
  const [loadingVariants, setLoadingVariants] = useState(false);

  const [recipeScope, setRecipeScope] = useState<string>('all');
  const [addSupplyId, setAddSupplyId] = useState<string>('');
  const [addReqQty, setAddReqQty] = useState<string>('');
  const [editingRowSupplyId, setEditingRowSupplyId] = useState<string | null>(null);
  const [editingRowQty, setEditingRowQty] = useState<string>('');
  const [recipeBusy, setRecipeBusy] = useState(false);

  // Sob Demanda & Produção
  const [syncingStock, setSyncingStock] = useState(false);
  const [produceModal, setProduceModal] = useState<{ variantId: string; label: string; max: number } | null>(null);
  const [produceUnits, setProduceUnits] = useState('1');
  const [produceAddStock, setProduceAddStock] = useState(false);
  const [producing, setProducing] = useState(false);

  // Aba 4: Compras
  const [targetRestockMultiplier, setTargetRestockMultiplier] = useState('2');

  const loadCatalogAndRecipes = useCallback(async (force = false) => {
    if (!storeId || (catalogLoaded && !force)) return;
    setLoadingCatalog(true);
    try {
      const [prodList, recList, mtoMap] = await Promise.all([
        listGestorProducts(storeId),
        listAllRecipes(storeId),
        listMtoRules(storeId),
      ]);
      setProducts(prodList);
      setRecipes(recList);
      setMtoRules(mtoMap);
      setCatalogLoaded(true);

      setSelectedProductId((prev) => {
        if (prev && prodList.some((p) => p.id === prev)) return prev;
        const withRecipe = prodList.find((p) => recList.some((r) => r.product_id === p.id));
        return (withRecipe || prodList[0])?.id || '';
      });
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar receitas e produtos.');
    } finally {
      setLoadingCatalog(false);
    }
  }, [storeId, catalogLoaded]);

  const loadBase = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const regSups = await listRegisteredSuppliers(storeId).catch(() => [] as RegisteredSupplier[]);
      const supList = await listSupplies(storeId, regSups);
      setRegisteredSuppliers(regSups);
      setSupplies(supList);
      setLoading(false);

      // Carrega receitas e catálogo em segundo plano após liberar a tela de Insumos
      void loadCatalogAndRecipes(true);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar suprimentos.');
      setLoading(false);
    }
  }, [storeId, loadCatalogAndRecipes]);

  useEffect(() => {
    if (!lojaLoading) void loadBase();
  }, [lojaLoading, loadBase]);

  useEffect(() => {
    if ((tab === 'receitas' || tab === 'sob_demanda') && !catalogLoaded && !loadingCatalog) {
      void loadCatalogAndRecipes();
    }
  }, [tab, catalogLoaded, loadingCatalog, loadCatalogAndRecipes]);

  useEffect(() => {
    if (!selectedProductId) { setVariants([]); return; }
    let alive = true;
    setLoadingVariants(true);
    setRecipeScope('all');
    setEditingRowSupplyId(null);
    listGestorVariants(selectedProductId)
      .then((list) => { if (alive) setVariants(list); })
      .catch((e) => { if (alive) showError((e as Error).message); })
      .finally(() => { if (alive) setLoadingVariants(false); });
    return () => { alive = false; };
  }, [selectedProductId]);

  const supplyMap = useMemo(() => {
    const out: Record<string, SupplyItem> = {};
    for (const s of supplies) out[s.id] = s;
    return out;
  }, [supplies]);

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
        s.suppliers.some((sup) => (sup.supplier_name || '').toLowerCase().includes(q))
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

  // Receita efetiva para o escopo atual (quando seleciona PP, P, M, G, GG, já herda tudo da Receita Base!)
  const effectiveRows: EffectiveRecipeRow[] = useMemo(
    () => resolveEffectiveRecipeForVariant(currentProductRecipes, recipeScope === 'all' ? null : recipeScope),
    [currentProductRecipes, recipeScope],
  );

  const currentMto = useMemo(
    () =>
      (selectedProductId ? mtoRules[selectedProductId] : undefined) || {
        store_id: storeId || '',
        product_id: selectedProductId,
        enabled: false,
        auto_deduct_on_sale: true,
        safety_buffer_units: 0,
      },
    [mtoRules, selectedProductId, storeId],
  );

  const capacities = useMemo(() => {
    if (!selectedProductId) return [];
    const list =
      variants.length > 0
        ? variants
        : [
            {
              id: selectedProductId,
              product_id: selectedProductId,
              sku: selectedProduct?.sku || '',
              title: 'Padrão',
              option_name: null,
              option_value: 'Padrão',
              price: selectedProduct?.price || 0,
              sale_price: null,
              image_url: null,
              stock: 0,
              position: 0,
            },
          ];
    return list.map((v) =>
      computeVariantCapacity(v, currentProductRecipes, supplyMap, currentMto.safety_buffer_units),
    );
  }, [selectedProductId, selectedProduct, variants, currentProductRecipes, supplyMap, currentMto.safety_buffer_units]);

  // ---------- Handlers Insumos & Múltiplos Fornecedores ----------
  const openNewSupply = () => {
    setEditSupplyId(null);
    setSupplyForm(EMPTY_SUPPLY_FORM);
    setPickSupplierId('');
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
      suppliers: s.suppliers.map((l) => ({ ...l })),
      notes: s.notes || '',
    });
    setPickSupplierId('');
    setSupplyModalOpen(true);
  };

  const handleAddSupplierToSupply = () => {
    if (!pickSupplierId) return;
    if (supplyForm.suppliers.some((x) => x.supplier_id === pickSupplierId)) {
      showError('Este fornecedor já está vinculado a este insumo.');
      return;
    }
    const found = registeredSuppliers.find((s) => s.id === pickSupplierId);
    if (!found) return;
    const isFirst = supplyForm.suppliers.length === 0;
    const nextLink: SupplySupplierLink = {
      supplier_id: found.id,
      supplier_name: found.name,
      supplier_sku: '',
      unit_cost: Number(String(supplyForm.unit_cost || '0').replace(',', '.')) || 0,
      lead_time_days: found.lead_time_days ?? 3,
      is_primary: isFirst,
    };
    setSupplyForm((f) => ({ ...f, suppliers: [...f.suppliers, nextLink] }));
    setPickSupplierId('');
  };

  const updateSupplierLink = (supplierId: string, patch: Partial<SupplySupplierLink>) => {
    setSupplyForm((f) => ({
      ...f,
      suppliers: f.suppliers.map((l) => {
        if (patch.is_primary) {
          return { ...l, is_primary: l.supplier_id === supplierId };
        }
        return l.supplier_id === supplierId ? { ...l, ...patch } : l;
      }),
    }));
  };

  const removeSupplierLink = (supplierId: string) => {
    setSupplyForm((f) => {
      const filtered = f.suppliers.filter((l) => l.supplier_id !== supplierId);
      if (filtered.length > 0 && !filtered.some((l) => l.is_primary)) {
        filtered[0].is_primary = true;
      }
      return { ...f, suppliers: filtered };
    });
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

  // ---------- Handlers Receita com Herança ----------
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
      showSuccess(
        recipeScope === 'all'
          ? 'Insumo adicionado na Receita Base (aplicado automaticamente a todas as variações)!'
          : 'Insumo personalizado salvo para esta variação!',
      );
      setAddReqQty('');
      setRecipes(await listAllRecipes(storeId));
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setRecipeBusy(false);
    }
  };

  const handleSaveRowInline = async (supplyId: string) => {
    if (!storeId || !selectedProductId) return;
    const qty = Number(editingRowQty.replace(',', '.'));
    if (!Number.isFinite(qty) || qty <= 0) {
      showError('Informe uma quantidade maior que zero.');
      return;
    }
    setRecipeBusy(true);
    try {
      await upsertRecipeItem(
        storeId,
        selectedProductId,
        recipeScope === 'all' ? null : recipeScope,
        supplyId,
        qty,
      );
      setEditingRowSupplyId(null);
      setRecipes(await listAllRecipes(storeId));
      showSuccess(
        recipeScope === 'all'
          ? 'Receita base atualizada para todas as variações.'
          : 'Consumo personalizado salvo apenas para esta variação!',
      );
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setRecipeBusy(false);
    }
  };

  const handleRemoveOrRevertRow = async (row: EffectiveRecipeRow) => {
    if (!storeId) return;
    setRecipeBusy(true);
    try {
      await removeRecipeItem(storeId, row.recipe_id);
      setRecipes(await listAllRecipes(storeId));
      if (row.source === 'override') {
        showSuccess('Exceção removida: esta variação voltou a herdar o valor da Receita Base.');
      } else {
        showSuccess('Insumo removido da ficha técnica.');
      }
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setRecipeBusy(false);
    }
  };

  // ---------- Importação / Exportação Planilha CSV ----------
  const downloadCsv = (filename: string, content: string) => {
    const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadTemplate = () => {
    if (sheetMode === 'supplies') {
      const header = 'nome_insumo;sku;categoria;unidade;estoque_atual;estoque_minimo;custo_unitario;nome_fornecedor';
      const rows =
        supplies.length > 0
          ? supplies.map(
              (s) =>
                `${s.name};${s.sku || ''};${s.category || 'Outros'};${s.unit};${s.current_stock};${s.min_stock};${s.unit_cost};${s.supplier_name || ''}`,
            )
          : [
              'Tecido Gabardine Preto;GAB-PRT;Tecido / Malha;m;50;15;24.90;',
              'Botao 4 Furos 12mm;BOT-12;Aviamento (Botão, Zíper, Linha);un;500;100;0.15;',
              'Linha Poliester Preta;LIN-PRT;Aviamento (Botão, Zíper, Linha);m;2000;300;0.02;',
            ];
      downloadCsv('modelo-insumos-sll.csv', [header, ...rows].join('\n'));
    } else {
      const header = 'sku_produto;sku_variacao;nome_insumo;quantidade_consumida';
      const rows = [
        `${selectedProduct?.sku || 'SKU-BLUSA'};;Tecido Gabardine Preto;1.5`,
        `${selectedProduct?.sku || 'SKU-BLUSA'};;Botao 4 Furos 12mm;5`,
        `${selectedProduct?.sku || 'SKU-BLUSA'};SKU-BLUSA-XGG;Tecido Gabardine Preto;1.8`,
      ];
      downloadCsv('modelo-ficha-tecnica-sll.csv', [header, ...rows].join('\n'));
    }
  };

  const handleImportCsvFile = async (file?: File) => {
    if (csvFileRef.current) csvFileRef.current.value = '';
    if (!file || !storeId) return;
    setSheetBusy(true);
    try {
      const text = await file.text();
      const matrix = parseCsvLines(text);
      if (matrix.length < 2) throw new Error('A planilha precisa ter o cabeçalho e pelo menos 1 linha de dados.');

      const dataRows = matrix.slice(1);
      if (sheetMode === 'supplies') {
        let imported = 0;
        const supByName = new Map(supplies.map((s) => [s.name.trim().toLowerCase(), s]));
        const regByName = new Map(registeredSuppliers.map((s) => [s.name.trim().toLowerCase(), s]));

        for (const cols of dataRows) {
          const [name, sku, category, unit, curStr, minStr, costStr, supplierName] = cols;
          if (!name) continue;
          const existing = supByName.get(name.toLowerCase());
          const matchedSup = supplierName ? regByName.get(supplierName.toLowerCase()) : undefined;
          const links: SupplySupplierLink[] = existing?.suppliers ? [...existing.suppliers] : [];
          if (matchedSup && !links.some((l) => l.supplier_id === matchedSup.id)) {
            links.push({
              supplier_id: matchedSup.id,
              supplier_name: matchedSup.name,
              supplier_sku: '',
              unit_cost: Number(String(costStr || '0').replace(',', '.')) || 0,
              lead_time_days: matchedSup.lead_time_days ?? 3,
              is_primary: links.length === 0,
            });
          }

          await saveSupply(storeId, existing?.id || null, {
            name,
            sku: sku || existing?.sku || '',
            category: category || existing?.category || 'Outros',
            unit: unit || existing?.unit || 'un',
            current_stock: curStr || String(existing?.current_stock ?? 0),
            min_stock: minStr || String(existing?.min_stock ?? 10),
            unit_cost: costStr || String(existing?.unit_cost ?? 0),
            suppliers: links,
            notes: existing?.notes || '',
          });
          imported++;
        }
        showSuccess(`${imported} insumo(s) importado(s)/atualizado(s) com sucesso!`);
        await loadBase();
        setSheetModalOpen(false);
      } else {
        // Importação de Fichas Técnicas em lote
        const prodBySku = new Map(
          products.filter((p) => p.sku).map((p) => [p.sku!.trim().toLowerCase(), p]),
        );
        const prodByName = new Map(products.map((p) => [p.name.trim().toLowerCase(), p]));
        const supByName = new Map(supplies.map((s) => [s.name.trim().toLowerCase(), s]));

        // Busca variantes de todos os produtos referenciados
        const allVarsBySku = new Map<string, { id: string; product_id: string }>();
        for (const p of products) {
          const vs = await listGestorVariants(p.id);
          for (const v of vs) {
            if (v.sku) allVarsBySku.set(v.sku.trim().toLowerCase(), { id: v.id, product_id: p.id });
          }
        }

        let linked = 0;
        for (const cols of dataRows) {
          const [prodKey, varSku, supName, qtyStr] = cols;
          if (!prodKey || !supName || !qtyStr) continue;
          const prod = prodBySku.get(prodKey.toLowerCase()) || prodByName.get(prodKey.toLowerCase());
          const sup = supByName.get(supName.toLowerCase());
          const qty = Number(String(qtyStr).replace(',', '.'));
          if (!prod || !sup || !Number.isFinite(qty) || qty <= 0) continue;

          const varMatch = varSku ? allVarsBySku.get(varSku.toLowerCase()) : undefined;
          await upsertRecipeItem(storeId, prod.id, varMatch ? varMatch.id : null, sup.id, qty);
          linked++;
        }
        showSuccess(`${linked} item(ns) de ficha técnica importado(s) com sucesso!`);
        await loadBase();
        setSheetModalOpen(false);
      }
    } catch (e) {
      showError((e as Error).message || 'Erro ao processar arquivo CSV.');
    } finally {
      setSheetBusy(false);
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

  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Suprimentos & Produção Sob Demanda"
        subtitle="Controle matérias-primas, vincule fornecedores cadastrados, monte a receita por tamanho e sincronize o estoque sob demanda."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button type="button" onClick={() => setSheetModalOpen(true)} className={sllBtnGhost}>
                <FileSpreadsheet size={15} /> Importar / Exportar Planilha
              </button>
            )}
            {canEdit && (
              <button type="button" onClick={openNewSupply} className={sllBtnPrimary}>
                <Plus size={15} /> Novo insumo
              </button>
            )}
          </div>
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
                {supplies.length === 0 ? 'Nenhum insumo cadastrado ainda' : 'Nenhum insumo encontrado com esse filtro'}
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
                Cadastre manualmente ou importe uma planilha CSV com seus tecidos, botões, linhas, embalagens ou matérias-primas.
              </p>
              {canEdit && supplies.length === 0 && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={() => setSheetModalOpen(true)} className={sllBtnGhost}>
                    <FileSpreadsheet size={15} /> Importar planilha CSV
                  </button>
                  <button type="button" onClick={openNewSupply} className={sllBtnPrimary}>
                    <Plus size={15} /> Cadastrar primeiro insumo
                  </button>
                </div>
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

                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all',
                            isZero ? 'bg-rose-500' : isLow ? 'bg-amber-500' : 'bg-emerald-500',
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      {s.suppliers.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1">
                          {s.suppliers.map((sup) => (
                            <span
                              key={sup.supplier_id}
                              className={cn(
                                'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold',
                                sup.is_primary
                                  ? 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
                              )}
                            >
                              {sup.is_primary && <Star size={9} className="fill-current" />}
                              {sup.supplier_name}
                            </span>
                          ))}
                        </div>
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
                            title="Editar insumo e fornecedores"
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

      {/* ==================== ABA 2: FICHA TÉCNICA COM HERANÇA ==================== */}
      {tab === 'receitas' && (
        <div className="grid gap-4 lg:grid-cols-12">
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
                        {count} {count === 1 ? 'regra' : 'regras'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm lg:col-span-8">
            {!selectedProduct ? (
              <p className="py-10 text-center text-xs text-slate-400">Selecione um produto à esquerda.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-800 dark:text-white">{selectedProduct.name}</h3>
                    <p className="text-xs text-slate-500">
                      Tudo o que você configurar em <strong>Todas as variações</strong> já é herdado automaticamente para PP, P, M, G, GG e XGG.
                    </p>
                  </div>
                </div>

                {/* Seletor de Escopo: Receita Base vs Variações */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Visualizando receita de:
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => { setRecipeScope('all'); setEditingRowSupplyId(null); }}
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
                      const hasOverride = currentProductRecipes.some((r) => r.variant_id === v.id);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => { setRecipeScope(v.id); setEditingRowSupplyId(null); }}
                          className={cn(
                            'cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-bold transition',
                            recipeScope === v.id
                              ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
                          )}
                        >
                          {label} {hasOverride ? '★' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Formulário para adicionar insumo */}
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
                      <SllField label={`Qtd p/ 1 un. ${addSupplyId && supplyMap[addSupplyId] ? `(${supplyMap[addSupplyId].unit})` : ''}`}>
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

                {/* Lista de Insumos (mostrando tanto os herdados quanto os personalizados da variação!) */}
                <div className="space-y-2">
                  <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                    {recipeScope === 'all'
                      ? 'Composição Base (herdada automaticamente por todos os tamanhos/variações)'
                      : 'Composição desta variação (clique no lápis para personalizar só este tamanho)'}
                  </p>

                  {effectiveRows.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400 dark:border-slate-700">
                      Nenhum insumo cadastrado ainda. Adicione acima em "Todas as variações" para preencher todos os tamanhos de uma vez.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {effectiveRows.map((row) => {
                        const sup = supplyMap[row.supply_id];
                        const isEditing = editingRowSupplyId === row.supply_id;
                        return (
                          <div
                            key={row.supply_id}
                            className={cn(
                              'flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs',
                              row.source === 'override'
                                ? 'border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)]/40'
                                : 'border-slate-200 dark:border-slate-700',
                            )}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-800 dark:text-white">{sup?.name || 'Insumo'}</span>

                              {isEditing ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <input
                                    autoFocus
                                    className={sllFieldCls + ' !h-7 !w-24 !py-0.5 font-mono !text-xs'}
                                    value={editingRowQty}
                                    onChange={(e) => setEditingRowQty(e.target.value)}
                                  />
                                  <span className="text-slate-500">{sup?.unit || 'un'}</span>
                                  <button
                                    type="button"
                                    disabled={recipeBusy}
                                    onClick={() => void handleSaveRowInline(row.supply_id)}
                                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[color:var(--sll-b-brand)] px-2.5 text-[11px] font-bold text-white"
                                  >
                                    <Check size={12} /> Salvar
                                  </button>
                                </div>
                              ) : (
                                <span className="font-mono text-slate-600 dark:text-slate-300">
                                  Consome <strong>{fmtQty(row.qty_required, sup?.unit || 'un')}</strong> / un.
                                </span>
                              )}

                              {recipeScope !== 'all' && (
                                row.source === 'override' ? (
                                  <span className="rounded-full bg-[color:var(--sll-b-brand)] px-2 py-0.5 text-[10px] font-bold text-white">
                                    Personalizado {row.base_qty ? `(Base: ${fmtQty(row.base_qty, sup?.unit || 'un')})` : ''}
                                  </span>
                                ) : (
                                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                    Herdado da base
                                  </span>
                                )
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-slate-500">
                                Custo: <strong>{brl((sup?.unit_cost || 0) * row.qty_required)}</strong>
                              </span>

                              {canEdit && !isEditing && (
                                <button
                                  type="button"
                                  title={recipeScope === 'all' ? 'Editar quantidade na base' : 'Personalizar quantidade só para esta variação'}
                                  onClick={() => {
                                    setEditingRowSupplyId(row.supply_id);
                                    setEditingRowQty(String(row.qty_required));
                                  }}
                                  className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] dark:hover:bg-slate-800"
                                >
                                  <Pencil size={14} />
                                </button>
                              )}

                              {canEdit && (recipeScope === 'all' || row.source === 'override') && (
                                <button
                                  type="button"
                                  title={row.source === 'override' ? 'Voltar para valor da base' : 'Remover da receita'}
                                  onClick={() => void handleRemoveOrRevertRow(row)}
                                  className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                >
                                  {row.source === 'override' ? <RotateCcw size={14} /> : <Trash2 size={14} />}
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
                          {s.supplier_name ? ` · Fornecedor principal: ${s.supplier_name}` : ''}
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

      {/* ==================== MODAL: CADASTRAR / EDITAR INSUMO + MÚLTIPLOS FORNECEDORES ==================== */}
      {supplyModalOpen && (
        <SllModal
          open
          size="lg"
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
          <div className="space-y-4">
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

              <SllField label={`Custo médio unitário (R$ por ${supplyForm.unit})`}>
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
            </div>

            {/* Seção: Múltiplos Fornecedores Cadastrados */}
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    Fornecedores deste Insumo (selecione do cadastro)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Você pode vincular mais de um fornecedor para comparar preços e prazos de reposição.
                  </p>
                </div>
                <Link
                  to="/dashboard/modules/gestor/fornecedores"
                  target="_blank"
                  className="inline-flex items-center gap-1 text-xs font-bold text-[color:var(--sll-b-brand)] hover:underline"
                >
                  Cadastrar novo fornecedor <ExternalLink size={12} />
                </Link>
              </div>

              {registeredSuppliers.length === 0 ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
                  Nenhum fornecedor cadastrado ainda em <strong>Cadastros → Fornecedores</strong>. Cadastre lá primeiro para vincular aqui.
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <select
                    className={sllFieldCls + ' min-w-[220px] flex-1'}
                    value={pickSupplierId}
                    onChange={(e) => setPickSupplierId(e.target.value)}
                  >
                    <option value="">Selecione um fornecedor cadastrado...</option>
                    {registeredSuppliers.map((sup) => (
                      <option key={sup.id} value={sup.id}>
                        {sup.name} {sup.document ? `(${maskDocument(sup.document)})` : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!pickSupplierId}
                    onClick={handleAddSupplierToSupply}
                    className={sllBtnGhost}
                  >
                    <Plus size={14} /> Vincular fornecedor
                  </button>
                </div>
              )}

              {supplyForm.suppliers.length > 0 && (
                <div className="space-y-2 pt-1">
                  {supplyForm.suppliers.map((link) => (
                    <div
                      key={link.supplier_id}
                      className="grid items-end gap-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/50 sm:grid-cols-12"
                    >
                      <div className="sm:col-span-4">
                        <p className="truncate text-xs font-extrabold text-slate-800 dark:text-white">
                          {link.supplier_name}
                        </p>
                        <button
                          type="button"
                          onClick={() => updateSupplierLink(link.supplier_id, { is_primary: true })}
                          className={cn(
                            'mt-1 inline-flex cursor-pointer items-center gap-1 text-[10px] font-bold',
                            link.is_primary ? 'text-[color:var(--sll-b-brand)]' : 'text-slate-400 hover:text-slate-600',
                          )}
                        >
                          <Star size={11} className={link.is_primary ? 'fill-current' : ''} />
                          {link.is_primary ? 'Fornecedor principal' : 'Definir como principal'}
                        </button>
                      </div>

                      <div className="sm:col-span-3">
                        <SllField label="Cód. no fornecedor">
                          <input
                            className={sllFieldCls + ' !h-8 font-mono !text-xs'}
                            placeholder="Opcional"
                            value={link.supplier_sku}
                            onChange={(e) => updateSupplierLink(link.supplier_id, { supplier_sku: e.target.value })}
                          />
                        </SllField>
                      </div>

                      <div className="sm:col-span-2">
                        <SllField label="Custo (R$)">
                          <input
                            className={sllFieldCls + ' !h-8 font-mono !text-xs'}
                            value={link.unit_cost}
                            onChange={(e) => updateSupplierLink(link.supplier_id, { unit_cost: Number(e.target.value.replace(',', '.')) || 0 })}
                          />
                        </SllField>
                      </div>

                      <div className="flex items-center gap-1 sm:col-span-3">
                        <SllField label="Prazo (dias)" className="flex-1">
                          <input
                            className={sllFieldCls + ' !h-8 font-mono !text-xs'}
                            value={link.lead_time_days}
                            onChange={(e) => updateSupplierLink(link.supplier_id, { lead_time_days: Number(e.target.value) || 0 })}
                          />
                        </SllField>
                        <button
                          type="button"
                          title="Desvincular fornecedor"
                          onClick={() => removeSupplierLink(link.supplier_id)}
                          className="mt-5 inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </SllModal>
      )}

      {/* ==================== MODAL: IMPORTAR / EXPORTAR PLANILHA CSV ==================== */}
      {sheetModalOpen && (
        <SllModal
          open
          size="lg"
          onOpenChange={(o) => { if (!o && !sheetBusy) setSheetModalOpen(false); }}
          title="Importar / Exportar Suprimentos por Planilha (CSV)"
          footer={
            <button type="button" className={sllBtnGhost} disabled={sheetBusy} onClick={() => setSheetModalOpen(false)}>
              Fechar
            </button>
          }
        >
          <div className="space-y-4">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSheetMode('supplies')}
                className={cn(
                  'cursor-pointer rounded-xl border px-4 py-2 text-xs font-bold transition',
                  sheetMode === 'supplies'
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                    : 'border-slate-200 dark:border-slate-700',
                )}
              >
                1. Planilha de Insumos & Estoque
              </button>
              <button
                type="button"
                onClick={() => setSheetMode('recipes')}
                className={cn(
                  'cursor-pointer rounded-xl border px-4 py-2 text-xs font-bold transition',
                  sheetMode === 'recipes'
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                    : 'border-slate-200 dark:border-slate-700',
                )}
              >
                2. Planilha de Fichas Técnicas (Receitas em Lote)
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-300">
              {sheetMode === 'supplies' ? (
                <>
                  <p className="font-bold text-slate-800 dark:text-white">Como funciona a planilha de Insumos:</p>
                  <p className="mt-1">
                    Baixe o modelo abaixo (se você já tiver insumos cadastrados, ele já vem preenchido para edição rápida), altere no Excel ou Google Sheets e salve como <strong>CSV (separado por ponto e vírgula)</strong>.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-bold text-slate-800 dark:text-white">Como funciona a planilha de Fichas Técnicas:</p>
                  <p className="mt-1">
                    Preencha <strong>sku_produto</strong>, deixe <strong>sku_variacao</strong> vazio para aplicar a todas as variações (receita base) ou informe o SKU específico (ex: tamanho XGG) para sobrescrever apenas aquela variação.
                  </p>
                </>
              )}

              <button type="button" onClick={handleDownloadTemplate} className={sllBtnGhost + ' mt-3 !py-1.5 !text-xs'}>
                <Download size={14} /> Baixar modelo CSV ({sheetMode === 'supplies' ? 'Insumos' : 'Fichas Técnicas'})
              </button>
            </div>

            <div>
              <input
                ref={csvFileRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => void handleImportCsvFile(e.target.files?.[0])}
              />
              <div
                onClick={() => !sheetBusy && csvFileRef.current?.click()}
                className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-white p-6 text-center transition hover:border-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]/30 dark:border-slate-700 dark:bg-slate-900/40"
              >
                {sheetBusy ? (
                  <Loader2 size={26} className="mb-2 animate-spin text-[color:var(--sll-b-brand)]" />
                ) : (
                  <Upload size={26} className="mb-2 text-[color:var(--sll-b-brand)]" />
                )}
                <p className="text-sm font-bold text-slate-800 dark:text-white">
                  {sheetBusy ? 'Processando planilha...' : 'Clique aqui para selecionar seu arquivo .CSV'}
                </p>
                <p className="mt-1 text-xs text-slate-400">Compatível com Excel, LibreOffice e Google Planilhas</p>
              </div>
            </div>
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
