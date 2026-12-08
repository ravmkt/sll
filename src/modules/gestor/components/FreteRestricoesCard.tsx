import { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from 'react';
import { Loader2, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost } from '@/components/sll/SllModal';
import { showError } from '@/utils/toast';
import { getShippingSettings, saveShippingSettings } from '../services/logisticaFrete';
import type { CepRange, RegionKey } from '../services/logisticaFrete';
import type { SectionSaveHandle } from './PackageDefaultsCard';

type Props = { storeId: string; canEdit: boolean; onDirtyChange?: () => void };
type TabKey = 'region' | 'state' | 'cep';

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const boxCls = 'rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3.5';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';

const pillCls = (on: boolean) =>
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition ' +
  (on
    ? 'bg-[color:var(--sll-b-brand)] text-white'
    : 'border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-bg-0)] text-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]');

const REGIONS: { key: RegionKey; label: string }[] = [
  { key: 'norte', label: 'Norte' },
  { key: 'nordeste', label: 'Nordeste' },
  { key: 'centro_oeste', label: 'Centro-Oeste' },
  { key: 'sudeste', label: 'Sudeste' },
  { key: 'sul', label: 'Sul' },
];

const ALL_UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

const onlyDigits = (s: string) => s.replace(/\D/g, '').slice(0, 8);
const maskCep = (s: string) => {
  const d = onlyDigits(s);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

const FreteRestricoesCard = forwardRef<SectionSaveHandle, Props>(function FreteRestricoesCard(
  { storeId, canEdit, onDirtyChange },
  ref,
) {
  const [tab, setTab] = useState<TabKey>('region');
  const [blockedRegions, setBlockedRegions] = useState<RegionKey[]>([]);
  const [blockedStates, setBlockedStates] = useState<string[]>([]);
  const [blockedCeps, setBlockedCeps] = useState<{ from: string; to: string }[]>([]);
  const [blockMessage, setBlockMessage] = useState('');
  const [baseStr, setBaseStr] = useState('');

  const [editable, setEditable] = useState(canEdit);
  const [loading, setLoading] = useState(true);

  const snapshot = useCallback(
    (regs: RegionKey[], sts: string[], ceps: { from: string; to: string }[], msg: string) =>
      JSON.stringify({ regs, sts, ceps, msg }),
    [],
  );

  const load = useCallback(async () => {
    try {
      const s = await getShippingSettings(storeId);
      const regs = Array.isArray(s.blocked_regions) ? s.blocked_regions : [];
      const sts = Array.isArray(s.blocked_states) ? s.blocked_states : [];
      const ceps = (s.blocked_cep_ranges ?? []).map((c) => ({
        from: maskCep(String(c.from ?? '')),
        to: maskCep(String(c.to ?? '')),
      }));
      const msg = s.block_message ?? '';
      setBlockedRegions(regs);
      setBlockedStates(sts);
      setBlockedCeps(ceps);
      setBlockMessage(msg);
      setBaseStr(snapshot(regs, sts, ceps, msg));
      setEditable(canEdit && s.can_edit);

      if (regs.length > 0) setTab('region');
      else if (sts.length > 0) setTab('state');
      else if (ceps.length > 0) setTab('cep');
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar restrições.');
    } finally {
      setLoading(false);
    }
  }, [storeId, canEdit, snapshot]);

  useEffect(() => { void load(); }, [load]);

  const isDirty = () =>
    !loading && editable && snapshot(blockedRegions, blockedStates, blockedCeps, blockMessage) !== baseStr;

  const toggleRegion = (key: RegionKey) => {
    setBlockedRegions((prev) =>
      prev.includes(key) ? prev.filter((r) => r !== key) : [...prev, key],
    );
    onDirtyChange?.();
  };

  const toggleState = (uf: string) => {
    setBlockedStates((prev) =>
      prev.includes(uf) ? prev.filter((u) => u !== uf) : [...prev, uf],
    );
    onDirtyChange?.();
  };

  const save = async (): Promise<boolean> => {
    if (!isDirty()) return true;
    const cepRanges: CepRange[] = [];
    for (const c of blockedCeps) {
      const a = onlyDigits(c.from);
      const b = onlyDigits(c.to);
      if (!a && !b) continue;
      if (a.length !== 8 || (b !== '' && b.length !== 8)) {
        showError('Restrições: faixa de CEP inválida (informe 8 dígitos).');
        return false;
      }
      const finalTo = b || a;
      if (Number(a) > Number(finalTo)) {
        showError('Restrições: CEP inicial não pode ser maior que o CEP final.');
        return false;
      }
      cepRanges.push({ from: a, to: finalTo });
    }

    try {
      const latest = await getShippingSettings(storeId);
      const saved = await saveShippingSettings(storeId, {
        handling_days: latest.handling_days,
        round_up: latest.round_up,
        sort_by: latest.sort_by,
        blocked_regions: blockedRegions,
        blocked_states: blockedStates,
        blocked_cep_ranges: cepRanges,
        block_message: blockMessage.trim(),
      });
      const regs = Array.isArray(saved.blocked_regions) ? saved.blocked_regions : [];
      const sts = Array.isArray(saved.blocked_states) ? saved.blocked_states : [];
      const ceps = saved.blocked_cep_ranges.map((c) => ({ from: maskCep(c.from), to: maskCep(c.to) }));
      const msg = saved.block_message ?? '';
      setBlockedRegions(regs);
      setBlockedStates(sts);
      setBlockedCeps(ceps);
      setBlockMessage(msg);
      setBaseStr(snapshot(regs, sts, ceps, msg));
      return true;
    } catch (e) {
      showError((e as Error).message);
      return false;
    }
  };

  useImperativeHandle(ref, () => ({ isDirty, save }));

  const validCepCount = blockedCeps.filter((c) => onlyDigits(c.from).length === 8).length;

  return (
    <section className={cardCls}>
      <div>
        <div className="flex items-center gap-2">
          <ShieldAlert size={18} className="text-[color:var(--sll-b-brand)]" />
          <h3 className="sll-card-title">Restrições</h3>
        </div>
        <p className="sll-caption mt-1">
          Bloqueie entregas por região, estado ou faixa de CEP. Escolha abaixo o critério que deseja configurar.
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-6">
          <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={pillCls(tab === 'region')} onClick={() => setTab('region')}>
              Por região{blockedRegions.length > 0 ? ` (${blockedRegions.length})` : ''}
            </button>
            <button type="button" className={pillCls(tab === 'state')} onClick={() => setTab('state')}>
              Por estado (UF){blockedStates.length > 0 ? ` (${blockedStates.length})` : ''}
            </button>
            <button type="button" className={pillCls(tab === 'cep')} onClick={() => setTab('cep')}>
              Por faixa de CEP{validCepCount > 0 ? ` (${validCepCount})` : ''}
            </button>
          </div>

          {tab === 'region' && (
            <div className={boxCls}>
              <p className="sll-caption mb-2.5">
                Marque as macrorregiões onde a loja <b>não</b> realiza entregas:
              </p>
              <div className="flex flex-wrap gap-2.5">
                {REGIONS.map((reg) => (
                  <label
                    key={reg.key}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3 py-1.5 text-sm font-medium text-[color:var(--sll-b-tx-100)]"
                  >
                    <input
                      type="checkbox"
                      className={checkCls}
                      disabled={!editable}
                      checked={(blockedRegions ?? []).includes(reg.key)}
                      onChange={() => toggleRegion(reg.key)}
                    />
                    {reg.label}
                  </label>
                ))}
              </div>
            </div>
          )}

          {tab === 'state' && (
            <div className={boxCls}>
              <p className="sll-caption mb-2.5">
                Marque os estados (UF) onde nenhum frete será oferecido:
              </p>
              <div className="grid grid-cols-5 gap-2 sm:grid-cols-9">
                {ALL_UFS.map((uf) => (
                  <label
                    key={uf}
                    className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-2 py-1 text-xs font-semibold text-[color:var(--sll-b-tx-100)]"
                  >
                    <input
                      type="checkbox"
                      className={checkCls}
                      disabled={!editable}
                      checked={(blockedStates ?? []).includes(uf)}
                      onChange={() => toggleState(uf)}
                    />
                    {uf}
                  </label>
                ))}
              </div>
            </div>
          )}

          {tab === 'cep' && (
            <div className={boxCls}>
              <p className="sll-caption mb-2.5">
                Informe faixas de CEP bloqueadas (deixe o CEP final vazio para bloquear um CEP único):
              </p>
              <div className="space-y-2">
                {blockedCeps.map((range, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      className={sllFieldCls}
                      inputMode="numeric"
                      disabled={!editable}
                      placeholder="CEP inicial"
                      value={range.from}
                      onChange={(e) => {
                        setBlockedCeps((prev) =>
                          prev.map((r, j) => (j === idx ? { ...r, from: maskCep(e.target.value) } : r)),
                        );
                        onDirtyChange?.();
                      }}
                    />
                    <span className="text-sm text-[color:var(--sll-text-muted)]">até</span>
                    <input
                      className={sllFieldCls}
                      inputMode="numeric"
                      disabled={!editable}
                      placeholder="CEP final (opcional)"
                      value={range.to}
                      onChange={(e) => {
                        setBlockedCeps((prev) =>
                          prev.map((r, j) => (j === idx ? { ...r, to: maskCep(e.target.value) } : r)),
                        );
                        onDirtyChange?.();
                      }}
                    />
                    {editable && (
                      <button
                        type="button"
                        title="Remover faixa"
                        onClick={() => {
                          setBlockedCeps((prev) => prev.filter((_, j) => j !== idx));
                          onDirtyChange?.();
                        }}
                        className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-text-muted)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)]"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {editable && (
                <button
                  type="button"
                  onClick={() => {
                    setBlockedCeps((prev) => [...prev, { from: '', to: '' }]);
                    onDirtyChange?.();
                  }}
                  className={sllBtnGhost + ' mt-2.5'}
                >
                  <Plus size={15} /> Adicionar faixa de CEP bloqueada
                </button>
              )}
            </div>
          )}

          <label className="block space-y-1 pt-0.5">
            <span className="sll-caption">Mensagem exibida quando o destino estiver restrito (opcional)</span>
            <input
              className={sllFieldCls}
              disabled={!editable}
              placeholder="Ex.: Não realizamos entregas para este CEP / região."
              value={blockMessage}
              onChange={(e) => {
                setBlockMessage(e.target.value);
                onDirtyChange?.();
              }}
            />
          </label>
        </div>
      )}
    </section>
  );
});

export default FreteRestricoesCard;