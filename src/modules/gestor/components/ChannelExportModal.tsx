import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Send } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { supabase } from '@/lib/supabase';
import { showError, showSuccess } from '@/utils/toast';
import { humanizeChannelError } from '@/utils/humanizeChannelError';

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  storeId: string;
  entity: 'products' | 'customers';
  selectedIds?: string[];
  categories?: Array<{ id: string; name: string }>;
  defaultCategoryId?: string;
};

type ScopeMode = 'all' | 'selected' | 'category';

export default function ChannelExportModal({
  open,
  onOpenChange,
  storeId,
  entity,
  selectedIds = [],
  categories = [],
  defaultCategoryId = '',
}: Props) {
  const [channel, setChannel] = useState<'nuvemshop' | 'yampi'>('nuvemshop');
  const [scope, setScope] = useState<ScopeMode>(selectedIds.length > 0 ? 'selected' : 'all');
  const [categoryId, setCategoryId] = useState<string>(defaultCategoryId);
  const [createNew, setCreateNew] = useState(true);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [sendStock, setSendStock] = useState(true);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<'config' | 'running' | 'done'>('config');
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [summary, setSummary] = useState<{
    total: number;
    created: number;
    skipped: number;
    noEmail?: number;
    errors: number;
    errorList: Array<{ id: string; name?: string; sku?: string; message: string }>;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setScope(selectedIds.length > 0 ? 'selected' : 'all');
      setCategoryId(defaultCategoryId || (categories[0]?.id ?? ''));
      setPhase('config');
      setProgressText('');
      setProgressPct(0);
      setSummary(null);
    }
  }, [open, selectedIds.length, defaultCategoryId, categories.length]);

  const entityLabel = entity === 'products' ? 'produtos' : 'clientes';

  const handleClose = () => {
    if (busy) return;
    onOpenChange(false);
  };

  const resolveIds = async (): Promise<string[] | undefined> => {
    if (scope === 'selected') {
      if (selectedIds.length === 0) {
        throw new Error(`Nenhum item selecionado para exportar.`);
      }
      return selectedIds;
    }
    if (scope === 'category' && entity === 'products') {
      if (!categoryId) {
        throw new Error('Selecione uma categoria.');
      }
      const { data, error } = await supabase
        .from('products')
        .select('id')
        .eq('store_id', storeId)
        .eq('category_id', categoryId);
      if (error) throw new Error(error.message);
      const ids = (data ?? []).map((r: any) => String(r.id));
      if (ids.length === 0) {
        throw new Error('Nenhum produto encontrado nesta categoria.');
      }
      return ids;
    }
    return undefined;
  };

  const startExport = async () => {
    setBusy(true);
    setPhase('running');
    setProgressPct(1);
    let progressTimer: ReturnType<typeof setInterval> | null = null;
    setProgressText(`A preparar exportação de ${entityLabel}...`);
    try {
      const targetIds = await resolveIds();
      const action = entity === 'products' ? 'export_products' : 'export_customers';
      const idField = entity === 'products' ? 'product_ids' : 'customer_ids';
      const totalField = entity === 'products' ? 'total_products_in_store' : 'total_customers_in_store';

      let offset = 0;
      let hasMore = true;
      let totalTarget = targetIds ? targetIds.length : 0;
      let created = 0;
      let skipped = 0;
      let noEmail = 0;
      let errCount = 0;
      const errorList: Array<{ id: string; name?: string; sku?: string; message: string }> = [];

      if (channel === 'yampi' && entity === 'products') {
        let yampiIds = targetIds;
        if (!yampiIds || yampiIds.length === 0) {
          const { data: prodRows, error: prodErr } = await supabase
            .from('products')
            .select('id')
            .eq('store_id', storeId)
            .limit(500);
          if (prodErr) throw new Error(prodErr.message);
          yampiIds = (prodRows ?? []).map((r: any) => String(r.id));
        }

        totalTarget = yampiIds.length;
        const yampiBatchSize = 5;

        for (let i = 0; i < totalTarget; i += yampiBatchSize) {
          const chunk = yampiIds.slice(i, i + yampiBatchSize);
          const batchEnd = Math.min(i + chunk.length, totalTarget);
          const startPct = totalTarget > 0 ? Math.min(95, Math.round((i / totalTarget) * 100)) : 1;
          const capPct = totalTarget > 0 ? Math.min(95, Math.round((batchEnd / totalTarget) * 100)) : 90;

          setProgressPct((prev) => Math.max(prev, Math.max(1, startPct)));
          if (progressTimer) clearInterval(progressTimer);
          progressTimer = setInterval(() => {
            setProgressPct((prev) => (prev < capPct ? prev + 1 : prev));
          }, 350);

          setProgressText(
            `Enviando ${i + 1}–${batchEnd} de ${totalTarget} ${entityLabel} para Yampi · criados/atualizados: ${created} · pulados: ${skipped} · erros: ${errCount}`,
          );

          const { data, error } = await supabase.functions.invoke('yampi-sync', {
            body: {
              store_id: storeId,
              action: 'push_products',
              product_ids: chunk,
              create_new: createNew,
              update_existing: updateExisting,
              stock: sendStock,
            },
          });
          if (error) throw new Error(error.message || 'Erro ao comunicar com a Yampi.');
          if ((data as any)?.error) throw new Error(String((data as any).error));

          const d = (data ?? {}) as Record<string, any>;
          created += Number(d.created ?? 0) + Number(d.updated ?? 0);
          skipped += Number(d.skipped ?? 0);
          const chunkFailed = Number(d.failed ?? 0);
          errCount += chunkFailed;

          if (Array.isArray(d.errors) && d.errors.length > 0) {
            for (const er of d.errors) {
              if (errorList.length < 100) {
                errorList.push({
                  id: String(er.product_id ?? `lote-${i + 1}`),
                  name: er.name ? String(er.name) : undefined,
                  sku: er.sku ? String(er.sku) : undefined,
                  message: String(er.message ?? ''),
                });
              }
            }
          } else if (d.first_error && errorList.length < 100) {
            errorList.push({
              id: `lote-${i + 1}`,
              message: String(d.first_error),
            });
          }

          if (progressTimer) { clearInterval(progressTimer); progressTimer = null; }
          const pct = totalTarget > 0 ? Math.min(100, Math.round((batchEnd / totalTarget) * 100)) : 100;
          setProgressPct(pct);
          setProgressText(
            `${batchEnd} de ${totalTarget} ${entityLabel} processados · criados/atualizados: ${created} · pulados: ${skipped} · erros: ${errCount}`,
          );

          if (batchEnd < totalTarget) {
            await new Promise((r) => setTimeout(r, 800));
          }
        }
        hasMore = false;
      }

      const batchSize = entity === 'customers' ? 5 : 10;
      while (hasMore) {
        const batchEnd = totalTarget > 0 ? Math.min(offset + batchSize, totalTarget) : offset + batchSize;
        const startPct = totalTarget > 0 ? Math.min(95, Math.round((offset / totalTarget) * 100)) : 1;
        const capPct = totalTarget > 0 ? Math.min(95, Math.round((batchEnd / totalTarget) * 100)) : 90;
        setProgressPct((prev) => Math.max(prev, Math.max(1, startPct)));
        if (progressTimer) clearInterval(progressTimer);
        progressTimer = setInterval(() => {
          setProgressPct((prev) => (prev < capPct ? prev + 1 : prev));
        }, 350);
        setProgressText(
          `Enviando ${offset + 1}–${batchEnd}${totalTarget > 0 ? ` de ${totalTarget}` : ''} ${entityLabel} · criados: ${created} · pulados: ${skipped} · erros: ${errCount}`,
        );
        const body: Record<string, any> = {
          store_id: storeId,
          action,
          dry_run: false,
          offset,
          limit: batchSize,
        };
        if (targetIds) body[idField] = targetIds;
        if (entity === 'products') {
          body.create_new = createNew;
          body.update_existing = updateExisting;
          body.send_stock = sendStock;
        }

        const { data, error } = await supabase.functions.invoke('nuvemshop-sync', { body });
        if (error) throw new Error(error.message || 'Erro ao comunicar com a Nuvemshop.');
        if ((data as any)?.error) throw new Error(String((data as any).error));

        const d = (data ?? {}) as Record<string, any>;
        if (!targetIds) {
          totalTarget = Number(d[totalField] ?? totalTarget);
        }

        created += Number(d.created_count ?? 0);
        skipped += Number(d.skipped_existing_sku ?? d.skipped_existing ?? 0);
        noEmail += Number(d.skipped_no_email ?? 0);
        errCount += Number(d.errors_count ?? 0);

        if (Array.isArray(d.errors)) {
          for (const er of d.errors) {
            if (errorList.length < 100) {
              errorList.push({
                id: String(er.product_id ?? er.customer_id ?? 'item'),
                name: er.name ? String(er.name) : undefined,
                sku: er.sku ? String(er.sku) : undefined,
                message: String(er.message ?? ''),
              });
            }
          }
        }

        offset = Number(d.next_offset ?? offset + 10);
        const processed = totalTarget > 0 ? Math.min(offset, totalTarget) : offset;
        if (progressTimer) { clearInterval(progressTimer); progressTimer = null; }
        const pct = totalTarget > 0 ? Math.min(100, Math.round((processed / totalTarget) * 100)) : 50;
        setProgressPct(pct);
        setProgressText(
          `${processed}${totalTarget > 0 ? ` de ${totalTarget}` : ''} ${entityLabel} processados · criados: ${created} · pulados: ${skipped} · erros: ${errCount}`,
        );

        const hit429 = Array.isArray(d.errors) && d.errors.some((er: any) => /429|1015|rate/i.test(String(er?.message ?? '')));
        if (hit429) {
          errorList.unshift({
            id: 'rate-limit',
            message: 'A Nuvemshop/Cloudflare limitou temporariamente as requisições (429 / Error 1015). A exportação foi pausada para não estender o bloqueio — aguarde alguns minutos antes de tentar novamente.',
          });
          hasMore = false;
          break;
        }
        hasMore = Boolean(d.has_more);
        if (hasMore) {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }

      if (progressTimer) { clearInterval(progressTimer); progressTimer = null; }
      setProgressPct(100);
      setSummary({ total: totalTarget || offset, created, skipped, noEmail, errors: errCount, errorList });
      setPhase('done');
      if (errCount === 0) {
        showSuccess(`Exportação concluída: ${created} criado(s).`);
      }
    } catch (e) {
      showError(e instanceof Error ? e.message : `Erro ao exportar ${entityLabel}.`);
      setPhase('config');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SllModal
      open={open}
      onOpenChange={(v) => { if (!v) handleClose(); }}
      title={`Exportar ${entityLabel} (Gestor → Canal)`}
      size="md"
      footer={
        phase === 'done' ? (
          <div className="flex justify-end">
            <button type="button" onClick={handleClose} className={sllBtnPrimary}>
              OK, entendi
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2">
            <button type="button" disabled={busy} onClick={handleClose} className={sllBtnGhost}>
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void startExport()}
              className={sllBtnPrimary + ' inline-flex items-center gap-1.5'}
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              {busy ? 'A exportar...' : 'Iniciar exportação'}
            </button>
          </div>
        )
      }
    >
      {phase === 'running' ? (
        <div className="space-y-4 py-2">
          <p className="text-sm font-semibold text-[color:var(--sll-p-text)]">
            Exportação em curso (Gestor → {channel === 'yampi' ? 'Yampi' : 'Nuvemshop'})
          </p>
          <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/70 p-4">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-sky-900">
              <span>{progressText}</span>
              <span className="shrink-0 tabular-nums">{progressPct}%</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-sky-100">
              <div
                className="h-full rounded-full bg-[#0094EB] transition-all duration-300"
                style={{ width: `${Math.max(progressPct, 1)}%` }}
              />
            </div>
          </div>
          <p className="text-xs text-[color:var(--sll-text-muted)]">
            Mantenha esta janela aberta até concluir. Os dados são enviados em lotes de {entity === 'customers' ? 5 : 10}.
          </p>
        </div>
      ) : phase === 'done' && summary ? (
        <div className="space-y-4">
          <div className="flex flex-col items-center text-center">
            {summary.errors > 0 ? (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                <AlertTriangle size={26} />
              </div>
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <CheckCircle2 size={26} />
              </div>
            )}
            <p className="mt-2 text-sm font-bold text-[color:var(--sll-p-text)]">
              {summary.errors > 0 ? 'Exportação concluída com avisos' : 'Exportação concluída'}
            </p>
            <p className="text-xs text-[color:var(--sll-text-muted)]">
              {summary.created} criado(s) · {summary.skipped} já existente(s)
              {entity === 'customers' && summary.noEmail ? ` · ${summary.noEmail} sem e-mail` : ''}
              {` · ${summary.errors} erro(s)`}
            </p>
          </div>
          {summary.errorList.length > 0 && (
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
              <div className="mb-1 flex items-center justify-between gap-2">
                <p className="font-bold">Itens com erro ({summary.errorList.length}):</p>
                <button
                  type="button"
                  onClick={() => {
                    const txt = summary.errorList
                      .map((er) => `${er.name ? er.name + ' ' : ''}${er.sku ? `[SKU: ${er.sku}] ` : ''}— ${humanizeChannelError(er.message)}`)
                      .join('\n');
                    navigator.clipboard?.writeText(txt);
                    showSuccess('Lista de erros copiada.');
                  }}
                  className="cursor-pointer rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Copiar lista
                </button>
              </div>
              {summary.errorList.map((er, i) => (
                <div key={i} className="break-words border-t border-amber-200/70 pt-1.5">
                  <p>
                    • <strong>{er.name || er.id.slice(0, 8)}</strong>
                    {er.sku ? <span className="text-amber-800"> · SKU: <code>{er.sku}</code></span> : null}
                  </p>
                  <p className="mt-0.5 text-amber-950">{humanizeChannelError(er.message)}</p>
                  <details className="mt-0.5">
                    <summary className="cursor-pointer text-[10px] font-medium text-amber-700 hover:underline">
                      Ver detalhe técnico
                    </summary>
                    <p className="mt-0.5 break-all rounded bg-amber-100/70 px-1.5 py-1 font-mono text-[10px] text-amber-900">
                      {er.message}
                    </p>
                  </details>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-[color:var(--sll-p-text)]">Canal de destino</label>
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value as 'nuvemshop' | 'yampi')}
              className="w-full rounded-xl border border-[color:var(--sll-border)] bg-white px-3 py-2 text-sm"
            >
              <option value="nuvemshop">Nuvemshop</option>
              {entity === 'products' && <option value="yampi">Yampi</option>}
            </select>
          </div>

          {entity === 'products' && (
            <div className="space-y-2 rounded-xl border border-[color:var(--sll-border)] bg-slate-50/70 p-3">
              <p className="text-xs font-bold text-[color:var(--sll-p-text)]">Opções de envio</p>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[color:var(--sll-p-text)]">
                <input
                  type="checkbox"
                  checked={createNew}
                  onChange={(e) => setCreateNew(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                <span>Criar produtos que ainda não existem no canal</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[color:var(--sll-p-text)]">
                <input
                  type="checkbox"
                  checked={updateExisting}
                  onChange={(e) => setUpdateExisting(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                <span>Atualizar produtos já existentes no canal</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[color:var(--sll-p-text)]">
                <input
                  type="checkbox"
                  checked={sendStock}
                  onChange={(e) => setSendStock(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                <span>Enviar / atualizar estoque</span>
              </label>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-xs font-bold text-[color:var(--sll-p-text)]">O que exportar?</label>
            <div className="grid gap-2">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={
                  'rounded-xl border px-3 py-2.5 text-left text-xs transition ' +
                  (scope === 'all'
                    ? 'border-[#0094EB] bg-sky-50 font-bold text-sky-900'
                    : 'border-[color:var(--sll-border)] bg-white text-slate-700')
                }
              >
                Todos os {entityLabel} da loja
              </button>

              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setScope('selected')}
                  className={
                    'rounded-xl border px-3 py-2.5 text-left text-xs transition ' +
                    (scope === 'selected'
                      ? 'border-[#0094EB] bg-sky-50 font-bold text-sky-900'
                      : 'border-[color:var(--sll-border)] bg-white text-slate-700')
                  }
                >
                  Apenas os selecionados ({selectedIds.length})
                </button>
              )}

              {entity === 'products' && categories.length > 0 && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setScope('category')}
                    className={
                      'w-full rounded-xl border px-3 py-2.5 text-left text-xs transition ' +
                      (scope === 'category'
                        ? 'border-[#0094EB] bg-sky-50 font-bold text-sky-900'
                        : 'border-[color:var(--sll-border)] bg-white text-slate-700')
                    }
                  >
                    Por categoria específica
                  </button>
                  {scope === 'category' && (
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="w-full rounded-xl border border-[color:var(--sll-border)] bg-white px-3 py-2 text-sm"
                    >
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </SllModal>
  );
}