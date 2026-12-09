import React, { useCallback, useEffect, useState } from 'react';
import { usePdvRules, savePdvRules, type CommissionBase, type CommissionOnCancel } from '../services/pdvSettings';

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const labelCls = 'mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-600)]';
const inputCls = 'h-9 w-full rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-2 text-sm text-[color:var(--sll-b-input-text)] outline-none focus:border-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-60';

function ToggleSwitch({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-50)] px-3 py-2 text-left transition-colors hover:border-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-60"
    >
      <div className="min-w-0">
        <p className="truncate text-xs font-bold text-[color:var(--sll-b-tx-800)]">{label}</p>
        <p className="truncate text-[11px] text-[color:var(--sll-b-tx-500)]">{hint}</p>
      </div>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-[color:var(--sll-b-brand)]' : 'bg-slate-300 dark:bg-slate-600'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
}

function resolveBase(includeFreight: boolean, ignoreDiscount: boolean): CommissionBase {
  if (ignoreDiscount && includeFreight) return 'items_plus_freight';
  if (ignoreDiscount && !includeFreight) return 'items';
  if (!ignoreDiscount && includeFreight) return 'items_net_plus_freight';
  return 'items_net';
}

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

  const includeFreight = base === 'order_total' || base === 'items_plus_freight' || base === 'items_net_plus_freight';
  const ignoreDiscount = base === 'items' || base === 'items_plus_freight';

  return (
    <section className={cardCls + ' space-y-4'}>
      <div>
        <h3 className="text-sm font-bold text-[color:var(--sll-b-tx-900)]">Comissão dos vendedores</h3>
        <p className="text-xs text-[color:var(--sll-b-tx-500)]">Define como a comissão é calculada nas próximas vendas e o que acontece quando o pedido é cancelado. Salve com o botão Salvar alterações.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <ToggleSwitch
          label="Frete na comissão"
          hint={includeFreight ? 'Considera o valor do frete' : 'Não considera o frete'}
          checked={includeFreight}
          disabled={disabled}
          onChange={(v) => setBase(resolveBase(v, ignoreDiscount))}
        />
        <ToggleSwitch
          label="Desconto (valor cheio)"
          hint={ignoreDiscount ? 'Ignora o desconto (valor cheio)' : 'Desconsidera (valor líquido com desconto)'}
          checked={ignoreDiscount}
          disabled={disabled}
          onChange={(v) => setBase(resolveBase(includeFreight, v))}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Pedido cancelado ou estornado</label>
          <select className={inputCls} disabled={disabled} value={onCancel} onChange={(e) => setOnCancel(e.target.value as CommissionOnCancel)}>
            <option value="reverse">Estornar a comissão (padrão)</option>
            <option value="keep">Manter a comissão se já foi paga</option>
          </select>
        </div>

        <label className="flex cursor-pointer items-center gap-2 self-end pb-2 text-sm text-[color:var(--sll-b-tx-700)]">
          <input type="checkbox" disabled={disabled} className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
          Permitir que o vendedor veja o próprio relatório de comissão
        </label>
      </div>
    </section>
  );
}