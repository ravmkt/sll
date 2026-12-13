import React, { useState } from 'react';
import { X } from 'lucide-react';
import { SllButton } from '../../sll/SllButton';
import type {
  CashExpenseCategory,
  CashMovementDirection,
  CashMovementType,
  CashPaymentMethod,
} from '../../../types/cashControl';
import {
  generateIdempotencyKey,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS_LIST,
} from '../../../services/gestor/caixa/cashFormat';
import { createCashMovementRpc, uploadCashReceipt } from '../../../services/gestor/caixa/cashService';

interface CashMovementModalProps {
  open: boolean;
  storeId: string;
  sessionId: string;
  mode: Extract<CashMovementType, 'sangria' | 'suprimento' | 'despesa'>;
  categories: CashExpenseCategory[];
  onClose: () => void;
  onCreated: () => void;
}

export const CashMovementModal: React.FC<CashMovementModalProps> = ({
  open,
  storeId,
  sessionId,
  mode,
  categories,
  onClose,
  onCreated,
}) => {
  const [amountReais, setAmountReais] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<CashPaymentMethod>('dinheiro');
  const [categoryId, setCategoryId] = useState<string>(categories[0]?.id ?? '');
  const [description, setDescription] = useState<string>('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const direction: CashMovementDirection = mode === 'suprimento' ? 'in' : 'out';
  const titleMap: Record<typeof mode, string> = {
    sangria: 'Registrar sangria',
    suprimento: 'Registrar suprimento',
    despesa: 'Registrar despesa do caixa',
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = amountReais.replace(/\./g, '').replace(',', '.').replace(/[^0-9.]/g, '');
    const cents = Math.round(Number(normalized) * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      setErrorMsg('Informe um valor maior que R$ 0,00.');
      return;
    }
    if (!description.trim()) {
      setErrorMsg('Informe a descrição do movimento.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      let receiptUrl: string | null = null;
      if (file) {
        receiptUrl = await uploadCashReceipt({ storeId, file });
      }

      await createCashMovementRpc({
        storeId,
        sessionId,
        type: mode,
        direction,
        paymentMethod,
        amountCents: cents,
        description: description.trim(),
        categoryId: mode === 'despesa' && categoryId ? categoryId : null,
        receiptUrl,
        idempotencyKey: generateIdempotencyKey(`${mode}-${sessionId}`),
      });

      setAmountReais('');
      setDescription('');
      setFile(null);
      onCreated();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar movimento.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label={titleMap[mode]}>
      <div className="w-full max-w-md rounded-2xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[color:var(--sll-border)] pb-3">
          <h2 className="text-lg font-bold text-[color:var(--sll-text)]">{titleMap[mode]}</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-[color:var(--sll-muted)]" aria-label="Fechar modal">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[color:var(--sll-muted)]">Valor (R$)</label>
            <input
              type="text"
              inputMode="decimal"
              value={amountReais}
              onChange={(e) => setAmountReais(e.target.value)}
              placeholder="0,00"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] px-3 text-base font-semibold text-[color:var(--sll-text)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[color:var(--sll-muted)]">Forma de pagamento</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as CashPaymentMethod)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] px-3 text-sm text-[color:var(--sll-text)]"
            >
              {PAYMENT_METHODS_LIST.map((pm) => (
                <option key={pm} value={pm}>
                  {PAYMENT_METHOD_LABELS[pm]}
                </option>
              ))}
            </select>
          </div>

          {mode === 'despesa' && (
            <div>
              <label className="block text-xs font-medium text-[color:var(--sll-muted)]">Categoria de despesa</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] px-3 text-sm text-[color:var(--sll-text)]"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[color:var(--sll-muted)]">Descrição / motivo</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex.: Troco adicional / Pagamento água / Sangria cofre"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] px-3 text-sm text-[color:var(--sll-text)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[color:var(--sll-muted)]">Comprovante (opcional)</label>
            <input
              type="file"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-xs text-[color:var(--sll-muted)]"
            />
          </div>

          {errorMsg && (
            <div role="alert" className="rounded-lg bg-rose-500/15 p-3 text-xs font-medium text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <SllButton type="button" variant="secondary" onClick={onClose} className="min-h-[44px]">
              Cancelar
            </SllButton>
            <SllButton
              type="submit"
              disabled={submitting}
              className="min-h-[44px] bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
            >
              {submitting ? 'Salvando...' : 'Salvar movimento'}
            </SllButton>
          </div>
        </form>
      </div>
    </div>
  );
};