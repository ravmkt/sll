import { useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw, ShoppingCart, Trash2 } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import {
  clearMeCart,
  checkoutMeCart,
  listMeCart,
  removeMeCartItem,
} from '../services/etiquetas';
import type { MeCartItem } from '../services/etiquetas';

export type ShippingProviderKey = 'melhorenvio' | 'superfrete' | 'connectenvios';

export interface UnifiedCartItem extends MeCartItem {
  provider: ShippingProviderKey;
}

const PROVIDER_META: Record<ShippingProviderKey, { label: string; badgeCls: string }> = {
  melhorenvio: {
    label: 'Melhor Envio',
    badgeCls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60',
  },
  superfrete: {
    label: 'SuperFrete',
    badgeCls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
  },
  connectenvios: {
    label: 'Connect Envios',
    badgeCls: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800/60',
  },
};

const brl = (v: number) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function MeCartModal({
  open,
  storeId,
  onClose,
  onChanged,
}: {
  open: boolean;
  storeId: string;
  onClose: () => void;
  onChanged?: (count: number) => void;
}) {
  const [items, setItems] = useState<UnifiedCartItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [payingProvider, setPayingProvider] = useState<ShippingProviderKey | null>(null);
  const [clearingProvider, setClearingProvider] = useState<ShippingProviderKey | null>(null);

  const itemKey = (it: UnifiedCartItem) => `${it.provider}:${it.id}`;

  async function load() {
    if (!storeId) return;
    setLoading(true);
    try {
      const merged: UnifiedCartItem[] = [];
      const meRes = await listMeCart(storeId);
      for (const it of meRes.items) {
        merged.push({ ...it, provider: 'melhorenvio' });
      }
      // Futuras integradoras (SuperFrete / Connect Envios) entram aqui no mesmo formato UnifiedCartItem

      setItems(merged);
      setSelected(new Set(merged.map(itemKey)));
      onChanged?.(merged.length);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar o carrinho de etiquetas.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, storeId]);

  const groups = useMemo(() => {
    const map = new Map<ShippingProviderKey, UnifiedCartItem[]>();
    for (const it of items) {
      const arr = map.get(it.provider) ?? [];
      arr.push(it);
      map.set(it.provider, arr);
    }
    return Array.from(map.entries()).map(([provider, list]) => {
      const selectedIds = list.filter((it) => selected.has(itemKey(it))).map((it) => it.id);
      const selectedTotal = list
        .filter((it) => selected.has(itemKey(it)))
        .reduce((s, it) => s + it.price, 0);
      const groupTotal = list.reduce((s, it) => s + it.price, 0);
      return { provider, list, selectedIds, selectedTotal, groupTotal };
    });
  }, [items, selected]);

  const grandTotal = useMemo(
    () => items.reduce((s, it) => s + it.price, 0),
    [items],
  );

  const toggle = (k: string) => {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  async function handleRemove(it: UnifiedCartItem) {
    const k = itemKey(it);
    setBusyKey(k);
    try {
      if (it.provider === 'melhorenvio') {
        await removeMeCartItem(storeId, it.id);
      }
      showSuccess('Etiqueta removida do carrinho.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleClearProvider(provider: ShippingProviderKey) {
    setClearingProvider(provider);
    try {
      if (provider === 'melhorenvio') {
        const r = await clearMeCart(storeId, '', true);
        showSuccess(
          r.removed > 0
            ? `${r.removed} etiqueta(s) removida(s) de ${PROVIDER_META[provider].label}.`
            : `Carrinho de ${PROVIDER_META[provider].label} já está vazio.`,
        );
      }
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setClearingProvider(null);
    }
  }

  async function handleCheckoutProvider(provider: ShippingProviderKey, ids: string[]) {
    if (ids.length === 0) return;
    setPayingProvider(provider);
    try {
      if (provider === 'melhorenvio') {
        await checkoutMeCart(storeId, ids);
      }
      showSuccess(
        `${ids.length} etiqueta(s) paga(s) e gerada(s) em ${PROVIDER_META[provider].label}!`,
      );
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setPayingProvider(null);
    }
  }

  return (
    <SllModal
      open={open}
      onOpenChange={(o) => { if (!o && !payingProvider && !clearingProvider) onClose(); }}
      size="lg"
      title="Carrinho de etiquetas"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void load()}
            className={sllBtnGhost}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Atualizar
          </button>

          <div className="flex items-center gap-3">
            {items.length > 0 && (
              <span className="text-xs text-slate-500">
                Total geral: <b className="text-sm text-slate-900 dark:text-slate-100">{brl(grandTotal)}</b>
              </span>
            )}
            <button type="button" onClick={onClose} className={sllBtnGhost}>
              Fechar
            </button>
          </div>
        </div>
      }
    >
      {loading && items.length === 0 ? (
        <div className="flex items-center justify-center py-10 text-sm text-slate-500">
          <Loader2 size={18} className="mr-2 animate-spin text-[color:var(--sll-b-brand)]" />
          Consultando etiquetas pendentes...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-slate-500 dark:border-slate-700">
          Nenhuma etiqueta pendente no carrinho.
        </div>
      ) : (
        <div className="space-y-4">
          {groups.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {groups.map((g) => (
                <span
                  key={g.provider}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${PROVIDER_META[g.provider].badgeCls}`}
                >
                  {PROVIDER_META[g.provider].label}: {g.list.length} · {brl(g.groupTotal)}
                </span>
              ))}
            </div>
          )}

          {groups.map((g) => {
            const meta = PROVIDER_META[g.provider];
            const isPaying = payingProvider === g.provider;
            const isClearing = clearingProvider === g.provider;
            return (
              <section
                key={g.provider}
                className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800/60">
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${meta.badgeCls}`}>
                      {meta.label}
                    </span>
                    <span className="text-xs text-slate-500">
                      {g.list.length} etiqueta(s) · <b>{brl(g.groupTotal)}</b>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isClearing || isPaying}
                      onClick={() => void handleClearProvider(g.provider)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:hover:bg-rose-950/40"
                    >
                      {isClearing ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                      Limpar
                    </button>
                    <button
                      type="button"
                      disabled={isPaying || isClearing || g.selectedIds.length === 0}
                      onClick={() => void handleCheckoutProvider(g.provider, g.selectedIds)}
                      className={sllBtnPrimary + ' !px-3 !py-1.5 !text-xs'}
                    >
                      {isPaying ? <Loader2 size={13} className="animate-spin" /> : <ShoppingCart size={13} />}
                      Pagar {meta.label} {g.selectedIds.length > 0 ? `(${g.selectedIds.length}) · ${brl(g.selectedTotal)}` : ''}
                    </button>
                  </div>
                </div>

                <ul className="divide-y divide-slate-200 dark:divide-slate-700">
                  {g.list.map((it) => {
                    const k = itemKey(it);
                    const checked = selected.has(k);
                    return (
                      <li key={k} className="flex items-center gap-3 px-4 py-3 text-sm">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggle(k)}
                          className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-bold text-slate-800 dark:text-slate-100">
                            {it.recipient_name}
                            {it.recipient_city ? (
                              <span className="ml-1.5 text-xs font-normal text-slate-500">· {it.recipient_city}</span>
                            ) : null}
                          </div>
                          <div className="truncate text-xs text-slate-500">
                            {it.service_name}
                            {it.invoice_key ? ` · NF-e ...${it.invoice_key.slice(-8)}` : ''}
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-bold text-slate-800 dark:text-slate-100">
                          {brl(it.price)}
                        </div>
                        <button
                          type="button"
                          title="Remover do carrinho"
                          disabled={busyKey === k}
                          onClick={() => void handleRemove(it)}
                          className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                        >
                          {busyKey === k ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </SllModal>
  );
}
