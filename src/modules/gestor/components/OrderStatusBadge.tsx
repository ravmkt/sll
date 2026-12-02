import { cn } from '@/lib/utils';
import { fulfillmentLabel } from '../services/pedidos';

export const STATUS_CLS: Record<string, string> = {
  pending: 'bg-amber-600 text-white',
  production: 'bg-orange-600 text-white',
  separating: 'bg-violet-600 text-white',
  ready: 'bg-indigo-600 text-white',
  shipped: 'bg-teal-600 text-white',
  out_for_delivery: 'bg-cyan-600 text-white',
  delivered: 'bg-emerald-600 text-white',
  completed: 'bg-emerald-700 text-white',
  canceled: 'bg-red-600 text-white',
};

export default function OrderStatusBadge({ status, pickup }: { status: string; pickup?: boolean }) {
  return (
    <span className={cn('inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold', STATUS_CLS[status] ?? STATUS_CLS.pending)}>
      {fulfillmentLabel(status, pickup)}
    </span>
  );
}