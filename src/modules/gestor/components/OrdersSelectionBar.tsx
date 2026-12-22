import { Check } from 'lucide-react';
import { brl } from '../services/pedidos';

type Props = {
  count: number;
  soldTotal: number;
  pendingTotal: number;
  canceledTotal: number;
  onClear?: () => void;
  onGenerateNf?: () => void;
  onPrint?: () => void;
  onQuoteLabels?: () => void;
  onOpenCart?: () => void;
  onChangeStatus?: () => void;
};

export default function OrdersSelectionBar({
  count,
  soldTotal,
  pendingTotal,
  canceledTotal,
}: Props) {
  if (count <= 0) return null;

  return (
    <div className="fixed bottom-5 left-1/2 z-40 flex min-w-[340px] max-w-[92vw] -translate-x-1/2 items-center justify-between gap-6 rounded-2xl border-2 border-[color:var(--sll-b-brand)] bg-white px-5 py-3 shadow-2xl dark:bg-slate-900">
      <div className="flex items-center gap-3">
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[color:var(--sll-b-brand)] text-white">
          <Check size={16} strokeWidth={3} />
        </span>
        <span className="text-sm font-semibold leading-tight text-slate-700 dark:text-slate-200">
          {count === 1 ? (
            <>1 pedido<br />selecionado</>
          ) : (
            <>{count} pedidos<br />selecionados</>
          )}
        </span>
      </div>

      <div className="flex flex-col items-end gap-0.5 text-base font-extrabold leading-snug tabular-nums">
        <span className="text-emerald-600">Vendido: {brl(soldTotal)}</span>
        <span className="text-amber-600">Pendente: {brl(pendingTotal)}</span>
        <span className="text-rose-600">Cancelado: {brl(canceledTotal)}</span>
      </div>
    </div>
  );
}
