import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, Link2, Loader2, Pencil, Plug, Plus, SlidersHorizontal, Trash2, Truck } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { listShippingOptions, saveShippingOptions } from '../services/logisticaFrete';
import type { CepRange, ShippingOptionRow, ShippingOptionsData } from '../services/logisticaFrete';
import FretePlanilhaCard from '../components/FretePlanilhaCard';
import FreteGratisCard from '../components/FreteGratisCard';
import MelhorEnvioCard from '../components/MelhorEnvioCard';
import FretesVinculosCard from '../components/FretesVinculosCard';
import RastreamentoLinksCard from '../components/RastreamentoLinksCard';
import FreteRestricoesCard from '../components/FreteRestricoesCard';
import FreteRegrasGeraisCard from '../components/FreteRegrasGeraisCard';
import PackageDefaultsCard, { type SectionSaveHandle } from '../components/PackageDefaultsCard';
import PickupDetailsSection from '../components/PickupDetailsSection';
import FreteReversoConfigCard from '../components/FreteReversoConfigCard';

type RegionScope = 'all' | 'regions' | 'states' | 'cep_ranges';
type MacroRegionKey = 'sul' | 'sudeste' | 'centro_oeste' | 'norte' | 'nordeste';

const MACRO_REGIONS: { key: MacroRegionKey; label: string; ufs: string[] }[] = [
  { key: 'sul', label: 'Sul', ufs: ['PR', 'RS', 'SC'] },
  { key: 'sudeste', label: 'Sudeste', ufs: ['ES', 'MG', 'RJ', 'SP'] },
  { key: 'centro_oeste', label: 'Centro-Oeste', ufs: ['DF', 'GO', 'MT', 'MS'] },
  { key: 'norte', label: 'Norte', ufs: ['AC', 'AP', 'AM', 'PA', 'RO', 'RR', 'TO'] },
  { key: 'nordeste', label: 'Nordeste', ufs: ['AL', 'BA', 'CE', 'MA', 'PB', 'PE', 'PI', 'RN', 'SE'] },
];

type Row = {
  id: string | null;
  label: string;
  value: string;
  active: boolean;
  use_integration_days: boolean;
  scope: RegionScope;
  regions: MacroRegionKey[];
  states: string[];
  cep_ranges: CepPair[];
  except_states: string[];
  except_cep_ranges: CepPair[];
  is_pickup: boolean;
  pickup_address: string;
  pickup_hours: string;
};

type LogisticaTab = 'fretes' | 'integracoes' | 'vinculos' | 'rastreamento' | 'regras' | 'reverso';

const LOGISTICA_TABS: { key: LogisticaTab; label: string; icon: typeof Truck }[] = [
  { key: 'fretes', label: 'Fretes', icon: Truck },
  { key: 'integracoes', label: 'Integrações', icon: Plug },
  { key: 'vinculos', label: 'Vínculos (Expedição)', icon: Link2 },
  { key: 'rastreamento', label: 'Rastreamento', icon: Truck },
  { key: 'regras', label: 'Regras e Restrições', icon: SlidersHorizontal },
  { key: 'reverso', label: 'Trocas e Devoluções', icon: ArrowLeftRight },
];
const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';
const noticeCls = 'rounded-xl border border-[color:var(--sll-warning)] bg-[color:var(--sll-surface-2)] px-4 py-2 text-sm font-medium text-[color:var(--sll-text)]';

const BR_STATES = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

const str = (n: number) => String(n).replace('.', ',');
const num = (s: string): number => {
  const t = s.trim();
  if (!t) return 0;
  return t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
};

type CepPair = { from: string; to: string };

const cepOnlyDigits = (s: string): string => s.replace(/\D/g, '').slice(0, 8);

