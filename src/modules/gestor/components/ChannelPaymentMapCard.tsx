import { useCallback, useEffect, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { METHOD_LABEL, METHOD_ORDER, getFinConfig } from '../services/financeiro';
import type { FinMethodKey } from '../services/financeiro';

type Props = { storeId: string | null; channel: string; label: string; canEdit: boolean };
type Row = { platform_method: string; method: FinMethodKey; installments: number | null };

/** Como a plataforma chama cada forma de pagamento e como ela vira no Gestor (gestor_fin_platform_map). */
export default function ChannelPaymentMapCard({ storeId, channel, label, canEdit }: Props) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) return;
    try {
      const c = await getFinConfig(storeId, channel);
      setRows(c.platform_map.map((p) => ({ platform_method: p.platform_method, method: p.method, installments: p.installments ?? null })));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [storeId, channel]);

  useEffect(() => { setRows(null); void load(); }, [load]);

  const setRow = (i: number, patch: Partial<Row>) =>
    setRows((p) => (p ? p.map((r, j) => (j === i ? { ...r, ...patch } : r)) : p));

  const save = async () => {
    if (!storeId || !rows) return;
    const seen = new Set<string>();
    for (const r of rows) {
      const k = r.platform_method.trim().toLowerCase();
      if (!k) { showError('Preencha o nome da forma de pagamento em todas as linhas ou remova a linha vazia.'); return; }
      if (seen.has(k)) { showError(`A forma "${r.platform_method}" está repetida.`); return; }
      seen.add(k);
    }
    setBusy(true);
    try {
      const { error } = await (supabase as any).rpc('gestor_fin_save', {
        p_store: storeId,
        p_channel: channel,
        p_data: {
          platform_map: rows.map((r) => ({
            platform_method: r.platform_method.trim(),
            method: r.method,
            installments: null,
          })),
        },
      });
      if (error) throw new Error(error.message);
      showSuccess('Mapa de pagamentos salvo.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[color:var(--sll-p-text)]">Mapeamento de pagamentos</h3>
          <p className="mt-0.5 text-xs text-[color:var(--sll-b-tx-400)]">
            Como {label} chama cada forma de pagamento e como ela entra no Gestor (as parcelas são importadas automaticamente da venda).
          </p>
        </div>
        {canEdit && (
          <button type="button" disabled={busy || !rows} onClick={() => void save()} className={sllBtnPrimary}>
            {busy && <Loader2 size={15} className="animate-spin" />}Salvar mapa
          </button>
        )}
      </div>

      {err && <p className="text-xs text-[color:var(--sll-text-muted)]">{err}</p>}
      {!err && !rows && <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>}

      {rows && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] text-sm">
            <thead>
              <tr className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">
                <th className="py-2 text-left">Pagamento na plataforma</th>
                <th className="py-2 text-left">Pagamento no Gestor</th>
                {canEdit && <th className="w-10" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--sll-border)]">
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className="py-2 pr-2">
                    <input
                      className={sllFieldCls} disabled={!canEdit} placeholder="ex.: credit_card"
                      value={r.platform_method} onChange={(e) => setRow(i, { platform_method: e.target.value })}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <select
                      className={sllFieldCls + ' cursor-pointer'} disabled={!canEdit} value={r.method}
                      onChange={(e) => setRow(i, { method: e.target.value as FinMethodKey, installments: null })}
                    >
                      {METHOD_ORDER.map((k) => <option key={k} value={k}>{METHOD_LABEL[k]}</option>)}
                    </select>
                  </td>
                  {canEdit && (
                    <td className="py-2 text-center">
                      <button
                        type="button" title="Remover" onClick={() => setRows((p) => (p ? p.filter((_, j) => j !== i) : p))}
                        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-text-muted)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)]"
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={canEdit ? 3 : 2} className="py-6 text-center text-sm text-[color:var(--sll-text-muted)]">
                    Nenhuma forma vinculada neste canal.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}