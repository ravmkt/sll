import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Copy, Loader2, Printer, QrCode, RefreshCw, Sparkles, Trash2, Truck, Wallet,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import {
  TIER_LABEL,
  optimizeBatchOrders,
  type BatchOrderCandidate,
  type BatchOrderQuoteResult,
} from '../services/batchDispatch';
import {
  acquireBatchLock,
  buildItemIdempotencyKey,
  buildOrdersSignature,
  checkBatchWallets,
  executeBatchItem,
  releaseBatchLock,
  requestProviderPixTopup,
  type TopupResponse,
  type WalletStatus,
} from '../services/batchExecution';
import { getMeBalance } from '../services/etiquetas';

const formatQuoteLabel = (q: {
  provider_label: string;
  carrier?: string | null;
  service_name: string;
  delivery_days: number;
  price: number;
}) => {
  const carrier = String(q.carrier ?? '').trim();
  const svc = String(q.service_name ?? '').trim();
  const showCarrier = carrier && !svc.toLowerCase().includes(carrier.toLowerCase());
  const fullSvc = showCarrier ? `${carrier} ${svc}` : svc;
  return `${q.provider_label} · ${fullSvc} (${q.delivery_days}d) — ${brl(q.price)}`;
};

function ProviderLogo({ provider, label }: { provider: string; label?: string }) {
  const p = provider.toLowerCase();
  const src = p.includes('melhor')
    ? '/assets/platforms/log-melhorenvio.png'
    : p.includes('frenet')
      ? '/assets/platforms/log-frenet.png'
      : p.includes('superfrete') || p.includes('super_frete')
        ? '/assets/platforms/log-superfrete.png'
        : p.includes('freterapido') || p.includes('frete_rapido')
          ? '/assets/platforms/log-freterapido.png'
          : null;

  if (src) {
    return (
      <img
        src={src}
        alt={label || provider}
        title={label || provider}
        className="h-8 max-w-[140px] shrink-0 object-contain object-left"
      />
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[color:var(--sll-p-text)]">
      <Truck size={16} className="text-[#0094EB]" /> {label || provider}
    </span>
  );
}
const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  orderIds: string[];
  onCompleted?: () => void | Promise<void>;
  onOpenUnifiedPrint?: () => void;
};

type ExecResult = {
  batchId: string;
  emitted: number;
  pausedBalance: number;
  pausedPrice: number;
  errors: number;
  totalPrice: number;
  totalSavings: number;
  messages: string[];
};

