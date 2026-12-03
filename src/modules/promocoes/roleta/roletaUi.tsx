import { createContext, useContext, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type LabelHTMLAttributes, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

const cx = (...a: Array<string | false | undefined>) => a.filter(Boolean).join(' ');

const AccCtx = createContext<{ open: string; toggle: (t: string) => void }>({ open: '', toggle: () => {} });

export function AccordionGroup({ className, children }: { className?: string; children: ReactNode }) {
  const [open, setOpen] = useState('');
  return (
    <AccCtx.Provider value={{ open, toggle: (t) => setOpen((o) => (o === t ? '' : t)) }}>
      <div className={className}>{children}</div>
    </AccCtx.Provider>
  );
}

export function Section({ title, hint, children }: { title: string; hint?: string; defaultOpen?: boolean; children: ReactNode }) {
  const { open, toggle } = useContext(AccCtx);
  const isOpen = open === title;
  return (
    <div className="mb-3 overflow-hidden rounded-xl border bg-[color:var(--sll-b-bg-0)] shadow-sm">
      <button type="button" onClick={() => toggle(title)} className="flex w-full cursor-pointer items-center justify-between p-4 text-left transition-colors hover:bg-[color:var(--sll-b-bg-hover)]">
        <span>
          <span className="block text-sm font-bold text-[color:var(--sll-b-tx-900)]">{title}</span>
          {hint && <span className="block text-xs text-[color:var(--sll-b-tx-500)]">{hint}</span>}
        </span>
        <ChevronDown size={18} className={cx('text-[color:var(--sll-b-tx-400)] transition-transform', isOpen && 'rotate-180')} />
      </button>
      {isOpen && <div className="space-y-4 border-t p-4">{children}</div>}
    </div>
  );
}

export function Label({ className, ...p }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label {...p} className={cx('text-xs font-bold text-[color:var(--sll-b-tx-700)]', className)} />;
}

export function Input({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...p}
      className={cx(
        'h-10 rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-3 text-sm text-[color:var(--sll-b-input-text)] outline-none transition-colors placeholder:text-[color:var(--sll-b-placeholder)] focus:border-[color:var(--sll-b-brand)] focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--sll-b-brand)_20%,transparent)]',
        !/\bw-/.test(className ?? '') && 'w-full',
        className,
      )}
    />
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'outline'; size?: 'default' | 'sm' | 'icon' };
export function Button({ variant = 'default', size = 'default', type = 'button', className, ...p }: BtnProps) {
  return (
    <button
      {...p}
      type={type}
      className={cx(
        'inline-flex cursor-pointer items-center justify-center rounded-xl text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        size === 'default' && 'h-10 px-4',
        size === 'sm' && 'h-9 px-3',
        size === 'icon' && 'h-10 w-10 p-0',
        variant === 'outline' && 'border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] text-[color:var(--sll-b-tx-700)] hover:bg-[color:var(--sll-b-bg-100)]',
        className,
      )}
    />
  );
}