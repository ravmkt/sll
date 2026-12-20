import { useMemo, useState } from 'react';
import {
  AlertTriangle, Boxes, CheckCircle2, CheckSquare, Loader2,
  Package, RefreshCw, RotateCcw, ShoppingBag, Square, Tag, Users, Wallet,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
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
  key: SyncOptionKey | 'batch';
  label: string;
  status: 'ok' | 'warn' | 'error';
  detail: string;
};

type SyncPhase = 'select' | 'preview' | 'done';

const SYNC_OPTIONS: OptionDef[] = [
  { key: 'products', label: 'Produtos', desc: 'Importar/atualizar título, SKU, variações e preços', icon: Package },
  { key: 'stock', label: 'Estoque', desc: 'Atualizar saldos disponíveis no canal', icon: Boxes },
  { key: 'orders', label: 'Pedidos', desc: 'Puxar pedidos recentes e atualizar existentes', icon: ShoppingBag },
  { key: 'customers', label: 'Clientes', desc: 'Sincronizar cadastro básico dos compradores', icon: Users },
  { key: 'statuses', label: 'Status do pedido', desc: 'Pré-preencher/atualizar o mapa de status do canal', icon: Tag },
  { key: 'payments', label: 'Formas de pagamento', desc: 'Normalizar meios de pagamento e alimentar revisão', icon: Wallet },
];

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
  const [phase, setPhase] = useState<SyncPhase>('select');
  const [results, setResults] = useState<ResultItem[]>([]);
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);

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

  const resetState = () => {
    setPhase('select');
    setResults([]);
    setLastBatchId(null);
  };

  const handleClose = async () => {
    if (busy) return;
    const hadDone = phase === 'done';
    resetState();
    onOpenChange(false);
    if (hadDone) {
      await onSynced?.();
    }
  };

  const runNuvemshop = async (dryRun: boolean) => {
    setBusy(true);
    const items: ResultItem[] = [];
    try {
      let data: any = null;
      let apiError: string | null = null;

      if (selected.products || selected.stock || selected.orders || selected.customers || selected.payments) {
        const res = await supabase.functions.invoke('nuvemshop-sync', {
          body: { store_id: storeId, scope: selectedKeys, dry_run: dryRun },
        });
        if (res.error) apiError = res.error.message || 'Erro ao comunicar com a API da Nuvemshop.';
        else if (res.data?.error) apiError = String(res.data.error);
        else data = res.data;
      }

      if (selected.products) {
        items.push(
          apiError
            ? { key: 'products', label: 'Produtos', status: 'error', detail: apiError }
            : { key: 'products', label: 'Produtos', status: 'ok', detail: `${data?.products_count ?? 0} encontrado(s)` },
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
        if (apiError) {
          items.push({ key: 'orders', label: 'Pedidos', status: 'error', detail: apiError });
        } else if (dryRun) {
          items.push({
            key: 'orders',
            label: 'Pedidos (conferência)',
            status: 'ok',
            detail: `${data?.would_create ?? 0} novo(s) · ${data?.would_update ?? 0} já existente(s)`,
          });
        } else {
          const errs = Number(data?.errors_count ?? 0);
          items.push({
            key: 'orders',
            label: 'Pedidos',
            status: errs > 0 ? 'warn' : 'ok',
            detail: `${data?.created_count ?? 0} criado(s) · ${data?.updated_count ?? 0} atualizado(s)${errs > 0 ? ` · ${errs} erro(s)` : ''}`,
          });
        }
      }

      if (selected.customers) {
        items.push(
          apiError
            ? { key: 'customers', label: 'Clientes', status: 'error', detail: apiError }
            : { key: 'customers', label: 'Clientes', status: 'ok', detail: dryRun ? 'Vinculados ao confirmar pedidos' : 'Atualizados junto aos pedidos' },
        );
      }

      if (selected.statuses) {
        if (dryRun) {
          items.push({
            key: 'statuses',
            label: 'Status do pedido',
            status: 'ok',
            detail: `${NUVEMSHOP_DEFAULT_STATUSES.length} status padrão prontos para salvar`,
          });
        } else {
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
      }

      if (selected.payments) {
        if (apiError) {
          items.push({ key: 'payments', label: 'Formas de pagamento', status: 'error', detail: apiError });
        } else {
          const norm = Number(data?.payments_normalized ?? 0);
          const rev = Number(data?.payments_review_queued ?? 0);
          const leg = Number(data?.legacy_missing_details ?? 0);
          items.push({
            key: 'payments',
            label: 'Formas de pagamento',
            status: rev > 0 ? 'warn' : 'ok',
            detail: `${norm} normalizado(s)${rev > 0 ? ` · ${rev} na fila de revisão` : ''}${leg > 0 ? ` · ${leg} sem payment_details` : ''}`,
          });
        }
      }

      if (!dryRun && data?.batch_id) {
        setLastBatchId(String(data.batch_id));
      } else {
        setLastBatchId(null);
      }

      setResults(items);
      setPhase(dryRun ? 'preview' : 'done');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handlePrimaryAction = async () => {
    if (selectedKeys.length === 0) {
      showError('Selecione pelo menos um item para sincronizar.');
      return;
    }

    const ch = channel.toLowerCase();
    if (ch === 'nuvemshop') {
      await runNuvemshop(true); // sempre começa em modo conferência
      return;
    }

    setBusy(true);
    const items: ResultItem[] = [];
    try {
      if (ch === 'yampi') {
        const { data, error } = await supabase.functions.invoke('yampi-sync', {
          body: { action: 'sync', store_id: storeId, scope: selectedKeys },
        });
        const errMsg = error ? (error.message || 'Erro ao sincronizar Yampi.') : data?.error ? String(data.error) : null;
        if (errMsg) {
          for (const opt of SYNC_OPTIONS) {
            if (!selected[opt.key]) continue;
            items.push({ key: opt.key, label: opt.label, status: 'error', detail: errMsg });
          }
        } else {
          const prods = Number(data?.products ?? 0);
          const vUpd = Number(data?.variants_updated ?? 0);
          const vAdd = Number(data?.variants_added ?? 0);
          const pUpd = Number(data?.prices_updated ?? 0);
          const failed = Number(data?.failed ?? 0);
          if (selected.products) {
            items.push({
              key: 'products',
              label: 'Produtos',
              status: failed > 0 ? 'warn' : 'ok',
              detail: `${prods} sincronizado(s) · ${pUpd} preço(s) atualizado(s)${failed > 0 ? ` · ${failed} falha(s)` : ''}`,
            });
          }
          if (selected.stock) {
            items.push({
              key: 'stock',
              label: 'Estoque',
              status: failed > 0 ? 'warn' : 'ok',
              detail: `${vUpd} variação(ões) atualizada(s) · ${vAdd} adicionada(s)`,
            });
          }
          if (selected.orders) {
            items.push({
              key: 'orders',
              label: 'Pedidos',
              status: 'warn',
              detail: 'Importação via yampi-import-orders (próximo passo: modo conferência)',
            });
          }
          if (selected.customers) {
            items.push({
              key: 'customers',
              label: 'Clientes',
              status: 'warn',
              detail: 'Sincronizado junto à importação de pedidos',
            });
          }
          if (selected.statuses) {
            items.push({
              key: 'statuses',
              label: 'Status do pedido',
              status: 'ok',
              detail: 'Gerenciado via webhook/mapeamento da Yampi',
            });
          }
          if (selected.payments) {
            items.push({
              key: 'payments',
              label: 'Formas de pagamento',
              status: 'warn',
              detail: 'Normalização na fila de revisão ao importar pedidos',
            });
          }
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
      setPhase('done');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async () => {
    if (!lastBatchId) return;
    setBusy(true);
    try {
      const { data, error } = await (supabase as any).rpc('gestor_rollback_import_batch', {
        p_store: storeId,
        p_batch_id: lastBatchId,
      });
      if (error) throw new Error(error.message);
      showSuccess(
        `Lote desfeito: ${data?.deleted_orders ?? 0} pedido(s), ${data?.deleted_items ?? 0} item(ns) e ${data?.deleted_payments ?? 0} pagamento(s) removido(s).`,
      );
      setLastBatchId(null);
      setResults((prev) => [
        ...prev,
        {
          key: 'batch',
          label: 'Rollback do lote',
          status: 'warn',
          detail: `${data?.deleted_orders ?? 0} pedido(s) removido(s)`,
        },
      ]);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const hasErrors = results.some((r) => r.status === 'error');
  const title =
    phase === 'preview'
      ? `Conferência — ${channelLabel}`
      : phase === 'done'
        ? `Resultado da sincronização — ${channelLabel}`
        : `Sincronizar ${channelLabel}`;

  return (
    <SllModal
      open={open}
      onOpenChange={(v) => { if (!v) void handleClose(); }}
      title={title}
      size="md"
      footer={
        phase === 'preview' ? (
          <div className="flex items-center justify-between gap-2">
            <button type="button" disabled={busy} onClick={resetState} className={sllBtnGhost}>
              Voltar
            </button>
            <button
              type="button"
              disabled={busy || hasErrors}
              onClick={() => void runNuvemshop(false)}
              className={sllBtnPrimary + ' inline-flex items-center gap-1.5'}
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
              Confirmar importação
            </button>
          </div>
        ) : phase === 'done' ? (
          <div className="flex items-center justify-between gap-2">
            <div>
              {lastBatchId && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRollback()}
                  className={sllBtnGhost + ' inline-flex items-center gap-1.5 text-rose-600'}
                >
                  <RotateCcw size={14} />
                  Desfazer este lote
                </button>
              )}
            </div>
            <button type="button" disabled={busy} onClick={() => void handleClose()} className={sllBtnPrimary}>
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
                onClick={() => void handlePrimaryAction()}
                className={sllBtnPrimary + ' inline-flex items-center gap-1.5'}
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                {channel.toLowerCase() === 'nuvemshop' ? `Conferir (${selectedKeys.length})` : `Sincronizar (${selectedKeys.length})`}
              </button>
            </div>
          </div>
        )
      }
    >
      {phase !== 'select' ? (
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
              {phase === 'preview'
                ? 'Modo conferência — nada foi gravado ainda'
                : hasErrors
                  ? 'Sincronização concluída com avisos'
                  : 'Sincronização concluída'}
            </p>
            <p className="text-xs text-[color:var(--sll-text-muted)]">
              {phase === 'preview'
                ? 'Revise o resumo abaixo antes de confirmar a importação no Gestor.'
                : `Veja abaixo o resultado de cada item selecionado para ${channelLabel}.`}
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