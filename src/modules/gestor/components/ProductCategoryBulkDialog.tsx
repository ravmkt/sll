import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, Plus, Search, Tag, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Modal, inputCls, primaryBtn } from '@/components/products/Modal';
import { sllBtnGhost } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { flattenTree, listCategories } from '../services/catalogo';
import type { Category } from '../services/catalogo';
import { saveCategory } from '../services/categoryMap';

const sb: any = supabase;
const NEW_CAT = '__new__';

type Props = {
  storeId: string;
  productIds: string[];
  initialCategoryId?: string | null;
  suggestedNewName?: string | null;
  productLabel?: string;
  onClose: () => void;
  onDone: () => void;
};

export default function ProductCategoryBulkDialog({
  storeId,
  productIds,
  initialCategoryId = '',
  suggestedNewName = '',
  productLabel,
  onClose,
  onDone,
}: Props) {
  const [cats, setCats] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedCatId, setSelectedCatId] = useState<string>(initialCategoryId || '');
  const [newName, setNewName] = useState<string>(suggestedNewName || '');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [catSearch, setCatSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    listCategories(storeId)
      .then((list) => {
        if (!active) return;
        setCats(list);
        if (!initialCategoryId && suggestedNewName) {
          const match = list.find(
            (c) => c.name.trim().toLowerCase() === suggestedNewName.trim().toLowerCase()
          );
          if (match) {
            setSelectedCatId(match.id);
          } else {
            setSelectedCatId(NEW_CAT);
            setNewName(suggestedNewName.trim());
          }
        }
      })
      .catch((e) => showError((e as Error).message))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [storeId, initialCategoryId, suggestedNewName]);

  useEffect(() => {
    if (pickerOpen) {
      window.setTimeout(() => searchRef.current?.focus(), 40);
    } else {
      setCatSearch('');
    }
  }, [pickerOpen]);

  const tree = useMemo(
    () => flattenTree(cats.filter((c) => c.active || c.id === selectedCatId)),
    [cats, selectedCatId]
  );

  const filteredTree = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    if (!q) return tree;
    return tree.filter(({ cat }) => cat.name.toLowerCase().includes(q));
  }, [tree, catSearch]);

  const currentLabel = useMemo(() => {
    if (selectedCatId === NEW_CAT) return '+ Criar nova categoria agora';
    if (!selectedCatId) return 'Sem categoria (desvincular)';
    const found = cats.find((c) => c.id === selectedCatId);
    return found ? found.name : 'Sem categoria (desvincular)';
  }, [selectedCatId, cats]);

  async function handleSave() {
    if (!productIds.length) return;
    setSaving(true);
    try {
      let targetId: string | null = null;
      let targetName: string | null = null;

      if (selectedCatId === NEW_CAT) {
        const cleanName = newName.trim();
        if (!cleanName) {
          showError('Informe o nome da nova categoria.');
          setSaving(false);
          return;
        }
        targetId = await saveCategory(storeId, cleanName, null);
        targetName = cleanName;
      } else if (selectedCatId) {
        const found = cats.find((c) => c.id === selectedCatId);
        targetId = selectedCatId;
        targetName = found?.name ?? null;
      }

      const now = new Date().toISOString();
      for (let i = 0; i < productIds.length; i += 100) {
        const chunk = productIds.slice(i, i + 100);
        const { error } = await sb
          .from('products')
          .update({
            category_id: targetId,
            category: targetName,
            updated_at: now,
          })
          .eq('store_id', storeId)
          .in('id', chunk);
        if (error) throw new Error(error.message);
      }

      if (targetId) {
        showSuccess(
          productIds.length === 1
            ? `Produto vinculado à categoria "${targetName}".`
            : `${productIds.length.toLocaleString('pt-BR')} produtos vinculados à categoria "${targetName}".`
        );
      } else {
        showSuccess(
          productIds.length === 1
            ? 'Categoria removida do produto.'
            : `Categoria removida de ${productIds.length.toLocaleString('pt-BR')} produtos.`
        );
      }

      onDone();
      onClose();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao vincular categoria.');
    } finally {
      setSaving(false);
    }
  }

  const title =
    productIds.length === 1
      ? 'Vincular produto à categoria'
      : `Vincular ${productIds.length.toLocaleString('pt-BR')} produtos à categoria`;

  const footer = (
    <>
      <button type="button" disabled={saving} onClick={onClose} className={sllBtnGhost}>
        Cancelar
      </button>
      <button
        type="button"
        disabled={saving || loading || (selectedCatId === NEW_CAT && !newName.trim())}
        onClick={() => void handleSave()}
        className={primaryBtn}
      >
        {saving && <Loader2 size={15} className="animate-spin" />}
        Salvar vínculo
      </button>
    </>
  );

  return (
    <Modal title={title} onClose={() => { if (!saving) onClose(); }} footer={footer}>
      <div className="space-y-4 p-5">
        {productLabel && (
          <p className="truncate rounded-xl border border-[color:var(--sll-b-card-bd)] bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:bg-slate-950 dark:text-slate-300">
            {productLabel}
          </p>
        )}

        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="animate-spin text-[color:var(--sll-b-brand)]" />
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">
                Categoria do catálogo
              </label>

              {/* Gatilho do seletor estilizado SLL */}
              <button
                type="button"
                disabled={saving}
                onClick={() => setPickerOpen((v) => !v)}
                className={cn(
                  'flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border bg-[color:var(--sll-b-input-bg)] px-3.5 text-left text-sm font-medium text-[color:var(--sll-b-input-text)] transition',
                  pickerOpen
                    ? 'border-[color:var(--sll-b-brand)] ring-2 ring-[color:var(--sll-b-brand-soft)]'
                    : 'border-[color:var(--sll-b-input-border)] hover:border-[color:var(--sll-b-brand)]'
                )}
              >
                <span className="truncate">{currentLabel}</span>
                <ChevronDown
                  size={16}
                  className={cn('shrink-0 text-slate-400 transition-transform', pickerOpen && 'rotate-180 text-[color:var(--sll-b-brand)]')}
                />
              </button>

              {/* Lista suspensa interna com busca e barra de rolagem azul SLL */}
              {pickerOpen && (
                <div className="mt-2 overflow-hidden rounded-2xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-bg-0)] shadow-lg">
                  <div className="relative border-b border-slate-100 p-2.5 dark:border-slate-800">
                    <Search size={14} className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      ref={searchRef}
                      value={catSearch}
                      onChange={(e) => setCatSearch(e.target.value)}
                      placeholder="Filtrar categorias..."
                      className="h-9 w-full rounded-xl border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] pl-8 pr-8 text-xs text-[color:var(--sll-b-input-text)] outline-none focus:border-[color:var(--sll-b-brand)]"
                    />
                    {catSearch && (
                      <button
                        type="button"
                        onClick={() => setCatSearch('')}
                        className="absolute right-5 top-1/2 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-600"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  <div className="sll-scroll max-h-56 overflow-y-auto p-1.5">
                    <button
                      type="button"
                      onClick={() => { setSelectedCatId(''); setPickerOpen(false); }}
                      className={cn(
                        'flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold transition',
                        selectedCatId === ''
                          ? 'bg-[color:var(--sll-b-brand)] text-white'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                      )}
                    >
                      <span>Sem categoria (desvincular)</span>
                      {selectedCatId === '' && <Check size={14} />}
                    </button>

                    <button
                      type="button"
                      onClick={() => { setSelectedCatId(NEW_CAT); setPickerOpen(false); }}
                      className={cn(
                        'mt-0.5 flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-bold transition',
                        selectedCatId === NEW_CAT
                          ? 'bg-[color:var(--sll-b-brand)] text-white'
                          : 'text-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]'
                      )}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Plus size={13} /> Criar nova categoria agora
                      </span>
                      {selectedCatId === NEW_CAT && <Check size={14} />}
                    </button>

                    <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />

                    {filteredTree.map(({ cat, depth }) => {
                      const active = selectedCatId === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => { setSelectedCatId(cat.id); setPickerOpen(false); }}
                          style={{ paddingLeft: `${12 + depth * 16}px` }}
                          className={cn(
                            'flex w-full cursor-pointer items-center justify-between rounded-xl pr-3 py-2 text-left text-xs font-medium transition',
                            active
                              ? 'bg-[color:var(--sll-b-brand)] font-semibold text-white'
                              : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                          )}
                        >
                          <span className="truncate">{depth > 0 ? `— ${cat.name}` : cat.name}</span>
                          {active && <Check size={14} className="shrink-0" />}
                        </button>
                      );
                    })}

                    {filteredTree.length === 0 && (
                      <p className="px-3 py-4 text-center text-xs text-slate-400">
                        Nenhuma categoria encontrada para "{catSearch}".
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {selectedCatId === NEW_CAT && (
              <div className="rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-3.5">
                <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-b-brand)]">
                  <Plus size={13} /> Nome da nova categoria
                </label>
                <input
                  autoFocus
                  value={newName}
                  disabled={saving}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSave();
                    }
                  }}
                  placeholder="Ex.: Linha Confort"
                  className={inputCls}
                />
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  A categoria será criada no cadastro oficial do Gestor e vinculada imediatamente.
                </p>
              </div>
            )}

            {cats.length === 0 && selectedCatId !== NEW_CAT && (
              <p className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <Tag size={14} className="shrink-0 text-[color:var(--sll-b-brand)]" />
                Nenhuma categoria cadastrada ainda. Selecione "+ Criar nova categoria agora" acima.
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
