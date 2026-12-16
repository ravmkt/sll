import { supabase } from '@/lib/supabase';
import { getChannelsConfig, channelName, sourceName } from '@/modules/gestor/services/canaisConfig';
import { getYampiStatus, pullYampiProducts, type PullOptions } from '@/services/yampiService';
import { setChannelLink } from '@/modules/gestor/services/vinculos';

const sb: any = supabase;

export type SyncDirection = 'gestor_to_platform' | 'platform_to_gestor';
export type SyncScope = 'selected' | 'all';

export interface AvailableSyncChannel {
  key: string;
  label: string;
  active: boolean;
  connected: boolean;
  supportsDirectPush: boolean;
  supportsDirectPull: boolean;
}

export interface ChannelSyncReport {
  channel: string;
  label: string;
  created: number;
  updated: number;
  queued: number;
  failed: number;
  note?: string;
}

export interface BidirectionalSyncResult {
  direction: SyncDirection;
  reports: ChannelSyncReport[];
}

const KNOWN_PLATFORM_KEYS = new Set([
  'yampi', 'nuvemshop', 'shopify', 'woocommerce', 'tray', 'loja_integrada',
  'mercadolivre', 'mercado_livre', 'shopee', 'tiktok', 'amazon', 'magalu', 'shein', 'instagram',
]);

export async function listSyncChannels(storeId: string): Promise<AvailableSyncChannel[]> {
  const [cfg, yampiSt, { data: intRows }] = await Promise.all([
    getChannelsConfig(storeId).catch(() => null),
    getYampiStatus(storeId).catch(() => ({ connected: false })),
    sb.from('sll_store_integrations').select('provider').eq('store_id', storeId).then((r: any) => r).catch(() => ({ data: [] })),
  ]);

  const map = new Map<string, AvailableSyncChannel>();

  for (const ch of cfg?.channels ?? []) {
    const k = String(ch.channel || '').toLowerCase();
    if (!k || k === 'legado' || ch.kind === 'physical' || k.startsWith('pdv')) continue;
    const isYampi = k === 'yampi';
    map.set(k, {
      key: k,
      label: ch.label || (ch.is_fin_base ? channelName(k) : sourceName(k)),
      active: ch.active !== false,
      connected: isYampi ? Boolean(yampiSt.connected) : ch.active !== false,
      supportsDirectPush: isYampi && Boolean(yampiSt.connected),
      supportsDirectPull: isYampi && Boolean(yampiSt.connected),
    });
  }

  for (const row of (intRows || []) as { provider?: string }[]) {
    const k = String(row.provider || '').toLowerCase();
    if (!k || !KNOWN_PLATFORM_KEYS.has(k)) continue;
    const isYampi = k === 'yampi';
    if (!map.has(k)) {
      map.set(k, {
        key: k,
        label: channelName(k),
        active: true,
        connected: isYampi ? Boolean(yampiSt.connected) : true,
        supportsDirectPush: isYampi && Boolean(yampiSt.connected),
        supportsDirectPull: isYampi && Boolean(yampiSt.connected),
      });
    }
  }

  if (yampiSt.connected && !map.has('yampi')) {
    map.set('yampi', {
      key: 'yampi',
      label: 'Yampi',
      active: true,
      connected: true,
      supportsDirectPush: true,
      supportsDirectPull: true,
    });
  }

  return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}

async function resolveAllProductIds(storeId: string): Promise<string[]> {
  const ids: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from('products')
      .select('id')
      .eq('store_id', storeId)
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data || []) ids.push(String(r.id));
    if (!data || data.length < 1000) break;
  }
  return ids;
}

