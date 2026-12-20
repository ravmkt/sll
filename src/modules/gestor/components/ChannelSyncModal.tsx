import { useMemo, useState } from 'react';
import {
  AlertTriangle, Boxes, CheckCircle2, CheckSquare, Loader2,
  Package, RefreshCw, ShoppingBag, Square, Tag, Users, Wallet,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError } from '@/utils/toast';
import { saveStatusMap } from '../services/canaisConfig';
import type { StatusRow } from '../services/canaisConfig';

export type SyncOptionKey = 'products' | 'stock' | 'orders' | 'customers' | 'statuses' | 'payments';

type OptionDef = {
  key: SyncOptionKey;
  label: string;
  desc: string;
  icon: typeof Package;
};

type ResultItem = {
  key: SyncOptionKey;
  label: string;
  status: 'ok' | 'warn' | 'error';
  detail: string;
};

const SYNC_OPTIONS: OptionDef[] = [
  { key: 'products', label: 'Produtos', desc: 'Importar/atualizar título, SKU, variações e preços', icon: Package },
  { key: 'stock', label: 'Estoque', desc: 'Atualizar saldos disponíveis no canal', icon: Boxes },
  { key: 'orders', label: 'Pedidos', desc: 'Puxar pedidos recentes e atualizar existentes', icon: ShoppingBag },
  { key: 'customers', label: 'Clientes', desc: 'Sincronizar cadastro básico dos compradores', icon: Users },
  { key: 'statuses', label: 'Status do pedido', desc: 'Pré-preencher/atualizar o mapa de status do canal', icon: Tag },
  { key: 'payments', label: 'Formas de pagamento', desc: 'Atualizar meios de pagamento identificados', icon: Wallet },
];

// Códigos exatamente iguais aos de GESTOR_STATUS e PAYMENT_STATUS em canaisConfig.ts
const NUVEMSHOP_DEFAULT_STATUSES: StatusRow[] = [
  { external_status: 'open', gestor_status: 'pending', payment_status: 'pending', returns_stock: false },
  { external_status: 'paid', gestor_status: 'paid', payment_status: 'paid', returns_stock: false },
  { external_status: 'closed', gestor_status: 'delivered', payment_status: 'paid', returns_stock: false },
  { external_status: 'cancelled', gestor_status: 'canceled', payment_status: '', returns_stock: true },
  { external_status: 'refunded', gestor_status: 'canceled', payment_status: 'refunded', returns_stock: true },
  { external_status: 'voided', gestor_status: 'canceled', payment_status: 'failed', returns_stock: true },
];

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  channel: string;
  channelLabel: string;
  onSynced?: () => void | Promise<void>;
};

