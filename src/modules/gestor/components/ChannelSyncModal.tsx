import { useMemo, useState } from 'react';
import {
  CheckSquare, Loader2, Package, RefreshCw, ShoppingBag,
  Square, Tag, Users, Wallet, Boxes,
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

const SYNC_OPTIONS: OptionDef[] = [
  { key: 'products', label: 'Produtos', desc: 'Importar/atualizar título, SKU, variações e preços', icon: Package },
  { key: 'stock', label: 'Estoque', desc: 'Atualizar saldos disponíveis no canal', icon: Boxes },
  { key: 'orders', label: 'Pedidos', desc: 'Puxar pedidos recentes e atualizar existentes', icon: ShoppingBag },
  { key: 'customers', label: 'Clientes', desc: 'Sincronizar cadastro básico dos compradores', icon: Users },
  { key: 'statuses', label: 'Status do pedido', desc: 'Pré-preencher/atualizar o mapa de status do canal', icon: Tag },
  { key: 'payments', label: 'Formas de pagamento', desc: 'Atualizar meios de pagamento identificados', icon: Wallet },
];

const NUVEMSHOP_DEFAULT_STATUSES: StatusRow[] = [
  { external_status: 'open', gestor_status: 'novo', payment_status: 'pendente', returns_stock: false },
  { external_status: 'paid', gestor_status: 'aprovado', payment_status: 'pago', returns_stock: false },
  { external_status: 'closed', gestor_status: 'entregue', payment_status: 'pago', returns_stock: false },
  { external_status: 'cancelled', gestor_status: 'cancelado', payment_status: 'cancelado', returns_stock: true },
  { external_status: 'refunded', gestor_status: 'cancelado', payment_status: 'estornado', returns_stock: true },
  { external_status: 'voided', gestor_status: 'cancelado', payment_status: 'cancelado', returns_stock: true },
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

  const handleSync = async () => {
    if (selectedKeys.length === 0) {
      showError('Selecione pelo menos um item para sincronizar.');
      return;
    }

    setBusy(true);
    try {
      const ch = channel.toLowerCase();
      const summary: string[] = [];

      if (ch === 'nuvemshop') {
        if (selected.statuses) {
          try {
            await saveStatusMap(storeId, 'nuvemshop', NUVEMSHOP_DEFAULT_STATUSES);
            summary.push(`${NUVEMSHOP_DEFAULT_STATUSES.length} status mapeados`);
          } catch (e) {
            console.warn('saveStatusMap nuvemshop:', e);
          }
        }

        if (selected.products || selected.stock || selected.orders || selected.customers || selected.payments) {
          const { data, error } = await supabase.functions.invoke('nuvemshop-sync', {
            body: { store_id: storeId, scope: selectedKeys },
          });
          if (error) throw new Error(error.message || 'Erro ao sincronizar Nuvemshop.');
          if (data?.error) throw new Error(String(data.error));
          summary.push(`${data?.products_count ?? 0} produtos`);
          summary.push(`${data?.orders_count ?? 0} pedidos`);
        }
      } else if (ch === 'yampi') {
        const { data, error } = await supabase.functions.invoke('yampi-sync', {
          body: { store_id: storeId, scope: selectedKeys },
        });
        if (error) throw new Error(error.message || 'Erro ao sincronizar Yampi.');
        if (data?.error) throw new Error(String(data.error));
        summary.push('Yampi sincronizada');
      } else {
        throw new Error(`Sincronização direta ainda não disponível para ${channelLabel}.`);
      }

      showSuccess(
        summary.length > 0
          ? `${channelLabel} sincronizada (${summary.join(' · ')}).`
          : `${channelLabel} sincronizada com sucesso.`,
      );
      await onSynced?.();
      onOpenChange(false);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SllModal
      open={open}
      onOpenChange={(v) => { if (!busy) onOpenChange(v); }}
      title={`Sincronizar ${channelLabel}`}
      size="md"
      footer={(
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
            <button type="button" disabled={busy} onClick={() => onOpenChange(false)} className={sllBtnGhost}>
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
      )}
    >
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
    </SllModal>
  );
}