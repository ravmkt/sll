import { Monitor, Smartphone } from 'lucide-react';
import type { WheelStyle } from './templates';
import { WheelPreview } from './WheelPreview';

export type Device = 'desktop' | 'mobile';
export const SAMPLE_LABELS = ['10% OFF', 'Frete', '5% OFF', 'Tente', '15% OFF', 'Brinde'];

export function DeviceToggle({ value, onChange }: { value: Device; onChange: (d: Device) => void }) {
  const base = 'rounded-md p-1.5 transition-colors cursor-pointer ';
  const on = 'bg-[color:var(--sll-b-brand)] text-white shadow-sm';
  const off = 'text-[color:var(--sll-b-tx-500)] hover:text-[color:var(--sll-b-tx-900)]';
  return (
    <div className="flex items-center gap-1 rounded-lg border bg-[color:var(--sll-b-input-bg)] px-2 py-1">
      <button type="button" aria-label="Mobile" onClick={() => onChange('mobile')} className={base + (value === 'mobile' ? on : off)}>
        <Smartphone size={16} strokeWidth={2.5} />
      </button>
      <div className="mx-1 h-4 w-px bg-[color:var(--sll-b-bd-200)]" />
      <button type="button" aria-label="Desktop" onClick={() => onChange('desktop')} className={base + (value === 'desktop' ? on : off)}>
        <Monitor size={16} strokeWidth={2.5} />
      </button>
    </div>
  );
}

export function RoletaPopupPreview({ style, labels, device }: { style: WheelStyle; labels: string[]; device: Device }) {
  const mobile = device === 'mobile';
  const popup = (
    <div className="w-full max-w-[340px] rounded-2xl p-5 text-center shadow-2xl" style={{ background: style.bg, color: style.popup_text }}>
      <p className="text-lg font-bold leading-tight">{style.title}</p>
      <p className="mb-3 mt-1 text-sm opacity-80">{style.subtitle}</p>
      <div className="flex justify-center">
        <WheelPreview labels={labels} style={style} size={mobile ? 190 : 220} />
      </div>
      <span className="mt-4 inline-block rounded-md px-6 py-2 text-sm font-semibold" style={{ background: style.button_bg, color: style.button_fg }}>
        {style.button_text}
      </span>
    </div>
  );

  if (mobile) {
    return (
      <div className="relative mx-auto flex h-[600px] w-[300px] shrink-0 items-center justify-center overflow-hidden rounded-[2.5rem] border-[10px] border-[color:var(--sll-b-tx-900)] bg-[color:var(--sll-b-bg-100)] p-3 shadow-2xl">
        <div className="absolute left-1/2 top-0 z-20 h-4 w-20 -translate-x-1/2 rounded-b-xl bg-[color:var(--sll-b-tx-900)]" />
        <div className="absolute inset-0 bg-black/40" />
        <div className="relative z-10 flex w-full justify-center">{popup}</div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-[480px] w-full max-w-[720px] shrink-0 flex-col overflow-hidden rounded-xl border bg-[color:var(--sll-b-bg-0)] shadow-2xl">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b bg-[color:var(--sll-b-bg-100)] px-4">
        <span className="h-3 w-3 rounded-full bg-[color:var(--sll-b-tx-400)]" />
        <span className="h-3 w-3 rounded-full bg-[color:var(--sll-b-tx-400)]" />
        <span className="h-3 w-3 rounded-full bg-[color:var(--sll-b-tx-400)]" />
      </div>
      <div className="relative flex flex-1 items-center justify-center bg-[color:var(--sll-b-bg-50)] p-4">
        <div className="absolute inset-0 bg-black/40" />
        <div className="relative z-10 flex w-full justify-center">{popup}</div>
      </div>
    </div>
  );
}