import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileSpreadsheet,
  Cloud,
  Loader2,
  Send,
  Settings2,
  Store,
  ArrowRight,
} from 'lucide-react';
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
  onExportSheet?: () => void;
};

type ScopeMode = 'all' | 'selected' | 'category';
type ChannelKey = 'nuvemshop' | 'yampi';

type ErrorEntry = {
  id: string;
  name?: string;
  sku?: string;
  message: string;
};

type ExportSummary = {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  noEmail?: number;
  errors: number;
  errorList: ErrorEntry[];
};

export default function ChannelExportModal({
  open,
  onOpenChange,
  storeId,
  entity,
  selectedIds = [],
  categories = [],
  defaultCategoryId = '',
  onExportSheet,
}: Props) {
  const [exportTab, setExportTab] = useState<'sheet' | 'platform'>('sheet');
  const [channel, setChannel] = useState<ChannelKey | null>(null);
  const [scope, setScope] = useState<ScopeMode>(selectedIds.length > 0 ? 'selected' : 'all');
  const [categoryId, setCategoryId] = useState<string>(defaultCategoryId);
  const [createNew, setCreateNew] = useState(false);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [sendStock, setSendStock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<'config' | 'running' | 'done'>('config');
  const [progressText, setProgressText] = useState('');
  const [progressCounts, setProgressCounts] = useState({
    created: 0,
    skipped: 0,
    updated: 0,
    errors: 0,
  });
  const [progressPct, setProgressPct] = useState(0);
  const [summary, setSummary] = useState<ExportSummary | null>(null);
  const cancelRef = useRef(false);
  const errorBoxRef = useRef<HTMLDivElement | null>(null);

  const entityLabel = entity === 'products' ? 'produtos' : 'clientes';
  const modalTitle = entity === 'products' ? 'Exportar produtos' : 'Exportar clientes';

  useEffect(() => {
    if (open) {
      setScope(selectedIds.length > 0 ? 'selected' : 'all');
      setCategoryId(defaultCategoryId);
      setPhase('config');
      setBusy(false);
      setProgressText('');
      setProgressPct(0);
      setProgressCounts({ created: 0, skipped: 0, updated: 0, errors: 0 });
      setSummary(null);
      cancelRef.current = false;
    }
  }, [open, selectedIds.length, defaultCategoryId]);

  const handleClose = () => {
    if (busy) {
      cancelRef.current = true;
    }
    onOpenChange(false);
  };

  const resolveTargetIds = async (): Promise<string[] | undefined> => {
    if (scope === 'selected') {
      if (selectedIds.length === 0) {
        throw new Error(`Selecione pelo menos um item em ${entityLabel} para exportar.`);
      }
      return selectedIds;
    }
    if (scope === 'category' && entity === 'products') {
      if (!categoryId) {
        throw new Error('Escolha uma categoria para exportar.');
      }
      const { data, error } = await supabase
        .from('products')
        .select('id')
        .eq('store_id', storeId)
        .eq('category_id', categoryId)
        .limit(500);
      if (error) throw new Error(error.message);
      const ids = (data ?? []).map((r: any) => String(r.id));
      if (ids.length === 0) {
        throw new Error('Nenhum produto encontrado nessa categoria.');
      }
      return ids;
    }
    return undefined;
  };

  const startExport = async () => {

    if (channel === 'yampi' && entity === 'customers') {
      showError('Exportação direta de clientes para Yampi indisponível no momento; use CSV/XML ou selecione Produtos.');
      return;
    }
    if (!storeId) {
      showError('Loja não identificada.');
      return;
    }
    cancelRef.current = false;
    setBusy(true);
    setPhase('running');
    setProgressPct(1);
    setProgressCounts({ created: 0, skipped: 0, updated: 0, errors: 0 });
    setProgressText(`Preparando envio de ${entityLabel}...`);

    let progressTimer: ReturnType<typeof setInterval> | null = null;
    try {
      const targetIds = await resolveTargetIds();
      let offset = 0;
      let totalTarget = targetIds ? targetIds.length : 0;
      let hasMore = true;
      let created = 0;
      let updated = 0;
      let skipped = 0;
      let noEmail = 0;
      let errCount = 0;
      const errorList: ErrorEntry[] = [];

      const action = entity === 'products' ? 'export_products' : 'export_customers';
      const idField = entity === 'products' ? 'product_ids' : 'customer_ids';
      const totalField = entity === 'products' ? 'total_products' : 'total_customers';

      if (channel === 'yampi' && entity === 'products') {
        let yampiIds = targetIds;
        if (!yampiIds || yampiIds.length === 0) {
          const collected: string[] = [];
          for (let from = 0; ; from += 1000) {
            const { data: prodRows, error: prodErr } = await supabase
              .from('products')
              .select('id')
              .eq('store_id', storeId)
              .order('id')
              .range(from, from + 999);
            if (prodErr) throw new Error(prodErr.message);
            collected.push(...(prodRows ?? []).map((r: any) => String(r.id)));
            if (!prodRows || prodRows.length < 1000) break;
          }
          yampiIds = collected;
        }

        totalTarget = yampiIds.length;
        const yampiBatchSize = 5;

        for (let i = 0; i < totalTarget; i += yampiBatchSize) {
          if (cancelRef.current) break;
          const chunk = yampiIds.slice(i, i + yampiBatchSize);
          const batchEnd = Math.min(i + chunk.length, totalTarget);
          const startPct = totalTarget > 0 ? Math.min(95, Math.round((i / totalTarget) * 100)) : 1;
          const capPct = totalTarget > 0 ? Math.min(95, Math.round((batchEnd / totalTarget) * 100)) : 90;

          setProgressPct((prev) => Math.max(prev, Math.max(1, startPct)));
          if (progressTimer) clearInterval(progressTimer);
          progressTimer = setInterval(() => {
            setProgressPct((prev) => (prev < capPct ? prev + 1 : prev));
          }, 350);

          setProgressText(`Enviando ${i + 1}–${batchEnd} de ${totalTarget} ${entityLabel}`);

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
          if (error || (data as any)?.error) {
            const batchErr = String((data as any)?.error || error?.message || 'Erro ao comunicar com a Yampi.');
            errCount += chunk.length;
            setProgressCounts({ created, skipped, updated, errors: errCount });
            if (errorList.length < 100) {
              errorList.push({ id: `lote-${i + 1}`, message: batchErr });
            }
            if (/429|1015|rate.?limit|limite de requisi/i.test(batchErr)) {
              showError('A Yampi limitou temporariamente as requisições (429 / 1015). A exportação foi pausada — aguarde alguns minutos antes de tentar novamente.');
              break;
            }
            if (progressTimer) {
              clearInterval(progressTimer);
              progressTimer = null;
            }
            continue;
          }

          const d = (data ?? {}) as Record<string, any>;
          created += Number(d.created ?? 0);
          updated += Number(d.updated ?? 0);
          skipped += Number(d.skipped ?? 0);
          errCount += Number(d.failed ?? 0);
          setProgressCounts({ created, skipped, updated, errors: errCount });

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

          const hitRateLimit =
            Boolean(d.rate_limited) ||
            (Array.isArray(d.errors) &&
              d.errors.some((er: any) => /429|1015|rate.?limit|limite de requisi/i.test(String(er?.message ?? ''))));
          if (hitRateLimit) {
            showError('A Yampi limitou temporariamente as requisições (429 / 1015). A exportação foi pausada — aguarde alguns minutos antes de tentar novamente.');
            break;
          }

          if (progressTimer) {
            clearInterval(progressTimer);
            progressTimer = null;
          }
          const pct = totalTarget > 0 ? Math.min(100, Math.round((batchEnd / totalTarget) * 100)) : 100;
          setProgressPct(pct);
          setProgressText(`Enviando ${batchEnd} de ${totalTarget} ${entityLabel}`);

          if (batchEnd < totalTarget && !cancelRef.current) {
            await new Promise((r) => setTimeout(r, 800));
          }
        }
        hasMore = false;
      }

      const batchSize = entity === 'customers' ? 5 : 10;
      while (hasMore && !cancelRef.current) {
        const batchEnd = totalTarget > 0 ? Math.min(offset + batchSize, totalTarget) : offset + batchSize;
        const startPct = totalTarget > 0 ? Math.min(95, Math.round((offset / totalTarget) * 100)) : 1;
        const capPct = totalTarget > 0 ? Math.min(95, Math.round((batchEnd / totalTarget) * 100)) : 90;

        setProgressPct((prev) => Math.max(prev, Math.max(1, startPct)));
        if (progressTimer) clearInterval(progressTimer);
        progressTimer = setInterval(() => {
          setProgressPct((prev) => (prev < capPct ? prev + 1 : prev));
        }, 350);

        setProgressText(
          `Enviando ${offset + 1}–${batchEnd}${totalTarget > 0 ? ` de ${totalTarget}` : ''} ${entityLabel}`,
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
        updated += Number(d.updated_count ?? 0);
        skipped += Number(d.skipped_existing_sku ?? d.skipped_existing ?? 0);
        noEmail += Number(d.skipped_no_email ?? 0);
        errCount += Number(d.errors_count ?? 0);
        setProgressCounts({ created, skipped, updated, errors: errCount });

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

        offset = Number(d.next_offset ?? offset + batchSize);
        const processed = totalTarget > 0 ? Math.min(offset, totalTarget) : offset;
        if (progressTimer) {
          clearInterval(progressTimer);
          progressTimer = null;
        }
        const pct = totalTarget > 0 ? Math.min(100, Math.round((processed / totalTarget) * 100)) : 50;
        setProgressPct(pct);
        setProgressText(
          `${processed}${totalTarget > 0 ? ` de ${totalTarget}` : ''} ${entityLabel} processados`,
        );

        const hit429 =
          Boolean(d.rate_limited) ||
          (Array.isArray(d.errors) &&
            d.errors.some((er: any) => /429|1015|rate.?limit|limite de requisi/i.test(String(er?.message ?? ''))));
        if (hit429) {
          errorList.unshift({
            id: 'rate-limit',
            message:
              'A Nuvemshop/Cloudflare limitou temporariamente as requisições (429 / Error 1015). A exportação foi pausada para não estender o bloqueio — aguarde alguns minutos antes de tentar novamente.',
          });
          hasMore = false;
          break;
        }
        hasMore = Boolean(d.has_more);
        if (hasMore && !cancelRef.current) {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }

      if (progressTimer) {
        clearInterval(progressTimer);
        progressTimer = null;
      }
      setProgressPct(100);
      setSummary({
        total: totalTarget || offset,
        created,
        updated,
        skipped,
        noEmail,
        errors: errCount,
        errorList,
      });
      setPhase('done');
      if (errCount === 0 && !cancelRef.current) {
        const parts: string[] = [];
        if (created > 0) parts.push(`${created} criado(s)`);
        if (updated > 0) parts.push(`${updated} atualizado(s)`);
        if (skipped > 0) parts.push(`${skipped} pulado(s)`);
        showSuccess(`Exportação concluída: ${parts.length ? parts.join(', ') : 'nenhuma alteração'}.`);
      }
    } catch (e) {
      if (progressTimer) clearInterval(progressTimer);
      showError(humanizeChannelError(e instanceof Error ? e.message : `Erro ao exportar ${entityLabel}.`));
      setPhase('config');
    } finally {
      setBusy(false);
    }
  };

  const renderChannelCard = (
    key: ChannelKey,
    label: string,
    accentBg: string,
    accentText: string,
    icon: React.ReactNode,
  ) => {
    const active = channel === key;
    return (
      <button
        type="button"
        onClick={() => setChannel(key)}
        className={
          'flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition ' +
          (active
            ? 'border-[#0094EB] bg-sky-50/70 ring-1 ring-[#0094EB]/30'
            : 'border-slate-200 bg-white hover:border-slate-300')
        }
      >
        <span
          className={
            'flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold ' +
            (active
              ? 'border-[#0094EB] bg-[#0094EB] text-white'
              : 'border-slate-300 bg-white text-transparent')
          }
        >
          ✓
        </span>
        <span
          className={`flex h-14 w-14 shrink-0 items-center justify-center ${accentBg} ${accentText}`}
        >
          {icon}
        </span>
        <div className="min-w-0 leading-tight">
          <p className="truncate text-xs font-bold text-slate-900">{label}</p>
          {null} 
        </div>
      </button>
    );
  };

  return (
    <SllModal
      open={open}
      onOpenChange={(v) => {
        if (!v) handleClose();
      }}
      title={modalTitle}
      size="lg"
      footer={
        phase === 'done' && summary ? (
          <div className="flex w-full justify-center">
            {summary.errors > 0 && summary.errorList.length > 0 ? (
              <button
                type="button"
                onClick={() => errorBoxRef.current?.scrollIntoView({ behavior: 'smooth' })}
                className={sllBtnPrimary + ' min-w-[180px]'}
              >
                {entity === 'customers' ? 'Ver clientes com erro' : 'Ver produtos com erro'}
              </button>
            ) : (
              <button type="button" onClick={handleClose} className={sllBtnPrimary + ' min-w-[160px]'}>
                Fechar
              </button>
            )}
          </div>
        ) : phase === 'running' ? (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                cancelRef.current = true;
              }}
              className={sllBtnGhost}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled
              className={sllBtnPrimary + ' inline-flex items-center gap-1.5 opacity-80'}
            >
              <Loader2 size={14} className="animate-spin" />
              A exportar...
            </button>
          </div>
        ) : Boolean(onExportSheet) && exportTab === 'sheet' ? null : (
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={handleClose} className={sllBtnGhost}>
              Cancelar
            </button>
            {channel === 'yampi' && entity === 'customers' && (<p className="mb-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">Yampi clientes: indisponível por enquanto, use Planilha/CSV.</p>)}
            <button
              type="button"
              disabled={busy || !channel || (channel === 'yampi' && entity === 'customers')}
              onClick={() => void startExport()} title={channel === 'yampi' && entity === 'customers' ? 'Yampi clientes: indisponível por enquanto, use Planilha/CSV' : undefined}
              className={sllBtnPrimary + ' inline-flex items-center gap-1.5'}
            >
              <Send size={14} />
              Iniciar exportação
            </button>
          </div>
        )
      }
    >
      {phase === 'running' ? (
        <div className="space-y-4 py-3">
          <div className="flex items-center justify-center gap-3 py-1">
            <img
              src="/assets/gestor-logo-ico.png"
              alt="SLL Hub"
              className="h-20 w-20 object-contain"
            />
            <img
              src="/assets/seta.png"
              alt="para"
              className="h-8 w-8 object-contain"
            />
            <img
              src={
                channel === 'yampi'
                  ? '/assets/platforms/yampi-square.png'
                  : '/assets/platforms/nuvemshop-square.png'
              }
              alt={channel === 'yampi' ? 'Yampi' : 'Nuvemshop'}
              className="h-20 w-20 object-contain"
            />
          </div>

          <div className="space-y-2.5 rounded-2xl border border-sky-200 bg-sky-50/70 p-4">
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
            <p className="text-center text-[11px] font-medium text-sky-800">
              criados: {progressCounts.created} - pulados: {progressCounts.skipped} - atualizados:{' '}
              {progressCounts.updated} - erros: {progressCounts.errors}
            </p>
          </div>

          <p className="text-xs text-[color:var(--sll-text-muted)]">
            Mantenha esta janela aberta até concluir.
          </p>
        </div>
      ) : phase === 'done' && summary ? (
        <div className="space-y-4 py-2">
          {summary.errors === 0 ? (
            <>
              <div className="flex flex-col items-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                  <CheckCircle2 size={30} />
                </div>
                <p className="mt-2.5 text-sm font-bold text-[color:var(--sll-p-text)]">
                  Exportação concluída
                </p>
              </div>
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-center text-xs font-bold text-sky-900">
                Criados: {summary.created} - Pulados: {summary.skipped} - Atualizados:{' '}
                {summary.updated} - Erros: 0
                {entity === 'customers' && summary.noEmail ? ` - Sem e-mail: ${summary.noEmail}` : ''}
              </div>
            </>
          ) : (
            <>
              <p className="text-center text-xs font-bold text-sky-900">
                Criados: {summary.created} - Pulados: {summary.skipped} - Atualizados:{' '}
                {summary.updated} -{' '}
                <span className="text-red-600">Erros: {summary.errors}</span>
                {entity === 'customers' && summary.noEmail ? ` - Sem e-mail: ${summary.noEmail}` : ''}
              </p>

              {summary.errorList.length > 0 && (
                <div
                  ref={errorBoxRef}
                  className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900"
                >
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <p className="font-bold">Itens com erro ({summary.errorList.length}):</p>
                    <button
                      type="button"
                      onClick={() => {
                        const txt = summary.errorList
                          .map(
                            (er) =>
                              `${er.name ? er.name + ' ' : ''}${er.sku ? `[SKU: ${er.sku}] ` : ''}— ${humanizeChannelError(er.message)}`,
                          )
                          .join('\n');
                        navigator.clipboard?.writeText(txt);
                        showSuccess('Lista de erros copiada.');
                      }}
                      className="cursor-pointer rounded-md border border-amber-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      Copiar lista
                    </button>
                  </div>
                  {summary.errorList.map((er, i) => (
                    <div key={i} className="break-words border-t border-amber-200/70 pt-1.5">
                      <p>
                        • <strong>{er.name || er.id.slice(0, 8)}</strong>
                        {er.sku ? (
                          <span className="text-amber-800">
                            {' '}
                            · SKU: <code>{er.sku}</code>
                          </span>
                        ) : null}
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
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {Boolean(onExportSheet) && (
            <div className="-mx-6 -mt-5 flex border-b border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setExportTab('sheet')}
                className={
                  'inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 py-3 text-sm font-semibold transition ' +
                  (exportTab === 'sheet'
                    ? 'border-b-2 border-[color:var(--sll-b-brand)] text-[color:var(--sll-b-brand)]'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300')
                }
              >
                <FileSpreadsheet size={15} /> Planilha
              </button>
              <button
                type="button"
                onClick={() => setExportTab('platform')}
                className={
                  'inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 py-3 text-sm font-semibold transition ' +
                  (exportTab === 'platform'
                    ? 'border-b-2 border-[color:var(--sll-b-brand)] text-[color:var(--sll-b-brand)]'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300')
                }
              >
                Plataforma
              </button>
            </div>
          )}

          {Boolean(onExportSheet) && exportTab === 'sheet' ? (
            <div className="space-y-4 py-4 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
                <FileSpreadsheet size={28} />
              </div>
              <div>
                <p className="text-sm font-bold text-[color:var(--sll-p-text)]">
                  Exportar {entityLabel} para planilha
                </p>
                <p className="mt-1 text-xs text-[color:var(--sll-text-muted)]">
                  Baixe a lista completa de {entityLabel} em arquivo CSV/XLSX para backup ou uso externo.
                </p>
              </div>
              <div className="flex justify-center gap-2 pt-2">
                <button type="button" onClick={handleClose} className={sllBtnGhost}>
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExportSheet();
                    onOpenChange(false);
                  }}
                  className={sllBtnPrimary + ' inline-flex items-center gap-2'}
                >
                  <FileSpreadsheet size={15} /> Baixar planilha
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <label className="text-xs font-bold text-[color:var(--sll-p-text)]">
                  Escolha a plataforma
                </label>
            <div className="rounded-2xl border border-sky-200/80 bg-white p-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {renderChannelCard(
                  'nuvemshop',
                  'Nuvemshop',
                  'bg-white',
                  '',
                  <img
                    src="/assets/platforms/nuvemshop-square.png"
                    alt="Nuvemshop"
                    className="h-14 w-14 object-contain"
                  />,
                )}
                {renderChannelCard(
                  'yampi',
                  'Yampi',
                  'bg-white',
                  '',
                  <img
                    src="/assets/platforms/yampi-square.png"
                    alt="Yampi"
                    className="h-14 w-14 object-contain"
                  />,
                )}

              </div>
              <div className="mt-2.5 flex justify-end">
                <a
                  href="/dashboard/modules/gestor/integracoes?categoria=plataformas"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0094EB] hover:underline"
                >
                  <Settings2 size={12} />
                  Gerenciar integrações
                </a>
              </div>
            </div>
          </div>

          {entity === 'products' && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-[color:var(--sll-p-text)]">
                Opções de envio
              </label>
              <div className="space-y-2 rounded-2xl border border-sky-200/80 bg-white p-3">
                <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={createNew}
                    onChange={(e) => setCreateNew(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-[#0094EB]"
                  />
                  <span>Criar produtos que ainda não existem no canal</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={updateExisting}
                    onChange={(e) => setUpdateExisting(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-[#0094EB]"
                  />
                  <span>Atualizar produtos já existentes no canal</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={sendStock}
                    onChange={(e) => setSendStock(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-[#0094EB]"
                  />
                  <span>Enviar / atualizar estoque</span>
                </label>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-xs font-bold text-[color:var(--sll-p-text)]">
              O que exportar?
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={
                  'cursor-pointer rounded-xl border px-3 py-2 text-center text-xs font-semibold transition ' +
                  (scope === 'all'
                    ? 'border-[#0094EB] bg-[#0094EB] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300')
                }
              >
                Todos os {entityLabel}
              </button>

              <button
                type="button"
                onClick={() => setScope('selected')}
                className={
                  'cursor-pointer rounded-xl border px-3 py-2 text-center text-xs font-semibold transition ' +
                  (scope === 'selected'
                    ? 'border-[#0094EB] bg-[#0094EB] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300')
                }
              >
                Selecionados ({selectedIds.length})
              </button>

              {entity === 'products' && (
                <button
                  type="button"
                  onClick={() => setScope('category')}
                  className={
                    'cursor-pointer rounded-xl border px-3 py-2 text-center text-xs font-semibold transition ' +
                    (scope === 'category'
                      ? 'border-[#0094EB] bg-[#0094EB] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300')
                  }
                >
                  Categoria específica
                </button>
              )}
            </div>

            {entity === 'products' && scope === 'category' && (
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
              >
                <option value="">Selecione uma categoria...</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            )}
              </div>
            </>
          )}
        </div>
      )}
    </SllModal>
  );
}


