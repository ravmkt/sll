import { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Tag } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Modal, inputCls, primaryBtn } from '@/components/products/Modal';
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

  const tree = useMemo(
    () => flattenTree(cats.filter((c) => c.active || c.id === selectedCatId)),
    [cats, selectedCatId]
  );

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

  return (
    <Modal title={title} onClose={() => { if (!saving) onClose(); }}>
      <div className="space-y-4 p-6">
        {productLabel && (
          <p className="truncate rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 dark:bg-[#111524] dark:text-slate-300">
            {productLabel}
          </p>
        )}

        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="animate-spin text-[color:var(--sll-b-brand)]" />
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                Categoria do catálogo
              </label>
              <select
                value={selectedCatId}
                disabled={saving}
                onChange={(e) => setSelectedCatId(e.target.value)}
                className={inputCls + ' cursor-pointer'}
              >
                <option value="">Sem categoria (desvincular)</option>
                <option value={NEW_CAT}>+ Criar nova categoria agora</option>
                {tree.map(({ cat, depth }) => (
                  <option key={cat.id} value={cat.id}>
                    {`${'— '.repeat(depth)}${cat.name}`}
                  </option>
                ))}
              </select>
            </div>

            {selectedCatId === NEW_CAT && (
              <div className="rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-3.5">
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[color:var(--sll-b-brand)]">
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
              <p className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-[#111524]">
                <Tag size={14} className="shrink-0 text-[color:var(--sll-b-brand)]" />
                Nenhuma categoria cadastrada ainda. Selecione "+ Criar nova categoria agora" acima.
              </p>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="cursor-pointer rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving || loading || (selectedCatId === NEW_CAT && !newName.trim())}
            onClick={() => void handleSave()}
            className={primaryBtn + ' inline-flex items-center gap-2 disabled:opacity-50'}
          >
            {saving && <Loader2 size={15} className="animate-spin" />}
            Salvar vínculo
          </button>
        </div>
      </div>
    </Modal>
  );
}
