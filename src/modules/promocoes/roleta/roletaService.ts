import { supabase } from '@/lib/supabase';
import { TEMPLATES, type TemplateKey, type WheelStyle } from './templates';

const db = () => (supabase as any).schema('roleta');

export type WheelStatus = 'draft' | 'active' | 'paused' | 'ended';
export type PrizeType = 'coupon_pct' | 'coupon_value' | 'free_shipping' | 'gift' | 'no_prize';
export type FieldMode = 'required' | 'optional' | 'off';

export const STATUS_LABEL: Record<WheelStatus, string> = {
  draft: 'Rascunho', active: 'Ativa', paused: 'Pausada', ended: 'Encerrada',
};
export const PRIZE_TYPE_LABEL: Record<PrizeType, string> = {
  coupon_pct: 'Cupom %', coupon_value: 'Cupom R$', free_shipping: 'Frete grátis', gift: 'Brinde', no_prize: 'Sem prêmio',
};
export const COUPON_TYPES: PrizeType[] = ['coupon_pct', 'coupon_value', 'free_shipping'];

export interface CaptureConfig {
  /** false = gira direto, sem formulario e sem lead. */
  enabled: boolean;
  name: FieldMode;
  email: FieldMode;
  whatsapp: FieldMode;
  consent_text: string;
}

export const DEFAULT_CAPTURE: CaptureConfig = {
  enabled: true,
  name: 'required', email: 'required', whatsapp: 'optional',
  consent_text: 'Concordo em receber ofertas e comunicações da loja.',
};

export type DisplayPagesMode = 'all' | 'contains';
export type DisplayFrequency = 'every_visit' | 'once_session' | 'once_day' | 'once_week' | 'once_ever';
export type WidgetPosition = 'bottom-left' | 'bottom-right';

export interface DisplayConfig {
  delay_seconds: number;
  pages_mode: DisplayPagesMode;
  /** Palavras (minusculas) que a URL ou o titulo da pagina deve conter quando pages_mode = 'contains'. */
  page_keywords: string[];
  frequency: DisplayFrequency;
  widget_enabled: boolean;
  widget_position: WidgetPosition;
}

export const DEFAULT_DISPLAY: DisplayConfig = {
  delay_seconds: 5,
  pages_mode: 'all',
  page_keywords: [],
  frequency: 'once_day',
  widget_enabled: true,
  widget_position: 'bottom-right',
};

export const FREQUENCY_LABEL: Record<DisplayFrequency, string> = {
  every_visit: 'A cada visita',
  once_session: 'Uma vez por sessão',
  once_day: 'Uma vez por dia',
  once_week: 'Uma vez por semana',
  once_ever: 'Uma única vez por visitante',
};

export type DeliveryMode = 'screen' | 'send' | 'both';
export interface DeliveryConfig {
  /** screen = cupom na tela; send = so envio (cupom nao volta ao navegador); both = os dois. */
  mode: DeliveryMode;
}
export const DEFAULT_DELIVERY: DeliveryConfig = { mode: 'screen' };

export interface Wheel {
  id: string;
  store_id: string;
  name: string;
  slug: string;
  status: WheelStatus;
  template_key: TemplateKey;
  style: WheelStyle;
  capture: CaptureConfig;
  display: DisplayConfig;
  delivery: DeliveryConfig;
  created_at: string;
  updated_at: string;
}

export interface Prize {
  id: string;
  store_id: string;
  wheel_id: string;
  label: string;
  prize_type: PrizeType;
  chance: number;
  color: string | null;
  coupon_code: string | null;
  coupon_valid_days: number | null;
  stock_total: number | null;
  position: number;
}

type PrizeSeed = Pick<Prize, 'label' | 'prize_type' | 'chance' | 'coupon_code' | 'coupon_valid_days'>;

// Atencao: o codigo precisa existir tambem na plataforma da loja.
const DEFAULT_PRIZES: PrizeSeed[] = [
  { label: '10% OFF', prize_type: 'coupon_pct', chance: 50, coupon_code: 'GIRO10', coupon_valid_days: 7 },
  { label: 'Frete Grátis', prize_type: 'free_shipping', chance: 30, coupon_code: 'FRETEGIRO', coupon_valid_days: 7 },
  { label: 'Não foi dessa vez', prize_type: 'no_prize', chance: 20, coupon_code: null, coupon_valid_days: null },
];

function normalizeDisplay(raw: any): DisplayConfig {
  const d = { ...DEFAULT_DISPLAY, ...(raw ?? {}) } as DisplayConfig;
  d.page_keywords = Array.isArray(d.page_keywords)
    ? d.page_keywords.map((k) => String(k).trim().toLowerCase()).filter(Boolean)
    : [];
  d.delay_seconds = Math.min(600, Math.max(0, Number(d.delay_seconds) || 0));
  return d;
}

function toWheel(r: any): Wheel {
  const key: TemplateKey = r.template_key in TEMPLATES ? r.template_key : 'classico';
  return {
    ...r,
    template_key: key,
    style: { ...TEMPLATES[key].style, ...(r.style ?? {}) },
    capture: { ...DEFAULT_CAPTURE, ...(r.capture ?? {}) },
    display: normalizeDisplay(r.display),
    delivery: { ...DEFAULT_DELIVERY, ...(r.delivery ?? {}) },
  } as Wheel;
}

