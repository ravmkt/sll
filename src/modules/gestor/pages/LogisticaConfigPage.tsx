import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { listShippingOptions, saveShippingOptions } from '../services/logisticaFrete';
import type { ShippingOptionRow, ShippingOptionsData } from '../services/logisticaFrete';
import MelhorEnvioCard from '../components/MelhorEnvioCard';

type RegionScope = 'all' | 'states' | 'cep_ranges';

type Row = {
  id: string | null;
  label: string;
  value: string;
  active: boolean;
  scope: RegionScope;
  states: string[];
  cep_ranges: string[];
  except_states: string[];
  except_cep_ranges: string[];
  pickup_address: string;
  pickup_hours: string;
};

const GESTOR = '/dashboard/modules/gestor';
const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';
const noticeCls = 'rounded-xl border border-[color:var(--sll-warning)] bg-[color:var(--sll-surface-2)] px-4 py-2 text-sm font-medium text-[color:var(--sll-text)]';
const modalOverlayCls = 'fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4';
const modalPanelCls = 'w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-6 shadow-xl';

const BR_STATES = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

const str = (n: number) => String(n).replace('.', ',');
const num = (s: string): number => {
  const t = s.trim();
  if (!t) return NaN;
  return t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
};

const normalizeCepRange = (s: string): string => {
  const raw = s.replace(/\s/g, '').replace(/[^\d-]/g, '');
  const m = raw.match(/^(\d{5})-?(\d{3})-(\d{5})-?(\d{3})$/);
  if (m) return `${m[1]}-${m[2]} - ${m[3]}-${m[4]}`;
  const m2 = raw.match(/^(\d{8})-(\d{8})$/);
  if (m2) return `${m2[1].slice(0, 5)}-${m2[1].slice(5)} - ${m2[2].slice(0, 5)}-${m2[2].slice(5)}`;
  return s;
};

const toRows = (d: ShippingOptionsData): Row[] =>
  d.options.map((o) => ({
    id: o.id,
    label: o.label,
    value: str(o.value),
    active: o.active,
    scope: (o.scope as RegionScope) || 'all',
    states: o.states || [],
    cep_ranges: o.cep_ranges || [],
    except_states: (o as unknown as Record<string, string[]>).except_states || [],
    except_cep_ranges: (o as unknown as Record<string, string[]>).except_cep_ranges || [],
    pickup_address: o.pickup_address ?? '',
    pickup_hours: o.pickup_hours ?? '',
  }));

