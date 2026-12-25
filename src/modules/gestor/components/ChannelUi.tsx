import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/* ---------- Cartão de seção ---------- */
type CardProps = {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
};

export function ChCard({ icon: Icon, title, subtitle, children, action, className = '' }: CardProps) {
  return (
    <section className={`rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-[var(--sll-space-card-pad)] shadow-sm ${className}`}>
      <header className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
            <Icon size={18} />
          </span>
          <div>
            <h3 className="text-[length:var(--sll-fs-card)] font-bold text-[color:var(--sll-p-text)]">{title}</h3>
            {subtitle && <p className="text-[length:var(--sll-fs-caption)] text-[color:var(--sll-b-tx-400)]">{subtitle}</p>}
          </div>
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

/* ---------- Interruptor ---------- */
type SwitchProps = {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
  confirmMessage?: string;
  onUndo?: (previousState: boolean) => void;
};

export function ChSwitch({ on, onChange, label, disabled, confirmMessage, onUndo }: SwitchProps) {
  const handleToggle = () => {
    const next = !on;
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    onChange(next);
    if (onUndo) onUndo(on);
  };
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={handleToggle}
      className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full border border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        on ? 'bg-[color:var(--sll-success)]' : 'bg-[color:var(--sll-b-bd-300)]'
      }`}
    >
      <span
        className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-[color:var(--sll-on-primary)] shadow transition-transform ${
          on ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

/* ---------- Faixa de status do canal (ativado / desativado / falha) ---------- */
export type PillTone = 'on' | 'off' | 'bad';

const PILL: Record<PillTone, { box: string; dot: string }> = {
  on: {
    box: 'border-[color:var(--sll-success)] bg-[color-mix(in_srgb,var(--sll-success)_10%,transparent)] text-[color:var(--sll-p-text)]',
    dot: 'bg-[color:var(--sll-success)]',
  },
  off: {
    box: 'border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-100)] text-[color:var(--sll-b-tx-400)]',
    dot: 'bg-[color:var(--sll-b-tx-400)]',
  },
  bad: {
    box: 'border-[color:var(--sll-danger)] bg-[color-mix(in_srgb,var(--sll-danger)_10%,transparent)] text-[color:var(--sll-danger)]',
    dot: 'bg-[color:var(--sll-danger)]',
  },
};

type PillProps = {
  tone: PillTone;
  label: string;
  /** Quando informado, mostra o interruptor à direita. */
  active?: boolean;
  onToggle?: (v: boolean) => void;
  disabled?: boolean;
};

export function ChStatusPill({ tone, label, active, onToggle, disabled }: PillProps) {
  const t = PILL[tone];
  return (
    <div className={`flex items-center gap-3 rounded-2xl border px-4 py-2 text-sm font-bold ${t.box}`}>
      <span className={`h-2 w-2 rounded-full ${t.dot}`} />
      {label}
      {onToggle && active !== undefined && (
        <ChSwitch on={active} onChange={onToggle} label={label} disabled={disabled} />
      )}
    </div>
  );
}

/* ---------- Chip ---------- */
export type ChipTone = 'neutral' | 'ok' | 'warn';

const CHIP: Record<ChipTone, string> = {
  neutral: 'border-[color:var(--sll-b-card-bd)] text-[color:var(--sll-b-tx-400)]',
  ok: 'border-[color:var(--sll-success)] text-[color:var(--sll-success)] bg-[color-mix(in_srgb,var(--sll-success)_10%,transparent)]',
  warn: 'border-[color:var(--sll-warning)] text-[color:var(--sll-warning)] bg-[color-mix(in_srgb,var(--sll-warning)_12%,transparent)]',
};

export function ChChip({ tone = 'neutral', children }: { tone?: ChipTone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${CHIP[tone]}`}>
      {children}
    </span>
  );
}
