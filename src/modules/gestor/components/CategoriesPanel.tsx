import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check, ChevronLeft, ChevronRight, Edit3, Link2, Loader2, Plus, Receipt, Search, Tag, Tags, X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { inputCls } from '@/components/products/Modal';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { flattenTree, listCategories } from '../services/catalogo';
import type { Category } from '../services/catalogo';
import CategoryChannelsDialog from './CategoryChannelsDialog';
import CategoryTagsDialog from './CategoryTagsDialog';
import CategoryTagPicker from './CategoryTagPicker';
import CreateCategoryModal from './CreateCategoryModal';
import FiscalRulesDialog from './FiscalRulesDialog';

const sb: any = supabase;
const parentOf = (c: Category) => ((c as any).parent_id ?? (c as any).parent ?? null) as string | null;

type StatusFilter = 'all' | 'active' | 'inactive';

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
  const [cats, setCats] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [pageSize, setPageSize] = useState(15);
  const [page, setPage] = useState(1);

  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [internalCreateOpen, setInternalCreateOpen] = useState(false);
  const [fiscalOpen, setFiscalOpen] = useState(false);
  const [tags, setTags] = useState<Record<string, string[]>>({});

  const createOpen = externalCreateOpen ?? internalCreateOpen;
  const setCreateOpen = (v: boolean) => {
    setInternalCreateOpen(v);
    onExternalCreateOpenChange?.(v);
  };

  const load = useCallback(async () => {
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
      setTags(
        Object.fromEntries(
          ((data || []) as any[]).map((r) => {
            const tagList: string[] = r.customer_tags?.length ? r.customer_tags : r.customer_tag ? [r.customer_tag] : [];
            return [r.id, tagList];
          }),
        ),
      );
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [storeId, onCountChange]);

  useEffect(() => {
    if (!lojaLoading) void load();
  }, [lojaLoading, load]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, pageSize]);

  const tree = useMemo(() => flattenTree(cats), [cats]);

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

  const withTag = useMemo(() => tree.filter(({ cat }) => (tags[cat.id] || []).length > 0).length, [tree, tags]);

  const allTags = useMemo(() => {
    const m = new Map<string, string>();
    Object.values(tags)
      .flat()
      .forEach((t) => {
        if (!m.has(t.toLowerCase())) m.set(t.toLowerCase(), t);
      });
    return Array.from(m.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [tags]);

  const setCatTags = async (id: string, list: string[]) => {
    if (!storeId) return;
    const prev = tags[id] ?? [];
    setTags((p) => ({ ...p, [id]: list }));
    const { error } = await sb.rpc('gestor_category_set_tags', { p_store: storeId, p_category: id, p_tags: list });
    if (error) {
      setTags((p) => ({ ...p, [id]: prev }));
      showError(error.message);
    }
  };

  const save = async (id: string | null, n: string, p: string | null, active: boolean) => {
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
      await load();
      return true;
    } catch (e) {
      showError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const rename = async (c: Category) => {
    if (!editName.trim()) return;
    if (await save(c.id, editName, parentOf(c), c.active)) setEditId(null);
  };

  const isSearching = search.trim().length > 0 || statusFilter !== 'all';

  return (
    <div
      className={
        embedded
          ? 'space-y-4'
          : 'space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] p-5 shadow-sm'
      }
    >
      {/* Barra de ações complementares */}
      {canEdit && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3">
          <div className="flex flex-wrap items-center gap-2">
            {!embedded && (
              <button type="button" onClick={() => setCreateOpen(true)} className={sllBtnPrimary}>
                <Plus size={15} /> Criar categoria
              </button>
            )}
            <button type="button" onClick={() => setLinkOpen(true)} className={sllBtnGhost}>
              <Link2 size={15} className="text-[color:var(--sll-b-brand)]" /> Vincular canais
            </button>
            <button type="button" onClick={() => setFiscalOpen(true)} className={sllBtnGhost}>
              <Receipt size={15} className="text-[color:var(--sll-b-brand)]" /> Regras fiscais
            </button>
            <button type="button" onClick={() => setTagsOpen(true)} className={sllBtnGhost}>
              <Tags size={15} className="text-[color:var(--sll-b-brand)]" /> Vincular tags
              <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-brand)]">
                {withTag}/{tree.length}
              </span>
            </button>
          </div>
          <p className="text-[11px] text-[color:var(--sll-b-tx-400)]">
            {tree.length} {tree.length === 1 ? 'categoria cadastrada' : 'categorias cadastradas'}
          </p>
        </div>
      )}

      {/* Filtros: busca, status e itens por página */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--sll-b-tx-400)]" />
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

      {/* Lista limpa de categorias */}
      {loading || lojaLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="animate-spin text-[color:var(--sll-b-brand)]" />
        </div>
      ) : pageItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[color:var(--sll-b-bd-200)] p-8 text-center">
          <p className="text-sm font-semibold text-[color:var(--sll-p-text)]">
            {tree.length === 0 ? 'Nenhuma categoria cadastrada ainda.' : 'Nenhuma categoria encontrada com esse filtro.'}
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
              className="flex flex-wrap items-center gap-2.5 px-4 py-2.5 transition hover:bg-[color:var(--sll-b-bg-100)]"
            >
              <div
                style={{ paddingLeft: isSearching ? 0 : depth * 20 }}
                className="flex min-w-[12rem] flex-1 items-center gap-2"
              >
                {!isSearching && depth > 0 && (
                  <span className="text-xs text-[color:var(--sll-b-tx-400)]">└</span>
                )}
                <Tag size={14} className="shrink-0 text-[color:var(--sll-b-brand)]" />
                {editId === cat.id ? (
                  <input
                    autoFocus
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void rename(cat);
                      if (e.key === 'Escape') setEditId(null);
                    }}
                    className={cn(inputCls, 'max-w-xs !py-1')}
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
                      <span className="ml-1.5 rounded-full bg-[color:var(--sll-b-bg-100)] px-2 py-0.5 text-[10px] font-medium text-[color:var(--sll-b-tx-400)]">
                        {(cat as any).products} prod.
                      </span>
                    )}
                  </span>
                )}
              </div>

              {editId !== cat.id && (
                <div className="shrink-0">
                  <CategoryTagPicker
                    value={tags[cat.id] || []}
                    allTags={allTags}
                    disabled={!canEdit}
                    onChange={(list) => void setCatTags(cat.id, list)}
                  />
                </div>
              )}

              {canEdit && (
                <div className="flex shrink-0 items-center gap-1.5">
                  {editId === cat.id ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void rename(cat)}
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
                    onClick={() => void save(cat.id, cat.name, parentOf(cat), !cat.active)}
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

      {/* Rodapé de paginação */}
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

      {fiscalOpen && storeId && (
        <FiscalRulesDialog
          storeId={storeId}
          canEdit={canEdit}
          onChanged={() => void load()}
          onClose={() => setFiscalOpen(false)}
        />
      )}
      {createOpen && storeId && (
        <CreateCategoryModal
          storeId={storeId}
          onCreated={() => void load()}
          onClose={() => setCreateOpen(false)}
        />
      )}
      {linkOpen && storeId && (
        <CategoryChannelsDialog
          storeId={storeId}
          onChanged={() => void load()}
          onClose={() => setLinkOpen(false)}
        />
      )}
      {tagsOpen && storeId && (
        <CategoryTagsDialog
          storeId={storeId}
          tree={tree}
          tags={tags}
          allTags={allTags}
          onSaved={() => void load()}
          onClose={() => setTagsOpen(false)}
        />
      )}
    </div>
  );
}
