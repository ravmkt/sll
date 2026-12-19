import { useEffect, useState } from 'react';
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
  const [items, setItems] = useState<MeCartItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [clearing, setClearing] = useState(false);

  async function load() {
    if (!storeId) return;
    setLoading(true);
    try {
      const r = await listMeCart(storeId);
      setItems(r.items);
      setSelected(new Set(r.items.map((x) => x.id)));
      onChanged?.(r.items.length);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar o carrinho do Melhor Envio.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, storeId]);

  const toggle = (id: string) => {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedTotal = items
    .filter((it) => selected.has(it.id))
    .reduce((s, it) => s + it.price, 0);

  async function handleRemove(id: string) {
    setBusyId(id);
    try {
      await removeMeCartItem(storeId, id);
      showSuccess('Etiqueta removida do carrinho.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleClearAll() {
    setClearing(true);
    try {
      const r = await clearMeCart(storeId, '', true);
      showSuccess(r.removed > 0 ? `${r.removed} etiqueta(s) removida(s).` : 'Carrinho já está vazio.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setClearing(false);
    }
  }

  async function handleCheckout() {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    setPaying(true);
    try {
      await checkoutMeCart(storeId, ids);
      showSuccess(`${ids.length} etiqueta(s) paga(s) e gerada(s) no Melhor Envio!`);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setPaying(false);
    }
  }

  return (
    <SllModal
      open={open}
      onOpenChange={(o) => { if (!o && !paying && !clearing) onClose(); }}
      size="lg"
      title="Carrinho do Melhor Envio"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || clearing || items.length === 0}
              onClick={() => void handleClearAll()}
              className={sllBtnGhost + ' !text-rose-600'}
            >
              {clearing ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
              Esvaziar
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void load()}
              className={sllBtnGhost}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              Atualizar
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className={sllBtnGhost}>
              Fechar
            </button>
            <button
              type="button"
              disabled={paying || selected.size === 0}
              onClick={() => void handleCheckout()}
              className={sllBtnPrimary}
            >
              {paying ? <Loader2 size={14} className="animate-spin" /> : <ShoppingCart size={14} />}
              Pagar {selected.size > 0 ? `(${selected.size}) · ${brl(selectedTotal)}` : ''}
            </button>
          </div>
        </div>
      }
    >
      {loading && items.length === 0 ? (
        <div className="flex items-center justify-center py-10 text-sm text-slate-500">
          <Loader2 size={18} className="mr-2 animate-spin text-[color:var(--sll-b-brand)]" />
          Consultando carrinho no Melhor Envio...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-slate-500 dark:border-slate-700">
          Nenhuma etiqueta pendente no carrinho do Melhor Envio.
        </div>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
          {items.map((it) => {
            const checked = selected.has(it.id);
            return (
              <li key={it.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(it.id)}
                  className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold text-slate-800 dark:text-slate-100">
                    {it.recipient_name}
                    {it.recipient_city ? <span className="ml-1.5 text-xs font-normal text-slate-500">· {it.recipient_city}</span> : null}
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
                  disabled={busyId === it.id}
                  onClick={() => void handleRemove(it.id)}
                  className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                >
                  {busyId === it.id ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </SllModal>
  );
}
