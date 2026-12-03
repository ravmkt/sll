import { cn } from '@/lib/utils';
import { ORDER_TYPES } from '../services/statusTransitions';
import type { OrderType } from '../services/statusTransitions';

type Props = { value: OrderType; onChange: (t: OrderType) => void; disabled?: boolean };

export default function OrderTypeTabs({ value, onChange, disabled }: Props) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {ORDER_TYPES.map((t) => (
        <button
          key={t.value} type="button" disabled={disabled} onClick={() => onChange(t.value)}
          className={cn(
            'inline-flex cursor-pointer items-center rounded-xl px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60',
            value === t.value
              ? 'bg-[color:var(--sll-b-brand)] text-[color:var(--sll-on-primary)]'
              : 'bg-[color:var(--sll-surface-2)] text-[color:var(--sll-text-muted)] hover:bg-[color:var(--sll-b-bg-200)] hover:text-[color:var(--sll-text)]',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}