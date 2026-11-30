import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { usePdvRules, savePdvRules, type CommissionBase, type CommissionOnCancel } from '../services/pdvSettings';
import { listCommissionMembers, setMemberCommission, type CommissionMember } from '../services/pdvComissao';

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const labelCls = 'mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-600)]';
const inputCls = 'h-9 w-full rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-2 text-sm text-[color:var(--sll-b-input-text)] outline-none focus:border-[color:var(--sll-b-brand)]';
const btnCls = 'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--sll-b-brand)] px-3 text-sm font-semibold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:cursor-not-allowed disabled:opacity-50';

const BASE_LABEL: Record<CommissionBase, string> = {
  items: 'Itens, sem desconto',
  items_net: 'Itens, com desconto (padrão)',
  order_total: 'Total do pedido (frete e juros)',
};

export default function CommissionRulesCard({ storeId }: { storeId: string }) {
  const { rules, loading, reload } = usePdvRules(storeId);
  const [base, setBase] = useState<CommissionBase>('items_net');
  const [onCancel, setOnCancel] = useState<CommissionOnCancel>('reverse');
  const [visible, setVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [members, setMembers] = useState<CommissionMember[]>([]);
  const [pct, setPct] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setBase(rules.commission_base);
    setOnCancel(rules.commission_on_cancel);
    setVisible(rules.seller_report_visible);
  }, [rules.commission_base, rules.commission_on_cancel, rules.seller_report_visible]);

  const loadMembers = async (): Promise<void> => {
    try {
      const list = await listCommissionMembers(storeId);
      setMembers(list);
      const next: Record<string, string> = {};
      list.forEach((m) => { next[m.id] = m.commission_pct === null ? '' : String(m.commission_pct); });
      setPct(next);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  useEffect(() => {
    if (rules.is_manager) void loadMembers();
  }, [rules.is_manager, storeId]);

  if (loading || !rules.is_manager) return null;

  const saveRules = async (): Promise<void> => {
    setSaving(true);
    setMsg(null);
    try {
      await savePdvRules(storeId, { commission_base: base, commission_on_cancel: onCancel, seller_report_visible: visible });
      await reload();
      setMsg({ ok: true, text: 'Regras de comissão salvas. Valem para os próximos cálculos.' });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  };

  const saveMember = async (m: CommissionMember): Promise<void> => {
    const txt = (pct[m.id] ?? '').trim().replace(',', '.');
    const value = txt === '' ? null : Number(txt);
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > 100)) {
      setMsg({ ok: false, text: 'Informe uma comissão entre 0 e 100.' });
      return;
    }
    setBusyId(m.id);
    setMsg(null);
    try {
      await setMemberCommission(storeId, m.id, value);
      await loadMembers();
      setMsg({ ok: true, text: 'Comissão de ' + m.name + ' salva.' });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className={cardCls + ' space-y-4'}>
      <div>
        <h3 className="text-sm font-bold text-[color:var(--sll-b-tx-900)]">Comissão dos vendedores</h3>
        <p className="text-xs text-[color:var(--sll-b-tx-500)]">Define sobre qual valor a comissão incide e o que acontece quando o pedido é cancelado.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Base de cálculo</label>
          <select className={inputCls} value={base} onChange={(e) => setBase(e.target.value as CommissionBase)}>
            {(Object.keys(BASE_LABEL) as CommissionBase[]).map((k) => (
              <option key={k} value={k}>{BASE_LABEL[k]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Pedido cancelado ou estornado</label>
          <select className={inputCls} value={onCancel} onChange={(e) => setOnCancel(e.target.value as CommissionOnCancel)}>
            <option value="reverse">Estornar a comissão (padrão)</option>
            <option value="keep">Manter a comissão se já foi pago</option>
          </select>
        </div>
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-sm text-[color:var(--sll-b-tx-700)]">
        <input type="checkbox" className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
        Permitir que o vendedor veja o próprio relatório de comissão
      </label>

      <div className="flex items-center gap-3">
        <button type="button" className={btnCls} disabled={saving} onClick={() => void saveRules()}>
          <Save size={15} /> {saving ? 'Salvando...' : 'Salvar regras'}
        </button>
        {msg && <span className={'text-xs ' + (msg.ok ? 'text-emerald-600' : 'text-rose-600')}>{msg.text}</span>}
      </div>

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
                    className={inputCls + ' w-24 text-right'}
                    placeholder="0"
                    value={pct[m.id] ?? ''}
                    onChange={(e) => setPct({ ...pct, [m.id]: e.target.value })}
                  />
                  <span className="text-sm text-[color:var(--sll-b-tx-500)]">%</span>
                  <button type="button" className={btnCls} disabled={busyId === m.id} onClick={() => void saveMember(m)}>
                    {busyId === m.id ? '...' : 'Salvar'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}