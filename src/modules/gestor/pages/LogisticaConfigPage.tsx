import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { listShippingOptions, saveShippingOptions } from '../services/logisticaFrete';
import type { ShippingOptionRow, ShippingOptionsData } from '../services/logisticaFrete';
import MelhorEnvioCard from '../components/MelhorEnvioCard';

type Row = {
  id: string | null;
  label: string;
  value: string;
  active: boolean;
  kind: 'fixed' | 'pickup';
  pickup_address: string;
  pickup_hours: string;
  region_mode: 'all' | 'states' | 'cep';
  allowed_states: string[];
  allowed_cep_ranges: { from: string; to: string }[];
  blocked_states: string[];
  blocked_cep_ranges: { from: string; to: string }[];
};

const ESTADOS = [
  'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO',
];

const fmtCep = (s: string) => {
  const digits = s.replace(/\D/g, '').slice(0, 8);
  if (digits.length > 5) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return digits;
};
const cepValid = (s: string) => /^\d{5}-\d{3}$/.test(s);
const emptyRange = (): { from: string; to: string } => ({ from: '', to: '' });

const GESTOR = '/dashboard/modules/gestor';
const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';
const noticeCls = 'rounded-xl border border-[color:var(--sll-warning)] bg-[color:var(--sll-surface-2)] px-4 py-2 text-sm font-medium text-[color:var(--sll-text)]';

const str = (n: number) => String(n).replace('.', ',');
const num = (s: string): number => {
  const t = s.trim();
  if (!t) return NaN;
  return t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
};
const toRows = (d: ShippingOptionsData): Row[] =>
  d.options.map((o) => ({
    id: o.id,
    label: o.label,
    value: str(o.value),
    active: o.active,
    kind: o.kind === 'pickup' ? 'pickup' : 'fixed',
    pickup_address: o.pickup_address ?? '',
    pickup_hours: o.pickup_hours ?? '',
    region_mode: (o.cep_ranges && o.cep_ranges.length > 0) ? 'cep' : (o.states && o.states.length > 0) ? 'states' : 'all',
    allowed_states: o.states ?? [],
    allowed_cep_ranges: o.cep_ranges ?? [],
    blocked_states: o.blocked_states ?? [],
    blocked_cep_ranges: o.blocked_cep_ranges ?? [],
  }));

