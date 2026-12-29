import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Printer, RefreshCw } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { brl } from '../services/pedidos';
import { batchPrintLabels, listUnifiedLabels, type UnifiedLabelRow } from '../services/etiquetas';

interface Props {
  open: boolean;
  storeId: string;
  onClose: () => void;
}

const PROVIDER_BADGE: Record<string, { label: string; cls: string }> = {
  melhorenvio: { label: 'Melhor Envio', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  melhor_envio: { label: 'Melhor Envio', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  superfrete: { label: 'SuperFrete', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  frenet: { label: 'Frenet', cls: 'bg-violet-50 text-violet-700 border-violet-200' },
};

export default function UnifiedLabelsModal({ open, storeId, onClose }: Props) {
  const [rows, setRows] = useState<UnifiedLabelRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [filterProvider, setFilterProvider] = useState<string>('all');

  const load = useCallback(async () => {
    if (!storeId) return;
    setLoading(true);
    try {
      const res = await listUnifiedLabels(storeId, 100);
      setRows(res.labels ?? []);
      setSelected({});
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setHasLoaded(true);
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    if (open) void load();
    else { setHasLoaded(false); setRows([]); }
  }, [open, load]);

  const filtered = useMemo(() => {
    if (filterProvider === 'all') return rows;
    if (filterProvider === 'melhorenvio') {
      return rows.filter((r) => r.provider === 'melhorenvio' || r.provider === 'melhor_envio');
    }
    return rows.filter((r) => r.provider === filterProvider);
  }, [rows, filterProvider]);

  const selectedIds = useMemo(
    () => filtered.filter((r) => selected[r.id]).map((r) => r.id),
    [filtered, selected],
  );

  const allChecked = filtered.length > 0 && selectedIds.length === filtered.length;

  function toggleAll() {
    if (allChecked) {
      setSelected({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const r of filtered) next[r.id] = true;
    setSelected(next);
  }

  async function handleBatchPrint() {
    if (selectedIds.length === 0) return;
    setPrinting(true);
    try {
      const res = await batchPrintLabels(storeId, selectedIds);
      const valid = res.results.filter((r) => !!r.url);
      const missing = res.results.filter((r) => !r.url);

      if (valid.length === 0) {
        showError('Nenhuma das etiquetas selecionadas possui URL de PDF pronta ainda.');
        return;
      }

      for (const item of valid) {
        if (item.url) window.open(item.url, '_blank', 'noopener,noreferrer');
      }

      if (missing.length > 0) {
        showError(`${valid.length} aberta(s) para impressão; ${missing.length} sem URL disponível.`);
      } else {
        showSuccess(`${valid.length} etiqueta(s) enviada(s) para impressão.`);
      }
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setPrinting(false);
    }
  }

  return (
    <SllModal
      open={open}
      onOpenChange={(o) => { if (!o) onClose(); }}
      title="Etiquetas prontas · Impressão em lote"
      description="Selecione etiquetas do Melhor Envio, SuperFrete e Frenet para abrir e imprimir tudo de uma vez."
      size="lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-[color:var(--sll-text-muted)]">
            {selectedIds.length} selecionada(s)
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className={sllBtnGhost}>Fechar</button>
            <button
              type="button"
              disabled={printing || selectedIds.length === 0}
              onClick={() => void handleBatchPrint()}
              className={sllBtnPrimary}
            >
              {printing ? <Loader2 size={15} className="animate-spin" /> : <Printer size={15} />}
              Imprimir selecionadas ({selectedIds.length})
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'Todas' },
              { id: 'melhorenvio', label: 'Melhor Envio' },
              { id: 'superfrete', label: 'SuperFrete' },
              { id: 'frenet', label: 'Frenet' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => { setFilterProvider(tab.id); setSelected({}); }}
                className={
                  'rounded-full border px-3 py-1 text-xs font-semibold transition ' +
                  (filterProvider === tab.id
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                    : 'border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] text-[color:var(--sll-b-tx-200)]')
                }
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button type="button" onClick={() => void load()} disabled={loading} className={sllBtnGhost}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
        </div>

        <div className="max-h-[420px] overflow-auto rounded-xl border border-[color:var(--sll-b-card-bd)]">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-[color:var(--sll-b-bg-100)] text-[11px] uppercase tracking-wide text-[color:var(--sll-text-muted)]">
              <tr>
                <th className="w-10 px-3 py-2.5">
                  <input type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="Selecionar todas" />
                </th>
                <th className="px-3 py-2.5">Pedido</th>
                <th className="px-3 py-2.5">Integradora</th>
                <th className="px-3 py-2.5">Serviço</th>
                <th className="px-3 py-2.5">Rastreio</th>
                <th className="px-3 py-2.5 text-right">Valor</th>
                <th className="px-3 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)]">
              {loading || !hasLoaded ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-[color:var(--sll-text-muted)]">
                    <Loader2 size={16} className="mx-auto mb-1 animate-spin" /> Carregando etiquetas...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-[color:var(--sll-text-muted)]">
                    Nenhuma etiqueta comprada encontrada para este filtro.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const badge = PROVIDER_BADGE[r.provider] ?? {
                    label: r.provider,
                    cls: 'bg-[color:var(--sll-surface-2)] text-[color:var(--sll-text)] border-[color:var(--sll-b-bd-200)]',
                  };
                  return (
                    <tr key={r.id} className="hover:bg-[color:var(--sll-b-bg-100)]">
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={!!selected[r.id]}
                          onChange={(e) => setSelected((cur) => ({ ...cur, [r.id]: e.target.checked }))}
                          aria-label={`Selecionar etiqueta do pedido ${r.order_number ?? ''}`}
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[color:var(--sll-b-tx-100)]">
                          #{r.order_number ?? '—'}
                        </div>
                        <div className="truncate text-[11px] text-[color:var(--sll-text-muted)]">
                          {r.customer_name || '—'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-[color:var(--sll-b-tx-200)]">
                        {r.service_name || '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-[color:var(--sll-b-tx-200)]">
                        {r.tracking_code || 'Pendente'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-[color:var(--sll-b-tx-100)]">
                        {r.price != null ? brl(Number(r.price)) : '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        {r.printed_at ? (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                            Impressa
                          </span>
                        ) : r.label_url ? (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                            Pronta
                          </span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                            Aguardando PDF
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </SllModal>
  );
}
