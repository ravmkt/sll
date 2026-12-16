import { useCallback, useEffect, useState } from 'react';
import { Building2, Plus, Star, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import SupplierDialog from '@/modules/gestor/components/SupplierDialog';
import { Field, NumInput } from './fields';
import { selectCls } from './uiHelpers';
import { listSupplierOptions, type SupplierOption } from '../suppliersLookup';
import type { ProductSupplier } from '../types';

interface Props {
  storeId: string;
  suppliers: ProductSupplier[];
  onChange: (list: ProductSupplier[]) => void;
}

const NEW_SUPPLIER = '__new_supplier__';

export default function SuppliersTab({ storeId, suppliers, onChange }: Props) {
  const [options, setOptions] = useState<SupplierOption[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [targetRowIdx, setTargetRowIdx] = useState<number | null>(null);

  const loadOptions = useCallback(async () => {
    const list = await listSupplierOptions(storeId);
    setOptions(list);
    return list;
  }, [storeId]);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  const patch = (i: number, p: Partial<ProductSupplier>) =>
    onChange(suppliers.map((s, idx) => (idx === i ? { ...s, ...p } : s)));

  const add = () =>
    onChange([
      ...suppliers,
      { supplier_id: null, supplier_name: '', supplier_code: '', purchase_cost: null, is_default: suppliers.length === 0 },
    ]);

  const remove = (i: number) => {
    const next = suppliers.filter((_, idx) => idx !== i);
    if (next.length && !next.some((s) => s.is_default)) next[0] = { ...next[0], is_default: true };
    onChange(next);
  };

  const setDefault = (i: number) => onChange(suppliers.map((s, idx) => ({ ...s, is_default: idx === i })));

  const pick = (i: number, id: string) => {
    if (id === NEW_SUPPLIER) {
      setTargetRowIdx(i);
      setCreateOpen(true);
      return;
    }
    const opt = options.find((o) => o.id === id);
    patch(i, { supplier_id: opt?.id ?? null, supplier_name: opt?.name ?? '' });
  };

  const openCreateModal = (rowIdx: number | null = null) => {
    setTargetRowIdx(rowIdx);
    setCreateOpen(true);
  };

  const handleCreatedSupplier = async () => {
    const prevIds = new Set(options.map((o) => o.id));
    const updated = await loadOptions();
    const created = updated.find((o) => !prevIds.has(o.id));
    if (!created) return;

    if (targetRowIdx !== null && suppliers[targetRowIdx]) {
      patch(targetRowIdx, { supplier_id: created.id, supplier_name: created.name });
    } else {
      onChange([
        ...suppliers,
        {
          supplier_id: created.id,
          supplier_name: created.name,
          supplier_code: '',
          purchase_cost: null,
          is_default: suppliers.length === 0,
        },
      ]);
    }
    setTargetRowIdx(null);
  };

  return (
    <div className="space-y-4">
      {suppliers.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center dark:border-slate-700">
          <Building2 className="mx-auto mb-2 h-7 w-7 text-slate-400" />
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
            Nenhum fornecedor vinculado a este produto.
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Selecione um fornecedor já cadastrado no Gestor ou cadastre um novo agora.
          </p>
        </div>
      )}

      {suppliers.map((s, i) => (
        <div key={i} className="space-y-3 rounded-2xl border border-slate-200 bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm dark:border-slate-800">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Fornecedor">
              <select
                value={s.supplier_id ?? ''}
                onChange={(e) => pick(i, e.target.value)}
                className={selectCls}
              >
                <option value="">
                  {options.length > 0 ? 'Selecione um fornecedor cadastrado...' : 'Nenhum fornecedor cadastrado ainda'}
                </option>
                <option value={NEW_SUPPLIER}>+ Cadastrar novo fornecedor</option>
                {s.supplier_id && !options.some((o) => o.id === s.supplier_id) && s.supplier_name && (
                  <option value={s.supplier_id}>{s.supplier_name}</option>
                )}
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Código no fornecedor">
              <Input
                placeholder="Ex.: REF-1024"
                value={s.supplier_code ?? ''}
                onChange={(e) => patch(i, { supplier_code: e.target.value })}
              />
            </Field>
            <Field label="Custo de compra (R$)">
              <NumInput
                value={s.purchase_cost}
                step="0.01"
                placeholder="0,00"
                onChange={(v) => patch(i, { purchase_cost: v })}
              />
            </Field>
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setDefault(i)}
              className={`inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold ${s.is_default ? 'text-amber-500' : 'text-slate-400 hover:text-amber-500'}`}
            >
              <Star size={14} fill={s.is_default ? 'currentColor' : 'none'} />
              {s.is_default ? 'Fornecedor padrão' : 'Tornar padrão'}
            </button>
            <button type="button" onClick={() => remove(i)} className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-rose-500">
              <Trash2 size={14} /> Remover
            </button>
          </div>
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" className="rounded-xl" onClick={add}>
          <Plus size={14} className="mr-1.5 text-[color:var(--sll-b-brand)]" /> Vincular fornecedor
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => openCreateModal(null)}
          className="rounded-xl border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand)] hover:text-white"
        >
          <Building2 size={14} className="mr-1.5" /> Cadastrar novo fornecedor
        </Button>
      </div>

      <SupplierDialog
        storeId={storeId}
        supplier={null}
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setTargetRowIdx(null);
        }}
        onSaved={() => void handleCreatedSupplier()}
      />
    </div>
  );
}
