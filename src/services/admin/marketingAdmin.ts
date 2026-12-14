import type { DateRange } from '@/services/admin/marketingPeriod';
import { supabase } from '@/lib/supabase';

export type MktKind = 'banner' | 'popup' | 'notice' | 'push';
export type MktApp = 'hub' | 'vidlytics' | 'live';
export type NoticeStyle = 'info' | 'warning' | 'urgent' | 'success';
export type MktLocation = 'all' | 'home' | 'gestor' | 'vidlytics' | 'live' | 'pdv';
export type MktAudience = 'all' | 'past_due' | 'trial' | 'store';
export type MktFrequency = 'once' | 'session' | 'daily' | 'always';
export type BannerLayout = 'single' | 'carousel_3';

export interface MktSlide {
  image_url: string;
  cta_url?: string | null;
  starts_at: string | null;
  ends_at: string | null;
}

export interface MktDraft {
  slides?: MktSlide[];
  id?: string;
  kind: MktKind;
  title: string;
  body: string;
  image_url: string;
  cta_label: string;
  cta_url: string;
  coupon_code: string;
  location: MktLocation;
  target_locations?: string[];
  excluded_locations?: string[];
  audience: MktAudience;
  store_id?: string | null;
  apps?: MktApp[];
  notice_style?: NoticeStyle;
  banner_format?: 'horizontal' | 'vertical' | null;
  banner_layout?: BannerLayout;
  carousel_autoplay?: boolean;
  carousel_interval_sec?: number;
  frequency: MktFrequency;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
}

export interface MktItem extends MktDraft {
  id: string;
  created_at: string;
  impressions: number;
  clicks: number;
  closes: number;
}

export interface MktCounts { impressions: number; clicks: number; closes: number }
export type MktMetrics = Record<MktKind, MktCounts>;

export const MODULE_LOCATIONS: { key: Exclude<MktLocation, 'all'>; label: string }[] = [
  { key: 'home', label: 'Home do SLL' },
  { key: 'gestor', label: 'Gestor' },
  { key: 'vidlytics', label: 'Vidlytics' },
  { key: 'live', label: 'Stream Sell' },
  { key: 'pdv', label: 'App PDV' },
];

export const LOCATION_LABEL: Record<MktLocation, string> = {
  all: 'Todos os locais',
  home: 'Home do SLL',
  gestor: 'Gestor',
  vidlytics: 'Vidlytics',
  live: 'Stream Sell',
  pdv: 'App PDV',
};

export function formatLocationSummary(item: Pick<MktDraft, 'location' | 'target_locations' | 'excluded_locations'>): string {
  const targets = item.target_locations ?? [];
  const excluded = item.excluded_locations ?? [];
  const base =
    targets.length > 0
      ? targets.map((k) => LOCATION_LABEL[k as MktLocation] || k).join(', ')
      : LOCATION_LABEL[item.location] || 'Todos os locais';
  if (excluded.length === 0) return base;
  const excText = excluded.map((k) => LOCATION_LABEL[k as MktLocation] || k).join(', ');
  return `${base} (exceto ${excText})`;
}

export const AUDIENCE_LABEL: Record<MktAudience, string> = {
  all: 'Todos os lojistas',
  past_due: 'Inadimplentes',
  trial: 'Em período de teste',
  store: 'Loja específica',
};
export const NOTICE_STYLE_LABEL: Record<NoticeStyle, string> = {
  info: 'Informativo (azul)',
  warning: 'Manutenção / atenção (amarelo)',
  urgent: 'Urgente (vermelho)',
  success: 'Positivo / novidade (verde)',
};
export const FREQUENCY_LABEL: Record<MktFrequency, string> = {
  session: 'Uma vez por sessão',
  once: 'Uma só vez (por navegador)',
  daily: 'Uma vez por dia',
  always: 'Sempre que abrir',
};

export const emptyDraft = (kind: MktKind): MktDraft => ({
  kind, title: '', body: '', image_url: '', cta_label: '', cta_url: '', coupon_code: '',
  location: 'all', target_locations: [], excluded_locations: [],
  audience: 'all', frequency: 'always', starts_at: null, ends_at: null, is_active: true,
  banner_format: 'horizontal', banner_layout: 'single', carousel_autoplay: true, carousel_interval_sec: 5,
  apps: kind === 'push' ? ['hub', 'vidlytics', 'live'] : undefined,
});

export async function listItems(kind?: MktKind) {
  const { data, error } = await supabase.rpc('admin_marketing_list', { p_kind: kind ?? null });
  if (error) throw error;
  return (data || []) as MktItem[];
}

export async function saveItem(d: MktDraft) {
  const { id, ...rest } = d;
  const slides = (rest.slides ?? []).filter((s) => s.image_url);
  const hasSlides = d.kind === 'banner' && Array.isArray(d.slides);
  const targets = rest.target_locations ?? [];
  const payload = {
    ...rest,
    slides,
    image_url: hasSlides ? (slides[0]?.image_url ?? '') : rest.image_url,
    target_locations: targets,
    excluded_locations: rest.excluded_locations ?? [],
    location: targets.length === 1 ? (targets[0] as MktLocation) : 'all',
    banner_layout: rest.banner_layout ?? 'single',
    carousel_autoplay: rest.carousel_autoplay ?? true,
    carousel_interval_sec: Number(rest.carousel_interval_sec || 5),
  };
  const { data, error } = await supabase.rpc('admin_marketing_save', { p_id: id ?? null, p_data: payload });
  if (error) throw error;
  return data as string;
}

export async function deleteItem(id: string) {
  const { error } = await supabase.rpc('admin_marketing_delete', { p_id: id });
  if (error) throw error;
}

const ymd = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export async function getMetrics(arg: number | DateRange) {
  const days = typeof arg === 'number' ? arg : 1;
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - (days - 1));
  const { data, error } = await supabase.rpc('admin_marketing_metrics', typeof arg === 'number' ? { p_start: ymd(start), p_end: ymd(end) } : { p_start: arg.start, p_end: arg.end });
  if (error) throw error;
  const zero = { impressions: 0, clicks: 0, closes: 0 };
  const raw = (data || {}) as Partial<MktMetrics>;
  return { banner: { ...zero, ...raw.banner }, popup: { ...zero, ...raw.popup }, notice: { ...zero, ...raw.notice }, push: { ...zero, ...raw.push } } as MktMetrics;
}
export const APP_LABEL: Record<MktApp, string> = {
  hub: 'SLL Hub',
  vidlytics: 'Vidlytics',
  live: 'Stream Sell',
};
