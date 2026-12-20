import { supabase } from '@/lib/supabase';
import {
  buyLabel,
  buySuperFreteLabel,
  getMeBalance,
  topupMeBalance,
} from './etiquetas';
import { runMultiQuote } from './shippingMultiQuote';

export const FRENET_ONECLICK_ENABLED =
  String((import.meta as any)?.env?.VITE_FRENET_ONECLICK_ENABLED ?? '').toLowerCase() === 'true';

export type TopupResponse =
  | { kind: 'pix'; pixCode: string; qrImage: string | null; value: number }
  | { kind: 'mercadopago'; preferenceId: string; checkoutUrl: string | null; value: number };
export type WalletStatus = {
  provider: string;
  label: string;
  subtotal: number;
  balance: number | null;
  missing: number;
  minRecharge: number;
  supportsWalletCheck: boolean;
  supportsPixTopup: boolean;
  message: string;
};

export type PendingBatchRow = {
  id: string;
  status: string;
  created_at: string;
  total_price: number;
  total_savings: number;
  paused_providers: string[];
  orders_signature: string | null;
  item_count: number;
  emitted_count: number;
  paused_count: number;
};

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function buildOrdersSignature(orderIds: string[]): string {
  return [...new Set(orderIds)].sort().join(',');
}

export function buildItemIdempotencyKey(batchId: string, orderId: string, provider: string, serviceId: string): string {
  return `batch:${batchId}:order:${orderId}:prov:${provider}:svc:${serviceId}`;
}

export async function checkBatchWallets(
  storeId: string,
  groups: { provider: string; label: string; subtotal: number }[],
): Promise<WalletStatus[]> {
  const out: WalletStatus[] = [];

  for (const g of groups) {
    const p = g.provider.toLowerCase();
    if (p === 'melhorenvio' || p === 'melhor_envio') {
      try {
        const res = await getMeBalance(storeId);
        const bal = Number(res.balance ?? 0);
        const miss = Math.max(0, Number((g.subtotal - bal).toFixed(2)));
        out.push({
          provider: g.provider,
          label: g.label || 'Melhor Envio',
          subtotal: g.subtotal,
          balance: bal,
          missing: miss,
          minRecharge: 5,
          supportsWalletCheck: true,
          supportsPixTopup: true,
          message:
            miss > 0
              ? `Faltam ${brl(miss)} na sua carteira do Melhor Envio.`
              : `Saldo suficiente na sua carteira do Melhor Envio (${brl(bal)}).`,
        });
      } catch (e) {
        out.push({
          provider: g.provider,
          label: g.label || 'Melhor Envio',
          subtotal: g.subtotal,
          balance: null,
          missing: g.subtotal,
          minRecharge: 5,
          supportsWalletCheck: true,
          supportsPixTopup: true,
          message: e instanceof Error ? e.message : 'Não foi possível consultar o saldo do Melhor Envio.',
        });
      }
      continue;
    }

    if (p === 'frenet' && FRENET_ONECLICK_ENABLED) {
      try {
        const { data, error } = await supabase.functions.invoke('shipping-label-manage', {
          body: { action: 'frenet_wallet', store_id: storeId },
        });
        if (error) throw new Error(error.message);
        const bal = Number((data as any)?.available_balance ?? (data as any)?.balance ?? 0);
        const miss = Math.max(0, Number((g.subtotal - bal).toFixed(2)));
        out.push({
          provider: g.provider,
          label: g.label || 'Frenet',
          subtotal: g.subtotal,
          balance: bal,
          missing: miss,
          minRecharge: 10,
          supportsWalletCheck: true,
          supportsPixTopup: true,
          message:
            miss > 0
              ? `Faltam ${brl(miss)} na sua carteira da Frenet (recarga via Mercado Pago).`
              : `Saldo suficiente na sua carteira da Frenet (${brl(bal)}).`,
        });
      } catch (e) {
        out.push({
          provider: g.provider,
          label: g.label || 'Frenet',
          subtotal: g.subtotal,
          balance: null,
          missing: g.subtotal,
          minRecharge: 10,
          supportsWalletCheck: true,
          supportsPixTopup: true,
          message: e instanceof Error ? e.message : 'Não foi possível consultar o saldo da Frenet (getwalletasync).',
        });
      }
      continue;
    }

    out.push({
      provider: g.provider,
      label: g.label || g.provider,
      subtotal: g.subtotal,
      balance: null,
      missing: 0,
      minRecharge: 0,
      supportsWalletCheck: false,
      supportsPixTopup: false,
      message:
        p === 'frenet'
          ? 'Saldo gerenciado direto na integradora. Emissão interna aguardando liberação Oneclick na Frenet.'
          : `Saldo gerenciado direto na integradora (${g.label || g.provider}).`,
    });
  }

  return out;
}

