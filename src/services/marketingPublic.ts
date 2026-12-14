import { supabase } from '@/lib/supabase';

export interface ActiveItem {
  id: string;
  kind: 'banner' | 'popup' | 'notice' | 'push';
  slide?: number;
  title: string;
  body: string | null;
  image_url: string | null;
  cta_label: string | null;
  cta_url: string | null;
  coupon_code: string | null;
  frequency: 'once' | 'session' | 'daily' | 'always';
  notice_style?: 'info' | 'warning' | 'urgent' | 'success' | null;
  banner_format?: 'horizontal' | 'vertical' | null;
  banner_layout?: 'single' | 'carousel_3' | null;
  carousel_autoplay?: boolean;
  carousel_interval_sec?: number;
}

export async function fetchActive(storeId: string, location: 'home' | 'vidlytics' | 'live' | 'gestor' | 'pdv') {
  const { data, error } = await supabase.rpc('marketing_active_for_me', { p_store_id: storeId, p_location: location });
  if (error) return [] as ActiveItem[];
  return (data || []) as ActiveItem[];
}

export async function track(itemId: string, storeId: string, type: 'impression' | 'click' | 'close') {
  await supabase.rpc('marketing_track', { p_item_id: itemId, p_store_id: storeId, p_type: type });
}

export async function fetchPush(storeId: string, app: 'hub' | 'vidlytics' | 'live') {
  const { data, error } = await supabase.rpc('marketing_push_for_me', { p_store_id: storeId, p_app: app });
  if (error || !data) return null;
  const row = (Array.isArray(data) ? data[0] : data) as ActiveItem | undefined;
  if (!row || !row.id) return null;
  if (!row.notice_style) {
    const { data: st } = await supabase.rpc('marketing_push_style', { p_item_id: row.id, p_store_id: storeId });
    if (typeof st === 'string') row.notice_style = st as ActiveItem['notice_style'];
  }
  return row;
}