export default function ChannelSyncModal({
  open,
  onOpenChange,
  storeId,
  channel,
  channelLabel,
  onSynced,
}: Props) {
  const [selected, setSelected] = useState<Record<SyncOptionKey, boolean>>({
    products: true,
    stock: true,
    orders: true,
    customers: true,
    statuses: true,
    payments: true,
  });
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ResultItem[] | null>(null);

  const selectedKeys = useMemo(
    () => (Object.keys(selected) as SyncOptionKey[]).filter((k) => selected[k]),
    [selected],
  );
  const allChecked = selectedKeys.length === SYNC_OPTIONS.length;

  const toggle = (key: SyncOptionKey) => {
    setSelected((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAll = () => {
    const next = !allChecked;
    setSelected({
      products: next,
      stock: next,
      orders: next,
      customers: next,
      statuses: next,
      payments: next,
    });
  };

  const handleClose = async () => {
    if (busy) return;
    const hadResult = results !== null;
    setResults(null);
    onOpenChange(false);
    if (hadResult) {
      await onSynced?.();
    }
  };

  const handleSync = async () => {
    if (selectedKeys.length === 0) {
      showError('Selecione pelo menos um item para sincronizar.');
      return;
    }

    setBusy(true);
    const items: ResultItem[] = [];

    try {
      const ch = channel.toLowerCase();

      if (ch === 'nuvemshop') {
        let productsCount = 0;
        let ordersCount = 0;
        let apiError: string | null = null;

        if (selected.products || selected.stock || selected.orders || selected.customers || selected.payments) {
          const { data, error } = await supabase.functions.invoke('nuvemshop-sync', {
            body: { store_id: storeId, scope: selectedKeys },
          });
          if (error) apiError = error.message || 'Erro ao comunicar com a API da Nuvemshop.';
          else if (data?.error) apiError = String(data.error);
          else {
            productsCount = Number(data?.products_count ?? 0);
            ordersCount = Number(data?.orders_count ?? 0);
          }
        }

        if (selected.products) {
          items.push(
            apiError
              ? { key: 'products', label: 'Produtos', status: 'error', detail: apiError }
              : { key: 'products', label: 'Produtos', status: 'ok', detail: `${productsCount} encontrado(s)` },
          );
        }
        if (selected.stock) {
          items.push(
            apiError
              ? { key: 'stock', label: 'Estoque', status: 'error', detail: apiError }
              : { key: 'stock', label: 'Estoque', status: 'warn', detail: 'Sincronização de saldo ainda em implementação' },
          );
        }
        if (selected.orders) {
          items.push(
            apiError
              ? { key: 'orders', label: 'Pedidos', status: 'error', detail: apiError }
              : { key: 'orders', label: 'Pedidos', status: 'ok', detail: `${ordersCount} encontrado(s)` },
          );
        }
        if (selected.customers) {
          items.push(
            apiError
              ? { key: 'customers', label: 'Clientes', status: 'error', detail: apiError }
              : { key: 'customers', label: 'Clientes', status: 'warn', detail: 'Derivado dos pedidos (0 neste momento)' },
          );
        }
        if (selected.statuses) {
          try {
            await saveStatusMap(storeId, 'nuvemshop', NUVEMSHOP_DEFAULT_STATUSES);
            items.push({
              key: 'statuses',
              label: 'Status do pedido',
              status: 'ok',
              detail: `${NUVEMSHOP_DEFAULT_STATUSES.length} status padrão salvos`,
            });
          } catch (e) {
            items.push({
              key: 'statuses',
              label: 'Status do pedido',
              status: 'error',
              detail: e instanceof Error ? e.message : String(e),
            });
          }
        }
        if (selected.payments) {
          items.push({
            key: 'payments',
            label: 'Formas de pagamento',
            status: 'warn',
            detail: 'Nenhuma identificada (sem pedidos ou gateway consultado)',
          });
        }
      } else if (ch === 'yampi') {
        const { data, error } = await supabase.functions.invoke('yampi-sync', {
          body: { store_id: storeId, scope: selectedKeys },
        });
        const errMsg = error ? (error.message || 'Erro ao sincronizar Yampi.') : data?.error ? String(data.error) : null;
        for (const opt of SYNC_OPTIONS) {
          if (!selected[opt.key]) continue;
          items.push(
            errMsg
              ? { key: opt.key, label: opt.label, status: 'error', detail: errMsg }
              : { key: opt.key, label: opt.label, status: 'ok', detail: 'Solicitado à Yampi' },
          );
        }
      } else {
        for (const opt of SYNC_OPTIONS) {
          if (!selected[opt.key]) continue;
          items.push({
            key: opt.key,
            label: opt.label,
            status: 'error',
            detail: `Sincronização direta ainda não disponível para ${channelLabel}.`,
          });
        }
      }

      setResults(items);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const hasErrors = results?.some((r) => r.status === 'error') ?? false;

  return (
    <SllModal
      open={open}
      onOpenChange={(v) => { if (!v) void handleClose(); }}
      title={results ? `Resultado da sincronização — ${channelLabel}` : `Sincronizar ${channelLabel}`}
      size="md"
      footer={
        results ? (
          <div className="flex justify-end">
            <button type="button" onClick={() => void handleClose()} className={sllBtnPrimary}>
              OK, entendi
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={toggleAll}
              className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-[#0094EB] hover:underline disabled:opacity-50"
            >
              {allChecked ? <CheckSquare size={14} /> : <Square size={14} />}
              {allChecked ? 'Desmarcar tudo' : 'Marcar tudo'}
            </button>
            <div className="flex items-center gap-2">
              <button type="button" disabled={busy} onClick={() => void handleClose()} className={sllBtnGhost}>
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy || selectedKeys.length === 0}
                onClick={() => void handleSync()}
                className={sllBtnPrimary + ' inline-flex items-center gap-1.5'}
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                Sincronizar ({selectedKeys.length})
              </button>
            </div>
          </div>
        )
      }
    >
      {results ? (
        <div className="space-y-4">
          <div className="flex flex-col items-center text-center">
            {hasErrors ? (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                <AlertTriangle size={26} />
              </div>
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <CheckCircle2 size={26} />
              </div>
            )}
            <p className="mt-2 text-sm font-bold text-[color:var(--sll-p-text)]">
              {hasErrors ? 'Sincronização concluída com avisos' : 'Sincronização concluída'}
            </p>
            <p className="text-xs text-[color:var(--sll-text-muted)]">
              Veja abaixo o resultado de cada item selecionado para <strong>{channelLabel}</strong>.
            </p>
          </div>

          <div className="divide-y divide-[color:var(--sll-border)] rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-b-bg-0)]">
            {results.map((r) => (
              <div key={r.key} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
                <span className="font-semibold text-[color:var(--sll-p-text)]">{r.label}</span>
                <span
                  className={
                    'text-right text-xs font-medium ' +
                    (r.status === 'ok'
                      ? 'text-emerald-700'
                      : r.status === 'error'
                        ? 'text-rose-600'
                        : 'text-amber-700')
                  }
                >
                  {r.detail}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-[color:var(--sll-text-muted)]">
            Escolha o que deseja sincronizar com <strong>{channelLabel}</strong>. Por padrão, tudo vem habilitado.
          </p>

          <div className="grid gap-2">
            {SYNC_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const checked = selected[opt.key];
              return (
                <label
                  key={opt.key}
                  className={
                    'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ' +
                    (checked
                      ? 'border-[#0094EB]/50 bg-[#0094EB]/5'
                      : 'border-[color:var(--sll-border)] bg-[color:var(--sll-b-bg-0)] hover:border-slate-300')
                  }
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={busy}
                    onChange={() => toggle(opt.key)}
                    className="mt-0.5 h-4 w-4 cursor-pointer accent-[#0094EB]"
                  />
                  <Icon size={16} className="mt-0.5 shrink-0 text-[#0094EB]" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[color:var(--sll-p-text)]">{opt.label}</p>
                    <p className="text-xs text-[color:var(--sll-text-muted)]">{opt.desc}</p>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </SllModal>
  );
}