export default function LogisticaConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [rows, setRows] = useState<Row[]>([]);
  const [base, setBase] = useState('[]');
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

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

  const setRow = (i: number, patch: Partial<Row>) => setRows((p) => p.map((r, j) => (j === i ? { ...r, ...patch } : r)));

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

      if (r.region_mode === 'states' && r.allowed_states.length === 0) { showError(`Selecione pelo menos um estado permitido para "${label}".`); return; }
      if (r.region_mode === 'cep') {
        if (r.allowed_cep_ranges.length === 0) { showError(`Adicione pelo menos uma faixa de CEP para "${label}".`); return; }
        for (const rg of r.allowed_cep_ranges) {
          if (!cepValid(rg.from) || !cepValid(rg.to)) { showError(`CEP inválido na faixa de "${label}" (${rg.from} a ${rg.to}).`); return; }
          if (rg.from.replace(/\D/g, '') > rg.to.replace(/\D/g, '')) { showError(`A faixa de CEP inicial não pode ser maior que a final em "${label}".`); return; }
        }
      }
      for (const rg of r.blocked_cep_ranges) {
        if (!cepValid(rg.from) || !cepValid(rg.to)) { showError(`CEP inválido na exceção de "${label}" (${rg.from} a ${rg.to}).`); return; }
      }

      options.push({
        id: r.id,
        label,
        value: r.kind === 'pickup' ? 0 : Math.round(v * 100) / 100,
        active: r.active,
        kind: r.kind,
        pickup_address: r.kind === 'pickup' ? (r.pickup_address.trim() || null) : null,
        pickup_hours: r.kind === 'pickup' ? (r.pickup_hours.trim() || null) : null,
        states: r.region_mode === 'states' ? r.allowed_states : null,
        cep_ranges: r.region_mode === 'cep' ? r.allowed_cep_ranges : null,
        blocked_states: r.blocked_states.length > 0 ? r.blocked_states : null,
        blocked_cep_ranges: r.blocked_cep_ranges.length > 0 ? r.blocked_cep_ranges : null,
      });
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
          Cadastre opções de frete com valor fixo ou de retirada. Opções desativadas ficam guardadas, mas não aparecem no PDV. Quem pode cobrar frete e se o valor é livre se define em{' '}
          <Link to={`${GESTOR}/config-pdv`} className="sll-link">Configurações &gt; PDV</Link>.
        </p>

        {rows.length > 0 && (
          <div className="mb-1 grid grid-cols-[minmax(0,1fr)_9rem_7rem_5rem_2rem] gap-2 px-1">
            <span className="sll-th">Nome</span><span className="sll-th">Tipo</span><span className="sll-th">Valor (R$)</span><span className="sll-th">Ativa</span><span />
          </div>
        )}
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={r.id ?? `n${i}`} className="space-y-2">
              <div className="grid grid-cols-[minmax(0,1fr)_9rem_7rem_5rem_2rem] items-center gap-2">
                <input className={sllFieldCls} disabled={!canEdit} placeholder="Ex.: Entrega no bairro" value={r.label}
                  onChange={(e) => setRow(i, { label: e.target.value })} />
                <select className={sllFieldCls} disabled={!canEdit} value={r.kind}
                  onChange={(e) => setRow(i, { kind: e.target.value as 'fixed' | 'pickup' })}>
                  <option value="fixed">Frete fixo</option>
                  <option value="pickup">Retirada</option>
                </select>
                <input className={sllFieldCls} inputMode="decimal" disabled={!canEdit || r.kind === 'pickup'} placeholder="0,00" value={r.value}
                  onChange={(e) => setRow(i, { value: e.target.value })} />
                <label className="flex items-center justify-center">
                  <input type="checkbox" className={checkCls} disabled={!canEdit} checked={r.active} onChange={(e) => setRow(i, { active: e.target.checked })} />
                </label>
                {canEdit ? (
                  <button type="button" title="Remover" onClick={() => setRows((p) => p.filter((_, j) => j !== i))}
                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)]">
                    <Trash2 size={15} />
                  </button>
                ) : <span />}
              </div>
              {r.kind === 'pickup' && (
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  <input className={sllFieldCls} disabled={!canEdit} placeholder="Endereço do ponto de retirada"
                    value={r.pickup_address} onChange={(e) => setRow(i, { pickup_address: e.target.value })} />
                  <input className={sllFieldCls} disabled={!canEdit} placeholder="Horário de funcionamento (ex.: seg-sex 9h-18h)"
                    value={r.pickup_hours} onChange={(e) => setRow(i, { pickup_hours: e.target.value })} />
                </div>
              )}

              <div className="rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3 space-y-3">
                <p className="text-sm font-semibold text-[color:var(--sll-b-tx-900)]">Região de atuação</p>
                <select className={sllFieldCls} disabled={!canEdit} value={r.region_mode}
                  onChange={(e) => setRow(i, { region_mode: e.target.value as Row['region_mode'] })}>
                  <option value="all">Todo o Brasil</option>
                  <option value="states">Apenas estados selecionados</option>
                  <option value="cep">Apenas faixas de CEP</option>
                </select>

                {r.region_mode === 'states' && (
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-9">
                    {ESTADOS.map((uf) => (
                      <label key={uf} className="flex items-center gap-1.5 text-sm text-[color:var(--sll-b-tx-700)]">
                        <input type="checkbox" className={checkCls} disabled={!canEdit} checked={r.allowed_states.includes(uf)}
                          onChange={(e) => {
                            const next = e.target.checked ? [...r.allowed_states, uf] : r.allowed_states.filter((s) => s !== uf);
                            setRow(i, { allowed_states: next });
                          }} />
                        {uf}
                      </label>
                    ))}
                  </div>
                )}

                {r.region_mode === 'cep' && (
                  <div className="space-y-2">
                    {r.allowed_cep_ranges.map((rg, k) => (
                      <div key={k} className="flex items-center gap-2">
                        <input className={sllFieldCls} disabled={!canEdit} placeholder="00000-000" value={rg.from}
                          onChange={(e) => {
                            const next = [...r.allowed_cep_ranges];
                            next[k] = { ...rg, from: fmtCep(e.target.value) };
                            setRow(i, { allowed_cep_ranges: next });
                          }} />
                        <span className="text-[color:var(--sll-b-tx-500)]">até</span>
                        <input className={sllFieldCls} disabled={!canEdit} placeholder="00000-000" value={rg.to}
                          onChange={(e) => {
                            const next = [...r.allowed_cep_ranges];
                            next[k] = { ...rg, to: fmtCep(e.target.value) };
                            setRow(i, { allowed_cep_ranges: next });
                          }} />
                        {canEdit && (
                          <button type="button" title="Remover faixa" onClick={() => setRow(i, { allowed_cep_ranges: r.allowed_cep_ranges.filter((_, j) => j !== k) })}
                            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)]">
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    ))}
                    {canEdit && (
                      <button type="button" className={sllBtnGhost} onClick={() => setRow(i, { allowed_cep_ranges: [...r.allowed_cep_ranges, emptyRange()] })}>
                        <Plus size={15} /> Adicionar faixa de CEP
                      </button>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-sm font-medium text-[color:var(--sll-b-tx-700)]">Não atende em (exceções)</p>
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-9">
                    {ESTADOS.map((uf) => (
                      <label key={uf} className="flex items-center gap-1.5 text-sm text-[color:var(--sll-b-tx-700)]">
                        <input type="checkbox" className={checkCls} disabled={!canEdit} checked={r.blocked_states.includes(uf)}
                          onChange={(e) => {
                            const next = e.target.checked ? [...r.blocked_states, uf] : r.blocked_states.filter((s) => s !== uf);
                            setRow(i, { blocked_states: next });
                          }} />
                        {uf}
                      </label>
                    ))}
                  </div>
                  <div className="space-y-2">
                    {r.blocked_cep_ranges.map((rg, k) => (
                      <div key={k} className="flex items-center gap-2">
                        <input className={sllFieldCls} disabled={!canEdit} placeholder="00000-000" value={rg.from}
                          onChange={(e) => {
                            const next = [...r.blocked_cep_ranges];
                            next[k] = { ...rg, from: fmtCep(e.target.value) };
                            setRow(i, { blocked_cep_ranges: next });
                          }} />
                        <span className="text-[color:var(--sll-b-tx-500)]">até</span>
                        <input className={sllFieldCls} disabled={!canEdit} placeholder="00000-000" value={rg.to}
                          onChange={(e) => {
                            const next = [...r.blocked_cep_ranges];
                            next[k] = { ...rg, to: fmtCep(e.target.value) };
                            setRow(i, { blocked_cep_ranges: next });
                          }} />
                        {canEdit && (
                          <button type="button" title="Remover faixa" onClick={() => setRow(i, { blocked_cep_ranges: r.blocked_cep_ranges.filter((_, j) => j !== k) })}
                            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)]">
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    ))}
                    {canEdit && (
                      <button type="button" className={sllBtnGhost} onClick={() => setRow(i, { blocked_cep_ranges: [...r.blocked_cep_ranges, emptyRange()] })}>
                        <Plus size={15} /> Adicionar CEP de exceção
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
          {rows.length === 0 && <p className="sll-body-muted">Nenhuma opção de frete cadastrada.</p>}
        </div>

        {canEdit && (
          <button type="button" disabled={rows.length >= 20} className={sllBtnGhost + ' mt-3'}
            onClick={() => setRows((p) => [...p, { id: null, label: '', value: '', active: true, kind: 'fixed', pickup_address: '', pickup_hours: '', region_mode: 'all', allowed_states: [], allowed_cep_ranges: [], blocked_states: [], blocked_cep_ranges: [] }])}>
            <Plus size={15} /> Adicionar opção
          </button>
        )}
      </section>

      {storeId && <MelhorEnvioCard storeId={storeId} canEdit={canEdit} />}

      {actions && <div className="flex justify-end gap-2 pt-2">{actions}</div>}
    </div>
  );
}