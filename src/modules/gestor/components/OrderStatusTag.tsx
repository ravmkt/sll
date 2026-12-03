import { cn } from '@/lib/utils';
import type { StatusTone } from '../services/orderStatuses';

export const TONE_CLS: Record<StatusTone, string> = {
  success: 'bg-[color:var(--sll-success)] text-[color:var(--sll-on-primary)]',
  warning: 'bg-[color:var(--sll-warning)] text-[color:var(--sll-on-primary)]',
  danger: 'bg-[color:var(--sll-danger)] text-[color:var(--sll-on-primary)]',
  info: 'bg-[color:var(--sll-info)] text-[color:var(--sll-on-primary)]',
  brand: 'bg-[color:var(--sll-primary)] text-[color:var(--sll-on-primary)]',
};

type Props = { name: string; tone: StatusTone };

export default function OrderStatusTag({ name, tone }: Props) {
  return (
    <span className={cn('inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold', TONE_CLS[tone] ?? TONE_CLS.info)}>
      {name}
    </span>
  );
}