export async function runBidirectionalSync(params: {
  storeId: string;
  direction: SyncDirection;
  channels: string[];
  scope: SyncScope;
  selectedIds: string[];
  options: PullOptions;
  onProgress?: (pct: number, label: string) => void;
}): Promise<BidirectionalSyncResult> {
  const { storeId, direction, channels, scope, selectedIds, options, onProgress } = params;
  const reports: ChannelSyncReport[] = [];

  const targetIds =
    scope === 'selected'
      ? selectedIds
      : await resolveAllProductIds(storeId);

  if (direction === 'gestor_to_platform' && targetIds.length === 0) {
    throw new Error('Nenhum produto encontrado para enviar às plataformas.');
  }

  const totalSteps = Math.max(1, channels.length);

  for (let idx = 0; idx < channels.length; idx++) {
    const chKey = channels[idx];
    const label = channelName(chKey);
    const basePct = Math.round((idx / totalSteps) * 100);

    if (direction === 'gestor_to_platform') {
      onProgress?.(basePct, `Enviando produtos do Gestor para ${label}...`);

      if (chKey === 'yampi') {
        const { data, error } = await sb.functions.invoke('yampi-sync', {
          body: {
            action: 'push_products',
            store_id: storeId,
            product_ids: scope === 'selected' ? targetIds : undefined,
            texts: options.texts,
            media: options.media,
            prices: options.prices,
            stock: options.stock,
            measures: options.measures,
            create_new: options.createNew,
          },
        });

        if (error) {
          let msg = error.message as string;
          try {
            const j = await (error as any).context.json();
            if (j?.error) msg = j.error;
          } catch { /* sem corpo */ }
          reports.push({
            channel: chKey,
            label,
            created: 0,
            updated: 0,
            queued: 0,
            failed: targetIds.length,
            note: msg,
          });
        } else if (data?.error) {
          reports.push({
            channel: chKey,
            label,
            created: 0,
            updated: 0,
            queued: 0,
            failed: targetIds.length,
            note: String(data.error),
          });
        } else {
          reports.push({
            channel: chKey,
            label,
            created: Number(data?.created ?? 0),
            updated: Number(data?.updated ?? 0),
            queued: 0,
            failed: Number(data?.failed ?? 0),
            note: data?.first_error ? String(data.first_error) : undefined,
          });
        }
      } else {
        // Vincula os produtos do Gestor ao canal (ex: Nuvemshop, Mercado Livre, Shopee, TikTok) e enfileira publicação
        const normalizedCh = chKey === 'mercadolivre' ? 'mercado_livre' : chKey;
        try {
          await setChannelLink(storeId, targetIds, normalizedCh, true);
        } catch {
          // Fallback direto em erp.product_channels caso a RPC nao aceite algum canal novo
          const now = new Date().toISOString();
          for (let i = 0; i < targetIds.length; i += 200) {
            const chunk = targetIds.slice(i, i + 200).map((pid) => ({
              store_id: storeId,
              product_id: pid,
              channel: normalizedCh,
              status: 'pending',
              updated_at: now,
            }));
            await sb
              .schema('erp')
              .from('product_channels')
              .upsert(chunk, { onConflict: 'store_id,product_id,channel' });
          }
        }
        reports.push({
          channel: chKey,
          label,
          created: 0,
          updated: 0,
          queued: targetIds.length,
          failed: 0,
          note: `Produtos vinculados e preparados para publicação na ${label} com os dados mestres do Gestor.`,
        });
      }
    } else {
      // Plataforma -> Gestor (Manual)
      onProgress?.(basePct, `Trazendo dados de ${label} para o Gestor...`);
      if (chKey === 'yampi') {
        const res = await pullYampiProducts(storeId, options, (done, total, lbl) => {
          const inner = total > 0 ? done / total : 0;
          onProgress?.(Math.min(99, Math.round(((idx + inner) / totalSteps) * 100)), `${label}: ${lbl}`);
        });
        reports.push({
          channel: chKey,
          label,
          created: res.created,
          updated: res.products_updated + res.variants_updated,
          queued: 0,
          failed: res.failed,
          note: res.first_error ?? undefined,
        });
      } else {
        reports.push({
          channel: chKey,
          label,
          created: 0,
          updated: 0,
          queued: 0,
          failed: 0,
          note: `Importação manual direta da ${label} em implantação. Utilize Importar produtos ou aguarde a conectora da ${label}.`,
        });
      }
    }
  }

  onProgress?.(100, 'Sincronização concluída.');
  return { direction, reports };
}

/** Propagação automática silenciosa ao salvar um produto no Gestor */
export async function autoPropagateProductFromGestor(storeId: string, productId: string): Promise<void> {
  try {
    const yampiSt = await getYampiStatus(storeId).catch(() => ({ connected: false }));
    if (!yampiSt.connected) return;

    const { data: prod } = await sb
      .from('products')
      .select('id,source_platform,external_id')
      .eq('store_id', storeId)
      .eq('id', productId)
      .maybeSingle();

    const { data: linkRow } = await sb
      .schema('erp')
      .from('product_channels')
      .select('channel')
      .eq('store_id', storeId)
      .eq('product_id', productId)
      .eq('channel', 'yampi')
      .maybeSingle();

    if (prod?.source_platform === 'yampi' || linkRow) {
      await sb.functions.invoke('yampi-sync', {
        body: {
          action: 'push_products',
          store_id: storeId,
          product_ids: [productId],
          texts: true,
          media: true,
          prices: true,
          stock: true,
          measures: true,
          create_new: false,
        },
      });
    }
  } catch {
    // Falha silenciosa para não bloquear salvamento no Gestor
  }
}
