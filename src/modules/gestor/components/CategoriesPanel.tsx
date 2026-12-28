import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, Check, ChevronLeft, ChevronRight, Edit3, Link2, Loader2, Pencil, Plus,
  Receipt, Save, Search, ShoppingBag, Store, Tag, Tags, Wand2, X,
} from 'lucide-react';
import type { ElementType } from 'react';
import { supabase } from '@/lib/supabase';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { inputCls } from '@/components/products/Modal';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { createCategory } from '@/shared/products/lookups';
import { flattenTree, listCategories } from '../services/catalogo';
import type { Category } from '../services/catalogo';
import { CHANNEL_META } from '../services/canais';
import {
  autoMapChannel, channelLabel, listChannelCategories, saveCategoryMap,
  type ChannelCategory,
} from '../services/categoryMap';
import {
  applyFiscalRules, listCategoryFiscal, listFiscalProfiles, saveFiscalProfile, setCategoryFiscal,
  type ApplyResult, type CategoryFiscalRow, type FiscalForm, type FiscalProfile,
} from '../services/fiscalRegras';
import CategoryTagPicker from './CategoryTagPicker';
import CreateCategoryModal from './CreateCategoryModal';

const sb: any = supabase;
const parentOf = (c: Category) => ((c as any).parent_id ?? (c as any).parent ?? null) as string | null;

type SubTab = 'lista' | 'canais' | 'fiscal' | 'tags';
type StatusFilter = 'all' | 'active' | 'inactive';

const NEW_CAT = '__new__';
const TYPE_OF: Record<string, 'ecommerce' | 'marketplace'> = {
  yampi: 'ecommerce',
  nuvemshop: 'ecommerce',
  shopify: 'ecommerce',
  mercadolivre: 'marketplace',
  tiktok: 'marketplace',
  amazon: 'marketplace',
  shopee: 'marketplace',
};
const typeOf = (c: string) => TYPE_OF[c] ?? 'ecommerce';
const CHANNEL_TYPES = {
  ecommerce: { label: 'Plataforma de e-commerce', Icon: ShoppingBag },
  marketplace: { label: 'Marketplace', Icon: Store },
} as const;
const LOGO_EXTS = ['svg', 'png', 'webp'];

const EMPTY_FISCAL: FiscalForm = { name: '', ncm: '', cest: '', cfop: '', description: '', active: true };
const digits = (s: string, n: number) => s.replace(/\D/g, '').slice(0, n);
const fmtNcm = (n: string) => n.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3');
const normStr = (s: string) => s.trim().toLowerCase();
const tagsKeyOf = (l: string[]) => l.map(normStr).sort().join('|');

function ChannelBadge({ c, wide }: { c: string; wide?: boolean }) {
  const [i, setI] = useState(0);
  const m = (CHANNEL_META as unknown as Record<string, { color: string; letter: string }>)[c];
  if (i < LOGO_EXTS.length) {
    return (
      <img
        src={`/assets/platforms/${c}.${LOGO_EXTS[i]}`}
        alt={channelLabel(c)}
        onError={() => setI(i + 1)}
        className={wide ? 'h-9 max-w-[160px] shrink-0 object-contain' : 'h-8 w-8 shrink-0 rounded-lg object-contain'}
      />
    );
  }
  return (
    <span className="flex items-center gap-3">
      <span
        style={m ? { backgroundColor: m.color } : undefined}
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-extrabold text-white',
          !m && 'bg-slate-400',
        )}
      >
        {m?.letter ?? c.charAt(0).toUpperCase()}
      </span>
      {wide && <span className="text-sm font-bold text-[color:var(--sll-p-text)]">{channelLabel(c)}</span>}
    </span>
  );
}

interface Props {
  canEdit: boolean;
  embedded?: boolean;
  externalCreateOpen?: boolean;
  onExternalCreateOpenChange?: (open: boolean) => void;
  onCountChange?: (count: number) => void;
}

