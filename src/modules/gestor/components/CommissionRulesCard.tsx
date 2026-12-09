import React, { useCallback, useEffect, useState } from 'react';
import { usePdvRules, savePdvRules, type CommissionBase, type CommissionOnCancel } from '../services/pdvSettings';

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const labelCls = 'mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-600)]';
const inputCls = 'h-9 w-full rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-2 text-sm text-[color:var(--sll-b-input-text)] outline-none focus:border-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-60';

const BASE_LABEL: Record<CommissionBase, string> = {
  items: 'Itens, sem desconto',
  items_net: 'Itens, com desconto (padrão)',
  order_total: 'Total do pedido (frete e juros)',
};

export function useCommissionDraft(storeId: string | null) {
  const { rules, loading, reload } = usePdvRules(storeId);
  const [base, setBase] = useState<CommissionBase>('items_net');
  const [onCancel, setOnCancel] = useState<CommissionOnCancel>('reverse');
  const [visible, setVisible] = useState(false);

  const syncRules = useCallback(() => {
    setBase(rules.commission_base);
    setOnCancel(rules.commission_on_cancel);
    setVisible(rules.seller_report_visible);
  }, [rules.commission_base, rules.commission_on_cancel, rules.seller_report_visible]);

  useEffect(() => { syncRules(); }, [syncRules]);

  const dirty = base !== rules.commission_base || onCancel !== rules.commission_on_cancel || visible !== rules.seller_report_visible;

  const validate = (): string | null => null;

  const save = async (): Promise<void> => {
    if (!storeId || !dirty) return;
    await savePdvRules(storeId, { commission_base: base, commission_on_cancel: onCancel, seller_report_visible: visible });
    await reload();
  };

  const discard = (): void => {
    syncRules();
  };

  return { ready: !loading && rules.is_manager, storeId, base, setBase, onCancel, setOnCancel, visible, setVisible, dirty, validate, save, discard };
}

export type CommissionDraft = ReturnType<typeof useCommissionDraft>;

export default function CommissionRulesCard({ draft, disabled }: { draft: CommissionDraft; disabled: boolean }) {
  if (!draft.ready) return null;
  const { base, setBase, onCancel, setOnCancel, visible, setVisible } = draft;

  return (
    <section className={cardCls + ' space-y-4'}>
      <div>
        <h3 className="text-sm font-bold text-[color:var(--sll-b-tx-900)]">Comissão dos vendedores</h3>
        <p className="text-xs text-[color:var(--sll-b-tx-500)]">Define sobre qual valor a comissão incide e o que acontece quando o pedido é cancelado. Salve com o botão Salvar alterações.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Base de cálculo</label>
          <select className={inputCls} disabled={disabled} value={base} onChange={(e) => setBase(e.target.value as CommissionBase)}>
            {(Object.keys(BASE_LABEL) as CommissionBase[]).map((k) => (
              <option key={k} value={k}>{BASE_LABEL[k]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Pedido cancelado ou estornado</label>
          <select className={inputCls} disabled={disabled} value={onCancel} onChange={(e) => setOnCancel(e.target.value as CommissionOnCancel)}>
            <option value="reverse">Estornar a comissão (padrão)</option>
            <option value="keep">Manter a comissão se já foi paga</option>
          </select>
        </div>
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-sm text-[color:var(--sll-b-tx-700)]">
        <input type="checkbox" disabled={disabled} className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
        Permitir que o vendedor veja o próprio relatório de comissão
      </label>
    </section>
  );
}