export default function LogisticaConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [rows, setRows] = useState<Row[]>([]);
  const [base, setBase] = useState('[]');
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  const apply = useCallback((d: ShippingOptionsData) => {
    const r = toRows(d);
    setRows(r); setBase(JSON.stringify(r)); setCanEdit(d.can_edit);
  }, []);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    try {
      apply(await listShippingOptions(storeId));
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar a logística.');
    } finally {
      setLoading(false);
    }
  }, [storeId, apply]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const dirty = useMemo(() => JSON.stringify(rows) !== base, [rows, base]);

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const setRow = (i: number, patch: Partial<Row>) =>
    setRows((p) => p.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const save = async () => {
    if (!storeId) return;
    const seen = new Set<string>();
    const options: ShippingOptionRow[] = [];
    for (const r of rows) {
      const label = r.label.trim();
      const v = num(r.value);
      if (!label) { showError('Dê um nome a todas as opções de frete ou remova a linha vazia.'); return; }
      if (!Number.isFinite(v) || v < 0) { showError(`Valor inválido na opção "${label}".`); return; }
      if (seen.has(label.toLowerCase())) { showError(`A opção "${label}" está repetida.`); return; }
      seen.add(label.toLowerCase());

      if (r.scope === 'states' && r.states.length === 0) {
        showError(`Selecione ao menos um estado para a opção "${label}".`);
        return;
      }
      if (r.scope === 'cep_ranges') {
        if (r.cep_ranges.length === 0) {
          showError(`Adicione ao menos uma faixa de CEP para a opção "${label}".`);
          return;
        }
        for (const range of r.cep_ranges) {
          if (!/^\d{5}-\d{3}\s*-\s*\d{5}-\d{3}$/.test(range)) {
            showError(`Faixa de CEP inválida em "${label}": ${range || '(vazio)'}`);
            return;
          }
        }
      }

      options.push({
        id: r.id,
        label,
        value: Math.round(v * 100) / 100,
        active: r.active,
        kind: 'fixed',
        pickup_address: r.pickup_address.trim() || null,
        pickup_hours: r.pickup_hours.trim() || null,
        scope: r.scope,
        states: r.scope === 'states' ? r.states : [],
        cep_ranges: r.scope === 'cep_ranges' ? r.cep_ranges.map(normalizeCepRange) : [],
      } as ShippingOptionRow);
    }
    setSaving(true);
    try {
      apply(await saveShippingOptions(storeId, options));
      showSuccess('Opções de frete salvas.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading || lojaLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  const actions = canEdit ? (
    <>
      {dirty && <button type="button" disabled={saving} onClick={() => setRows(JSON.parse(base) as Row[])} className={sllBtnGhost}>Descartar</button>}
      <button type="button" disabled={!dirty || saving} onClick={() => void save()} className={sllBtnPrimary}>
        {saving && <Loader2 size={15} className="animate-spin" />}Salvar alterações
      </button>
    </>
  ) : undefined;

  const editingRow = editingIndex !== null ? rows[editingIndex] : null;

  const updateEditingRow = (patch: Partial<Row>) => {
    if (editingIndex === null) return;
    setRow(editingIndex, patch);
  };

  const closeModal = () => setEditingIndex(null);

  const iconBtn = 'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-b-tx-200)] disabled:cursor-not-allowed disabled:opacity-50';
  const dangerBtn = 'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)] disabled:cursor-not-allowed disabled:opacity-50';
  const innerCardCls = 'rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3';

  return (
    <div className="space-y-4">
      <SllPageHeader
        title="Logística"
        subtitle="Cadastre as opções de frete e retirada da loja. O vendedor escolhe entre elas no PDV, conforme as regras liberadas."
        actions={actions}
      />

      {!canEdit && <p className={noticeCls}>Só o dono e os administradores alteram a logística.</p>}

      <section className={cardCls}>
        <h3 className="sll-card-title">Frete simples</h3>
        <p className="sll-caption mb-3 mt-1">
          Cadastre opções de frete com valor fixo. O valor é livre e pode ser 0 para retirada. Quem pode cobrar frete se define em{' '}
          <Link to={`${GESTOR}/config-pdv`} className="sll-link">Configurações &gt; PDV</Link>.
        </p>

        {rows.length > 0 && (
          <div className="mb-1 grid grid-cols-[minmax(0,1fr)_9rem_5rem_7rem] gap-2 px-1">
            <span className="sll-th">Nome</span>
            <span className="sll-th">Valor (R$)</span>
            <span className="sll-th text-center">Ativa</span>
            <span className="sll-th text-center">Ações</span>
          </div>
        )}
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={r.id ?? `n${i}`} className="grid grid-cols-[minmax(0,1fr)_9rem_5rem_7rem] items-center gap-2">
              <input
                className={sllFieldCls}
                disabled={!canEdit}
                placeholder="Ex.: Entrega no bairro"
                value={r.label}
                onChange={(e) => setRow(i, { label: e.target.value })}
              />
              <input
                className={sllFieldCls}
                inputMode="decimal"
                disabled={!canEdit}
                placeholder="0,00"
                value={r.value}
                onChange={(e) => setRow(i, { value: e.target.value })}
              />
              <label className="flex items-center justify-center">
                <input
                  type="checkbox"
                  className={checkCls}
                  disabled={!canEdit}
                  checked={r.active}
                  onChange={(e) => setRow(i, { active: e.target.checked })}
                />
              </label>
              <div className="flex items-center justify-center gap-1">
                <button
                  type="button"
                  title="Configurar"
                  disabled={!canEdit}
                  onClick={() => setEditingIndex(i)}
                  className={iconBtn}
                >
                  <Pencil size={15} />
                </button>
                <button
                  type="button"
                  title="Remover"
                  disabled={!canEdit}
                  onClick={() => setRows((p) => p.filter((_, j) => j !== i))}
                  className={dangerBtn}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
          {rows.length === 0 && <p className="sll-body-muted">Nenhuma opção de frete cadastrada.</p>}
        </div>

        {canEdit && (
          <button
            type="button"
            disabled={rows.length >= 20}
            className={sllBtnGhost + ' mt-3'}
            onClick={() => setRows((p) => [...p, {
              id: null,
              label: '',
              value: '',
              active: true,
              scope: 'all',
              states: [],
              cep_ranges: [],
              except_states: [],
              except_cep_ranges: [],
              pickup_address: '',
              pickup_hours: '',
            }])}
          >
            <Plus size={15} /> Adicionar opção
          </button>
        )}
      </section>

      {storeId && <MelhorEnvioCard storeId={storeId} canEdit={canEdit} />}

      {actions && <div className="flex justify-end gap-2 pt-2">{actions}</div>}

      {editingRow && (
        <div className={modalOverlayCls} onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }}>
          <div className={modalPanelCls}>
            <div className="mb-5 flex items-center justify-between border-b border-[color:var(--sll-b-bd-200)] pb-3">
              <h3 className="text-lg font-semibold text-[color:var(--sll-b-tx-100)]">
                Configurar: {editingRow.label || 'Nova opção'}
              </h3>
              <button type="button" onClick={closeModal} className={iconBtn}>
                <X size={18} />
              </button>
            </div>

            <div className="space-y-5">
              <div>
                <label className="mb-1 block text-sm font-medium text-[color:var(--sll-b-tx-200)]">Região de atuação</label>
                <select
                  className={sllFieldCls}
                  value={editingRow.scope}
                  onChange={(e) => updateEditingRow({ scope: e.target.value as RegionScope })}
                >
                  <option value="all">Todo o Brasil</option>
                  <option value="states">Apenas estados selecionados</option>
                  <option value="cep_ranges">Apenas faixas de CEP</option>
                </select>
              </div>

              {editingRow.scope === 'states' && (
                <div className={innerCardCls}>
                  <p className="sll-caption mb-2">Marque os estados atendidos por esta opção:</p>
                  <div className="grid grid-cols-9 gap-2">
                    {BR_STATES.map((st) => (
                      <label key={st} className="flex items-center gap-1 text-sm text-[color:var(--sll-b-tx-200)]">
                        <input
                          type="checkbox"
                          className={checkCls}
                          checked={editingRow.states.includes(st)}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...editingRow.states, st]
                              : editingRow.states.filter((s) => s !== st);
                            updateEditingRow({ states: next });
                          }}
                        />
                        {st}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {editingRow.scope === 'cep_ranges' && (
                <div className={innerCardCls}>
                  <p className="sll-caption mb-2">Adicione faixas de CEP no formato 00000-000 - 00000-000:</p>
                  <div className="space-y-2">
                    {editingRow.cep_ranges.map((range, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          className={sllFieldCls}
                          placeholder="00000-000 - 00000-000"
                          value={range}
                          onChange={(e) => {
                            const next = [...editingRow.cep_ranges];
                            next[idx] = normalizeCepRange(e.target.value);
                            updateEditingRow({ cep_ranges: next });
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => updateEditingRow({ cep_ranges: editingRow.cep_ranges.filter((_, j) => j !== idx) })}
                          className={dangerBtn}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => updateEditingRow({ cep_ranges: [...editingRow.cep_ranges, ''] })}
                      className={sllBtnGhost + ' w-full'}
                    >
                      <Plus size={15} /> Adicionar faixa de CEP
                    </button>
                  </div>
                </div>
              )}

              <div className={innerCardCls}>
                <h4 className="mb-2 text-sm font-semibold text-[color:var(--sll-b-tx-100)]">Não atende em (exceções)</h4>

                <div className="mb-3">
                  <p className="sll-caption mb-2">Estados de exceção (mesmo dentro da região de atuação):</p>
                  <div className="grid grid-cols-9 gap-2">
                    {BR_STATES.map((st) => (
                      <label key={st} className="flex items-center gap-1 text-sm text-[color:var(--sll-b-tx-200)]">
                        <input
                          type="checkbox"
                          className={checkCls}
                          checked={editingRow.except_states.includes(st)}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...editingRow.except_states, st]
                              : editingRow.except_states.filter((s) => s !== st);
                            updateEditingRow({ except_states: next });
                          }}
                        />
                        {st}
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="sll-caption mb-2">CEPs de exceção:</p>
                  <div className="space-y-2">
                    {editingRow.except_cep_ranges.map((range, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          className={sllFieldCls}
                          placeholder="00000-000 - 00000-000"
                          value={range}
                          onChange={(e) => {
                            const next = [...editingRow.except_cep_ranges];
                            next[idx] = normalizeCepRange(e.target.value);
                            updateEditingRow({ except_cep_ranges: next });
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => updateEditingRow({ except_cep_ranges: editingRow.except_cep_ranges.filter((_, j) => j !== idx) })}
                          className={dangerBtn}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => updateEditingRow({ except_cep_ranges: [...editingRow.except_cep_ranges, ''] })}
                      className={sllBtnGhost + ' w-full'}
                    >
                      <Plus size={15} /> Adicionar CEP de exceção
                    </button>
                  </div>
                </div>
              </div>

              <div className={innerCardCls}>
                <h4 className="mb-2 text-sm font-semibold text-[color:var(--sll-b-tx-100)]">Dados de retirada</h4>
                <input
                  className={sllFieldCls + ' mb-2'}
                  placeholder="Endereço do ponto de retirada (sugestão futura: puxar do SLL Run)"
                  value={editingRow.pickup_address}
                  onChange={(e) => updateEditingRow({ pickup_address: e.target.value })}
                />
                <input
                  className={sllFieldCls}
                  placeholder="Horário de funcionamento (ex.: seg-sex 9h-18h)"
                  value={editingRow.pickup_hours}
                  onChange={(e) => updateEditingRow({ pickup_hours: e.target.value })}
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={closeModal} className={sllBtnPrimary}>Fechar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}