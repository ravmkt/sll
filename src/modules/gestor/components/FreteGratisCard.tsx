import { useCallback, useEffect, useState } from 'react';
import { Gift, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { brl } from '../services/clientes';
import { listFreeShippingRules, saveFreeShippingRules } from '../services/logisticaFrete';
import type { FreeShippingRule } from '../services/logisticaFrete';

type Props = { storeId: string; canEdit: boolean };

const BR_STATES = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';
const overlayCls = 'fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4';
const panelCls = 'w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-6 shadow-xl';

export default function FreteGratisCard({ storeId, canEdit }: Props) {
  const [rules, setRules] = useState<FreeShippingRule[]>([]);
  const [editable, setEditable] = useState(canEdit);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<{ index: number | null; rule: FreeShippingRule; minStr: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await listFreeShippingRules(storeId);
      setRules(d.rules);
      setEditable(canEdit && d.can_edit);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar regras de frete grátis.');
    } finally {
      setLoading(false);
    }
  }, [storeId, canEdit]);

  useEffect(() => { void load(); }, [load]);

  const persist = async (next: FreeShippingRule[]) => {
    setSaving(true);
    try {
      const d = await saveFreeShippingRules(storeId, next);
      setRules(d.rules);
      showSuccess('Regras de frete grátis salvas.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const openNew = () => {
    setEditing({
      index: null,
      minStr: '0,00',
      rule: {
        id: null, name: '', active: true, min_order: 0,
        states: [], cep_ranges: [], option_ids: [], exclude_product_ids: [],
        starts_at: null, ends_at: null,
      },
    });
  };

  const openEdit = (idx: number) => {
    const r = rules[idx];
    setEditing({
      index: idx,
      minStr: String(r.min_order).replace('.', ','),
      rule: { ...r },
    });
  };

  const confirmEdit = async () => {
    if (!editing) return;
    const name = editing.rule.name.trim();
    if (!name) { showError('Informe o nome da regra de frete grátis.'); return; }
    const min = Number(editing.minStr.replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(min) || min < 0) { showError('Valor mínimo inválido.'); return; }
    const saved: FreeShippingRule = { ...editing.rule, name, min_order: Math.round(min * 100) / 100 };
    const next = editing.index === null
      ? [...rules, saved]
      : rules.map((r, i) => (i === editing.index ? saved : r));
    setEditing(null);
    await persist(next);
  };

  const remove = async (idx: number) => {
    if (!window.confirm(`Excluir a regra "${rules[idx].name}"?`)) return;
    await persist(rules.filter((_, i) => i !== idx));
  };

  const toggle = async (idx: number) => {
    const next = rules.map((r, i) => (i === idx ? { ...r, active: !r.active } : r));
    await persist(next);
  };

  return (
    <section className={cardCls}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Gift size={18} className="text-[color:var(--sll-b-brand)]" />
            <h3 className="sll-card-title">Frete Grátis</h3>
          </div>
          <p className="sll-caption mt-1">
            Defina condições de pedido mínimo e estados elegíveis para zerar o valor do frete.
          </p>
        </div>
        {editable && (
          <button type="button" disabled={saving || rules.length >= 20} onClick={openNew} className={sllBtnPrimary}>
            <Plus size={15} /> Nova regra
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>
      ) : rules.length === 0 ? (
        <p className="sll-body-muted mt-3">Nenhuma regra de frete grátis cadastrada.</p>
      ) : (
        <div className="mt-3 space-y-2">
          {rules.map((r, idx) => (
            <div key={r.id ?? idx} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-[color:var(--sll-b-tx-100)]">{r.name}</span>
                  <span className={'rounded-full px-2 py-0.5 text-[10px] font-bold ' + (r.active ? 'bg-emerald-100 text-emerald-800' : 'bg-[color:var(--sll-surface-2)] text-[color:var(--sll-text-muted)]')}>
                    {r.active ? 'Ativa' : 'Inativa'}
                  </span>
                </div>
                <p className="sll-caption">
                  Pedido mínimo: <b>{brl(r.min_order)}</b> · Região: {r.states.length ? r.states.join(', ') : 'Todo o Brasil'}
                </p>
              </div>
              {editable && (
                <div className="flex items-center gap-1.5">
                  <button type="button" disabled={saving} className={sllBtnGhost} onClick={() => void toggle(idx)}>
                    {r.active ? 'Desativar' : 'Ativar'}
                  </button>
                  <button
                    type="button" title="Editar" disabled={saving} onClick={() => openEdit(idx)}
                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)]"
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button" title="Excluir" disabled={saving} onClick={() => void remove(idx)}
                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)]"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {editing && (
        <div className={overlayCls} onClick={(e) => { if (e.target === e.currentTarget) setEditing(null); }}>
          <div className={panelCls}>
            <div className="mb-4 flex items-center justify-between border-b border-[color:var(--sll-b-bd-200)] pb-3">
              <h3 className="text-lg font-semibold text-[color:var(--sll-b-tx-100)]">
                {editing.index === null ? 'Nova regra de frete grátis' : 'Editar regra de frete grátis'}
              </h3>
              <button type="button" onClick={() => setEditing(null)} className="text-[color:var(--sll-b-tx-400)]"><X size={18} /></button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-[color:var(--sll-b-tx-200)]">Nome da regra *</label>
                <input
                  className={sllFieldCls}
                  placeholder="Ex.: Frete grátis acima de R$ 299"
                  value={editing.rule.name}
                  onChange={(e) => setEditing({ ...editing, rule: { ...editing.rule, name: e.target.value } })}
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-[color:var(--sll-b-tx-200)]">Valor mínimo do pedido (R$)</label>
                <input
                  className={sllFieldCls}
                  inputMode="decimal"
                  placeholder="0,00"
                  value={editing.minStr}
                  onChange={(e) => setEditing({ ...editing, minStr: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-[color:var(--sll-b-tx-200)]">
                  Estados elegíveis (deixe todos desmarcados para valer em todo o Brasil)
                </label>
                <div className="grid grid-cols-9 gap-2 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3">
                  {BR_STATES.map((st) => (
                    <label key={st} className="flex items-center gap-1 text-xs text-[color:var(--sll-b-tx-200)]">
                      <input
                        type="checkbox"
                        className={checkCls}
                        checked={editing.rule.states.includes(st)}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...editing.rule.states, st]
                            : editing.rule.states.filter((s) => s !== st);
                          setEditing({ ...editing, rule: { ...editing.rule, states: next } });
                        }}
                      />
                      {st}
                    </label>
                  ))}
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm text-[color:var(--sll-b-tx-200)]">
                <input
                  type="checkbox"
                  className={checkCls}
                  checked={editing.rule.active}
                  onChange={(e) => setEditing({ ...editing, rule: { ...editing.rule, active: e.target.checked } })}
                />
                Regra ativa
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className={sllBtnGhost} onClick={() => setEditing(null)}>Cancelar</button>
              <button type="button" disabled={saving} className={sllBtnPrimary} onClick={() => void confirmEdit()}>
                {saving && <Loader2 size={15} className="animate-spin" />}Salvar regra
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}