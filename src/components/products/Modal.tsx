import type { ReactNode } from 'react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';

export const inputCls =
  'h-10 w-full rounded-xl border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-3.5 text-sm text-[color:var(--sll-b-input-text)] outline-none transition focus:border-[color:var(--sll-b-brand)] focus:ring-2 focus:ring-[color:var(--sll-b-brand-soft)]';
export const primaryBtn = sllBtnPrimary;
export const ghostBtn = sllBtnGhost;
export const fileCls =
  'text-xs text-slate-500 dark:text-slate-400 file:mr-3 file:rounded-xl file:border-0 file:bg-[color:var(--sll-b-brand)] file:px-3.5 file:py-2 file:text-xs file:font-semibold file:text-white file:cursor-pointer';
export const labelCls = 'text-xs font-semibold text-slate-700 dark:text-slate-300';
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Erro inesperado.');

export function Modal({
  title,
  onClose,
  wide,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SllModal
      open
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
      title={title}
      size={wide ? 'lg' : 'md'}
      footer={footer}
    >
      <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] shadow-sm">
        {children}
      </div>
    </SllModal>
  );
}