export async function listWheels(storeId: string): Promise<Wheel[]> {
  const { data, error } = await db()
    .from('wheels').select('*').eq('store_id', storeId).order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map(toWheel);
}

export async function getWheel(id: string, storeId: string): Promise<{ wheel: Wheel; prizes: Prize[] }> {
  const { data: w, error } = await db().from('wheels').select('*').eq('id', id).eq('store_id', storeId).single();
  if (error) throw error;
  const { data: p, error: e2 } = await db()
    .from('prizes').select('*').eq('wheel_id', id).eq('store_id', storeId).order('position');
  if (e2) throw e2;
  return { wheel: toWheel(w), prizes: (p ?? []) as Prize[] };
}

async function insertWheel(
  storeId: string, name: string, base: Pick<Wheel, 'template_key' | 'style' | 'capture' | 'display' | 'delivery'>, seeds: PrizeSeed[],
): Promise<Wheel> {
  const { data, error } = await db()
    .from('wheels')
    .insert({ store_id: storeId, name, template_key: base.template_key, style: base.style, capture: base.capture, display: base.display, delivery: base.delivery })
    .select('*').single();
  if (error) throw error;
  const rows = seeds.map((s, i) => ({
    ...s, id: crypto.randomUUID(), store_id: storeId, wheel_id: data.id, position: i,
    color: null, stock_total: null,
  }));
  const { error: e2 } = await db().from('prizes').insert(rows);
  if (e2) {
    await db().from('wheels').delete().eq('id', data.id).eq('store_id', storeId);
    throw e2;
  }
  return toWheel(data);
}

export function createWheel(storeId: string, name: string): Promise<Wheel> {
  return insertWheel(
    storeId, name,
    { template_key: 'classico', style: TEMPLATES.classico.style, capture: DEFAULT_CAPTURE, display: DEFAULT_DISPLAY, delivery: DEFAULT_DELIVERY },
    DEFAULT_PRIZES,
  );
}

export async function duplicateWheel(id: string, storeId: string): Promise<Wheel> {
  const { wheel, prizes } = await getWheel(id, storeId);
  return insertWheel(storeId, `${wheel.name} (cópia)`, wheel, prizes);
}

export async function deleteWheel(id: string, storeId: string): Promise<void> {
  const { error } = await db().from('wheels').delete().eq('id', id).eq('store_id', storeId);
  if (error) throw error;
}

export async function saveWheel(w: Wheel, prizes: Prize[]): Promise<void> {
  const { error } = await db()
    .from('wheels')
    .update({ name: w.name.trim(), status: w.status, template_key: w.template_key, style: w.style, capture: w.capture, display: w.display, delivery: w.delivery })
    .eq('id', w.id).eq('store_id', w.store_id);
  if (error) throw error;

  const rows = prizes.map((p, i) => ({
    id: p.id, store_id: w.store_id, wheel_id: w.id,
    label: p.label.trim(), prize_type: p.prize_type, chance: p.chance, color: p.color,
    coupon_code: COUPON_TYPES.includes(p.prize_type) ? (p.coupon_code ?? '').trim().toUpperCase() : null,
    coupon_valid_days: p.coupon_valid_days, stock_total: p.stock_total, position: i,
  }));
  const { error: e2 } = await db().from('prizes').upsert(rows, { onConflict: 'id' });
  if (e2) throw e2;

  const ids = rows.map((r) => r.id).join(',');
  const { error: e3 } = await db()
    .from('prizes').delete().eq('wheel_id', w.id).eq('store_id', w.store_id).not('id', 'in', `(${ids})`);
  if (e3) throw e3;
}

export const sumChance = (prizes: Prize[]): number =>
  Math.round(prizes.reduce((a, p) => a + (Number(p.chance) || 0), 0) * 100) / 100;

export function validateWheel(w: Wheel, prizes: Prize[]) {
  const blocking: string[] = [];
  const publish: string[] = [];
  if (!w.name.trim()) blocking.push('Dê um nome à roleta.');
  if (prizes.length < 2) blocking.push('Mínimo de 2 prêmios.');
  if (prizes.length > 12) blocking.push('Máximo de 12 prêmios.');
  prizes.forEach((p, i) => {
    if (!p.label.trim()) blocking.push(`Prêmio ${i + 1}: informe o nome.`);
    if (COUPON_TYPES.includes(p.prize_type) && !(p.coupon_code ?? '').trim()) {
      blocking.push(`Prêmio ${i + 1}: informe o código do cupom.`);
    }
    if (p.chance < 0 || p.chance > 100) blocking.push(`Prêmio ${i + 1}: chance entre 0 e 100.`);
  });
  if (w.capture.enabled === false && w.delivery.mode === 'send') {
    blocking.push('Entrega somente por envio exige captura de contatos.');
  }
  if (w.capture.enabled !== false && w.capture.email === 'off' && w.capture.whatsapp === 'off') {
    blocking.push('Captura: peça e-mail ou WhatsApp.');
  }
  if (w.display.pages_mode === 'contains' && w.display.page_keywords.length === 0) {
    blocking.push('Exibição: informe ao menos uma palavra para filtrar as páginas.');
  }
  const total = sumChance(prizes);
  if (total !== 100) publish.push(`As chances somam ${total}%, precisam fechar em 100%.`);
  return { blocking, publish, total };
}