const maskCepInput = (s: string): string => {
  const d = cepOnlyDigits(s);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

/** Aceita {from,to} (formato novo) ou texto "00000-000 - 00000-000" (formato antigo). */
const toCepPair = (r: unknown): CepPair => {
  if (typeof r === 'string') {
    const d = r.replace(/\D/g, '');
    if (d.length === 16) return { from: maskCepInput(d.slice(0, 8)), to: maskCepInput(d.slice(8)) };
    return { from: '', to: '' };
  }
  if (r && typeof r === 'object') {
    const o = r as { from?: unknown; to?: unknown };
    return { from: maskCepInput(String(o.from ?? '')), to: maskCepInput(String(o.to ?? '')) };
  }
  return { from: '', to: '' };
};

const cepPairError = (p: CepPair): string | null => {
  const a = cepOnlyDigits(p.from);
  const b = cepOnlyDigits(p.to);
  if (a.length !== 8) return 'informe o CEP inicial com 8 números';
  if (b !== '' && b.length !== 8) return 'o CEP final precisa ter 8 números';
  if (b !== '' && Number(a) > Number(b)) return 'o CEP inicial é maior que o final';
  return null;
};

const toCepPayload = (p: CepPair): CepRange => {
  const a = cepOnlyDigits(p.from);
  const b = cepOnlyDigits(p.to);
  return { from: a, to: b || a };
};

const detectRegionsFromStates = (ufs: string[]): MacroRegionKey[] => {
  if (!ufs || ufs.length === 0) return [];
  const set = new Set(ufs.map((u) => u.toUpperCase()));
  const matched = MACRO_REGIONS.filter((r) => r.ufs.every((u) => set.has(u)));
  const totalMatchedUfs = matched.reduce((acc, r) => acc + r.ufs.length, 0);
  return matched.length > 0 && totalMatchedUfs === set.size ? matched.map((r) => r.key) : [];
};

const toRows = (d: ShippingOptionsData): Row[] =>
  d.options.map((o) => {
    const rawStates = o.states || [];
    const matchedRegions = o.scope === 'states' ? detectRegionsFromStates(rawStates) : [];
    const resolvedScope: RegionScope =
      o.scope === 'cep_ranges'
        ? 'cep_ranges'
        : o.scope === 'states'
          ? (matchedRegions.length > 0 ? 'regions' : 'states')
          : 'all';
    const pAddr = o.pickup_address ?? '';
    const pHours = o.pickup_hours ?? '';
    const isPickup = !!(pAddr.trim() || pHours.trim() || /retirada|retirar/i.test(o.label));
    return {
      id: o.id,
      label: o.label,
      value: str(o.value),
      active: o.active,
      use_integration_days: o.use_integration_days === true,
      scope: resolvedScope,
      regions: matchedRegions,
      states: rawStates,
      cep_ranges: (o.cep_ranges || []).map(toCepPair),
      except_states: o.except_states || [],
      except_cep_ranges: (o.except_cep_ranges || []).map(toCepPair),
      is_pickup: isPickup,
      pickup_address: pAddr,
      pickup_hours: pHours,
    };
  });

function CepRangeEditor({ value, onChange, addLabel, removeCls }: {
  value: CepPair[];
  onChange: (next: CepPair[]) => void;
  addLabel: string;
  removeCls: string;
}) {
  const patch = (idx: number, part: Partial<CepPair>) =>
    onChange(value.map((r, j) => (j === idx ? { ...r, ...part } : r)));
  return (
    <div className="space-y-2">
      {value.map((range, idx) => (
        <div key={idx} className="flex items-center gap-2">
          <input
            className={sllFieldCls}
            inputMode="numeric"
            placeholder="CEP inicial"
            aria-label="CEP inicial"
            value={range.from}
            onChange={(e) => patch(idx, { from: maskCepInput(e.target.value) })}
          />
          <span className="text-sm text-[color:var(--sll-b-tx-200)]">até</span>
          <input
            className={sllFieldCls}
            inputMode="numeric"
            placeholder="CEP final (opcional)"
            aria-label="CEP final"
            value={range.to}
            onChange={(e) => patch(idx, { to: maskCepInput(e.target.value) })}
          />
          <button
            type="button"
            aria-label="Remover faixa"
            onClick={() => onChange(value.filter((_, j) => j !== idx))}
            className={removeCls}
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...value, { from: '', to: '' }])}
        className={sllBtnGhost + ' w-full'}
      >
        <Plus size={15} /> {addLabel}
      </button>
    </div>
  );
}

export default function LogisticaConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [rows, setRows] = useState<Row[]>([]);
  const [base, setBase] = useState('[]');
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rev, setRev] = useState(0);
  const bumpDirty = useCallback(() => setRev((v) => v + 1), []);
  const restRef = useRef<SectionSaveHandle | null>(null);
  const pkgRef = useRef<SectionSaveHandle | null>(null);
  const regrasRef = useRef<SectionSaveHandle | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [isNewModal, setIsNewModal] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('aba') as LogisticaTab | null;
  const activeTab: LogisticaTab =
    rawTab && LOGISTICA_TABS.some((t) => t.key === rawTab) ? rawTab : 'fretes';
  const setActiveTab = (tab: LogisticaTab) => {
    const next = new URLSearchParams(searchParams);
    if (tab === 'fretes') next.delete('aba');
    else next.set('aba', tab);
    setSearchParams(next, { replace: true });
  };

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

  const dirty = useMemo(() => JSON.stringify(rows) !== base || !!restRef.current?.isDirty() || !!pkgRef.current?.isDirty() || !!regrasRef.current?.isDirty(), [rows, base, rev]);

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const setRow = (i: number, patch: Partial<Row>) =>
    setRows((p) => p.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const persistOptions = async (targetRows: Row[]) => {
    if (!storeId) return false;
    const seen = new Set<string>();
    const options: ShippingOptionRow[] = [];
    for (const r of targetRows) {
      const label = r.label.trim();
      const v = num(r.value);
      if (!label) { showError('Dê um nome a todas as opções de frete ou remova a linha vazia.'); return false; }
      if (!Number.isFinite(v) || v < 0) { showError(`Valor inválido na opção "${label}".`); return false; }
      if (seen.has(label.toLowerCase())) { showError(`A opção "${label}" está repetida.`); return false; }
      seen.add(label.toLowerCase());

      if (r.scope === 'regions' && r.regions.length === 0) {
        showError(`Selecione ao menos uma região para a opção "${label}".`);
        return false;
      }
      if (r.scope === 'states' && r.states.length === 0) {
        showError(`Selecione ao menos um estado para a opção "${label}".`);
        return false;
      }
      if (r.scope === 'cep_ranges') {
        if (r.cep_ranges.length === 0) {
          showError(`Adicione ao menos uma faixa de CEP para a opção "${label}".`);
          return false;
        }
        for (const range of r.cep_ranges) {
          const err = cepPairError(range);
          if (err) { showError(`Faixa de CEP em "${label}": ${err}.`); return false; }
        }
      }

      for (const range of r.except_cep_ranges) {
        const err = cepPairError(range);
        if (err) { showError(`CEP de exceção em "${label}": ${err}.`); return false; }
      }

      const effectiveStates =
        r.scope === 'regions'
          ? Array.from(new Set(r.regions.flatMap((rk) => MACRO_REGIONS.find((m) => m.key === rk)?.ufs ?? [])))
          : r.scope === 'states'
            ? r.states
            : [];

      options.push({
        id: r.id,
        label,
        value: Math.round(v * 100) / 100,
        active: r.active,
        use_integration_days: r.use_integration_days,
        kind: 'fixed',
        pickup_address: r.is_pickup ? (r.pickup_address.trim() || null) : null,
        pickup_hours: r.is_pickup ? (r.pickup_hours.trim() || null) : null,
        scope: r.scope === 'regions' ? 'states' : r.scope,
        states: effectiveStates,
        cep_ranges: r.scope === 'cep_ranges' ? r.cep_ranges.map(toCepPayload) : [],
        except_states: r.except_states,
        except_cep_ranges: r.except_cep_ranges.map(toCepPayload),
      } as ShippingOptionRow);
    }

    setSaving(true);
    try {
      const saved = await saveShippingOptions(storeId, options);
      apply(saved);
      return true;
    } catch (e) {
      showError((e as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveAll = async () => {
    setSaving(true);
    try {
      const okOpts = await persistOptions(rows);
      if (!okOpts) return;
      const okRest = (await restRef.current?.save()) ?? true;
      if (!okRest) return;
      const okPkg = (await pkgRef.current?.save()) ?? true;
      if (!okPkg) return;
      const okRegras = (await regrasRef.current?.save()) ?? true;
      if (!okRegras) return;
      bumpDirty();
      showSuccess('Alterações de logística salvas.');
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
      <button type="button" disabled={!dirty || saving} onClick={() => void saveAll()} className={sllBtnPrimary}>
        {saving && <Loader2 size={15} className="animate-spin" />}Salvar alterações
      </button>
    </>
  ) : undefined;

  const editingRow = editingIndex !== null ? rows[editingIndex] : null;

  const updateEditingRow = (patch: Partial<Row>) => {
    if (editingIndex === null) return;
    setRow(editingIndex, patch);
  };

  const closeModal = () => {
    if (isNewModal && editingIndex !== null && !rows[editingIndex]?.label.trim()) {
      setRows((p) => p.filter((_, idx) => idx !== editingIndex));
    }
    setEditingIndex(null);
    setIsNewModal(false);
  };

  const confirmModal = async () => {
    const ok = await persistOptions(rows);
    if (ok) {
      showSuccess('Opções de frete salvas.');
      setEditingIndex(null);
      setIsNewModal(false);
    }
  };

  const iconBtn = 'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-b-tx-200)] disabled:cursor-not-allowed disabled:opacity-50';
  const dangerBtn = 'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)] disabled:cursor-not-allowed disabled:opacity-50';
  const innerCardCls = 'rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3';

  return (
    <div className="space-y-4">
      <SllPageHeader
        title="Logística"
        actions={actions}
      />
      {/* ponto5-logistica-guia */}
      <div className="rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] p-4 text-xs text-[color:var(--sll-muted)]">
        <p className="font-bold text-[color:var(--sll-text)]">Como configurar suas entregas em 2 passos</p>
        <p className="mt-1">
          <strong>1. Transportadoras e fretes:</strong> conecte uma integradora (ex.: Melhor Envio, SuperFrete ou Frenet) na aba <strong>Integrações</strong> ou cadastre um frete fixo abaixo.
        </p>
        <p className="mt-1">
          <strong>2. Retirada no local:</strong> marque a opção de retirada para clientes que buscam na loja — pedidos de retirada não cobram frete e não geram etiqueta de envio.
        </p>
      </div>

      {!canEdit && <p className={noticeCls}>Só o dono e os administradores alteram a logística.</p>}

      <div className="flex flex-wrap gap-2">
        {LOGISTICA_TABS.map((t) => {
          const Icon = t.icon;
          const on = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={cn(
                'inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all',
                on
                  ? 'bg-[color:var(--sll-b-brand)] text-[color:var(--sll-on-primary)] shadow-sm'
                  : 'border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] text-[color:var(--sll-text-muted)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-text)]',
              )}
            >
              <Icon size={16} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* ABA 1: FRETES */}
      <div className={activeTab === 'fretes' ? 'space-y-4' : 'hidden'}>
      <section className={cardCls}>
        <h3 className="sll-card-title">Frete fixo</h3>
        <p className="sll-caption mb-3 mt-1">Cadastre opções de frete com valor fixo. O valor é livre e pode ser 0 para retirada.</p>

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
                  onClick={() => { setIsNewModal(false); setEditingIndex(i); }}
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
            onClick={() => {
              const nextIdx = rows.length;
              setRows((p) => [...p, {
                id: null,
                label: '',
                value: '',
                active: true,
                use_integration_days: false,
                scope: 'all',
                regions: [],
                states: [],
                cep_ranges: [],
                except_states: [],
                except_cep_ranges: [],
                is_pickup: false,
                pickup_address: '',
                pickup_hours: '',
              }]);
              setIsNewModal(true);
              setEditingIndex(nextIdx);
            }}
          >
            <Plus size={15} /> Adicionar frete
          </button>
        )}
      </section>


      {storeId && <FretePlanilhaCard storeId={storeId} canEdit={canEdit} />}

      {storeId && <FreteGratisCard storeId={storeId} canEdit={canEdit} />}
      </div>

      {/* ABA 2: INTEGRAÇÕES */}
      <div className={activeTab === 'integracoes' ? 'space-y-4' : 'hidden'}>
        {storeId && <MelhorEnvioCard storeId={storeId} canEdit={canEdit} />}
      </div>

      {/* ABA 3: VÍNCULOS (EXPEDIÇÃO) */}
      <div className={activeTab === 'vinculos' ? 'space-y-4' : 'hidden'}>
        {storeId && <FretesVinculosCard storeId={storeId} canEdit={canEdit} />}
      </div>

      <div className={activeTab === 'rastreamento' ? 'space-y-4' : 'hidden'}>
        {storeId && <RastreamentoLinksCard storeId={storeId} canEdit={canEdit} />}
      </div>

      {/* ABA 4: REGRAS E RESTRIÇÕES */}
      <div className={activeTab === 'regras' ? 'space-y-4' : 'hidden'}>
        {storeId && (
          <div className="grid items-stretch gap-4 md:grid-cols-2">
            <PackageDefaultsCard ref={pkgRef} storeId={storeId} canEdit={canEdit} onDirtyChange={bumpDirty} />
            <FreteRegrasGeraisCard ref={regrasRef} storeId={storeId} canEdit={canEdit} onDirtyChange={bumpDirty} />
          </div>
        )}
        {storeId && <FreteRestricoesCard ref={restRef} storeId={storeId} canEdit={canEdit} onDirtyChange={bumpDirty} />}
      </div>

      {/* ABA 5: TROCAS E DEVOLUÇÕES */}
      <div className={activeTab === 'reverso' ? 'space-y-4' : 'hidden'}>
        {storeId && <FreteReversoConfigCard storeId={storeId} canEdit={canEdit} />}
      </div>

      {editingRow && (
        <SllModal
          open
          onOpenChange={(v) => { if (!v) closeModal(); }}
          title={isNewModal ? 'Novo frete' : (editingRow.label.trim() || 'Editar frete')}
          size="lg"
          footer={(
            <div className="flex items-center justify-end gap-2">
              <button type="button" disabled={saving} onClick={closeModal} className={sllBtnGhost}>Cancelar</button>
              <button type="button" disabled={saving} onClick={() => void confirmModal()} className={sllBtnPrimary}>
                {saving && <Loader2 size={15} className="animate-spin" />}Salvar frete
              </button>
            </div>
          )}
        >
          <div className="space-y-4">
            <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
              <h3 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">Dados do frete</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <SllField label="Nome do frete *">
                  <input
                    className={sllFieldCls}
                    placeholder="Ex.: Entrega padrão"
                    value={editingRow.label}
                    onChange={(e) => updateEditingRow({ label: e.target.value })}
                  />
                </SllField>
                <SllField label="Valor fixo (R$) *">
                  <input
                    className={sllFieldCls}
                    inputMode="decimal"
                    placeholder="0,00"
                    value={editingRow.value}
                    onChange={(e) => updateEditingRow({ value: e.target.value })}
                  />
                </SllField>
              </div>

              <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3 text-sm text-[color:var(--sll-b-tx-100)]">
                <input
                  type="checkbox"
                  className={checkCls + ' mt-0.5'}
                  checked={editingRow.use_integration_days}
                  onChange={(e) => updateEditingRow({ use_integration_days: e.target.checked })}
                />
                <span>
                  <strong className="block font-semibold">Usar prazo de entrega da integração</strong>
                  <span className="sll-caption block">
                    Mantém o valor fixo definido acima, mas exibe na cotação o prazo estimado calculado pela integração ativa do lojista.
                  </span>
                </span>
              </label>
            </section>

            <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
              <h3 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">Região de atuação</h3>
              <SllField label="Abrangência">
                <select
                  className={sllFieldCls + ' cursor-pointer'}
                  value={editingRow.scope}
                  onChange={(e) => updateEditingRow({ scope: e.target.value as RegionScope })}
                >
                  <option value="all">Todo o Brasil</option>
                  <option value="regions">Apenas regiões selecionadas</option>
                  <option value="states">Apenas estados selecionados</option>
                  <option value="cep_ranges">Apenas faixas de CEP</option>
                </select>
              </SllField>

              {editingRow.scope === 'regions' && (
                <div className={innerCardCls + ' mt-3'}>
                  <p className="sll-caption mb-2.5">Marque as regiões atendidas por esta opção:</p>
                  <div className="flex flex-wrap gap-2.5">
                    {MACRO_REGIONS.map((reg) => (
                      <label
                        key={reg.key}
                        className="flex cursor-pointer items-center gap-2 rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3 py-1.5 text-sm font-medium text-[color:var(--sll-b-tx-100)]"
                      >
                        <input
                          type="checkbox"
                          className={checkCls}
                          checked={editingRow.regions.includes(reg.key)}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...editingRow.regions, reg.key]
                              : editingRow.regions.filter((k) => k !== reg.key);
                            updateEditingRow({ regions: next });
                          }}
                        />
                        {reg.label}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {editingRow.scope === 'states' && (
                <div className={innerCardCls + ' mt-3'}>
                  <p className="sll-caption mb-2">Marque os estados atendidos por esta opção:</p>
                  <div className="grid grid-cols-5 gap-2 sm:grid-cols-9">
                    {BR_STATES.map((st) => (
                      <label key={st} className="flex cursor-pointer items-center gap-1 text-sm text-[color:var(--sll-b-tx-200)]">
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
                <div className={innerCardCls + ' mt-3'}>
                  <p className="sll-caption mb-2">Informe o CEP inicial e o final de cada faixa, com ou sem traço. Deixe o final vazio para um CEP único.</p>
                  <CepRangeEditor
                    value={editingRow.cep_ranges}
                    onChange={(next) => updateEditingRow({ cep_ranges: next })}
                    addLabel="Adicionar faixa de CEP"
                    removeCls={dangerBtn}
                  />
                </div>
              )}
            </section>

            <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
              <h3 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">Não atende em (exceções)</h3>

              <div className="mb-3">
                <p className="sll-caption mb-2">Estados de exceção (mesmo dentro da região de atuação):</p>
                <div className="grid grid-cols-5 gap-2 sm:grid-cols-9">
                  {BR_STATES.map((st) => (
                    <label key={st} className="flex cursor-pointer items-center gap-1 text-sm text-[color:var(--sll-b-tx-200)]">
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
                <p className="sll-caption mb-2">CEPs de exceção (inicial e final, com ou sem traço; final vazio = CEP único):</p>
                <CepRangeEditor
                  value={editingRow.except_cep_ranges}
                  onChange={(next) => updateEditingRow({ except_cep_ranges: next })}
                  addLabel="Adicionar CEP de exceção"
                  removeCls={dangerBtn}
                />
              </div>
            </section>

            <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
              <label className="flex cursor-pointer items-start gap-2.5 text-sm text-[color:var(--sll-b-tx-100)]">
                <input
                  type="checkbox"
                  className={checkCls + ' mt-0.5'}
                  checked={editingRow.is_pickup}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    updateEditingRow({
                      is_pickup: checked,
                      ...(checked
                        ? (!editingRow.value.trim() ? { value: '0,00' } : {})
                        : { pickup_address: '', pickup_hours: '' }),
                    });
                  }}
                />
                <span>
                  <strong className="block font-semibold">Este frete é para retirada na loja</strong>
                  <span className="sll-caption block">
                    Exibe o endereço e os horários de retirada para o cliente na cotação.
                  </span>
                </span>
              </label>

              {editingRow.is_pickup && (
                <div className="mt-3">
                  <PickupDetailsSection
                    storeId={storeId}
                    address={editingRow.pickup_address}
                    hours={editingRow.pickup_hours}
                    onChangeAddress={(val) => updateEditingRow({ pickup_address: val })}
                    onChangeHours={(val) => updateEditingRow({ pickup_hours: val })}
                  />
                </div>
              )}
            </section>
          </div>
        </SllModal>
      )}
    </div>
  );
}


