import { humanizeChannelError } from '@/utils/humanizeChannelError';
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
  const ch = channel.toLowerCase();
  const supportsPreview = ch === 'nuvemshop' || ch === 'yampi';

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

      if (selected.orders && !apiError) {
        const track = Number(data?.orders_with_tracking ?? 0);
        const ownerCost = Number(data?.shipping_cost_owner_total ?? 0);
        const carriersCnt = Number(data?.shipping_carriers_count ?? 0);
        const carriersOk = Boolean(data?.shipping_carriers_ok);
        items.push({
          key: 'shipping' as SyncOptionKey,
          label: dryRun ? 'Frete e rastreio (conferência)' : 'Frete e rastreio',
          status: 'ok',
          detail: `${track} com rastreio · custo lojista R$ ${ownerCost.toFixed(2).replace('.', ',')}${carriersOk ? ` · ${carriersCnt} transportadora(s)` : ''}`,
        });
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
        const bId = String(data.batch_id);
        setLastBatchId(bId);
        await (supabase as any).rpc('gestor_register_sync_batch', {
          p_store: storeId,
          p_channel: 'nuvemshop',
          p_batch_id: bId,
          p_created_count: Number(data?.created_count ?? 0),
          p_updated_count: Number(data?.updated_count ?? 0),
          p_errors_count: Number(data?.errors_count ?? 0),
          p_payments_normalized: Number(data?.payments_normalized ?? 0),
          p_payments_review_queued: Number(data?.payments_review_queued ?? 0),
          p_legacy_missing_details: Number(data?.legacy_missing_details ?? 0),
        });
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

  const runYampi = async (dryRun: boolean) => {
    setBusy(true);
    const items: ResultItem[] = [];
    try {
      let syncData: any = null;
      let syncErr: string | null = null;
      let probeData: any = null;
      let probeErr: string | null = null;

      if (selected.products || selected.stock) {
        const res = await supabase.functions.invoke('yampi-sync', {
          body: { action: 'sync', store_id: storeId, scope: selectedKeys, dry_run: dryRun },
        });
        if (res.error) syncErr = res.error.message || 'Erro ao sincronizar Yampi.';
        else if (res.data?.error) syncErr = String(res.data.error);
        else syncData = res.data;
      }

      if (dryRun && (selected.orders || selected.customers)) {
        const pRes = await supabase.functions.invoke('yampi-import-orders', {
          body: { action: 'probe', store_id: storeId },
        });
        if (pRes.error) probeErr = pRes.error.message || 'Erro ao consultar pedidos da Yampi.';
        else if (pRes.data?.error) probeErr = String(pRes.data.error);
        else probeData = pRes.data;
      }

      if (selected.products) {
        if (syncErr) {
          items.push({ key: 'products', label: 'Produtos', status: 'error', detail: syncErr });
        } else {
          const prods = Number(syncData?.products ?? 0);
          const pending = Number(syncData?.pending_jobs ?? 0);
          const pUpd = Number(syncData?.prices_updated ?? 0);
          const failed = Number(syncData?.failed ?? 0);
          items.push({
            key: 'products',
            label: dryRun ? 'Produtos (conferência)' : 'Produtos',
            status: failed > 0 ? 'warn' : 'ok',
            detail: dryRun
              ? `${prods} analisado(s) · ${pending} ajuste(s) pendente(s)`
              : `${prods} sincronizado(s) · ${pUpd} preço(s) atualizado(s)${failed > 0 ? ` · ${failed} falha(s)` : ''}`,
          });
        }
      }

      if (selected.stock) {
        if (syncErr) {
          items.push({ key: 'stock', label: 'Estoque', status: 'error', detail: syncErr });
        } else {
          const vUpd = Number(syncData?.variants_updated ?? 0);
          const vAdd = Number(syncData?.variants_added ?? 0);
          const pending = Number(syncData?.pending_jobs ?? 0);
          const failed = Number(syncData?.failed ?? 0);
          items.push({
            key: 'stock',
            label: dryRun ? 'Estoque (conferência)' : 'Estoque',
            status: failed > 0 ? 'warn' : 'ok',
            detail: dryRun
              ? `${pending} alteração(ões) detectada(s) no catálogo`
              : `${vUpd} variação(ões) atualizada(s) · ${vAdd} adicionada(s)`,
          });
        }
      }

      if (selected.orders) {
        if (dryRun && probeErr) {
          items.push({ key: 'orders', label: 'Pedidos', status: 'warn', detail: probeErr });
        } else if (dryRun) {
          items.push({
            key: 'orders',
            label: 'Pedidos (conferência)',
            status: 'ok',
            detail: `${Number(probeData?.total_pedidos ?? 0)} encontrado(s) na Yampi`,
          });
        } else {
          const oRes = await supabase.functions.invoke('yampi-import-orders', {
            body: { action: 'import', store_id: storeId, from_page: 1, pages: 1 },
          });
          if (oRes.error || oRes.data?.error) {
            const msg = oRes.error?.message || String(oRes.data?.error);
            items.push({ key: 'orders', label: 'Pedidos', status: 'error', detail: msg });
            if (selected.payments) items.push({ key: 'payments', label: 'Formas de pagamento', status: 'error', detail: msg });
          } else {
            const od = oRes.data;
            if (od?.batch_id) {
              const bId = String(od.batch_id);
              setLastBatchId(bId);
              await (supabase as any).rpc('gestor_register_sync_batch', {
                p_store: storeId,
                p_channel: 'yampi',
                p_batch_id: bId,
                p_created_count: Number(od?.ok ?? 0),
                p_updated_count: 0,
                p_errors_count: Number(od?.failed ?? 0),
                p_payments_normalized: Number(od?.payments_normalized ?? 0),
                p_payments_review_queued: Number(od?.payments_review_queued ?? 0),
                p_legacy_missing_details: Number(od?.legacy_missing_details ?? 0),
              });
            }
            const ok = Number(od?.ok ?? 0);
            const fail = Number(od?.failed ?? 0);
            const more = !od?.done ? ` (lote 1/${od?.total_pages ?? 1})` : '';
            items.push({
              key: 'orders',
              label: 'Pedidos',
              status: fail > 0 ? 'warn' : 'ok',
              detail: `${ok} importado(s)${fail > 0 ? ` · ${fail} falha(s)` : ''}${more}`,
            });
            if (selected.payments) {
              const norm = Number(od?.payments_normalized ?? 0);
              const rev = Number(od?.payments_review_queued ?? 0);
              const leg = Number(od?.legacy_missing_details ?? 0);
              items.push({
                key: 'payments',
                label: 'Formas de pagamento',
                status: rev > 0 ? 'warn' : 'ok',
                detail: `${norm} normalizado(s)${rev > 0 ? ` · ${rev} na fila de revisão` : ''}${leg > 0 ? ` · ${leg} sem detalhes` : ''}`,
              });
            }
          }
        }
      }

      if (selected.customers) {
        if (dryRun && probeErr) {
          items.push({ key: 'customers', label: 'Clientes', status: 'warn', detail: probeErr });
        } else if (dryRun) {
          const tc = probeData?.total_clientes;
          items.push({
            key: 'customers',
            label: 'Clientes (conferência)',
            status: 'ok',
            detail: tc == null ? 'Vinculados aos pedidos' : `${Number(tc)} encontrado(s) na Yampi`,
          });
        } else {
          items.push({
            key: 'customers',
            label: 'Clientes',
            status: 'ok',
            detail: 'Atualizados junto aos pedidos',
          });
        }
      }

      if (selected.statuses) {
        items.push({
          key: 'statuses',
          label: 'Status do pedido',
          status: 'ok',
          detail: 'Gerenciado via webhook/mapeamento da Yampi',
        });
      }

      if (dryRun && selected.payments) {
        items.push({
          key: 'payments',
          label: 'Formas de pagamento',
          status: 'ok',
          detail: 'Serão normalizadas ao confirmar pedidos',
        });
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

    if (ch === 'nuvemshop') {
      await runNuvemshop(true);
      return;
    }
    if (ch === 'yampi') {
      await runYampi(true);
      return;
    }

    setBusy(true);
    try {
      const items: ResultItem[] = [];
      for (const opt of SYNC_OPTIONS) {
        if (!selected[opt.key]) continue;
        items.push({
          key: opt.key,
          label: opt.label,
          status: 'error',
          detail: `Sincronização direta ainda não disponível para ${channelLabel}.`,
        });
      }
      setResults(items);
      setPhase('done');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    if (ch === 'nuvemshop') await runNuvemshop(false);
    else if (ch === 'yampi') await runYampi(false);
  };

  const handleRollback = async () => {
    if (!lastBatchId) return;
    setBusy(true);
    try {
      const { data, error } = await (supabase as any).rpc('gestor_rollback_import_batch', {
        p_store: storeId,
        p_batch_id: lastBatchId, p_source: ch === 'yampi' ? 'yampi' : 'nuvemshop',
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

  const [exportErrors, setExportErrors] = useState<Array<{ product_id: string; message: string }>>([]);
  const [exportTotal, setExportTotal] = useState<number>(0);
  const [exportProgress, setExportProgress] = useState<string>('');
  const [exportPct, setExportPct] = useState<number>(0);
  const [syncMode, setSyncMode] = useState<'import' | 'export' | 'sync_to_gestor' | 'sync_to_channel'>('import');
  const directionLabel =
    syncMode === 'import'
      ? `Importar (${channelLabel} → Gestor)`
      : syncMode === 'export'
        ? `Exportar (Gestor → ${channelLabel})`
        : syncMode === 'sync_to_gestor'
          ? `Sincronizar (${channelLabel} → Gestor)`
          : `Sincronizar (Gestor → ${channelLabel})`;
  const runNuvemshopExport = async (dryRun: boolean) => {
    setBusy(true);
    setExportProgress('');
    setExportPct(0);
    try {
      const wantProducts = Boolean(selected.products);
      const wantCustomers = Boolean(selected.customers);
      if (!wantProducts && !wantCustomers) {
        throw new Error('Marque Produtos e/ou Clientes para exportar para a Nuvemshop.');
      }

      const nextRows: typeof results = [];
      const collectedErrors: Array<{ product_id: string; message: string }> = [];

      if (dryRun) {
        if (wantProducts) {
          const { data, error } = await supabase.functions.invoke('nuvemshop-sync', {
            body: { store_id: storeId, action: 'export_products', dry_run: true, offset: 0, limit: 100 },
          });
          if (error) throw new Error(error.message || 'Erro ao conferir produtos.');
          if ((data as any)?.error) throw new Error(String((data as any).error));
          const d = (data ?? {}) as Record<string, any>;
          const scanned = Number(d.total_scanned ?? 0);
          const totalStore = Number(d.total_products_in_store ?? scanned);
          setExportTotal(totalStore);
          nextRows.push({
            key: 'products',
            label: 'Produtos (Gestor → Nuvemshop)',
            status: 'ok',
            detail: `${totalStore} produto(s) no Gestor (amostra nos ${scanned} primeiros: ${Number(d.would_create ?? 0)} novo(s) · ${Number(d.would_update ?? 0)} para atualizar · ${Number(d.skipped_existing_sku ?? 0)} pulado(s))`,
          });
        }

        if (wantCustomers) {
          const { data, error } = await supabase.functions.invoke('nuvemshop-sync', {
            body: { store_id: storeId, action: 'export_customers', dry_run: true, offset: 0, limit: 100 },
          });
          if (error) throw new Error(error.message || 'Erro ao conferir clientes.');
          if ((data as any)?.error) throw new Error(String((data as any).error));
          const d = (data ?? {}) as Record<string, any>;
          const scanned = Number(d.total_scanned ?? 0);
          const totalStore = Number(d.total_customers_in_store ?? scanned);
          nextRows.push({
            key: 'customers',
            label: 'Clientes (Gestor → Nuvemshop)',
            status: 'ok',
            detail: `${totalStore} cliente(s) no Gestor (amostra: ${Number(d.would_create ?? 0)} novo(s) · ${Number(d.skipped_existing ?? 0)} já existente(s) · ${Number(d.skipped_no_email ?? 0)} sem e-mail)`,
          });
        }

        setExportErrors([]);
        setResults(nextRows);
        setPhase('preview');
      } else {
        let hitRateLimit = false;
        let grandErrors = 0;

        if (wantProducts) {
          let offset = 0;
          let hasMore = true;
          let totalCreated = 0;
          let totalUpdated = 0;
          let totalSkipped = 0;
          let totalErrors = 0;
          while (hasMore && !hitRateLimit) {
            setExportProgress(`Produtos: ${offset + 1}–${exportTotal ? Math.min(offset + 10, exportTotal) : offset + 10}${exportTotal ? ' de ' + exportTotal : ''} (criados: ${totalCreated} · atualizados: ${totalUpdated})...`);
            const { data, error } = await supabase.functions.invoke('nuvemshop-sync', {
              body: { store_id: storeId, action: 'export_products', dry_run: false, offset, limit: 10 },
            });
            if (error) throw new Error(error.message || 'Erro ao exportar lote de produtos.');
            if ((data as any)?.error) throw new Error(String((data as any).error));
            const d = (data ?? {}) as Record<string, any>;
            totalCreated += Number(d.created_count ?? 0);
            totalUpdated += Number(d.updated_count ?? 0);
            totalSkipped += Number(d.skipped_existing_sku ?? 0);
            totalErrors += Number(d.errors_count ?? 0);
            if (Array.isArray(d.errors)) {
              for (const er of d.errors) {
                if (collectedErrors.length < 50) {
                  collectedErrors.push({
                    product_id: String(er.product_id ?? 'produto'),
                    message: humanizeChannelError(String(er.message ?? '')),
                  });
                }
              }
            }
            const batchRateLimited =
              Boolean(d.rate_limited) ||
              (Array.isArray(d.errors) && d.errors.some((er: any) => /429|1015|rate.?limit|limite de requisi/i.test(String(er?.message ?? ''))));
            if (batchRateLimited) {
              hitRateLimit = true;
              break;
            }
            hasMore = Boolean(d.has_more);
            offset = Number(d.next_offset ?? offset + 10);
            if (hasMore) await new Promise((r) => setTimeout(r, 1200));
          }
          grandErrors += totalErrors;
          nextRows.push({
            key: 'products',
            label: 'Produtos (Gestor → Nuvemshop)',
            status: totalErrors > 0 || hitRateLimit ? 'warn' : 'ok',
            detail: `${totalCreated} criado(s) · ${totalUpdated} atualizado(s) · ${totalSkipped} pulado(s) por SKU · ${totalErrors} erro(s)${hitRateLimit ? ' (pausado por limite 429/1015)' : ''}`,
          });
        }

        if (wantCustomers && !hitRateLimit) {
          let offset = 0;
          let hasMore = true;
          let totalCreated = 0;
          let totalSkipped = 0;
          let totalNoEmail = 0;
          let totalErrors = 0;
          let knownTotal = 0;
          while (hasMore && !hitRateLimit) {
            setExportProgress(`Clientes: ${offset + 1}–${knownTotal ? Math.min(offset + 10, knownTotal) : offset + 10}${knownTotal ? ' de ' + knownTotal : ''} (criados: ${totalCreated})...`);
            const { data, error } = await supabase.functions.invoke('nuvemshop-sync', {
              body: { store_id: storeId, action: 'export_customers', dry_run: false, offset, limit: 10 },
            });
            if (error) throw new Error(error.message || 'Erro ao exportar lote de clientes.');
            if ((data as any)?.error) throw new Error(String((data as any).error));
            const d = (data ?? {}) as Record<string, any>;
            knownTotal = Number(d.total_customers_in_store ?? knownTotal);
            totalCreated += Number(d.created_count ?? 0);
            totalSkipped += Number(d.skipped_existing ?? 0);
            totalNoEmail += Number(d.skipped_no_email ?? 0);
            totalErrors += Number(d.errors_count ?? 0);
            if (Array.isArray(d.errors)) {
              for (const er of d.errors) {
                if (collectedErrors.length < 50) {
                  collectedErrors.push({
                    product_id: String(er.customer_id ?? 'cliente'),
                    message: `${er.name ? `${er.name} — ` : ''}${humanizeChannelError(String(er.message ?? ''))}`,
                  });
                }
              }
            }
            const batchRateLimited =
              Boolean(d.rate_limited) ||
              (Array.isArray(d.errors) && d.errors.some((er: any) => /429|1015|rate.?limit|limite de requisi/i.test(String(er?.message ?? ''))));
            if (batchRateLimited) {
              hitRateLimit = true;
              break;
            }
            hasMore = Boolean(d.has_more);
            offset = Number(d.next_offset ?? offset + 10);
            if (hasMore) await new Promise((r) => setTimeout(r, 1200));
          }
          grandErrors += totalErrors;
          nextRows.push({
            key: 'customers',
            label: 'Clientes (Gestor → Nuvemshop)',
            status: totalErrors > 0 || hitRateLimit ? 'warn' : 'ok',
            detail: `${totalCreated} criado(s) · ${totalSkipped} já existente(s) · ${totalNoEmail} sem e-mail · ${totalErrors} erro(s)${hitRateLimit ? ' (pausado por limite 429/1015)' : ''}`,
          });
        }

        setExportErrors(collectedErrors);
        setResults(nextRows);
        setExportProgress('');
        setExportPct(100);
        setPhase('done');
        if (hitRateLimit) {
          showError('A Nuvemshop limitou temporariamente as requisições (429 / 1015). A exportação foi pausada — aguarde alguns minutos.');
        } else if (grandErrors > 0) {
          showError(`Exportação concluída com ${grandErrors} erro(s). Confira os detalhes na tela.`);
        } else {
          showSuccess('Exportação para a Nuvemshop concluída.');
        }
      }
    } catch (e) {
      setExportProgress('');
      showError(humanizeChannelError(e instanceof Error ? e.message : 'Erro ao exportar para a Nuvemshop.'));
    } finally {
      setBusy(false);
    }
  };
  const hasErrors = results.some((r) => r.status === 'error');
  const title =
    phase === 'preview'
      ? `Conferência — ${directionLabel}`
      : phase === 'done'
        ? `Resultado — ${directionLabel}`
        : directionLabel;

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
              onClick={() => {
                const isNsExport =
                  String(channelLabel).toLowerCase().includes('nuvem') &&
                  (syncMode === 'export' || syncMode === 'sync_to_channel');
                if (isNsExport) void runNuvemshopExport(false);
                else void handleConfirm();
              }}
              className={sllBtnPrimary + ' inline-flex items-center gap-1.5'}
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
              {syncMode === 'export' || syncMode === 'sync_to_channel' ? 'Confirmar exportação' : 'Confirmar importação'}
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
                onClick={() => {
                  const isNsExport =
                    String(channelLabel).toLowerCase().includes('nuvem') &&
                    (syncMode === 'export' || syncMode === 'sync_to_channel');
                  if (isNsExport) void runNuvemshopExport(true);
                  else void handlePrimaryAction();
                }}
                className={sllBtnPrimary + ' inline-flex items-center gap-1.5'}
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                {supportsPreview ? `Conferir (${selectedKeys.length})` : `Sincronizar (${selectedKeys.length})`}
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

          {busy && exportProgress && (
            <div data-testid="export-progress-bar" className="space-y-1.5 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-left">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-sky-900">
                <span className="truncate">{exportProgress}</span>
                {exportPct > 0 && <span className="shrink-0 tabular-nums">{exportPct}%</span>}
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-sky-100">
                <div
                  className="h-full rounded-full bg-[#0094EB] transition-all duration-300"
                  style={{ width: `${Math.max(exportPct, 5)}%` }}
                />
              </div>
            </div>
          )}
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
          {phase === 'done' && exportErrors.length > 0 && (
            <div className="max-h-40 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-[11px] text-amber-900 space-y-1">
              <p className="font-bold">Primeiros erros retornados pela Nuvemshop:</p>
              {exportErrors.map((er, i) => (
                <p key={i} className="break-words">• <code>{er.product_id.slice(0, 8)}</code>: {er.message}</p>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="space-y-2 rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-b-bg-0)] p-3">
            <p className="text-xs font-bold text-[color:var(--sll-p-text)]">
              O que você deseja fazer? (O Gestor é sempre a fonte principal)
            </p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setSyncMode('import')}
                className={'rounded-lg border px-2.5 py-2 text-left text-xs transition ' + (syncMode === 'import' ? 'border-[#0094EB] bg-sky-50 text-sky-900 font-bold' : 'border-[color:var(--sll-border)] bg-white text-slate-700')}
              >
                Importar ({channelLabel} → Gestor)
                <span className="block text-[10px] font-normal opacity-80">Traz produtos/pedidos de uma loja que já existe</span>
              </button>
              <button
                type="button"
                onClick={() => setSyncMode('export')}
                className={'rounded-lg border px-2.5 py-2 text-left text-xs transition ' + (syncMode === 'export' ? 'border-[#0094EB] bg-sky-50 text-sky-900 font-bold' : 'border-[color:var(--sll-border)] bg-white text-slate-700')}
              >
                Exportar (Gestor → {channelLabel})
                <span className="block text-[10px] font-normal opacity-80">Envia o catálogo do Gestor para uma loja nova</span>
              </button>
              <button
                type="button"
                onClick={() => setSyncMode('sync_to_gestor')}
                className={'rounded-lg border px-2.5 py-2 text-left text-xs transition ' + (syncMode === 'sync_to_gestor' ? 'border-[#0094EB] bg-sky-50 text-sky-900 font-bold' : 'border-[color:var(--sll-border)] bg-white text-slate-700')}
              >
                Sincronizar ({channelLabel} → Gestor)
                <span className="block text-[10px] font-normal opacity-80">Atualiza o Gestor manualmente com dados da loja</span>
              </button>
              <button
                type="button"
                onClick={() => setSyncMode('sync_to_channel')}
                className={'rounded-lg border px-2.5 py-2 text-left text-xs transition ' + (syncMode === 'sync_to_channel' ? 'border-[#0094EB] bg-sky-50 text-sky-900 font-bold' : 'border-[color:var(--sll-border)] bg-white text-slate-700')}
              >
                Sincronizar (Gestor → {channelLabel})
                <span className="block text-[10px] font-normal opacity-80">Reflete alterações do Gestor na loja conectada</span>
              </button>
            </div>
          </div>
          <p className="text-xs text-[color:var(--sll-text-muted)]">
            Escolha os dados para <strong>{directionLabel}</strong>. Por padrão, tudo vem habilitado.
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