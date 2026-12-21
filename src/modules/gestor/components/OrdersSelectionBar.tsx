import { FileText, Printer, RefreshCw, ShoppingCart, Tag, X } from 'lucide-react';
import { brl } from '../services/pedidos';

type Props = {
  count: number;
  soldTotal: number;
  pendingTotal: number;
  canceledTotal: number;
  onClear: () => void;
  onGenerateNf: () => void;
  onPrint: () => void;
  onQuoteLabels: () => void;
  onOpenCart: () => void;
  onChangeStatus: () => void;
};

export default function OrdersSelectionBar({
  count,
  soldTotal,
  pendingTotal,
  canceledTotal,
  onClear,
  onGenerateNf,
  onPrint,
  onQuoteLabels,
  onOpenCart,
  onChangeStatus,
}: Props) {
  if (count <= 0) return null;

  const actionBtn =
    'inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] px-3 py-2 text-xs font-bold text-[color:var(--sll-p-text)] transition-colors hover:border-[color:var(--sll-b-brand-border)] hover:text-[color:var(--sll-b-brand)]';

  return (
    <div className="fixed bottom-4 left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-card-bg)] px-4 py-3 shadow-2xl">
      <div className="flex items-center gap-3">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[color:var(--sll-b-brand)] text-sm font-extrabold text-white">
          {count}
        </span>
        <div className="text-xs font-semibold leading-tight text-[color:var(--sll-p-text)]">
          <div>{count === 1 ? '1 pedido selecionado' : `${count} pedidos selecionados`}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] font-bold">
            <span className="text-emerald-600">Vendido: {brl(soldTotal)}</span>
            <span className="text-[color:var(--sll-text-muted)]">·</span>
            <span className="text-amber-600">Pendente: {brl(pendingTotal)}</span>
            <span className="text-[color:var(--sll-text-muted)]">·</span>
            <span className="text-rose-600">Cancelado: {brl(canceledTotal)}</span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={onGenerateNf} className={actionBtn}>
          <FileText size={14} /> Gerar NF
        </button>
        <button type="button" onClick={onPrint} className={actionBtn}>
          <Printer size={14} /> Imprimir
        </button>
        <button type="button" onClick={onQuoteLabels} className={actionBtn}>
          <Tag size={14} /> Cotar etiquetas
        </button>
        <button type="button" onClick={onOpenCart} className={actionBtn}>
          <ShoppingCart size={14} /> Carrinho
        </button>
        <button type="button" onClick={onChangeStatus} className={actionBtn}>
          <RefreshCw size={14} /> Status
        </button>
        <button
          type="button"
          onClick={onClear}
          title="Limpar seleção"
          aria-label="Limpar seleção"
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-text-muted)] hover:bg-[color:var(--sll-bg)]"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
