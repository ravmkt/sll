import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type ChannelKey = 'yampi' | 'nuvemshop' | 'mercado_livre' | 'tiktok' | 'instagram' | 'shopee' | 'shopify' | 'amazon' | 'magalu' | 'bagy' | 'tray' | 'loja_integrada' | 'woocommerce';
export type LinkStatus = 'pending' | 'published';
export interface ProductLink { channel: ChannelKey; status: LinkStatus }

export const CHANNEL_META: Record<ChannelKey, { label: string; color: string; letter: string }> = {
  yampi: { label: 'Yampi', color: '#7c3aed', letter: 'Y' },
  nuvemshop: { label: 'Nuvemshop', color: '#2b59c3', letter: 'N' },
  mercado_livre: { label: 'Mercado Livre', color: '#f5c400', letter: 'M' },
  tiktok: { label: 'TikTok Shopping', color: '#111827', letter: 'T' },
  instagram: { label: 'Instagram', color: '#e1306c', letter: 'I' },
  shopee: { label: 'Shopee', color: '#ee4d2d', letter: 'S' },
  shopify: { label: 'Shopify', color: '#95bf47', letter: 'S' },
  amazon: { label: 'Amazon', color: '#ff9900', letter: 'A' },
  magalu: { label: 'Magalu', color: '#0086ff', letter: 'M' },
  bagy: { label: 'Bagy', color: '#e11d48', letter: 'B' },
  tray: { label: 'Tray', color: '#2563eb', letter: 'T' },
  loja_integrada: { label: 'Loja Integrada', color: '#0ea5e9', letter: 'L' },
  woocommerce: { label: 'WooCommerce', color: '#7f54b3', letter: 'W' },
};

let channelsRpcUnavailable = false;
const isKey = (k: unknown): k is ChannelKey => typeof k === 'string' && k in CHANNEL_META;

/** Canais que o lojista configurou e deixou ativos em "Canais e depositos". */
export async function listActiveChannels(storeId: string): Promise<ChannelKey[]> {
  if (channelsRpcUnavailable) return [];
  const { data, error } = await sb.rpc('gestor_channels_list', { p_store: storeId });
  if (error) {
    if (String(error.code || '') === 'PGRST202' || String(error.message || '').includes('404')) {
      channelsRpcUnavailable = true;
      console.warn('[canais] gestor_channels_list indisponivel — lista vazia. Verifique migrations do schema erp.', {
        code: (error as { code?: string }).code,
        message: error.message,
      });
      return [];
    }
    throw error;
  }
  const out: ChannelKey[] = [];
  for (const r of (Array.isArray(data) ? data : []) as Record<string, unknown>[]) {
    const key = String(r.channel ?? r.key ?? '').toLowerCase().replace('mercadolivre', 'mercado_livre').replace('tiendanube', 'nuvemshop');
    const on = r.enabled ?? r.active ?? r.is_active;
    if (isKey(key) && on !== false && !out.includes(key)) out.push(key);
  }
  return out;
}

/** Mapa produto -> canais vinculados. */
export async function listProductChannels(storeId: string): Promise<Map<string, ProductLink[]>> {
  const map = new Map<string, ProductLink[]>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .rpc('gestor_product_channels_list', { p_store: storeId })
      .range(from, from + 999);
    if (error) {
      console.warn('[canais] gestor_product_channels_list falhou — vinculos produto/canal indisponiveis.', {
        code: (error as { code?: string }).code,
        message: error.message,
      });
      throw error;
    }
    const rows = Array.isArray(data) ? data : []; for (const r of rows as { product_id: string; channel: string; status: LinkStatus }[]) {
      if (!isKey(r.channel)) continue;
      const list = map.get(r.product_id) ?? [];
      list.push({ channel: r.channel, status: r.status });
      map.set(r.product_id, list);
    }
    if (rows.length < 1000) break;
  }
  return map;
}

export async function linkProducts(storeId: string, productIds: string[], channel: ChannelKey): Promise<number> {
  const { data, error } = await sb.rpc('gestor_product_channel_link', {
    p_store: storeId, p_products: productIds, p_channel: channel,
  });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function unlinkProducts(storeId: string, productIds: string[], channel: ChannelKey): Promise<number> {
  const { data, error } = await sb.rpc('gestor_product_channel_unlink', {
    p_store: storeId, p_products: productIds, p_channel: channel,
  });
  if (error) throw error;
  return Number(data ?? 0);
}



export interface ActiveChannelItem {
  key: string;
  label: string;
  kind: string;
}

export function getChannelLabel(key: string, items?: ActiveChannelItem[]): string {
  const norm = String(key || '').toLowerCase().replace('mercadolivre', 'mercado_livre').replace('tiendanube', 'nuvemshop');
  const found = items?.find((i) => i.key === norm || i.key === key);
  if (found?.label) return found.label;
  return (CHANNEL_META as Record<string, { label: string }>)[norm]?.label ?? key;
}

/** Todos os canais ativos da loja em Configurações > Canais (e-commerce + lojas físicas/PDV). */
export async function listActiveChannelItems(storeId: string): Promise<ActiveChannelItem[]> {
  const out: ActiveChannelItem[] = [];
  const addItem = (rawKey: string, rawLabel?: string | null, rawKind?: string | null) => {
    const clean = String(rawKey || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase().replace('mercadolivre', 'mercado_livre').replace('tiendanube', 'nuvemshop');
    const fallbackLabel = (CHANNEL_META as Record<string, { label: string }>)[key]?.label ?? clean;
    const label = String(rawLabel ?? '').trim() || fallbackLabel;
    const kind = String(rawKind ?? '').trim() || (key.startsWith('pdv') ? 'physical' : 'ecommerce');
    const existing = out.find((x) => x.key === key);
    if (existing) {
      if (rawLabel && String(rawLabel).trim()) existing.label = String(rawLabel).trim();
      return;
    }
    out.push({ key, label, kind });
  };

  // 1) Busca canais via RPCs autorizadas (contorna RLS da tabela gestor_channels)
  const [chRes, saleRes] = await Promise.all([
    sb.rpc('gestor_channels_list', { p_store: storeId }).then((r: any) => r, () => ({ data: null })),
    sb.rpc('gestor_my_sale_channels', { p_store: storeId }).then((r: any) => r, () => ({ data: null })),
  ]);

  if (Array.isArray(chRes?.data)) {
    for (const r of chRes.data as Record<string, unknown>[]) {
      const on = r.enabled ?? r.active ?? r.is_active;
      if (on === false) continue;
      addItem(
        String(r.channel ?? r.key ?? ''),
        (r.label ?? r.name ?? null) as string | null,
        (r.kind ?? null) as string | null,
      );
    }
  }

  const saleArr: any[] = Array.isArray(saleRes?.data)
    ? saleRes.data
    : Array.isArray(saleRes?.data?.channels)
      ? saleRes.data.channels
      : [];
  for (const x of saleArr) {
    if (typeof x === 'string') addItem(x, null, 'physical');
    else addItem(String(x?.channel ?? x?.key ?? ''), x?.label ?? x?.name ?? null, 'physical');
  }

  // 2) Fallback direto na tabela caso as RPCs não retornem nada
  if (out.length === 0) {
    const { data } = await sb
      .from('gestor_channels')
      .select('channel, label, kind, active')
      .eq('store_id', storeId);
    if (Array.isArray(data)) {
      for (const r of data as Record<string, unknown>[]) {
        if (r.active === false) continue;
        addItem(String(r.channel ?? ''), r.label as string | null, r.kind as string | null);
      }
    }
  }

  return out;
}