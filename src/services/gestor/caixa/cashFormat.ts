import type { CashMovementType, CashPaymentMethod, CashSessionStatus } from '../../../types/cashControl';

export const TZ_SAO_PAULO = 'America/Sao_Paulo';

export const PAYMENT_METHOD_LABELS: Record<CashPaymentMethod, string> = {
  dinheiro: 'Dinheiro',
  pix: 'PIX',
  debito: 'Débito',
  credito: 'Crédito',
  credito_parcelado: 'Crédito Parcelado',
  boleto: 'Boleto',
  vale: 'Vale',
  outro: 'Outro',
};

export const PAYMENT_METHODS_LIST: CashPaymentMethod[] = [
  'dinheiro',
  'pix',
  'debito',
  'credito',
  'credito_parcelado',
  'boleto',
  'vale',
  'outro',
];

export const MOVEMENT_TYPE_LABELS: Record<CashMovementType, string> = {
  sale: 'Venda',
  sangria: 'Sangria',
  suprimento: 'Suprimento',
  despesa: 'Despesa',
  estorno: 'Estorno',
  ajuste: 'Ajuste',
  transferencia: 'Transferência',
  abertura: 'Abertura',
  fechamento: 'Fechamento',
};

export const SESSION_STATUS_LABELS: Record<CashSessionStatus, string> = {
  open: 'Aberto',
  closed: 'Fechado',
  divergent: 'Divergência crítica',
  cancelled: 'Cancelado',
};

export function formatBRLFromCents(cents: number): string {
  const safeCents = Number.isFinite(cents) ? cents : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(safeCents / 100);
}

export function formatDateTimeSP(isoString: string | null | undefined): string {
  if (!isoString) return '—';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TZ_SAO_PAULO,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

export function formatTimeSP(isoString: string | null | undefined): string {
  if (!isoString) return '—';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TZ_SAO_PAULO,
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

export function formatDurationFromSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  return `${hours}h${String(mins).padStart(2, '0')}`;
}

export function getTodayDateSP(nowMs: number = Date.now()): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: TZ_SAO_PAULO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(nowMs));
}

export function generateIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}