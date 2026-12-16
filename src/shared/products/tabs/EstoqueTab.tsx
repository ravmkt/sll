import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Info, Loader2, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { showError, showSuccess } from '@/utils/toast';
import {
  listProductWarehouses,
  listWarehouses,
  toggleProductWarehouse,
  type ProductWarehouseOption,
} from '../lookups';
import type { ProductRow } from '../types';
import { DecimalInput, Field } from './uiHelpers';

interface Props {
  storeId: string;
  product: ProductRow;
  onChange: (patch: Partial<ProductRow>) => void;
}

export default function EstoqueTab({ storeId, product: p, onChange }: Props) {
  const [options, setOptions] = useState<ProductWarehouseOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (p.id) {
        setOptions(await listProductWarehouses(storeId, p.id));
      } else {
        const all = await listWarehouses(storeId);
        setOptions(
          all
            .filter((w) => w.active)
            .map((w) => ({
              warehouse_id: w.id,
              name: w.name,
              kind: w.kind,
              is_ecommerce: w.is_ecommerce,
              enabled: w.is_ecommerce,
              qty: 0,
            })),
        );
      }
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [storeId, p.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleToggle = async (opt: ProductWarehouseOption, checked: boolean) => {
    if (opt.is_ecommerce) return;
    if (!p.id) {
      showError('Salve o produto primeiro para vincular depósitos adicionais.');
      return;
    }
    setTogglingId(opt.warehouse_id);
    try {
      await toggleProductWarehouse(storeId, p.id, opt.warehouse_id, checked);
      showSuccess(
        checked
          ? `Produto vinculado ao depósito "${opt.name}".`
          : `Depósito "${opt.name}" desvinculado deste produto.`,
      );
      await load();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao atualizar depósito do produto.');
    } finally {
      setTogglingId(null);
    }
  };

  const range = p.min_stock != null && p.max_stock != null && p.min_stock > p.max_stock;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field label="Estoque mínimo" hint="Abaixo disso o produto entra em Estoque crítico.">
          <DecimalInput value={p.min_stock} onChange={(v) => onChange({ min_stock: v })} />
        </Field>
        <Field label="Estoque máximo" hint="Referência para compras.">
          <DecimalInput value={p.max_stock} onChange={(v) => onChange({ max_stock: v })} />
        </Field>
        <Field label="Localização" hint="Ex.: Corredor 3, prateleira B.">
          <Input value={p.stock_location ?? ''} onChange={(e) => onChange({ stock_location: e.target.value })} />
        </Field>
      </div>
      {range && <p className="text-xs font-semibold text-rose-500">O estoque mínimo não pode ser maior que o máximo.</p>}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Depósitos deste produto</p>
            <p className="text-[11px] text-slate-400">
              Por padrão, o produto pertence apenas ao depósito padrão. Marque os depósitos adicionais onde este produto também terá estoque.
            </p>
          </div>
          <Link
            to="/dashboard/modules/gestor/config-produtos"
            className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline"
          >
            Gerenciar depósitos em Configurações › Produtos
          </Link>
        </div>

        {loading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {options.map((opt) => {
              const busy = togglingId === opt.warehouse_id;
              const disabled = opt.is_ecommerce || !p.id || busy;
              return (
                <li key={opt.warehouse_id}>
                  <label
                    className={cn(
                      'flex items-center gap-3 p-3.5 transition',
                      disabled ? 'cursor-default' : 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={opt.enabled}
                      disabled={disabled}
                      onChange={(e) => void handleToggle(opt, e.target.checked)}
                      className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-semibold text-slate-800 dark:text-white">{opt.name}</p>
                        {opt.is_ecommerce && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--sll-b-brand-soft)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-brand)]">
                            <Lock size={10} /> Depósito padrão
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {opt.is_ecommerce
                          ? 'Sempre aplicado a todos os produtos'
                          : opt.enabled
                            ? `Vinculado a este produto · Saldo atual: ${opt.qty} un.`
                            : 'Não aplicado a este produto'}
                      </p>
                    </div>
                    {busy && <Loader2 size={15} className="animate-spin text-[color:var(--sll-b-brand)]" />}
                  </label>
                </li>
              );
            })}
          </ul>
        )}

        {!p.id && (
          <p className="text-[11px] text-slate-400">
            Salve o produto primeiro para habilitar depósitos adicionais além do depósito padrão.
          </p>
        )}

        {err && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</p>}
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-3 text-xs text-slate-700 dark:text-slate-200">
        <Info size={14} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
        <p>
          O saldo não é editado aqui. Entradas, saídas, ajustes e transferências entre depósitos são feitos na{' '}
          <Link
            to="/dashboard/modules/gestor/produtos?aba=estoque"
            className="font-bold text-[color:var(--sll-b-brand)] underline hover:text-[color:var(--sll-b-brand-hover)]"
          >
            página de estoque
          </Link>
          , que guarda o histórico. Em produtos com variação, o saldo é por variação.
        </p>
      </div>
    </div>
  );
}
