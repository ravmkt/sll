import { useCallback, useEffect, useState } from 'react';
import { History, Loader2, RotateCcw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';

type BatchRow = {
  id: string;
  batch_id: string;
  channel: string;
  status: 'completed' | 'rolled_back';
  created_count: number;
  updated_count: number;
  errors_count: number;
  payments_normalized: number;
  payments_review_queued: number;
  legacy_missing_details: number;
  created_by_email: string | null;
  created_at: string;
  rolled_back_by_email: string | null;
  rolled_back_at: string | null;
  rollback_summary: {
    deleted_orders?: number;
    deleted_items?: number;
    deleted_payments?: number;
  } | null;
};

type Props = {
  storeId: string | null;
  channel: string;
  canEdit: boolean;
  refreshKey?: number;
};

const fmtDate = (iso: string | null) => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
};

export default function ChannelSyncHistoryCard({ storeId, channel, canEdit, refreshKey = 0 }: Props) {
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmRow, setConfirmRow] = useState<BatchRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!storeId) { setRows([]); setLoading(false); return; }
    setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from('gestor_sync_batches')
        .select(
          'id, batch_id, channel, status, created_count, updated_count, errors_count, payments_normalized, payments_review_queued, legacy_missing_details, created_by_email, created_at, rolled_back_by_email, rolled_back_at, rollback_summary',
        )
        .eq('store_id', storeId)
        .eq('channel', channel.toLowerCase())
        .order('created_at', { ascending: false })
        .limit(10);

      if (error) throw error;
      setErr(null);
      setRows((data ?? []) as BatchRow[]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [storeId, channel]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const handleConfirmRollback = async () => {
    if (!storeId || !confirmRow) return;
    setBusy(true);
    try {
      const { data, error } = await (supabase as any).rpc('gestor_rollback_import_batch', {
        p_store: storeId,
        p_batch_id: confirmRow.batch_id,
        p_source: confirmRow.channel === 'yampi' ? 'yampi' : 'nuvemshop',
      });
      if (error) throw new Error(error.message);
      showSuccess(
        `Lote desfeito: ${data?.deleted_orders ?? 0} pedido(s), ${data?.deleted_items ?? 0} item(ns) e ${data?.deleted_payments ?? 0} pagamento(s) removido(s).`,
      );
      setConfirmRow(null);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-[color:var(--sll-border)] bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History size={16} className="text-[color:var(--sll-b-brand)]" />
          <h3 className="text-sm font-bold text-[color:var(--sll-p-text)]">
            Histórico de sincronizações
          </h3>
        </div>
        {loading && <Loader2 size={14} className="animate-spin text-[color:var(--sll-text-muted)]" />}
      </div>

      {err ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
          Não foi possível carregar o histórico: {err}
        </p>
      ) : loading ? (
        <p className="rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-b-bg-0)] px-3.5 py-3 text-xs text-[color:var(--sll-text-muted)]">Carregando...</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-b-bg-0)] px-3.5 py-3 text-xs text-[color:var(--sll-text-muted)]">
          Nenhuma sincronização registrada neste canal ainda. Assim que você confirmar uma importação, o lote aparecerá aqui com opção de desfazer.
        </p>
      ) : (
      <div className="divide-y divide-[color:var(--sll-border)] rounded-xl border border-[color:var(--sll-border)]">
        {rows.map((r) => (
          <div
            key={r.id}
            className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[color:var(--sll-p-text)]">
                  {fmtDate(r.created_at)}
                </span>
                <span
                  className={
                    'rounded-full px-2 py-0.5 text-[11px] font-bold ' +
                    (r.status === 'rolled_back'
                      ? 'bg-rose-50 text-rose-700'
                      : 'bg-emerald-50 text-emerald-700')
                  }
                >
                  {r.status === 'rolled_back' ? 'Desfeito' : 'Importado'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[color:var(--sll-text-muted)]">
                {r.created_count} criado(s) · {r.updated_count} atualizado(s)
                {r.errors_count > 0 ? ` · ${r.errors_count} erro(s)` : ''}
                {r.payments_normalized > 0 ? ` · ${r.payments_normalized} pag. normalizado(s)` : ''}
                {r.created_by_email ? ` · por ${r.created_by_email}` : ''}
              </p>
              {r.status === 'rolled_back' && (
                <p className="mt-0.5 text-xs text-rose-600">
                  Desfeito em {fmtDate(r.rolled_back_at)}
                  {r.rolled_back_by_email ? ` por ${r.rolled_back_by_email}` : ''}
                  {r.rollback_summary
                    ? ` (${r.rollback_summary.deleted_orders ?? 0} pedido(s), ${r.rollback_summary.deleted_items ?? 0} item(ns), ${r.rollback_summary.deleted_payments ?? 0} pag. removido(s))`
                    : ''}
                </p>
              )}
            </div>

            {r.status === 'completed' && canEdit && (
              <button
                type="button"
                onClick={() => setConfirmRow(r)}
                className={sllBtnGhost + ' inline-flex items-center gap-1.5 text-rose-600'}
              >
                <RotateCcw size={14} />
                Desfazer
              </button>
            )}
          </div>
        ))}
      </div>
      )}

      <SllModal
        open={!!confirmRow}
        onOpenChange={(v) => { if (!v && !busy) setConfirmRow(null); }}
        title="Desfazer lote de sincronização"
        size="sm"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button type="button" disabled={busy} onClick={() => setConfirmRow(null)} className={sllBtnGhost}>
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConfirmRollback()}
              className={sllBtnPrimary + ' inline-flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700'}
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
              Confirmar e desfazer
            </button>
          </div>
        }
      >
        <p className="text-sm text-[color:var(--sll-p-text)]">
          Tem certeza que deseja desfazer o lote importado em{' '}
          <strong>{fmtDate(confirmRow?.created_at ?? null)}</strong>?
        </p>
        <p className="mt-2 text-xs text-[color:var(--sll-text-muted)]">
          Serão removidos apenas os pedidos, itens e pagamentos criados por este lote. Seu usuário e o horário ficarão registrados no histórico.
        </p>
      </SllModal>
    </section>
  );
}