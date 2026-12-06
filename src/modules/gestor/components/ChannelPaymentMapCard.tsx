import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { METHOD_LABEL, METHOD_ORDER, getFinConfig } from '../services/financeiro';
import type { FinMethodKey } from '../services/financeiro';

type Props = { storeId: string | null; channel: string; label: string; canEdit: boolean };
type Row = { platform_method: string; method: FinMethodKey; installments: number | null };

const SUGGESTED: Row[] = [
  { platform_method: 'pix', method: 'pix', installments: null },
  { platform_method: 'credit_card', method: 'credit', installments: null },
  { platform_method: 'pix_in_installments', method: 'credit', installments: null },
  { platform_method: 'billet', method: 'boleto', installments: null },
];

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

  const addSuggested = () =>
    setRows((p) => {
      const cur = p ?? [];
      const have = new Set(cur.map((r) => r.platform_method.trim().toLowerCase()));
      return [...cur, ...SUGGESTED.filter((s) => !have.has(s.platform_method))];
    });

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
            installments: r.method === 'credit' ? r.installments : null,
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
            Como {label} chama cada forma de pagamento (ex.: credit_card) e como ela aparece no Gestor.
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
        <>
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <div className="w-full sm:w-64">
                  <input
                    className={sllFieldCls} disabled={!canEdit} placeholder="ex.: credit_card"
                    value={r.platform_method} onChange={(e) => setRow(i, { platform_method: e.target.value })}
                  />
                </div>
                {r.method === 'credit' ? (
                  <div className="w-28 shrink-0">
                    <input
                      type="number" min={1} max={24} className={sllFieldCls} disabled={!canEdit} placeholder="Parcelas"
                      title="Parcelas fixas (opcional). Em branco usa as parcelas da venda."
                      value={r.installments ?? ''}
                      onChange={(e) => {
                        const v = e.target.value;
                        setRow(i, { installments: v === '' ? null : Math.max(1, Math.min(24, Number(v))) });
                      }}
                    />
                  </div>
                ) : (
                  <div className="hidden w-28 shrink-0 sm:block" aria-hidden="true" />
                )}
                <span className="shrink-0 text-xs text-[color:var(--sll-text-muted)]">vira</span>
                <div className="w-full sm:w-56">
                  <select
                    className={sllFieldCls + ' cursor-pointer'} disabled={!canEdit} value={r.method}
                    onChange={(e) => setRow(i, { method: e.target.value as FinMethodKey, installments: null })}
                  >
                    {METHOD_ORDER.map((k) => <option key={k} value={k}>{METHOD_LABEL[k]}</option>)}
                  </select>
                </div>
                {canEdit && (
                  <button
                    type="button" title="Remover" onClick={() => setRows((p) => (p ? p.filter((_, j) => j !== i) : p))}
                    className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-text-muted)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)]"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}
            {rows.length === 0 && <p className="text-sm text-[color:var(--sll-text-muted)]">Nenhuma forma vinculada.</p>}
          </div>
          {canEdit && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={sllBtnGhost} onClick={() => setRows((p) => [...(p ?? []), { platform_method: '', method: 'credit', installments: null }])}>
                <Plus size={15} /> Adicionar forma
              </button>
              <button type="button" className={sllBtnGhost} onClick={addSuggested}>Usar sugeridas da Yampi</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}