import { useEffect, useRef } from 'react';
import { useLoja } from '@/contexts/LojaContext';
import { peekNextAvailableEan } from '@/modules/gestor/services/eanPoolService';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { flattenTree, listCategories } from '@/modules/gestor/services/catalogo';
import type { Category } from '@/modules/gestor/services/catalogo';
import { showError, showSuccess } from '@/utils/toast';
import { createCategory } from '../lookups';
import { isValidGtin } from '../productService';
import type { ProductFormat, ProductRow } from '../types';
import { selectCls } from './uiHelpers';

interface Props {
  storeId: string;
  product: ProductRow;
  onChange: (patch: Partial<ProductRow>) => void;
}

const UNITS = ['UN', 'PC', 'CX', 'KG', 'G', 'L', 'ML', 'M', 'M2', 'PAR', 'KIT'];
const NEW_CAT = '__new__';

export default function GeralTab({ storeId, product, onChange }: Props) {
  const [tagsText, setTagsText] = useState('');
  const [known, setKnown] = useState<string[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [addingCat, setAddingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [savingCat, setSavingCat] = useState(false);

  const loadCats = useCallback(async () => {
    try {
      const list = await listCategories(storeId);
      setCats(list);
    } catch {
      /* ignora falha silenciosa */
    }
  }, [storeId]);

  useEffect(() => {
    void loadCats();
  }, [loadCats]);

  useEffect(() => {
    let alive = true;
    (supabase as any)
      .from('products')
      .select('tags')
      .eq('store_id', storeId)
      .not('tags', 'is', null)
      .limit(2000)
      .then(({ data }: { data: { tags: string[] | null }[] | null }) => {
        if (!alive) return;
        const all = new Set<string>();
        (data ?? []).forEach((r) => (r.tags ?? []).forEach((t) => { if (t) all.add(t); }));
        setKnown(Array.from(all).sort((a, b) => a.localeCompare(b, 'pt-BR')));
      });
    return () => { alive = false; };
  }, [storeId]);

  const tree = useMemo(
    () => flattenTree(cats.filter((c) => c.active || c.id === product.category_id)),
    [cats, product.category_id]
  );

  async function handleCreateCategory() {
    const clean = newCatName.trim();
    if (!clean) return;
    setSavingCat(true);
    try {
      const id = await createCategory(storeId, clean);
      await loadCats();
      onChange({ category_id: id, category: clean } as Partial<ProductRow>);
      setAddingCat(false);
      setNewCatName('');
      showSuccess(`Categoria "${clean}" criada e vinculada.`);
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao criar categoria.');
    } finally {
      setSavingCat(false);
    }
  }

  const addTags = (raw: string) => {
    const next = raw.split(',').map((t) => t.trim()).filter(Boolean);
    if (next.length) onChange({ tags: Array.from(new Set([...product.tags, ...next])) });
    setTagsText('');
  };
  const removeTag = (t: string) => onChange({ tags: product.tags.filter((x) => x !== t) });
  const suggestions = known.filter((t) => !product.tags.includes(t));

  const { storeId: eanStoreId } = useLoja();
  const autoEanTriedRef = useRef(false);

  useEffect(() => {
    if (autoEanTriedRef.current) return;
    if (!eanStoreId || product.id || (product.gtin && product.gtin.trim() !== '')) return;
    autoEanTriedRef.current = true;
    void peekNextAvailableEan(eanStoreId, true).then((code) => {
      if (code) onChange({ gtin: code });
    });
  }, [eanStoreId, product.id, product.gtin, onChange]);

  const gtinInvalid = !isValidGtin(product.gtin);

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-6">
      <div className="space-y-1.5 md:col-span-4">
        <Label htmlFor="p-name">Nome do produto *</Label>
        <Input id="p-name" value={product.name} onChange={(e) => onChange({ name: e.target.value })} />
      </div>

      <div className="space-y-1.5 md:col-span-2">
        <Label htmlFor="p-category">Categoria</Label>
        <select
          id="p-category"
          className={selectCls}
          value={product.category_id ?? ''}
          onChange={(e) => {
            const v = e.target.value;
            if (v === NEW_CAT) {
              setAddingCat(true);
              setNewCatName('');
              return;
            }
            const found = cats.find((c) => c.id === v);
            onChange({ category_id: v || null, category: found?.name ?? null } as Partial<ProductRow>);
          }}
        >
          <option value="">Sem categoria</option>
          <option value={NEW_CAT}>+ Criar nova categoria</option>
          {tree.map(({ cat, depth }) => (
            <option key={cat.id} value={cat.id}>
              {`${'— '.repeat(depth)}${cat.name}`}
            </option>
          ))}
        </select>
      </div>

      {addingCat && (
        <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-3.5 md:col-span-6">
          <div className="min-w-[14rem] flex-1 space-y-1.5">
            <Label htmlFor="p-new-cat" className="flex items-center gap-1 text-[color:var(--sll-b-brand)]">
              <Plus size={12} /> Nome da nova categoria
            </Label>
            <Input
              id="p-new-cat"
              autoFocus
              value={newCatName}
              disabled={savingCat}
              placeholder="Ex.: Linha Confort"
              onChange={(e) => setNewCatName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleCreateCategory();
                }
                if (e.key === 'Escape') {
                  setAddingCat(false);
                  setNewCatName('');
                }
              }}
            />
          </div>
          <Button
            type="button"
            disabled={savingCat || !newCatName.trim()}
            onClick={() => void handleCreateCategory()}
            className="rounded-xl bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
          >
            {savingCat && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Criar categoria
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={savingCat}
            onClick={() => {
              setAddingCat(false);
              setNewCatName('');
            }}
            className="rounded-xl"
          >
            Cancelar
          </Button>
        </div>
      )}

      <div className="space-y-1.5 md:col-span-2">
        <Label htmlFor="p-sku">SKU (código)</Label>
        <Input id="p-sku" value={product.sku ?? ''} onChange={(e) => onChange({ sku: e.target.value.toLowerCase() })} />
      </div>

      <div className="space-y-1.5 md:col-span-2">
        <Label htmlFor="p-format">Formato</Label>
        <select id="p-format" className={selectCls} value={product.format} onChange={(e) => onChange({ format: e.target.value as ProductFormat })}>
          <option value="simple">Simples</option>
          <option value="variation">Com variações</option>
          <option value="kit">Kit / Composição</option>
        </select>
      </div>

      <div className="space-y-1.5 md:col-span-2">
        <Label htmlFor="p-unit">Unidade *</Label>
        <select id="p-unit" className={selectCls} value={product.unit} onChange={(e) => onChange({ unit: e.target.value })}>
          {!UNITS.includes(product.unit) && <option value={product.unit}>{product.unit}</option>}
          {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
      </div>

      <div className="space-y-1.5 md:col-span-3">
        <Label htmlFor="p-gtin">GTIN / EAN</Label>
        <Input
          id="p-gtin" inputMode="numeric" value={product.gtin ?? ''}
          onChange={(e) => onChange({ gtin: e.target.value })}
          className={gtinInvalid ? 'border-destructive' : ''}
        />
        {gtinInvalid && <p className="text-xs text-destructive">Dígito verificador não confere.</p>}
      </div>

      <div className="space-y-1.5 md:col-span-3">
        <Label htmlFor="p-validity">Validade</Label>
        <Input id="p-validity" type="date" value={product.validity_date ?? ''} onChange={(e) => onChange({ validity_date: e.target.value || null })} />
      </div>

      <div className="space-y-1.5 md:col-span-6">
        <Label htmlFor="p-tags">Tags</Label>
        <Input
          id="p-tags" value={tagsText} placeholder="Digite e tecle Enter (ou vírgula) para adicionar"
          onChange={(e) => setTagsText(e.target.value)}
          onBlur={() => addTags(tagsText)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTags(tagsText); } }}
        />
        {product.tags.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {product.tags.map((t) => (
              <span key={t} className="inline-flex items-center gap-1 rounded-full bg-[color:var(--sll-b-brand)] px-3 py-1 text-xs font-bold text-white">
                {t}
                <button type="button" onClick={() => removeTag(t)} className="cursor-pointer opacity-80 hover:opacity-100" title="Remover"><X size={12} /></button>
              </span>
            ))}
          </div>
        )}
        {suggestions.length > 0 && (
          <div className="space-y-1.5 pt-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Tags já usadas (clique para reaproveitar)</p>
            <div className="flex max-h-24 flex-wrap gap-2 overflow-y-auto">
              {suggestions.map((t) => (
                <button
                  key={t} type="button" onClick={() => onChange({ tags: [...product.tags, t] })}
                  className="cursor-pointer rounded-full bg-[color:color-mix(in_srgb,var(--sll-b-brand)_10%,transparent)] px-3 py-1 text-xs font-semibold text-[color:var(--sll-b-brand)] transition hover:bg-[color:color-mix(in_srgb,var(--sll-b-brand)_20%,transparent)]"
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