export default function BatchDispatchModal({
  open,
  onOpenChange,
  storeId,
  orderIds,
  onCompleted,
  onOpenUnifiedPrint,
}: Props) {
  const [phase, setPhase] = useState<'quoting' | 'review' | 'topup' | 'executing' | 'done'>('quoting');
  const [rows, setRows] = useState<BatchOrderQuoteResult[]>([]);
  const [fromZip, setFromZip] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  // Fase 4: carteiras e recarga guiada
  const [wallets, setWallets] = useState<WalletStatus[]>([]);
  const [walletsLoading, setWalletsLoading] = useState(false);
  const [skippedProviders, setSkippedProviders] = useState<string[]>([]);
  const [topupQueue, setTopupQueue] = useState<string[]>([]);
  const [topupIndex, setTopupIndex] = useState(0);
  const [topupAmount, setTopupAmount] = useState('');
  const [topupBusy, setTopupBusy] = useState(false);
  const [pixData, setPixData] = useState<TopupResponse | null>(null);

  // Fase 4: execucao e resultado
  const [execProgress, setExecProgress] = useState({ current: 0, total: 0, label: '' });
  const [execResult, setExecResult] = useState<ExecResult | null>(null);

  const lastQuotedKeyRef = useRef<string>('');
  const orderKey = useMemo(() => [...orderIds].sort().join(','), [orderIds]);

  const activeRows = useMemo(
    () => rows.filter((r) => !r.removed && r.selected),
    [rows],
  );

  const groupedByProvider = useMemo(() => {
    const map = new Map<string, { provider: string; label: string; subtotal: number; savings: number; count: number }>();
    for (const r of activeRows) {
      const q = r.selected!;
      const cur = map.get(q.provider) ?? {
        provider: q.provider,
        label: q.provider_label,
        subtotal: 0,
        savings: 0,
        count: 0,
      };
      cur.subtotal += Number(q.price ?? 0);
      cur.savings += Number(q.savings_amount ?? 0);
      cur.count += 1;
      map.set(q.provider, cur);
    }
    return Array.from(map.entries());
  }, [activeRows]);

  const totalPrice = useMemo(
    () => activeRows.reduce((s, r) => s + Number(r.selected?.price ?? 0), 0),
    [activeRows],
  );
  const totalSavings = useMemo(
    () => activeRows.reduce((s, r) => s + Number(r.selected?.savings_amount ?? 0), 0),
    [activeRows],
  );

  const missingWallets = useMemo(
    () =>
      wallets.filter(
        (w) =>
          w.supportsWalletCheck &&
          w.missing > 0 &&
          !skippedProviders.includes(w.provider.toLowerCase()),
      ),
    [wallets, skippedProviders],
  );

  // 1. Cotar pedidos ao abrir (travado por orderKey para nao recotar ao trocar de aba)
  useEffect(() => {
    if (!open) {
      lastQuotedKeyRef.current = '';
      setSkippedProviders([]);
      setPixData(null);
      setExecResult(null);
      return;
    }
    if (!storeId || !orderKey) return;
    const runKey = `${storeId}:${orderKey}`;
    if (lastQuotedKeyRef.current === runKey) return;
    lastQuotedKeyRef.current = runKey;
    let cancelled = false;

    const run = async () => {
      setPhase('quoting');
      setLoadErr(null);
      setExecResult(null);
      setWallets([]);
      try {
        const [{ data: companyRow, error: cErr }, { data: rpcRow, error: rErr }, { data: ordersData, error: oErr }] = await Promise.all([
          supabase.from('gestor_company').select('zip').eq('store_id', storeId).maybeSingle(),
          (supabase as any).rpc('gestor_company_get', { p_store: storeId }),
          supabase
            .from('orders')
            .select('id, number, channel, customer_id, shipping_service, shipping_address, total')
            .eq('store_id', storeId)
            .in('id', orderIds),
        ]);
        if (oErr) throw new Error(`Pedidos: ${oErr.message}`);

        const rawZip = String((companyRow as any)?.zip ?? (rpcRow as any)?.company?.zip ?? '');
        const zip = rawZip.replace(/\D/g, '');
        if (zip.length !== 8) {
          const hint = cErr?.message || rErr?.message || `valor lido: "${rawZip || 'vazio'}"`;
          throw new Error(`Configure o CEP de origem da loja em Configurações antes de otimizar o lote. (${hint})`);
        }
        if (!cancelled) setFromZip(zip);

        const customerIds = Array.from(new Set((ordersData ?? []).map((o: any) => o.customer_id).filter(Boolean)));
        const customerMap = new Map<string, string>();
        if (customerIds.length > 0) {
          const { data: custData } = await supabase.from('customers').select('id, name').in('id', customerIds);
          for (const c of (custData ?? []) as any[]) {
            if (c?.id && c?.name) customerMap.set(String(c.id), String(c.name));
          }
        }

        const candidates: BatchOrderCandidate[] = (ordersData ?? []).map((o: any) => {
          const addr = o.shipping_address ?? {};
          const toZip = String(addr.zip_code ?? addr.zipcode ?? addr.zip ?? addr.postal_code ?? '').replace(/\D/g, '');
          return {
            id: o.id,
            number: o.number,
            channel: String(o.channel || 'manual'),
            customer_name: String(customerMap.get(String(o.customer_id ?? '')) || 'Cliente'),
            to_zip: toZip,
            shipping_service: o.shipping_service ?? null,
            weight_kg: 0.3,
            length_cm: 20,
            width_cm: 16,
            height_cm: 5,
            insurance_value: Number(o.total ?? 0) || 0,
          };
        });

        const quoted = await optimizeBatchOrders(storeId, zip, candidates);
        if (!cancelled) {
          setRows(quoted);
          setPhase('review');
        }
      } catch (e) {
        if (!cancelled) {
          setLoadErr(e instanceof Error ? e.message : (e as any)?.message || JSON.stringify(e));
          setPhase('review');
        }
      }
    };

    void run();
    return () => { cancelled = true; };
  }, [open, storeId, orderKey]);

  // 2. Conferir saldos sempre que o agrupamento por integradora mudar na revisao
  const groupsKey = useMemo(
    () => groupedByProvider.map(([k, g]) => `${k}:${g.subtotal.toFixed(2)}`).join('|'),
    [groupedByProvider],
  );

  const refreshWallets = async () => {
    if (!storeId || groupedByProvider.length === 0) {
      setWallets([]);
      return;
    }
    setWalletsLoading(true);
    try {
      const res = await checkBatchWallets(
        storeId,
        groupedByProvider.map(([, g]) => ({
          provider: g.provider,
          label: g.label,
          subtotal: Number(g.subtotal.toFixed(2)),
        })),
      );
      setWallets(res);
    } finally {
      setWalletsLoading(false);
    }
  };

  useEffect(() => {
    if (!open || phase !== 'review') return;
    void refreshWallets();
  }, [open, phase, groupsKey]);

  // 3. Polling automatico enquanto aguarda confirmacao do Pix na recarga guiada
  const currentTopupProvider = topupQueue[topupIndex] ?? null;
  const currentTopupWallet = useMemo(
    () => wallets.find((w) => w.provider.toLowerCase() === String(currentTopupProvider ?? '').toLowerCase()) ?? null,
    [wallets, currentTopupProvider],
  );

  useEffect(() => {
    if (phase !== 'topup' || !pixData || !currentTopupWallet) return;
    const p = currentTopupWallet.provider.toLowerCase();
    if (p !== 'melhorenvio' && p !== 'melhor_envio') return;

    const timer = window.setInterval(async () => {
      try {
        const res = await getMeBalance(storeId);
        const bal = Number(res.balance ?? 0);
        if (bal + 0.001 >= currentTopupWallet.subtotal) {
          showSuccess(`Saldo confirmado em ${currentTopupWallet.label} (${brl(bal)}).`);
          setPixData(null);
          await refreshWallets();
          if (topupIndex + 1 < topupQueue.length) {
            setTopupIndex((i) => i + 1);
          } else {
            setPhase('review');
          }
        }
      } catch {
        // segue tentando silenciosamente
      }
    }, 5000);

    return () => window.clearInterval(timer);
  }, [phase, pixData, currentTopupWallet, topupIndex, topupQueue.length, storeId]);

  const changeQuote = (orderId: string, composite: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.order.id !== orderId) return r;
        const found = r.quotes.find((q) => `${q.provider}:${q.service_code}` === composite) ?? null;
        return { ...r, selected: found };
      }),
    );
  };

  const toggleRemove = (orderId: string) => {
    setRows((prev) =>
      prev.map((r) => (r.order.id === orderId ? { ...r, removed: !r.removed } : r)),
    );
  };

  const startGuidedTopup = () => {
    const queue = missingWallets.map((w) => w.provider);
    if (queue.length === 0) return;
    setTopupQueue(queue);
    setTopupIndex(0);
    setPixData(null);
    const first = missingWallets[0];
    const suggested = Math.max(first.minRecharge || 0, first.missing);
    setTopupAmount(suggested.toFixed(2).replace('.', ','));
    setPhase('topup');
  };

  const handleGeneratePix = async () => {
    if (!currentTopupWallet) return;
    const numeric = Number(topupAmount.replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      showError('Informe um valor válido para recarga.');
      return;
    }
    if (currentTopupWallet.minRecharge > 0 && numeric < currentTopupWallet.minRecharge) {
      showError(`O valor mínimo de recarga em ${currentTopupWallet.label} é ${brl(currentTopupWallet.minRecharge)}.`);
      return;
    }
    setTopupBusy(true);
    try {
      const res = await requestProviderPixTopup(storeId, currentTopupWallet.provider, numeric);
      setPixData(res);
      showSuccess(`Pix de ${brl(res.value)} gerado para ${currentTopupWallet.label}.`);
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao gerar Pix.');
    } finally {
      setTopupBusy(false);
    }
  };

  const handleSkipWallet = () => {
    if (!currentTopupWallet) return;
    const p = currentTopupWallet.provider.toLowerCase();
    setSkippedProviders((prev) => (prev.includes(p) ? prev : [...prev, p]));
    setPixData(null);
    if (topupIndex + 1 < topupQueue.length) {
      const nextProv = topupQueue[topupIndex + 1];
      const nextW = wallets.find((w) => w.provider.toLowerCase() === nextProv.toLowerCase());
      if (nextW) {
        setTopupAmount(Math.max(nextW.minRecharge || 0, nextW.missing).toFixed(2).replace('.', ','));
      }
      setTopupIndex((i) => i + 1);
    } else {
      setPhase('review');
    }
  };

  // 4. Criar/travar lote e executar compra etiqueta a etiqueta
  const handleEmitBatch = async () => {
    if (busy || activeRows.length === 0) return;
    setBusy(true);
    setLoadErr(null);

    try {
      const signature = buildOrdersSignature(activeRows.map((r) => r.order.id));
      const { data: batchRow, error: bErr } = await (supabase as any)
        .from('gestor_dispatch_batches')
        .insert({
          store_id: storeId,
          status: 'pending',
          total_price: Number(totalPrice.toFixed(2)),
          total_savings: Number(totalSavings.toFixed(2)),
          orders_signature: signature,
          paused_providers: skippedProviders,
        })
        .select('id')
        .single();

      if (bErr) throw new Error(bErr.message);
      const batchId = String(batchRow.id);

      const itemsPayload = activeRows.map((r) => {
        const svcCode = String(r.selected!.service_code ?? '');
        return {
          batch_id: batchId,
          store_id: storeId,
          order_id: r.order.id,
          channel: r.order.channel || 'manual',
          provider: r.selected!.provider,
          service_code: svcCode,
          service_id: svcCode,
          service_name: formatQuoteLabel(r.selected!),
          idempotency_key: buildItemIdempotencyKey(batchId, r.order.id, r.selected!.provider, svcCode),
          price: Number(r.selected!.price ?? 0),
          quoted_price: Number(r.selected!.price ?? 0),
          savings_amount: Number(r.selected!.savings_amount ?? 0),
          to_zip: r.order.to_zip,
          status: 'pending',
        };
      });

      const { data: insertedItems, error: iErr } = await (supabase as any)
        .from('gestor_dispatch_batch_items')
        .insert(itemsPayload)
        .select('*');
      if (iErr) throw new Error(iErr.message);

      const locked = await acquireBatchLock(batchId);
      if (!locked) {
        showError('Este lote já está em processamento em outra aba.');
        return;
      }

      setPhase('executing');
      const itemsList = insertedItems ?? [];
      let emitted = 0;
      let pausedBalance = 0;
      let pausedPrice = 0;
      let errors = 0;
      const messages: string[] = [];
      const pausedProvSet = new Set<string>(skippedProviders);

      for (let i = 0; i < itemsList.length; i++) {
        const it = itemsList[i];
        setExecProgress({
          current: i + 1,
          total: itemsList.length,
          label: `Processando ${it.provider} (${i + 1}/${itemsList.length})...`,
        });

        try {
          const r = await executeBatchItem({
            storeId,
            batchId,
            item: it,
            fromZip,
            skippedProviders,
          });
          if (r.status === 'emitted') emitted += 1;
          else if (r.status === 'paused_balance' || r.status === 'skipped') {
            pausedBalance += 1;
            pausedProvSet.add(String(it.provider).toLowerCase());
            if (r.message) messages.push(r.message);
          } else if (r.status === 'paused_price_changed') {
            pausedPrice += 1;
            if (r.message) messages.push(r.message);
          } else {
            errors += 1;
            if (r.message) messages.push(r.message);
          }
        } catch (err) {
          errors += 1;
          const m = err instanceof Error ? err.message : String(err);
          messages.push(m);
        }
      }

      const finalStatus =
        pausedBalance + pausedPrice + errors === 0
          ? 'completed'
          : emitted > 0
            ? 'partial'
            : 'paused';

      await releaseBatchLock(batchId, finalStatus, Array.from(pausedProvSet));

      setExecResult({
        batchId,
        emitted,
        pausedBalance,
        pausedPrice,
        errors,
        totalPrice: Number(totalPrice.toFixed(2)),
        totalSavings: Number(totalSavings.toFixed(2)),
        messages,
      });
      setPhase('done');
      await onCompleted?.();
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : (e as any)?.message || String(e));
      setPhase('review');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SllModal
      open={open}
      onOpenChange={(o) => { if (!busy && phase !== 'executing') onOpenChange(o); }}
      title="Otimizar e preparar lote de expedição"
      size="lg"
      footer={
        phase === 'review' ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[color:var(--sll-text-muted)]">
              {activeRows.length} pedido(s) pronto(s) · Total {brl(totalPrice)} · Economia {brl(totalSavings)}
            </span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => onOpenChange(false)} className={sllBtnGhost + ' !px-3.5 !py-2 !text-xs'}>
                Cancelar
              </button>
              {missingWallets.length > 0 ? (
                <button
                  type="button"
                  disabled={activeRows.length === 0 || walletsLoading}
                  onClick={startGuidedTopup}
                  className={sllBtnPrimary + ' inline-flex items-center gap-1.5 !px-4 !py-2 !text-xs disabled:opacity-50'}
                >
                  <Wallet size={14} /> Recarregar e emitir
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy || activeRows.length === 0}
                  onClick={() => void handleEmitBatch()}
                  className={sllBtnPrimary + ' inline-flex items-center gap-1.5 !px-4 !py-2 !text-xs disabled:opacity-50'}
                >
                  <CheckCircle2 size={14} /> Emitir e pagar lote ({activeRows.length})
                </button>
              )}
            </div>
          </div>
        ) : phase === 'topup' ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={() => setPhase('review')} className={sllBtnGhost + ' !px-3.5 !py-2 !text-xs'}>
              Voltar à revisão
            </button>
            <button type="button" onClick={handleSkipWallet} className={sllBtnGhost + ' !px-3.5 !py-2 !text-xs text-amber-700'}>
              Pular esta carteira
            </button>
          </div>
        ) : phase === 'done' ? (
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            {onOpenUnifiedPrint && (execResult?.emitted ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => { onOpenChange(false); onOpenUnifiedPrint(); }}
                className={sllBtnPrimary + ' inline-flex items-center gap-1.5 !px-4 !py-2 !text-xs'}
              >
                <Printer size={14} /> Imprimir etiquetas (PDF)
              </button>
            )}
            <button type="button" onClick={() => onOpenChange(false)} className={sllBtnGhost + ' !px-4 !py-2 !text-xs'}>
              Fechar
            </button>
          </div>
        ) : (
          <div className="flex w-full justify-end">
            <button type="button" disabled={phase === 'executing'} onClick={() => onOpenChange(false)} className={sllBtnGhost + ' !px-4 !py-2 !text-xs disabled:opacity-50'}>
              Fechar
            </button>
          </div>
        )
      }
    >
      {phase === 'quoting' && (
        <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
          <Loader2 size={28} className="animate-spin text-[#0094EB]" />
          <p className="text-sm font-bold text-[color:var(--sll-p-text)]">
            Cotando {orderIds.length} pedido(s) em todas as integradoras conectadas...
          </p>
          <p className="text-xs text-[color:var(--sll-text-muted)]">
            Mantendo a mesma modalidade do frete comprado pelo cliente (PAC com PAC, expresso com expresso).
          </p>
        </div>
      )}

      {phase === 'review' && (
        <div className="space-y-4">
          {loadErr && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              <AlertTriangle size={15} /> {loadErr}
            </div>
          )}

          {groupedByProvider.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[color:var(--sll-p-text)]">Conferência de saldo por integradora</span>
                <button
                  type="button"
                  onClick={() => void refreshWallets()}
                  disabled={walletsLoading}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0094EB] hover:underline disabled:opacity-50"
                >
                  <RefreshCw size={12} className={walletsLoading ? 'animate-spin' : ''} /> Atualizar saldos
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {groupedByProvider.map(([key, g]) => {
                  const w = wallets.find((x) => x.provider === g.provider);
                  const isSkipped = skippedProviders.includes(g.provider.toLowerCase());
                  const hasGap = !!w && w.supportsWalletCheck && w.missing > 0 && !isSkipped;
                  return (
                    <div
                      key={key}
                      className={'rounded-xl border p-3 ' + (hasGap ? 'border-amber-300 bg-amber-50' : 'border-[color:var(--sll-border)] bg-[color:var(--sll-b-bg-0)]')}
                    >
                      <div className="flex items-center justify-between gap-1.5 text-xs font-bold text-[color:var(--sll-p-text)]">
                        <ProviderLogo provider={g.provider} label={g.label} />
                        {isSkipped && <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-900">Pulada</span>}
                      </div>
                      <p className="mt-1 text-sm font-bold text-[color:var(--sll-p-text)]">{brl(g.subtotal)}</p>
                      <p className="text-[11px] text-[color:var(--sll-text-muted)]">
                        {g.count} pedido(s) · Economia {brl(g.savings)}
                      </p>
                      {w && (
                        <p className={'mt-1.5 text-[11px] font-medium ' + (hasGap ? 'text-amber-900' : 'text-emerald-700')}>
                          {w.supportsWalletCheck ? w.message : 'Saldo gerenciado direto na integradora.'}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="divide-y divide-[color:var(--sll-border)] rounded-xl border border-[color:var(--sll-border)]">
            {rows.map((r) => (
              <div
                key={r.order.id}
                className={'flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-center sm:justify-between ' + (r.removed ? 'opacity-45' : '')}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[color:var(--sll-p-text)]">#{r.order.number}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">{r.order.channel}</span>
                    <span className="text-xs text-[color:var(--sll-text-muted)]">{r.order.customer_name}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[color:var(--sll-text-muted)]">
                    Original: <strong>{r.order.shipping_service || 'Não informado'}</strong> ({TIER_LABEL[r.tier]})
                  </p>
                  {r.error && <p className="mt-0.5 text-xs text-amber-700">{r.error}</p>}
                </div>
                <div className="flex items-center gap-2">
                  {!r.removed && r.quotes.length > 0 && (
                    <select
                      className="max-w-[260px] rounded-lg border border-[color:var(--sll-border)] bg-white px-2.5 py-1.5 text-xs"
                      value={r.selected ? `${r.selected.provider}:${r.selected.service_code}` : ''}
                      onChange={(e) => changeQuote(r.order.id, e.target.value)}
                    >
                      <option value="">Selecionar opção...</option>
                      {r.quotes.map((q) => (
                        <option key={`${q.provider}:${q.service_code}`} value={`${q.provider}:${q.service_code}`}>
                          {formatQuoteLabel(q)}
                        </option>
                      ))}
                    </select>
                  )}
                  {!r.removed && r.selected && (
                    <span className="shrink-0 text-right text-xs">
                      <span className="block font-bold text-[color:var(--sll-p-text)]">{brl(r.selected.price)}</span>
                      {Number(r.selected.savings_amount ?? 0) > 0 && (
                        <span className="text-emerald-700">-{brl(Number(r.selected.savings_amount))}</span>
                      )}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleRemove(r.order.id)}
                    title={r.removed ? 'Incluir novamente' : 'Remover do lote'}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {phase === 'topup' && currentTopupWallet && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#0094EB]/30 bg-sky-50 p-4 text-xs text-slate-800">
            <p className="font-bold text-slate-900">
              <span className="inline-flex items-center gap-2"><ProviderLogo provider={currentTopupWallet.provider} label={currentTopupWallet.label} /> <span>Recarga guiada {topupIndex + 1} de {topupQueue.length}</span></span>
            </p>
            <p className="mt-1">
              Faltam <strong>{brl(currentTopupWallet.missing)}</strong> na sua carteira de <strong>{currentTopupWallet.label}</strong> (subtotal do lote: {brl(currentTopupWallet.subtotal)} · saldo atual: {currentTopupWallet.balance != null ? brl(currentTopupWallet.balance) : '—'}).
            </p>
            <p className="mt-1 text-[11px] text-slate-600">
              O Pix cai diretamente na sua carteira do {currentTopupWallet.label} — o SLL não retém o dinheiro. Qualquer valor que sobrar fica lá para suas próximas etiquetas.
              {currentTopupWallet.minRecharge > 0 && ` Valor mínimo de recarga: ${brl(currentTopupWallet.minRecharge)}.`}
            </p>
          </div>

          {!pixData ? (
            <div className="space-y-3 rounded-xl border border-[color:var(--sll-border)] bg-white p-4">
              <label className="block text-xs font-bold text-[color:var(--sll-p-text)]">Valor da recarga (R$)</label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={topupAmount}
                  onChange={(e) => setTopupAmount(e.target.value)}
                  className="w-40 rounded-lg border border-[color:var(--sll-border)] px-3 py-2 text-sm font-bold"
                />
                <button
                  type="button"
                  onClick={() => setTopupAmount(Math.max(currentTopupWallet.minRecharge, currentTopupWallet.missing).toFixed(2).replace('.', ','))}
                  className={sllBtnGhost + ' !px-2.5 !py-1.5 !text-xs'}
                >
                  Exato ({brl(Math.max(currentTopupWallet.minRecharge, currentTopupWallet.missing))})
                </button>
                <button
                  type="button"
                  onClick={() => setTopupAmount((Math.max(currentTopupWallet.minRecharge, currentTopupWallet.missing) + 20).toFixed(2).replace('.', ','))}
                  className={sllBtnGhost + ' !px-2.5 !py-1.5 !text-xs'}
                >
                  + R$ 20
                </button>
                <button
                  type="button"
                  onClick={() => setTopupAmount((Math.max(currentTopupWallet.minRecharge, currentTopupWallet.missing) + 50).toFixed(2).replace('.', ','))}
                  className={sllBtnGhost + ' !px-2.5 !py-1.5 !text-xs'}
                >
                  + R$ 50
                </button>
              </div>
              <button
                type="button"
                disabled={topupBusy}
                onClick={() => void handleGeneratePix()}
                className={sllBtnPrimary + ' inline-flex items-center gap-1.5 !px-4 !py-2 !text-xs'}
              >
                {topupBusy ? <Loader2 size={14} className="animate-spin" /> : <QrCode size={14} />}
                Gerar Pix de recarga
              </button>
            </div>
          ) : pixData.kind === 'mercadopago' ? (
            <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/60 p-4 text-center">
              <p className="text-xs font-bold text-slate-900">
                Recarga de {brl(pixData.value)} gerada via Mercado Pago
              </p>
              {pixData.preferenceId && (
                <div className="flex items-center gap-2 rounded-lg border border-[color:var(--sll-border)] bg-white p-2 text-left">
                  <code className="min-w-0 flex-1 truncate text-[11px]">PreferenceId: {pixData.preferenceId}</code>
                  <button
                    type="button"
                    onClick={() => { void navigator.clipboard.writeText(pixData.preferenceId); showSuccess('PreferenceId copiado!'); }}
                    className={sllBtnGhost + ' inline-flex shrink-0 items-center gap-1 !px-2.5 !py-1 !text-[11px]'}
                  >
                    <Copy size={12} /> Copiar
                  </button>
                </div>
              )}
              {pixData.checkoutUrl && (
                <a
                  href={pixData.checkoutUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={sllBtnPrimary + ' inline-flex items-center gap-1.5 !px-4 !py-2 !text-xs'}
                >
                  Abrir checkout Mercado Pago
                </a>
              )}
              <p className="text-[11px] text-slate-600">
                Após concluir o pagamento no Mercado Pago, clique em <strong>Voltar à revisão</strong> e atualize o saldo.
              </p>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-center">
              <p className="text-xs font-bold text-emerald-900">
                Pix de {brl(pixData.value)} aguardando pagamento...
              </p>
              {(pixData.qrImage || pixData.pixCode) && (
                <img
                  src={
                    pixData.qrImage
                      ? (pixData.qrImage.startsWith('http') || pixData.qrImage.startsWith('data:')
                          ? pixData.qrImage
                          : `data:image/png;base64,${pixData.qrImage}`)
                      : `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(pixData.pixCode)}`
                  }
                  alt="QR Code Pix"
                  className="mx-auto h-44 w-44 rounded-lg border border-slate-200 bg-white p-2"
                />
              )}
              {pixData.pixCode && (
                <div className="flex items-center gap-2 rounded-lg border border-[color:var(--sll-border)] bg-white p-2 text-left">
                  <code className="min-w-0 flex-1 truncate text-[11px]">{pixData.pixCode}</code>
                  <button
                    type="button"
                    onClick={() => { void navigator.clipboard.writeText(pixData.pixCode); showSuccess('Código Pix copiado!'); }}
                    className={sllBtnGhost + ' inline-flex shrink-0 items-center gap-1 !px-2.5 !py-1 !text-[11px]'}
                  >
                    <Copy size={12} /> Copiar
                  </button>
                </div>
              )}
              <p className="text-[11px] text-slate-600">
                Verificando confirmação automaticamente a cada 5 segundos...
              </p>
            </div>
          )}
        </div>
      )}

      {phase === 'executing' && (
        <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
          <Loader2 size={28} className="animate-spin text-[#0094EB]" />
          <p className="text-sm font-bold text-[color:var(--sll-p-text)]">
            {execProgress.label || 'Emitindo etiquetas do lote...'}
          </p>
          <p className="text-xs text-[color:var(--sll-text-muted)]">
            Não feche esta janela enquanto o lote é processado. Cada etiqueta tem proteção contra débito duplicado.
          </p>
        </div>
      )}

      {phase === 'done' && execResult && (
        <div className="space-y-3 py-4 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <Sparkles size={24} />
          </div>
          <p className="text-sm font-bold text-[color:var(--sll-p-text)]">
            Lote processado com segurança
          </p>
          <p className="text-xs text-[color:var(--sll-text-muted)]">
            Emitidas: <strong>{execResult.emitted}</strong> · Pausadas (saldo): <strong>{execResult.pausedBalance}</strong> · Pausadas (preço): <strong>{execResult.pausedPrice}</strong> · Economia: <strong>{brl(execResult.totalSavings)}</strong>
          </p>
          {execResult.messages.length > 0 && (
            <div className="mx-auto max-w-lg rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-[11px] text-amber-900">
              {execResult.messages.map((m, idx) => <p key={idx}>• {m}</p>)}
            </div>
          )}
          <p className="text-[11px] text-[color:var(--sll-text-muted)]">
            ID do lote: <code>{execResult.batchId}</code>
          </p>
        </div>
      )}
    </SllModal>
  );
}