export async function requestProviderPixTopup(
  storeId: string,
  provider: string,
  amount: number,
): Promise<TopupResponse> {
  const p = provider.toLowerCase();

  if (p === 'frenet') {
    if (!FRENET_ONECLICK_ENABLED) {
      throw new Error('Recarga via Mercado Pago (PreferenceId) aguardando liberação do acesso Whitelabel/Oneclick na Frenet.');
    }
    const { data, error } = await supabase.functions.invoke('shipping-label-manage', {
      body: { action: 'frenet_topup', store_id: storeId, value: amount },
    });
    if (error) throw new Error(error.message);
    const preferenceId = String((data as any)?.PreferenceId ?? (data as any)?.preference_id ?? '').trim();
    const checkoutUrl = (data as any)?.init_point ?? (data as any)?.checkout_url ?? null;
    if (!preferenceId && !checkoutUrl) {
      throw new Error('A Frenet não retornou o PreferenceId do Mercado Pago.');
    }
    return {
      kind: 'mercadopago',
      preferenceId,
      checkoutUrl: checkoutUrl ? String(checkoutUrl) : null,
      value: amount,
    };
  }

  if (p !== 'melhorenvio' && p !== 'melhor_envio') {
    throw new Error('Recarga guiada disponível apenas para carteiras com API conectada.');
  }

  const res = await topupMeBalance(storeId, amount, 'pix');
  const inner = (res?.data ?? {}) as Record<string, any>;
  const pixCode = String(
    inner.pix_code ?? inner.payment?.pix_code ?? inner.digitable ?? inner.qr_code ?? '',
  ).trim();
  const rawQr =
    inner.qr_code_image ??
    inner.qr_code_base64 ??
    inner.qr_code_url ??
    inner.payment?.qr_code_image ??
    inner.payment?.qr_code_base64 ??
    inner.payment?.qr_code_url ??
    null;
  const qrImage = rawQr ? String(rawQr) : null;

  return { kind: 'pix', pixCode, qrImage, value: Number(res.value ?? amount) };
}

export async function listPendingBatches(storeId: string): Promise<PendingBatchRow[]> {
  const { data: batches, error } = await (supabase as any)
    .from('gestor_dispatch_batches')
    .select('id, status, created_at, total_price, total_savings, paused_providers, orders_signature')
    .eq('store_id', storeId)
    .in('status', ['draft', 'pending', 'paused', 'partial', 'processing'])
    .order('created_at', { ascending: false })
    .limit(30);

  if (error) throw new Error(error.message);

  const ids = (batches ?? []).map((b: any) => b.id);
  const itemsByBatch = new Map<string, any[]>();
  if (ids.length > 0) {
    const { data: items } = await (supabase as any)
      .from('gestor_dispatch_batch_items')
      .select('batch_id, status')
      .in('batch_id', ids);
    for (const it of items ?? []) {
      const list = itemsByBatch.get(it.batch_id) ?? [];
      list.push(it);
      itemsByBatch.set(it.batch_id, list);
    }
  }

  return (batches ?? []).map((b: any) => {
    const its = itemsByBatch.get(b.id) ?? [];
    return {
      id: b.id,
      status: b.status,
      created_at: b.created_at,
      total_price: Number(b.total_price ?? 0),
      total_savings: Number(b.total_savings ?? 0),
      paused_providers: Array.isArray(b.paused_providers) ? b.paused_providers : [],
      orders_signature: b.orders_signature ?? null,
      item_count: its.length,
      emitted_count: its.filter((x) => x.status === 'emitted').length,
      paused_count: its.filter((x) => ['paused_balance', 'paused_price_changed', 'error'].includes(x.status)).length,
    };
  });
}

export async function cancelPendingBatch(batchId: string): Promise<void> {
  const { error } = await (supabase as any)
    .from('gestor_dispatch_batches')
    .update({ status: 'canceled', locked_at: null })
    .eq('id', batchId);
  if (error) throw new Error(error.message);
}

