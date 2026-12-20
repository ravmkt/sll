import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Loader2, Sparkles, Trash2, Truck,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import {
  TIER_LABEL,
  inferServiceTier,
  optimizeBatchOrders,
  type BatchOrderCandidate,
  type BatchOrderQuoteResult,
} from '../services/batchDispatch';

const formatQuoteLabel = (q: {
  provider_label: string;
  carrier?: string | null;
  service_name: string;
  delivery_days: number;
  price: number;
}) => {
  const carrier = String(q.carrier ?? '').trim();
  const svc = String(q.service_name ?? '').trim();
  const cNorm = carrier.toLowerCase();
  const sNorm = svc.toLowerCase();
  const showCarrier = carrier && !sNorm.includes(cNorm);
  const fullSvc = showCarrier ? `${carrier} ${svc}` : svc;
  return `${q.provider_label} · ${fullSvc} (${q.delivery_days}d) — ${brl(q.price)}`;
};
const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  orderIds: string[];
  onCompleted?: () => void | Promise<void>;
};

export default function BatchDispatchModal({
  open,
  onOpenChange,
  storeId,
  orderIds,
  onCompleted,
}: Props) {
  const [phase, setPhase] = useState<'quoting' | 'review' | 'done'>('quoting');
  const [rows, setRows] = useState<BatchOrderQuoteResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ batchId: string; saved: number; totalPrice: number; totalSavings: number } | null>(null);
  const lastQuotedKeyRef = useRef<string>('');
  const orderKey = useMemo(() => [...orderIds].sort().join(','), [orderIds]);

  useEffect(() => {
    if (!open) {
      lastQuotedKeyRef.current = '';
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
      setSummary(null);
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

        const rawZip = String(
          (companyRow as any)?.zip ??
          (rpcRow as any)?.company?.zip ??
          ''
        );
        const fromZip = rawZip.replace(/\D/g, '');
        if (fromZip.length !== 8) {
          const hint = cErr?.message || rErr?.message || `valor lido: "${rawZip || 'vazio'}"`;
          throw new Error(`Configure o CEP de origem da loja em Configurações antes de otimizar o lote. (${hint})`);
        }

        const customerIds = Array.from(new Set((ordersData ?? []).map((o: any) => o.customer_id).filter(Boolean)));
        const customerMap = new Map<string, string>();
        if (customerIds.length > 0) {
          const { data: custData } = await supabase
            .from('customers')
            .select('id, name')
            .in('id', customerIds);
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

        const quoted = await optimizeBatchOrders(storeId, fromZip, candidates);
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

  const activeRows = useMemo(() => rows.filter((r) => !r.removed), [rows]);

  const groupedByProvider = useMemo(() => {
    const map = new Map<string, { label: string; count: number; subtotal: number; savings: number }>();
    for (const r of activeRows) {
      if (!r.selected) continue;
      const key = r.selected.provider;
      const cur = map.get(key) ?? { label: r.selected.provider_label, count: 0, subtotal: 0, savings: 0 };
      cur.count += 1;
      cur.subtotal += Number(r.selected.price || 0);
      cur.savings += Number(r.selected.savings_amount || 0);
      map.set(key, cur);
    }
    return [...map.entries()];
  }, [activeRows]);

  const totals = useMemo(() => {
    let price = 0;
    let savings = 0;
    let ready = 0;
    for (const r of activeRows) {
      if (r.selected) {
        price += Number(r.selected.price || 0);
        savings += Number(r.selected.savings_amount || 0);
        ready += 1;
      }
    }
    return { price, savings, ready };
  }, [activeRows]);

  const changeQuote = (orderId: string, key: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.order.id !== orderId) return r;
        const next = r.quotes.find((q) => `${q.provider}:${q.service_code}` === key) ?? null;
        const isDowngrade = next ? (r.tier === 'express' && inferServiceTier(next.service_name) === 'economic') : false;
        return { ...r, selected: next, downgradeApproved: isDowngrade ? false : true, error: null };
      }),
    );
  };

  const toggleRemove = (orderId: string) => {
    setRows((prev) => prev.map((r) => (r.order.id === orderId ? { ...r, removed: !r.removed } : r)));
  };

  const handleSaveBatch = async () => {
    const readyItems = activeRows.filter((r) => r.selected);
    if (readyItems.length === 0) {
      showError('Nenhum pedido com cotação pronta no lote.');
      return;
    }

    setBusy(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const uid = userData?.user?.id ?? null;
      const email = userData?.user?.email ?? null;

      const { data: batch, error: bErr } = await (supabase as any)
        .from('gestor_dispatch_batches')
        .insert({
          store_id: storeId,
          status: 'draft',
          total_orders: readyItems.length,
          total_price: Number(totals.price.toFixed(2)),
          total_savings: Number(totals.savings.toFixed(2)),
          created_by: uid,
          created_by_email: email,
        })
        .select('id')
        .single();

      if (bErr) throw bErr;
      const batchId = String(batch.id);

      const itemsPayload = readyItems.map((r) => ({
        store_id: storeId,
        batch_id: batchId,
        order_id: r.order.id,
        channel: r.order.channel,
        original_service_name: r.order.shipping_service,
        service_tier: r.tier,
        provider: r.selected!.provider,
        service_code: r.selected!.service_code,
        service_name: r.selected!.service_name,
        delivery_days: r.selected!.delivery_days ?? null,
        price: r.selected!.price,
        baseline_provider: r.selected!.baseline_provider ?? null,
        baseline_service_name: r.selected!.baseline_service_name ?? null,
        baseline_price: r.selected!.baseline_price ?? null,
        savings_amount: Number(r.selected!.savings_amount ?? 0),
        downgrade_approved: r.downgradeApproved,
        status: 'pending',
        idempotency_key: `${batchId}:${r.order.id}`,
      }));

      const { error: iErr } = await (supabase as any)
        .from('gestor_dispatch_batch_items')
        .upsert(itemsPayload, { onConflict: 'batch_id,order_id' });
      if (iErr) throw iErr;

      setSummary({
        batchId,
        saved: readyItems.length,
        totalPrice: totals.price,
        totalSavings: totals.savings,
      });
      setPhase('done');
      showSuccess(`Lote preparado com ${readyItems.length} pedido(s) pronto(s) para emissão.`);
      await onCompleted?.();
    } catch (e) {
      showError(e instanceof Error ? e.message : (e as any)?.message || JSON.stringify(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SllModal
      open={open}
      onOpenChange={(v) => { if (!busy) onOpenChange(v); }}
      title="Otimizar e preparar lote de expedição"
      size="lg"
      footer={
        phase === 'review' ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[color:var(--sll-text-muted)]">
              {totals.ready} pedido(s) pronto(s) · Total {brl(totals.price)} · Economia estimada {brl(totals.savings)}
            </span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={busy} onClick={() => onOpenChange(false)} className={sllBtnGhost}>
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy || totals.ready === 0}
                onClick={() => void handleSaveBatch()}
                className={sllBtnPrimary + ' inline-flex items-center gap-1.5'}
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                Confirmar lote ({totals.ready})
              </button>
            </div>
          </div>
        ) : (
          <div className="flex justify-end">
            <button type="button" disabled={busy} onClick={() => onOpenChange(false)} className={sllBtnPrimary}>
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
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {groupedByProvider.map(([key, g]) => (
                <div key={key} className="rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-b-bg-0)] p-3">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[color:var(--sll-p-text)]">
                    <Truck size={14} className="text-[#0094EB]" /> {g.label}
                  </div>
                  <p className="mt-1 text-sm font-bold text-[color:var(--sll-p-text)]">{brl(g.subtotal)}</p>
                  <p className="text-[11px] text-[color:var(--sll-text-muted)]">
                    {g.count} pedido(s) · Economia {brl(g.savings)}
                  </p>
                </div>
              ))}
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
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                      {r.order.channel}
                    </span>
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

      {phase === 'done' && summary && (
        <div className="space-y-3 py-4 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <Sparkles size={24} />
          </div>
          <p className="text-sm font-bold text-[color:var(--sll-p-text)]">
            Lote registrado com idempotência
          </p>
          <p className="text-xs text-[color:var(--sll-text-muted)]">
            {summary.saved} pedido(s) agrupados · Total {brl(summary.totalPrice)} · Economia estimada {brl(summary.totalSavings)}
          </p>
          <p className="text-[11px] text-[color:var(--sll-text-muted)]">
            ID do lote: <code>{summary.batchId}</code>
          </p>
        </div>
      )}
    </SllModal>
  );
}