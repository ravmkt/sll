import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { NORMALIZED_METHOD_LABEL } from '../utils/paymentNormalizer';
import type { NormalizedPaymentMethod } from '../utils/paymentNormalizer';

type QueueRow = {
  id: string;
  raw_payment_name: string;
  raw_pattern: string;
  structured_method: string | null;
  gateway_name: string | null;
  orders_count: number;
};

const METHOD_OPTIONS: NormalizedPaymentMethod[] = [
  'credit',
  'debit',
  'pix',
  'boleto',
  'cash',
  'transfer',
  'other',
];

type Props = {
  storeId: string | null;
  channel: string;
  canEdit: boolean;
};

export default function ChannelPaymentReviewCard({ storeId, channel, canEdit }: Props) {
  const [rows, setRows] = useState<QueueRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [choice, setChoice] = useState<Record<string, NormalizedPaymentMethod>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!storeId) return;
    setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from('gestor_payment_review_queue')
        .select('id, raw_payment_name, raw_pattern, structured_method, gateway_name, orders_count')
        .eq('store_id', storeId)
        .eq('channel', channel)
        .eq('resolved', false)
        .order('last_seen_at', { ascending: false });

      if (error) throw error;
      const list = (data ?? []) as QueueRow[];
      setRows(list);
      setChoice((prev) => {
        const next = { ...prev };
        for (const r of list) {
          if (!next[r.id]) next[r.id] = 'other';
        }
        return next;
      });
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [storeId, channel]);

  useEffect(() => {
    void load();
  }, [load]);

  const resolveItem = async (row: QueueRow) => {
    if (!storeId) return;
    const method = choice[row.id] ?? 'other';
    setBusyId(row.id);
    try {
      const { data, error } = await (supabase as any).rpc('gestor_resolve_payment_review', {
        p_store: storeId,
        p_channel: channel,
        p_raw_pattern: row.raw_pattern,
        p_method: method,
      });
      if (error) throw new Error(error.message);
      const updated = Number(data?.retroactive_updated ?? 0);
      showSuccess(
        updated > 0
          ? `Regra salva e ${updated} pedido(s) atualizado(s) retroativamente.`
          : 'Regra salva. Próximos pedidos já entrarão normalizados.',
      );
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  if (loading || rows.length === 0) return null;

  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm">
      <div className="mb-3 flex items-start gap-2.5">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" />
        <div>
          <h3 className="text-sm font-bold text-[color:var(--sll-p-text)]">
            Fila de revisão de formas de pagamento ({rows.length})
          </h3>
          <p className="text-xs text-[color:var(--sll-text-muted)]">
            Os itens abaixo entraram como <strong>Outro</strong> para não travar a importação. Escolha a categoria correta uma única vez para normalizar pedidos futuros e já importados.
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {rows.map((r) => (
          <div
            key={r.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200/80 bg-white px-3.5 py-2.5"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-[color:var(--sll-p-text)]">
                {r.raw_payment_name}
              </p>
              <p className="text-xs text-[color:var(--sll-text-muted)]">
                {r.gateway_name ? `${r.gateway_name} · ` : ''}
                {r.structured_method ? `method: ${r.structured_method} · ` : ''}
                {r.orders_count} pedido(s)
              </p>
            </div>

            <div className="flex items-center gap-2">
              <select
                disabled={!canEdit || busyId === r.id}
                value={choice[r.id] ?? 'other'}
                onChange={(e) =>
                  setChoice((prev) => ({
                    ...prev,
                    [r.id]: e.target.value as NormalizedPaymentMethod,
                  }))
                }
                className={sllFieldCls + ' min-w-[170px]'}
              >
                {METHOD_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {NORMALIZED_METHOD_LABEL[m]}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={!canEdit || busyId === r.id}
                onClick={() => void resolveItem(r)}
                className={sllBtnPrimary + ' inline-flex items-center gap-1.5'}
              >
                {busyId === r.id ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={14} />
                )}
                Aplicar
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}