export async function acquireBatchLock(batchId: string): Promise<boolean> {
  const staleBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { data, error } = await (supabase as any)
    .from('gestor_dispatch_batches')
    .update({ locked_at: new Date().toISOString(), status: 'processing' })
    .eq('id', batchId)
    .or(`locked_at.is.null,locked_at.lt.${staleBefore}`)
    .select('id');

  if (error) throw new Error(error.message);
  return Array.isArray(data) && data.length > 0;
}

export async function releaseBatchLock(batchId: string, finalStatus: string, pausedProviders: string[] = []): Promise<void> {
  await (supabase as any)
    .from('gestor_dispatch_batches')
    .update({
      locked_at: null,
      status: finalStatus,
      paused_providers: pausedProviders,
    })
    .eq('id', batchId);
}

export async function executeBatchItem(params: {
  storeId: string;
  batchId: string;
  item: any;
  fromZip: string;
  skippedProviders: string[];
}): Promise<{ status: 'emitted' | 'paused_balance' | 'paused_price_changed' | 'skipped' | 'error'; message?: string; labelId?: string; trackingCode?: string }> {
  const { storeId, batchId, item, fromZip, skippedProviders } = params;
  const provider = String(item.provider ?? '').toLowerCase();

  // Ja emitido anteriormente (idempotencia)
  if (item.status === 'emitted' && (item.label_id || item.tracking_code)) {
    return { status: 'emitted', labelId: item.label_id, trackingCode: item.tracking_code };
  }

  // Carteira pulada pelo lojista
  if (skippedProviders.map((s) => s.toLowerCase()).includes(provider)) {
    await (supabase as any)
      .from('gestor_dispatch_batch_items')
      .update({ status: 'paused_balance', pause_reason: 'Carteira pulada pelo lojista por saldo insuficiente.' })
      .eq('id', item.id);
    return { status: 'paused_balance', message: 'Carteira pulada por saldo.' };
  }

  const idemKey = item.idempotency_key || buildItemIdempotencyKey(batchId, item.order_id, provider, String(item.service_id ?? ''));
  await (supabase as any)
    .from('gestor_dispatch_batch_items')
    .update({ idempotency_key: idemKey })
    .eq('id', item.id);

  // Revalidar preco antes de debitar (nunca troca para opcao mais cara sem aprovacao)
  const quotedPrice = Number(item.quoted_price ?? item.price ?? 0);
  if (fromZip.length === 8 && String(item.to_zip ?? '').replace(/\D/g, '').length === 8 && quotedPrice > 0) {
    try {
      const fresh = await runMultiQuote({
        store_id: storeId,
        from_zip: fromZip,
        to_zip: String(item.to_zip).replace(/\D/g, ''),
        weight: 0.5,
        length: 20,
        width: 15,
        height: 10,
      });
      const match = (fresh.quotes ?? []).find(
        (q) => q.provider.toLowerCase() === provider && String(q.service_id) === String(item.service_id),
      );
      if (match && Number(match.price) > quotedPrice + 0.01) {
        const msg = `Preço mudou de ${brl(quotedPrice)} para ${brl(match.price)} (+${brl(match.price - quotedPrice)}). Item pausado para sua aprovação.`;
        await (supabase as any)
          .from('gestor_dispatch_batch_items')
          .update({ status: 'paused_price_changed', actual_price: match.price, pause_reason: msg })
          .eq('id', item.id);
        return { status: 'paused_price_changed', message: msg };
      }
    } catch {
      // Nao bloqueia se re-cotacao oscilar transitoriamente; saldo real ainda sera validado abaixo
    }
  }

  // Revalidar saldo no Melhor Envio imediatamente antes de comprar
  if (provider === 'melhorenvio' || provider === 'melhor_envio') {
    const balRes = await getMeBalance(storeId);
    const bal = Number(balRes.balance ?? 0);
    if (bal + 0.001 < quotedPrice) {
      const msg = `Saldo insuficiente no Melhor Envio: disponível ${brl(bal)}, necessário ${brl(quotedPrice)}.`;
      await (supabase as any)
        .from('gestor_dispatch_batch_items')
        .update({ status: 'paused_balance', pause_reason: msg })
        .eq('id', item.id);
      return { status: 'paused_balance', message: msg };
    }

    const res = await buyLabel({
      storeId,
      orderId: item.order_id,
      serviceId: item.service_id,
      fromZip,
    } as any);

    const labelId = String((res as any)?.id ?? (res as any)?.label_id ?? '');
    const trackingCode = String((res as any)?.tracking ?? (res as any)?.tracking_code ?? '');
    await (supabase as any)
      .from('gestor_dispatch_batch_items')
      .update({
        status: 'emitted',
        label_id: labelId || null,
        tracking_code: trackingCode || null,
        actual_price: quotedPrice,
        pause_reason: null,
      })
      .eq('id', item.id);

    // Fechamento automatico: retorno ao canal + email de rastreio
    if (trackingCode) {
      await supabase.functions.invoke('channel-tracking-push', {
        body: { store_id: storeId, order_id: item.order_id, tracking_code: trackingCode },
      }).catch(() => {});
      await supabase.functions.invoke('store-email-manage', {
        body: { action: 'send_tracking', store_id: storeId, order_id: item.order_id, tracking_code: trackingCode },
      }).catch(() => {});
    }

    return { status: 'emitted', labelId, trackingCode };
  }

  if (provider === 'superfrete') {
    const res = await buySuperFreteLabel({
      storeId,
      orderId: item.order_id,
      serviceId: item.service_id,
    } as any);

    const labelId = String((res as any)?.id ?? (res as any)?.label_id ?? '');
    const trackingCode = String((res as any)?.tracking ?? (res as any)?.tracking_code ?? '');
    await (supabase as any)
      .from('gestor_dispatch_batch_items')
      .update({
        status: 'emitted',
        label_id: labelId || null,
        tracking_code: trackingCode || null,
        actual_price: quotedPrice,
        pause_reason: null,
      })
      .eq('id', item.id);

    if (trackingCode) {
      await supabase.functions.invoke('channel-tracking-push', {
        body: { store_id: storeId, order_id: item.order_id, tracking_code: trackingCode },
      }).catch(() => {});
      await supabase.functions.invoke('store-email-manage', {
        body: { action: 'send_tracking', store_id: storeId, order_id: item.order_id, tracking_code: trackingCode },
      }).catch(() => {});
    }

    return { status: 'emitted', labelId, trackingCode };
  }

  if (provider === 'frenet' && FRENET_ONECLICK_ENABLED) {
    const { data, error } = await supabase.functions.invoke('shipping-label-manage', {
      body: {
        action: 'buy_frenet',
        store_id: storeId,
        order_id: item.order_id,
        service_code: item.service_id ?? item.service_code,
        idempotency_key: idemKey,
      },
    });
    if (error) {
      const msg = error.message || 'Erro ao emitir etiqueta via Frenet Oneclick.';
      await (supabase as any)
        .from('gestor_dispatch_batch_items')
        .update({ status: 'paused_balance', pause_reason: msg })
        .eq('id', item.id);
      return { status: 'paused_balance', message: msg };
    }
    const labelId = String((data as any)?.id ?? (data as any)?.shipment_id ?? '');
    const trackingCode = String((data as any)?.tracking ?? (data as any)?.tracking_code ?? '');
    await (supabase as any)
      .from('gestor_dispatch_batch_items')
      .update({
        status: 'emitted',
        label_id: labelId || null,
        tracking_code: trackingCode || null,
        actual_price: quotedPrice,
        pause_reason: null,
      })
      .eq('id', item.id);

    if (trackingCode) {
      await supabase.functions.invoke('channel-tracking-push', {
        body: { store_id: storeId, order_id: item.order_id, tracking_code: trackingCode },
      }).catch(() => {});
      await supabase.functions.invoke('store-email-manage', {
        body: { action: 'send_tracking', store_id: storeId, order_id: item.order_id, tracking_code: trackingCode },
      }).catch(() => {});
    }

    return { status: 'emitted', labelId, trackingCode };
  }

  const msg = provider === 'frenet'
    ? 'Frenet: emissão interna aguardando liberação Oneclick na conta (finalize este pedido direto no painel da Frenet).'
    : `Compra automática via lote ainda não conectada para ${item.provider}.`;
  await (supabase as any)
    .from('gestor_dispatch_batch_items')
    .update({ status: 'paused_balance', pause_reason: msg })
    .eq('id', item.id);
  return { status: 'skipped', message: msg };
}