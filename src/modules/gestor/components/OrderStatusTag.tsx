import { cn } from '@/lib/utils';
import type { OrderStatus, StatusTone } from '../services/orderStatuses';
import { normalizeHex, readableTextColor } from '../services/statusColor';

export const TONE_BG: Record<StatusTone, string> = {
  warning: 'bg-[color:var(--sll-tag-yellow)]',
  blue: 'bg-[color:var(--sll-tag-blue)]',
  orange: 'bg-[color:var(--sll-tag-orange)]',
  violet: 'bg-[color:var(--sll-tag-violet)]',
  pink: 'bg-[color:var(--sll-tag-pink)]',
  info: 'bg-[color:var(--sll-tag-cyan)]',
  lime: 'bg-[color:var(--sll-tag-lime)]',
  success: 'bg-[color:var(--sll-tag-green)]',
  teal: 'bg-[color:var(--sll-tag-teal)]',
  neutral: 'bg-[color:var(--sll-tag-slate)]',
  danger: 'bg-[color:var(--sll-tag-red)]',
  brand: 'bg-[color:var(--sll-primary)]',
};

export const TONE_LABEL: Record<StatusTone, string> = {
  warning: 'Amarelo', blue: 'Azul', orange: 'Laranja', violet: 'Violeta', pink: 'Rosa', info: 'Ciano',
  lime: 'Lima', success: 'Verde', teal: 'Verde-azulado', neutral: 'Cinza', danger: 'Vermelho', brand: 'Marca',
};

export const TONE_ORDER: StatusTone[] = [
  'warning', 'orange', 'danger', 'pink', 'violet', 'blue', 'info', 'teal', 'success', 'lime', 'neutral', 'brand',
];

type Props = { name: string; tone: StatusTone; colorHex?: string | null };

export default function OrderStatusTag({ name, tone, colorHex }: Props) {
  const hex = normalizeHex(colorHex);
  if (hex) {
    return (
      <span
        className="inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold"
        style={{ backgroundColor: hex, color: readableTextColor(hex) }}
      >
        {name}
      </span>
    );
  }
  return (
    <span className={cn('inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-on-primary)]', TONE_BG[tone] ?? TONE_BG.neutral)}>
      {name}
    </span>
  );
}

type OrderLike = {
  canceled_at?: string | null;
  order_status_id?: string | null;
  shipping_service?: string | null;
  payment_status?: string | null;
};

/**
 * Status configurado pelo lojista para o pedido.
 * 1) cancelado; 2) order_status_id; 3) status ativo cuja etapa base casa com a etapa do pedido.
 */
export function resolveOrderStatus(order: OrderLike, statuses: OrderStatus[], stage: string): OrderStatus | null {
  if (statuses.length === 0) return null;
  const active = statuses.filter((s) => s.active);
  if (order.canceled_at || stage === 'canceled') return active.find((s) => s.is_cancel) ?? null;
  if (order.order_status_id) {
    const hit = statuses.find((s) => s.id === order.order_status_id);
    if (hit) return hit;
  }
  const pool = active.filter((s) => !s.is_cancel && s.base_stage === stage);
  if (pool.length === 0) return null;
  const pickup = /retir/i.test(String(order.shipping_service ?? ''));
  const paid = ['paid', 'approved'].includes(String(order.payment_status ?? ''));
  let prefer: RegExp | null = null;
  if (pickup && (stage === 'ready' || stage === 'delivered' || stage === 'completed')) prefer = /retir/i;
  else if (stage === 'pending' && paid) prefer = /aprov/i;
  const re = prefer;
  return (re ? pool.find((s) => re.test(s.name)) : undefined) ?? pool[0];
}