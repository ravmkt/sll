import React, { useCallback, useEffect, useState } from 'react';
import { usePdvRules, savePdvRules, type CommissionBase, type CommissionOnCancel } from '../services/pdvSettings';
import { listCommissionMembers, setMemberCommission, type CommissionMember } from '../services/pdvComissao';
import SellerRulesCard from './SellerRulesCard';

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const labelCls = 'mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-600)]';
const inputCls = 'h-9 w-full rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-2 text-sm text-[color:var(--sll-b-input-text)] outline-none focus:border-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-60';

const BASE_LABEL: Record<CommissionBase, string> = {
  items: 'Itens, sem desconto',
  items_net: 'Itens, com desconto (padrão)',
  order_total: 'Total do pedido (frete e juros)',
};

const parsePct = (s: string): number | null => {
  const t = s.trim().replace(',', '.');
  return t === '' ? null : Number(t);
};
const pctText = (m: CommissionMember): string => (m.commission_pct === null ? '' : String(m.commission_pct));

export function useCommissionDraft(storeId: string | null) {
  const { rules, loading, reload } = usePdvRules(storeId);
  const [base, setBase] = useState<CommissionBase>('items_net');
  const [onCancel, setOnCancel] = useState<CommissionOnCancel>('reverse');
  const [visible, setVisible] = useState(false);
  const [members, setMembers] = useState<CommissionMember[]>([]);
  const [pct, setPct] = useState<Record<string, string>>({});

  const syncRules = useCallback(() => {
    setBase(rules.commission_base);
    setOnCancel(rules.commission_on_cancel);
    setVisible(rules.seller_report_visible);
  }, [rules.commission_base, rules.commission_on_cancel, rules.seller_report_visible]);

  useEffect(() => { syncRules(); }, [syncRules]);

  const loadMembers = useCallback(async (): Promise<void> => {
    if (!storeId) return;
    const list = await listCommissionMembers(storeId);
    setMembers(list);
    const next: Record<string, string> = {};
    list.forEach((m) => { next[m.id] = pctText(m); });
    setPct(next);
  }, [storeId]);

  useEffect(() => {
    if (storeId && rules.is_manager) void loadMembers().catch(() => undefined);
  }, [storeId, rules.is_manager, loadMembers]);

  const changed = members.filter((m) => parsePct(pct[m.id] ?? '') !== m.commission_pct);
  const rulesChanged = base !== rules.commission_base || onCancel !== rules.commission_on_cancel || visible !== rules.seller_report_visible;
  const dirty = rulesChanged || changed.length > 0;

  const validate = (): string | null => {
    for (const m of changed) {
      const v = parsePct(pct[m.id] ?? '');
      if (v !== null && (!Number.isFinite(v) || v < 0 || v > 100)) return 'Informe uma comissão entre 0 e 100 para ' + m.name + '.';
    }
    return null;
  };

  const save = async (): Promise<void> => {
    if (!storeId) return;
    if (rulesChanged) {
      await savePdvRules(storeId, { commission_base: base, commission_on_cancel: onCancel, seller_report_visible: visible });
      await reload();
    }
    for (const m of changed) await setMemberCommission(storeId, m.id, parsePct(pct[m.id] ?? ''));
    if (changed.length > 0) await loadMembers();
  };

  const discard = (): void => {
    syncRules();
    const next: Record<string, string> = {};
    members.forEach((m) => { next[m.id] = pctText(m); });
    setPct(next);
  };

  return { ready: !loading && rules.is_manager, storeId, base, setBase, onCancel, setOnCancel, visible, setVisible, members, pct, setPct, dirty, validate, save, discard };
}

export type CommissionDraft = ReturnType<typeof useCommissionDraft>;

export default function CommissionRulesCard({ draft, disabled }: { draft: CommissionDraft; disabled: boolean }) {
  if (!draft.ready) return null;
  const { base, setBase, onCancel, setOnCancel, visible, setVisible, members, pct, setPct } = draft;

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

      <div className="border-t border-[color:var(--sll-b-bd-200)] pt-4">
        <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-[color:var(--sll-b-tx-500)]">Percentual por vendedor</h4>
        {members.length === 0 ? (
          <p className="text-xs text-[color:var(--sll-b-tx-500)]">Nenhum vendedor cadastrado. Crie em Equipe com o tipo Vendedor.</p>
        ) : (
          <ul className="divide-y divide-[color:var(--sll-b-bd-100)]">
            {members.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[color:var(--sll-b-tx-800)]">{m.name}{!m.active ? ' (inativo)' : ''}</p>
                  {m.email && <p className="truncate text-[11px] text-[color:var(--sll-b-tx-500)]">{m.email}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={disabled}
                    className={inputCls + ' w-24 text-right'}
                    placeholder="0"
                    value={pct[m.id] ?? ''}
                    onChange={(e) => setPct({ ...pct, [m.id]: e.target.value })}
                  />
                  <span className="text-sm text-[color:var(--sll-b-tx-500)]">%</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {draft.storeId && <SellerRulesCard storeId={draft.storeId} />}
    </section>
  );
}