export default function CategoriesPanel({
  canEdit,
  embedded = false,
  externalCreateOpen,
  onExternalCreateOpenChange,
  onCountChange,
}: Props) {
  const { storeId, loading: lojaLoading } = useLoja();
  const [subTab, setSubTab] = useState<SubTab>('lista');

  // Estado principal de categorias + tags
  const [cats, setCats] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [tags, setTags] = useState<Record<string, string[]>>({});

  // Sub-aba 1: Lista de Categorias
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [pageSize, setPageSize] = useState(15);
  const [page, setPage] = useState(1);
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [internalCreateOpen, setInternalCreateOpen] = useState(false);

  const createOpen = externalCreateOpen ?? internalCreateOpen;
  const setCreateOpen = (v: boolean) => {
    setInternalCreateOpen(v);
    onExternalCreateOpenChange?.(v);
  };

  // Sub-aba 2: Vincular Canais
  const [chRows, setChRows] = useState<ChannelCategory[]>([]);
  const [chLoading, setChLoading] = useState(false);
  const [chStep, setChStep] = useState<'type' | 'channel' | 'map'>('type');
  const [chType, setChType] = useState<'ecommerce' | 'marketplace'>('ecommerce');
  const [chSelected, setChSelected] = useState('');
  const [chSearch, setChSearch] = useState('');
  const [chBusy, setChBusy] = useState<string | null>(null);

  // Sub-aba 3: Regras Fiscais
  const [fiscalMode, setFiscalMode] = useState<'cats' | 'rules'>('cats');
  const [fiscalProfiles, setFiscalProfiles] = useState<FiscalProfile[]>([]);
  const [fiscalRows, setFiscalRows] = useState<CategoryFiscalRow[]>([]);
  const [fiscalLoading, setFiscalLoading] = useState(false);
  const [fiscalBusy, setFiscalBusy] = useState<string | null>(null);
  const [fiscalForm, setFiscalForm] = useState<FiscalForm | null>(null);
  const [fiscalEditId, setFiscalEditId] = useState<string | null>(null);
  const [fiscalResult, setFiscalResult] = useState<ApplyResult | null>(null);

  // Sub-aba 4: Vincular Tags
  const [tagDrafts, setTagDrafts] = useState<Record<string, string[]>>({});
  const [tagSearch, setTagSearch] = useState('');
  const [tagSaving, setTagSaving] = useState(false);

  const loadCategoriesAndTags = useCallback(async () => {
    if (!storeId) {
      setLoading(false);
      return;
    }
    try {
      const list = await listCategories(storeId);
      setCats(list);
      onCountChange?.(list.length);

      const { data } = await sb
        .from('product_categories')
        .select('id, customer_tag, customer_tags')
        .eq('store_id', storeId);

      const loadedTags = Object.fromEntries(
        ((data || []) as any[]).map((r) => {
          const tagList: string[] = r.customer_tags?.length ? r.customer_tags : r.customer_tag ? [r.customer_tag] : [];
          return [r.id, tagList];
        }),
      );
      setTags(loadedTags);
      setTagDrafts(loadedTags);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [storeId, onCountChange]);

  const loadChannelsData = useCallback(async () => {
    if (!storeId) return;
    setChLoading(true);
    try {
      setChRows(await listChannelCategories(storeId));
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setChLoading(false);
    }
  }, [storeId]);

  const loadFiscalData = useCallback(async () => {
    if (!storeId) return;
    setFiscalLoading(true);
    try {
      const [p, r] = await Promise.all([listFiscalProfiles(storeId), listCategoryFiscal(storeId)]);
      setFiscalProfiles(p);
      setFiscalRows(r);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setFiscalLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    if (!lojaLoading) void loadCategoriesAndTags();
  }, [lojaLoading, loadCategoriesAndTags]);

  useEffect(() => {
    if (!storeId || lojaLoading) return;
    if (subTab === 'canais') void loadChannelsData();
    if (subTab === 'fiscal') void loadFiscalData();
  }, [subTab, storeId, lojaLoading, loadChannelsData, loadFiscalData]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, pageSize]);

  const tree = useMemo(() => flattenTree(cats), [cats]);
  const activeTree = useMemo(() => flattenTree(cats.filter((c) => c.active)), [cats]);

  const filteredTree = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tree.filter(({ cat }) => {
      if (statusFilter === 'active' && !cat.active) return false;
      if (statusFilter === 'inactive' && cat.active) return false;
      if (q && !cat.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tree, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredTree.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredTree.slice((safePage - 1) * pageSize, safePage * pageSize);
  const isSearching = search.trim().length > 0 || statusFilter !== 'all';

  const saveCategory = async (id: string | null, n: string, p: string | null, active: boolean) => {
    if (!storeId) return false;
    setBusy(true);
    try {
      const { error } = await sb.rpc('gestor_category_save', {
        p_store: storeId,
        p_name: n.trim(),
        p_id: id,
        p_parent: p,
        p_active: active,
      });
      if (error) throw new Error(error.message);
      showSuccess(id ? 'Categoria atualizada.' : 'Categoria salva.');
      await loadCategoriesAndTags();
      return true;
    } catch (e) {
      showError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const renameCategory = async (c: Category) => {
    if (!editName.trim()) return;
    if (await saveCategory(c.id, editName, parentOf(c), c.active)) setEditId(null);
  };

  // --- Dados computados: Vincular Canais ---
  const chChannels = useMemo(() => Array.from(new Set(chRows.map((r) => r.channel))), [chRows]);
  const chTypes = useMemo(() => Array.from(new Set(chChannels.map(typeOf))), [chChannels]);
  const chTypeChannels = useMemo(() => chChannels.filter((c) => typeOf(c) === chType), [chChannels, chType]);
  const chFilteredList = useMemo(() => {
    const q = chSearch.trim().toLowerCase();
    return chRows.filter((r) => r.channel === chSelected && (!q || r.external_name.toLowerCase().includes(q)));
  }, [chRows, chSelected, chSearch]);
  const chTotal = useMemo(() => chRows.filter((r) => r.channel === chSelected), [chRows, chSelected]);
  const chPending = chTotal.filter((r) => !r.category_id).length;

  const chooseChannelMap = async (r: ChannelCategory, value: string) => {
    if (!storeId) return;
    const key = r.channel + r.external_name;
    setChBusy(key);
    try {
      let id: string | null = value || null;
      if (value === NEW_CAT) id = await createCategory(storeId, r.external_name);
      const n = await saveCategoryMap(storeId, r.channel, r.external_name, id);
      showSuccess(id ? `Vinculada. ${n} produto(s) atualizado(s).` : 'Vínculo removido.');
      await Promise.all([loadChannelsData(), loadCategoriesAndTags()]);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setChBusy(null);
    }
  };

  const autoMapSelectedChannel = async () => {
    if (!storeId) return;
    setChBusy('auto');
    try {
      const n = await autoMapChannel(storeId, chSelected);
      showSuccess(n ? `${n} categoria(s) vinculada(s) pelo nome.` : 'Nada novo para vincular pelo nome.');
      await Promise.all([loadChannelsData(), loadCategoriesAndTags()]);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setChBusy(null);
    }
  };

  // --- Dados computados: Regras Fiscais ---
  const fiscalById = useMemo(() => new Map(fiscalRows.map((r) => [r.id, r])), [fiscalRows]);
  const profileById = useMemo(() => new Map(fiscalProfiles.map((p) => [p.id, p])), [fiscalProfiles]);
  const activeProfiles = fiscalProfiles.filter((p) => p.active);

  const inheritedProfile = (id: string): FiscalProfile | null => {
    let cur = fiscalById.get(id)?.parent_id ?? null;
    for (let i = 0; cur && i < 10; i++) {
      const r = fiscalById.get(cur);
      const p = r?.fiscal_profile_id ? profileById.get(r.fiscal_profile_id) : undefined;
      if (p && p.active) return p;
      cur = r?.parent_id ?? null;
    }
    return null;
  };

  const chooseCategoryFiscal = async (catId: string, value: string) => {
    if (!storeId) return;
    setFiscalBusy(catId);
    try {
      await setCategoryFiscal(storeId, catId, value || null);
      setFiscalRows((prev) => prev.map((r) => (r.id === catId ? { ...r, fiscal_profile_id: value || null } : r)));
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setFiscalBusy(null);
    }
  };

  const openFiscalForm = (p?: FiscalProfile) => {
    setFiscalEditId(p?.id ?? null);
    setFiscalForm(
      p
        ? { name: p.name, ncm: p.ncm, cest: p.cest ?? '', cfop: p.cfop ?? '', description: p.description ?? '', active: p.active }
        : { ...EMPTY_FISCAL },
    );
  };

  const saveFiscal = async () => {
    if (!storeId || !fiscalForm) return;
    if (!fiscalForm.name.trim()) { showError('Informe o nome da regra.'); return; }
    if (fiscalForm.ncm.length !== 8) { showError('NCM deve ter 8 dígitos.'); return; }
    if (fiscalForm.cest && fiscalForm.cest.length !== 7) { showError('CEST deve ter 7 dígitos.'); return; }
    if (fiscalForm.cfop && fiscalForm.cfop.length !== 4) { showError('CFOP deve ter 4 dígitos.'); return; }
    setFiscalBusy('form');
    try {
      await saveFiscalProfile(storeId, fiscalEditId, fiscalForm);
      showSuccess('Regra fiscal salva.');
      setFiscalForm(null);
      await loadFiscalData();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setFiscalBusy(null);
    }
  };

  const applyFiscalAll = async () => {
    if (!storeId) return;
    setFiscalBusy('apply');
    try {
      const r = await applyFiscalRules(storeId);
      setFiscalResult(r);
      showSuccess(`${r.produtos_preenchidos} produto(s) preenchido(s).`);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setFiscalBusy(null);
    }
  };

  // --- Dados computados: Vincular Tags ---
  const withTagCount = useMemo(() => tree.filter(({ cat }) => (tags[cat.id] || []).length > 0).length, [tree, tags]);
  const changedTagCats = useMemo(
    () => tree.filter(({ cat }) => tagsKeyOf(tagDrafts[cat.id] || []) !== tagsKeyOf(tags[cat.id] || [])),
    [tree, tagDrafts, tags],
  );
  const tagPool = useMemo(() => {
    const m = new Map<string, string>();
    [...Object.values(tags).flat(), ...Object.values(tagDrafts).flat()].forEach((t) => {
      if (!m.has(normStr(t))) m.set(normStr(t), t);
    });
    return Array.from(m.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [tags, tagDrafts]);
  const tagFilteredTree = useMemo(() => {
    const q = normStr(tagSearch);
    return q ? tree.filter(({ cat }) => normStr(cat.name).includes(q)) : tree;
  }, [tree, tagSearch]);

  const saveAllTags = async () => {
    if (!storeId || changedTagCats.length === 0) return;
    setTagSaving(true);
    const failed: string[] = [];
    let ok = 0;
    for (const { cat } of changedTagCats) {
      const { error } = await sb.rpc('gestor_category_set_tags', {
        p_store: storeId,
        p_category: cat.id,
        p_tags: tagDrafts[cat.id] || [],
      });
      if (error) failed.push(`${cat.name}: ${error.message}`);
      else ok++;
    }
    setTagSaving(false);
    await loadCategoriesAndTags();
    if (ok) showSuccess(`${ok} categoria(s) atualizada(s).`);
    if (failed.length) showError(failed.slice(0, 2).join(' | '));
  };

  const subTabs: { key: SubTab; label: string; icon: ElementType; badge?: string }[] = [
    { key: 'lista', label: 'Categorias', icon: Tag, badge: String(tree.length) },
    { key: 'canais', label: 'Vincular canais', icon: Link2 },
    { key: 'fiscal', label: 'Regras fiscais', icon: Receipt },
    { key: 'tags', label: 'Vincular tags', icon: Tags, badge: `${withTagCount}/${tree.length}` },
  ];

  return (
    <div
      className={
        embedded
          ? 'space-y-4'
          : 'space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] p-5 shadow-sm'
      }
    >
      {/* Sub-abas horizontais limpas */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--sll-b-bd-200)] pb-3">
        <div className="flex flex-wrap gap-1.5">
          {subTabs.map((st) => {
            const Icon = st.icon;
            const active = subTab === st.key;
            return (
              <button
                key={st.key}
                type="button"
                onClick={() => setSubTab(st.key)}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition',
                  active
                    ? 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)] ring-1 ring-[color:var(--sll-b-brand-border)]'
                    : 'text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-b-bg-100)] hover:text-[color:var(--sll-p-text)]',
                )}
              >
                <Icon size={14} />
                <span>{st.label}</span>
                {st.badge && (
                  <span className="rounded-full bg-[color:var(--sll-b-bg-0)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-tx-400)]">
                    {st.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {!embedded && subTab === 'lista' && canEdit && (
          <button type="button" onClick={() => setCreateOpen(true)} className={sllBtnPrimary}>
            <Plus size={15} /> Nova categoria
          </button>
        )}
      </div>

      {/* ==================== SUB-ABA 1: LISTA DE CATEGORIAS ==================== */}
      {subTab === 'lista' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--sll-b-tx-400)]"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar categoria pelo nome..."
                className={cn(inputCls, 'pl-9 pr-8')}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  title="Limpar busca"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-[color:var(--sll-b-tx-400)] hover:text-[color:var(--sll-p-text)]"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-1 text-xs font-semibold">
                {(
                  [
                    { k: 'all', label: 'Todas' },
                    { k: 'active', label: 'Ativas' },
                    { k: 'inactive', label: 'Inativas' },
                  ] as { k: StatusFilter; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.k}
                    type="button"
                    onClick={() => setStatusFilter(opt.k)}
                    className={cn(
                      'cursor-pointer rounded-lg px-3 py-1 transition',
                      statusFilter === opt.k
                        ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm'
                        : 'text-[color:var(--sll-b-tx-400)] hover:text-[color:var(--sll-p-text)]',
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                title="Itens por página"
                className={cn(inputCls, '!w-auto cursor-pointer !py-2 !text-xs')}
              >
                <option value={15}>15 / pág.</option>
                <option value={30}>30 / pág.</option>
                <option value={50}>50 / pág.</option>
              </select>
            </div>
          </div>

          {loading || lojaLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="animate-spin text-[color:var(--sll-b-brand)]" />
            </div>
          ) : pageItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[color:var(--sll-b-bd-200)] p-8 text-center">
              <p className="text-sm font-semibold text-[color:var(--sll-p-text)]">
                {tree.length === 0
                  ? 'Nenhuma categoria cadastrada ainda.'
                  : 'Nenhuma categoria encontrada com esse filtro.'}
              </p>
              {tree.length === 0 && canEdit && (
                <button type="button" onClick={() => setCreateOpen(true)} className={cn(sllBtnPrimary, 'mt-3')}>
                  <Plus size={15} /> Criar primeira categoria
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-[color:var(--sll-b-bd-200)] overflow-hidden rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)]">
              {pageItems.map(({ cat, depth }) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 transition hover:bg-[color:var(--sll-b-bg-100)]"
                >
                  <div
                    style={{ paddingLeft: isSearching ? 0 : depth * 20 }}
                    className="flex min-w-0 flex-1 items-center gap-2"
                  >
                    {!isSearching && depth > 0 && <span className="text-xs text-[color:var(--sll-b-tx-400)]">└</span>}
                    <Tag size={14} className="shrink-0 text-[color:var(--sll-b-brand)]" />
                    {editId === cat.id ? (
                      <input
                        autoFocus
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void renameCategory(cat);
                          if (e.key === 'Escape') setEditId(null);
                        }}
                        className={cn(inputCls, 'max-w-sm !py-1')}
                      />
                    ) : (
                      <span
                        className={cn(
                          'truncate text-sm font-semibold',
                          cat.active ? 'text-[color:var(--sll-p-text)]' : 'text-[color:var(--sll-b-tx-400)] line-through',
                        )}
                      >
                        {cat.name}
                        {typeof (cat as any).products === 'number' && (
                          <span className="ml-2 rounded-full bg-[color:var(--sll-b-bg-100)] px-2 py-0.5 text-[10px] font-medium text-[color:var(--sll-b-tx-400)]">
                            {(cat as any).products} prod.
                          </span>
                        )}
                      </span>
                    )}
                  </div>

                  {canEdit && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      {editId === cat.id ? (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void renameCategory(cat)}
                            title="Salvar nome"
                            className="cursor-pointer rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50"
                          >
                            <Check size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditId(null)}
                            title="Cancelar"
                            className="cursor-pointer rounded-lg p-1.5 text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-b-bg-100)]"
                          >
                            <X size={15} />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditId(cat.id);
                            setEditName(cat.name);
                          }}
                          title="Renomear"
                          className="cursor-pointer rounded-lg p-1.5 text-[color:var(--sll-b-tx-400)] transition hover:bg-[color:var(--sll-b-bg-100)] hover:text-[color:var(--sll-b-brand)]"
                        >
                          <Edit3 size={14} />
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void saveCategory(cat.id, cat.name, parentOf(cat), !cat.active)}
                        className={cn(
                          'cursor-pointer rounded-lg border px-2.5 py-1 text-[10px] font-bold uppercase transition',
                          cat.active
                            ? 'border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                            : 'border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-800/40 dark:bg-rose-950/30 dark:text-rose-400',
                        )}
                      >
                        {cat.active ? 'Ativa' : 'Inativa'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[color:var(--sll-b-tx-400)]">
              <span>
                Mostrando {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredTree.length)} de{' '}
                {filteredTree.length} categorias
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] px-2.5 py-1 font-semibold text-[color:var(--sll-p-text)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft size={14} /> Anterior
                </button>
                <span className="px-2 font-semibold text-[color:var(--sll-p-text)]">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] px-2.5 py-1 font-semibold text-[color:var(--sll-p-text)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Próxima <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== SUB-ABA 2: VINCULAR CANAIS ==================== */}
      {subTab === 'canais' && (
        <div className="space-y-4">
          {chLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="animate-spin text-[color:var(--sll-b-brand)]" />
            </div>
          ) : chRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[color:var(--sll-b-bd-200)] p-8 text-center">
              <p className="text-sm font-semibold text-[color:var(--sll-p-text)]">
                Nenhuma categoria de canal importada ainda.
              </p>
              <p className="mt-1 text-xs text-[color:var(--sll-b-tx-400)]">
                Importe produtos de uma plataforma ou marketplace (como Yampi, Mercado Livre ou Shopee) para vincular suas categorias aqui.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2">
                {chStep !== 'type' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (chStep === 'map') {
                        setChStep('channel');
                        setChSearch('');
                      } else {
                        setChStep('type');
                      }
                    }}
                    className="cursor-pointer rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-1.5 text-[color:var(--sll-b-tx-400)] hover:text-[color:var(--sll-p-text)]"
                  >
                    <ArrowLeft size={15} />
                  </button>
                )}
                <span className="text-xs font-bold text-[color:var(--sll-p-text)]">
                  {chStep === 'type'
                    ? '1. Escolha o tipo de canal'
                    : chStep === 'channel'
                      ? `2. ${CHANNEL_TYPES[chType].label}`
                      : `${CHANNEL_TYPES[chType].label} › ${channelLabel(chSelected)}`}
                </span>
              </div>

              {chStep === 'type' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {chTypes.map((t) => {
                    const { label, Icon } = CHANNEL_TYPES[t];
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setChType(t);
                          setChStep('channel');
                        }}
                        className="flex cursor-pointer items-center gap-3 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] p-4 text-left transition hover:border-[color:var(--sll-b-brand)]"
                      >
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
                          <Icon size={20} />
                        </span>
                        <span className="flex-1 text-sm font-bold text-[color:var(--sll-p-text)]">{label}</span>
                        <ChevronRight size={16} className="text-[color:var(--sll-b-tx-400)]" />
                      </button>
                    );
                  })}
                </div>
              )}

              {chStep === 'channel' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {chTypeChannels.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setChSelected(c);
                        setChStep('map');
                      }}
                      className="flex cursor-pointer items-center gap-3 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] p-4 text-left transition hover:border-[color:var(--sll-b-brand)]"
                    >
                      <ChannelBadge c={c} wide />
                      <span className="flex-1" />
                      <ChevronRight size={16} className="text-[color:var(--sll-b-tx-400)]" />
                    </button>
                  ))}
                </div>
              )}

              {chStep === 'map' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[200px] flex-1">
                      <Search
                        size={15}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--sll-b-tx-400)]"
                      />
                      <input
                        value={chSearch}
                        onChange={(e) => setChSearch(e.target.value)}
                        placeholder="Buscar categoria do canal..."
                        className={cn(inputCls, 'pl-9')}
                      />
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={chBusy !== null}
                        onClick={() => void autoMapSelectedChannel()}
                        className={sllBtnGhost}
                      >
                        {chBusy === 'auto' ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : (
                          <Wand2 size={15} className="text-[color:var(--sll-b-brand)]" />
                        )}
                        Vincular pelo nome
                      </button>
                    )}
                  </div>

                  <p className="text-xs text-[color:var(--sll-b-tx-400)]">
                    {chTotal.length} categoria(s) em {channelLabel(chSelected)} ·{' '}
                    {chPending > 0 ? `${chPending} sem vínculo` : 'todas vinculadas'}.
                  </p>

                  <div className="overflow-hidden rounded-xl border border-[color:var(--sll-b-bd-200)]">
                    <table className="w-full table-fixed text-left text-xs">
                      <colgroup>
                        <col className="w-[42%]" />
                        <col className="w-16" />
                        <col />
                      </colgroup>
                      <thead className="bg-[color:var(--sll-b-bg-100)]">
                        <tr className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--sll-b-tx-400)]">
                          <th className="px-3.5 py-2.5">Categoria na {channelLabel(chSelected)}</th>
                          <th className="px-2 py-2.5 text-center">Prod.</th>
                          <th className="px-3.5 py-2.5">Categoria no Gestor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)]">
                        {chFilteredList.map((r) => (
                          <tr key={r.channel + r.external_name} className="align-middle">
                            <td className="break-words px-3.5 py-2.5 font-semibold text-[color:var(--sll-p-text)]">
                              {r.external_name}
                            </td>
                            <td className="px-2 py-2.5 text-center font-mono text-[color:var(--sll-b-tx-400)]">
                              {r.products}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="flex items-center gap-2">
                                <select
                                  value={r.category_id ?? ''}
                                  disabled={!canEdit || chBusy !== null}
                                  onChange={(e) => void chooseChannelMap(r, e.target.value)}
                                  className={cn(
                                    inputCls,
                                    'cursor-pointer !py-1.5 !text-xs',
                                    !r.category_id && 'border-amber-400',
                                  )}
                                >
                                  <option value="">Sem vínculo</option>
                                  <option value={NEW_CAT}>+ Criar "{r.external_name}" no Gestor</option>
                                  {activeTree.map(({ cat, depth }) => (
                                    <option key={cat.id} value={cat.id}>
                                      {`${'— '.repeat(depth)}${cat.name}`}
                                    </option>
                                  ))}
                                </select>
                                {chBusy === r.channel + r.external_name && (
                                  <Loader2 size={14} className="shrink-0 animate-spin text-[color:var(--sll-b-brand)]" />
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                        {chFilteredList.length === 0 && (
                          <tr>
                            <td colSpan={3} className="px-3 py-8 text-center text-[color:var(--sll-b-tx-400)]">
                              Nenhuma categoria encontrada.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ==================== SUB-ABA 3: REGRAS FISCAIS ==================== */}
      {subTab === 'fiscal' && (
        <div className="space-y-4">
          {fiscalLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="animate-spin text-[color:var(--sll-b-brand)]" />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-1 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setFiscalMode('cats')}
                    className={cn(
                      'cursor-pointer rounded-lg px-3 py-1.5 transition',
                      fiscalMode === 'cats'
                        ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm'
                        : 'text-[color:var(--sll-b-tx-400)] hover:text-[color:var(--sll-p-text)]',
                    )}
                  >
                    Vincular às categorias
                  </button>
                  <button
                    type="button"
                    onClick={() => setFiscalMode('rules')}
                    className={cn(
                      'cursor-pointer rounded-lg px-3 py-1.5 transition',
                      fiscalMode === 'rules'
                        ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm'
                        : 'text-[color:var(--sll-b-tx-400)] hover:text-[color:var(--sll-p-text)]',
                    )}
                  >
                    Cadastro de regras ({fiscalProfiles.length})
                  </button>
                </div>

                {canEdit && (
                  <button
                    type="button"
                    disabled={fiscalBusy !== null}
                    onClick={() => void applyFiscalAll()}
                    className={sllBtnGhost}
                  >
                    {fiscalBusy === 'apply' ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Wand2 size={15} className="text-[color:var(--sll-b-brand)]" />
                    )}
                    Aplicar regras aos produtos
                  </button>
                )}
              </div>

              {fiscalResult && (
                <div className="rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3 text-xs text-[color:var(--sll-p-text)]">
                  <b>{fiscalResult.produtos_preenchidos}</b> produto(s) preenchido(s) ·{' '}
                  <b>{fiscalResult.produtos_sem_ncm}</b> ainda sem NCM ({fiscalResult.variacoes_sem_ncm} variações) ·{' '}
                  <b>{fiscalResult.produtos_sem_categoria}</b> sem categoria.
                </div>
              )}

              {fiscalMode === 'cats' && (
                <div className="space-y-3">
                  <p className="text-xs text-[color:var(--sll-b-tx-400)]">
                    Categoria sem regra própria herda automaticamente a da categoria pai. Produtos que já possuem NCM não são sobrescritos.
                  </p>
                  {tree.length === 0 ? (
                    <p className="rounded-2xl border border-dashed border-[color:var(--sll-b-bd-200)] p-8 text-center text-sm text-[color:var(--sll-b-tx-400)]">
                      Nenhuma categoria cadastrada.
                    </p>
                  ) : (
                    <div className="divide-y divide-[color:var(--sll-b-bd-200)] overflow-hidden rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)]">
                      {tree.map(({ cat, depth }) => {
                        const own = fiscalById.get(cat.id)?.fiscal_profile_id ?? '';
                        const inh = own ? null : inheritedProfile(cat.id);
                        return (
                          <div key={cat.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                            <span
                              style={{ paddingLeft: depth * 20 }}
                              className="min-w-[10rem] flex-1 break-words text-sm font-semibold text-[color:var(--sll-p-text)]"
                            >
                              {depth > 0 && <span className="mr-1.5 text-xs text-[color:var(--sll-b-tx-400)]">└</span>}
                              {cat.name}
                            </span>
                            <div className="flex items-center gap-2">
                              <select
                                value={own}
                                disabled={!canEdit || fiscalBusy !== null}
                                onChange={(e) => void chooseCategoryFiscal(cat.id, e.target.value)}
                                className={cn(inputCls, '!w-64 cursor-pointer !py-1.5 !text-xs')}
                              >
                                <option value="">{inh ? `Herdar do pai: ${inh.name}` : 'Sem regra'}</option>
                                {activeProfiles.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} · {fmtNcm(p.ncm)}
                                  </option>
                                ))}
                              </select>
                              {fiscalBusy === cat.id && (
                                <Loader2 size={14} className="animate-spin text-[color:var(--sll-b-brand)]" />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {fiscalMode === 'rules' && (
                <div className="space-y-3">
                  {canEdit && !fiscalForm && (
                    <div>
                      <button type="button" onClick={() => openFiscalForm()} className={sllBtnPrimary}>
                        <Plus size={15} /> Nova regra fiscal
                      </button>
                    </div>
                  )}

                  {fiscalForm && (
                    <div className="space-y-3 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-bg-100)] p-4">
                      <div className="grid gap-3 sm:grid-cols-4">
                        <label className="block text-xs font-bold text-[color:var(--sll-p-text)] sm:col-span-4">
                          Nome da regra *
                          <input
                            className={cn(inputCls, 'mt-1 font-normal')}
                            value={fiscalForm.name}
                            placeholder="Ex.: Vestuário feminino"
                            onChange={(e) => setFiscalForm({ ...fiscalForm, name: e.target.value })}
                          />
                        </label>
                        <label className="block text-xs font-bold text-[color:var(--sll-p-text)]">
                          NCM * (8 dígitos — código do tipo do produto na nota fiscal)
                          <input
                            className={cn(inputCls, 'mt-1 font-mono font-normal')}
                            inputMode="numeric"
                            value={fiscalForm.ncm}
                            onChange={(e) => setFiscalForm({ ...fiscalForm, ncm: digits(e.target.value, 8) })}
                          />
                        </label>
                        <label className="block text-xs font-bold text-[color:var(--sll-p-text)]">
                          CEST (7 dígitos — opcional, só para produtos com substituição tributária)
                          <input
                            className={cn(inputCls, 'mt-1 font-mono font-normal')}
                            inputMode="numeric"
                            value={fiscalForm.cest}
                            onChange={(e) => setFiscalForm({ ...fiscalForm, cest: digits(e.target.value, 7) })}
                          />
                        </label>
                        <label className="block text-xs font-bold text-[color:var(--sll-p-text)]">
                          CFOP (4 dígitos)
                          <input
                            className={cn(inputCls, 'mt-1 font-mono font-normal')}
                            inputMode="numeric"
                            value={fiscalForm.cfop}
                            onChange={(e) => setFiscalForm({ ...fiscalForm, cfop: digits(e.target.value, 4) })}
                          />
                        </label>
                        <label className="flex items-end gap-2 pb-2 text-xs font-bold text-[color:var(--sll-p-text)]">
                          <input
                            type="checkbox"
                            className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                            checked={fiscalForm.active}
                            onChange={(e) => setFiscalForm({ ...fiscalForm, active: e.target.checked })}
                          />
                          Ativa
                        </label>
                        <label className="block text-xs font-bold text-[color:var(--sll-p-text)] sm:col-span-4">
                          Descrição
                          <input
                            className={cn(inputCls, 'mt-1 font-normal')}
                            value={fiscalForm.description}
                            onChange={(e) => setFiscalForm({ ...fiscalForm, description: e.target.value })}
                          />
                        </label>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          disabled={fiscalBusy !== null}
                          onClick={() => setFiscalForm(null)}
                          className={sllBtnGhost}
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={fiscalBusy !== null}
                          onClick={() => void saveFiscal()}
                          className={sllBtnPrimary}
                        >
                          {fiscalBusy === 'form' && <Loader2 size={15} className="animate-spin" />}
                          Salvar regra
                        </button>
                      </div>
                    </div>
                  )}

                  {fiscalProfiles.length === 0 ? (
                    <p className="rounded-2xl border border-dashed border-[color:var(--sll-b-bd-200)] p-8 text-center text-sm text-[color:var(--sll-b-tx-400)]">
                      Nenhuma regra fiscal cadastrada.
                    </p>
                  ) : (
                    <div className="divide-y divide-[color:var(--sll-b-bd-200)] overflow-hidden rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)]">
                      {fiscalProfiles.map((p) => (
                        <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3">
                          <div className="min-w-0 flex-1">
                            <p
                              className={cn(
                                'truncate text-sm font-bold text-[color:var(--sll-p-text)]',
                                !p.active && 'text-[color:var(--sll-b-tx-400)] line-through',
                              )}
                            >
                              {p.name}
                            </p>
                            <p className="text-xs text-[color:var(--sll-b-tx-400)]">
                              NCM {fmtNcm(p.ncm)}
                              {p.cest ? ` · CEST ${p.cest}` : ''}
                              {p.cfop ? ` · CFOP ${p.cfop}` : ''} · {p.categories} categoria(s)
                            </p>
                          </div>
                          {canEdit && (
                            <button
                              type="button"
                              title="Editar"
                              onClick={() => openFiscalForm(p)}
                              className="cursor-pointer rounded-lg p-1.5 text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-b-bg-100)] hover:text-[color:var(--sll-b-brand)]"
                            >
                              <Pencil size={15} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ==================== SUB-ABA 4: VINCULAR TAGS ==================== */}
      {subTab === 'tags' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--sll-b-tx-400)]"
              />
              <input
                value={tagSearch}
                onChange={(e) => setTagSearch(e.target.value)}
                placeholder="Buscar categoria para vincular tags..."
                className={cn(inputCls, 'pl-9')}
              />
            </div>

            {canEdit && (
              <div className="flex items-center gap-2">
                {changedTagCats.length > 0 && (
                  <span className="text-xs font-semibold text-amber-600">
                    {changedTagCats.length} alteração(ões) pendente(s)
                  </span>
                )}
                <button
                  type="button"
                  disabled={tagSaving || changedTagCats.length === 0}
                  onClick={() => void saveAllTags()}
                  className={sllBtnPrimary}
                >
                  {tagSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                  Salvar tags{changedTagCats.length > 0 ? ` (${changedTagCats.length})` : ''}
                </button>
              </div>
            )}
          </div>

          <p className="text-xs text-[color:var(--sll-b-tx-400)]">
            Defina tags de segmentação para cada categoria. Clientes que comprarem produtos dessas categorias recebem automaticamente essas tags no CRM.
          </p>

          {tagFilteredTree.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-[color:var(--sll-b-bd-200)] p-8 text-center text-sm text-[color:var(--sll-b-tx-400)]">
              Nenhuma categoria encontrada.
            </p>
          ) : (
            <div className="divide-y divide-[color:var(--sll-b-bd-200)] overflow-hidden rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)]">
              {tagFilteredTree.map(({ cat, depth }) => {
                const dirty = tagsKeyOf(tagDrafts[cat.id] || []) !== tagsKeyOf(tags[cat.id] || []);
                return (
                  <div
                    key={cat.id}
                    className={cn(
                      'flex flex-wrap items-center justify-between gap-3 px-4 py-2.5',
                      dirty && 'bg-amber-50/60 dark:bg-amber-950/15',
                    )}
                  >
                    <span
                      style={{ paddingLeft: tagSearch.trim() ? 0 : depth * 20 }}
                      className={cn(
                        'min-w-[10rem] flex-1 break-words text-sm font-semibold',
                        cat.active ? 'text-[color:var(--sll-p-text)]' : 'text-[color:var(--sll-b-tx-400)] line-through',
                      )}
                    >
                      {!tagSearch.trim() && depth > 0 && (
                        <span className="mr-1.5 text-xs text-[color:var(--sll-b-tx-400)]">└</span>
                      )}
                      {cat.name}
                    </span>
                    <CategoryTagPicker
                      value={tagDrafts[cat.id] || []}
                      allTags={tagPool}
                      disabled={!canEdit || tagSaving}
                      onChange={(l) => setTagDrafts((p) => ({ ...p, [cat.id]: l }))}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {createOpen && storeId && (
        <CreateCategoryModal
          storeId={storeId}
          onCreated={() => void loadCategoriesAndTags()}
          onClose={() => setCreateOpen(false)}
        />
      )}
    </div>
  );
}


