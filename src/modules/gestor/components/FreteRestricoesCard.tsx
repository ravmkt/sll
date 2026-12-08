import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { getShippingSettings, saveShippingSettings } from '../services/logisticaFrete';
import type { CepRange, RegionKey } from '../services/logisticaFrete';

type Props = { storeId: string; canEdit: boolean };

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const boxCls = 'rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3.5';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';

const REGIONS: { key: RegionKey; label: string; ufs: string[] }[] = [
  { key: 'norte', label: 'Norte', ufs: ['AC', 'AP', 'AM', 'PA', 'RO', 'RR', 'TO'] },
  { key: 'nordeste', label: 'Nordeste', ufs: ['AL', 'BA', 'CE', 'MA', 'PB', 'PE', 'PI', 'RN', 'SE'] },
  { key: 'centro_oeste', label: 'Centro-Oeste', ufs: ['DF', 'GO', 'MT', 'MS'] },
  { key: 'sudeste', label: 'Sudeste', ufs: ['ES', 'MG', 'RJ', 'SP'] },
  { key: 'sul', label: 'Sul', ufs: ['PR', 'RS', 'SC'] },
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

export default function FreteRestricoesCard({ storeId, canEdit }: Props) {
  const [blockedRegions, setBlockedRegions] = useState<RegionKey[]>([]);
  const [blockedStates, setBlockedStates] = useState<string[]>([]);
  const [blockedCeps, setBlockedCeps] = useState<{ from: string; to: string }[]>([]);
  const [blockMessage, setBlockMessage] = useState('');

  const [handlingDays, setHandlingDays] = useState('0');
  const [roundUp, setRoundUp] = useState(false);
  const [sortBy, setSortBy] = useState<'price' | 'days' | 'manual'>('price');

  const [editable, setEditable] = useState(canEdit);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = await getShippingSettings(storeId);
      setBlockedRegions(Array.isArray(s.blocked_regions) ? s.blocked_regions : []);
      setBlockedStates(Array.isArray(s.blocked_states) ? s.blocked_states : []);
      setBlockedCeps(
        (s.blocked_cep_ranges ?? []).map((c) => ({
          from: maskCep(String(c.from ?? '')),
          to: maskCep(String(c.to ?? '')),
        })),
      );
      setBlockMessage(s.block_message ?? '');
      setHandlingDays(String(s.handling_days));
      setRoundUp(s.round_up);
      setSortBy(s.sort_by);
      setEditable(canEdit && s.can_edit);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar restrições.');
    } finally {
      setLoading(false);
    }
  }, [storeId, canEdit]);

  useEffect(() => { void load(); }, [load]);

  const toggleRegion = (key: RegionKey) => {
    setBlockedRegions((prev) =>
      prev.includes(key) ? prev.filter((r) => r !== key) : [...prev, key],
    );
  };

  const toggleState = (uf: string) => {
    setBlockedStates((prev) =>
      prev.includes(uf) ? prev.filter((u) => u !== uf) : [...prev, uf],
    );
  };

  const save = async () => {
    const days = Number(handlingDays);
    if (!Number.isInteger(days) || days < 0 || days > 60) {
      showError('O prazo de manuseio deve ficar entre 0 e 60 dias.');
      return;
    }

    const cepRanges: CepRange[] = [];
    for (const c of blockedCeps) {
      const a = onlyDigits(c.from);
      const b = onlyDigits(c.to);
      if (!a && !b) continue;
      if (a.length !== 8 || (b !== '' && b.length !== 8)) {
        showError('Faixa de CEP inválida: informe 8 dígitos.');
        return;
      }
      const finalTo = b || a;
      if (Number(a) > Number(finalTo)) {
        showError('CEP inicial não pode ser maior que o CEP final.');
        return;
      }
      cepRanges.push({ from: a, to: finalTo });
    }

    setSaving(true);
    try {
      const saved = await saveShippingSettings(storeId, {
        handling_days: days,
        round_up: roundUp,
        sort_by: sortBy,
        blocked_regions: blockedRegions,
        blocked_states: blockedStates,
        blocked_cep_ranges: cepRanges,
        block_message: blockMessage.trim(),
      });
      setBlockedRegions(Array.isArray(saved.blocked_regions) ? saved.blocked_regions : []);
      setBlockedStates(Array.isArray(saved.blocked_states) ? saved.blocked_states : []);
      setBlockedCeps(saved.blocked_cep_ranges.map((c) => ({ from: maskCep(c.from), to: maskCep(c.to) })));
      setBlockMessage(saved.block_message);
      showSuccess('Restrições de entrega salvas.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={cardCls}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ShieldAlert size={18} className="text-[color:var(--sll-b-brand)]" />
            <h3 className="sll-card-title">Restrições</h3>
          </div>
          <p className="sll-caption mt-1">
            Bloqueie entregas para determinadas regiões, estados ou faixas de CEP e defina regras gerais da cotação.
          </p>
        </div>
        {editable && (
          <button type="button" disabled={saving || loading} onClick={() => void save()} className={sllBtnPrimary}>
            {saving && <Loader2 size={15} className="animate-spin" />}Salvar restrições
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-6">
          <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {/* 1. Bloqueio por Regiao */}
          <div className={boxCls}>
            <h4 className="mb-1 text-xs font-bold uppercase tracking-wider text-[color:var(--sll-b-tx-100)]">
              Não entregar nas regiões
            </h4>
            <p className="sll-caption mb-3">
              Marque as macrorregiões onde a loja não realiza entregas.
            </p>
            <div className="flex flex-wrap gap-3">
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

          {/* 2. Bloqueio por Estado (UF) */}
          <div className={boxCls}>
            <h4 className="mb-1 text-xs font-bold uppercase tracking-wider text-[color:var(--sll-b-tx-100)]">
              Não entregar nos estados (UF)
            </h4>
            <p className="sll-caption mb-3">
              Selecione estados específicos onde nenhum frete será oferecido.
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

          {/* 3. Bloqueio por Faixa de CEP */}
          <div className={boxCls}>
            <h4 className="mb-1 text-xs font-bold uppercase tracking-wider text-[color:var(--sll-b-tx-100)]">
              Não entregar nas faixas de CEP
            </h4>
            <p className="sll-caption mb-3">
              Informe faixas de CEP restritas (ex.: áreas rurais ou de risco). Deixe o CEP final vazio para bloquear um CEP único.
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
                    onChange={(e) =>
                      setBlockedCeps((prev) =>
                        prev.map((r, j) => (j === idx ? { ...r, from: maskCep(e.target.value) } : r)),
                      )
                    }
                  />
                  <span className="text-sm text-[color:var(--sll-text-muted)]">até</span>
                  <input
                    className={sllFieldCls}
                    inputMode="numeric"
                    disabled={!editable}
                    placeholder="CEP final (opcional)"
                    value={range.to}
                    onChange={(e) =>
                      setBlockedCeps((prev) =>
                        prev.map((r, j) => (j === idx ? { ...r, to: maskCep(e.target.value) } : r)),
                      )
                    }
                  />
                  {editable && (
                    <button
                      type="button"
                      title="Remover faixa"
                      onClick={() => setBlockedCeps((prev) => prev.filter((_, j) => j !== idx))}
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
                onClick={() => setBlockedCeps((prev) => [...prev, { from: '', to: '' }])}
                className={sllBtnGhost + ' mt-2.5'}
              >
                <Plus size={15} /> Adicionar faixa de CEP bloqueada
              </button>
            )}

            <label className="mt-3 block space-y-1">
              <span className="sll-caption">Mensagem exibida quando o destino estiver restrito (opcional)</span>
              <input
                className={sllFieldCls}
                disabled={!editable}
                placeholder="Ex.: Não realizamos entregas para este CEP / região."
                value={blockMessage}
                onChange={(e) => setBlockMessage(e.target.value)}
              />
            </label>
          </div>

          {/* 4. Regras gerais de cotacao */}
          <div className="grid gap-4 pt-1 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="sll-caption">Prazo adicional de manuseio / expedição (dias)</span>
              <input
                type="number"
                min={0}
                max={60}
                disabled={!editable}
                className={sllFieldCls}
                value={handlingDays}
                onChange={(e) => setHandlingDays(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="sll-caption">Ordenar opções na cotação por</span>
              <select
                disabled={!editable}
                className={sllFieldCls + ' cursor-pointer'}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'price' | 'days' | 'manual')}
              >
                <option value="price">Menor preço primeiro</option>
                <option value="days">Menor prazo de entrega</option>
                <option value="manual">Ordem de cadastro</option>
              </select>
            </label>

            <label className="flex items-center gap-2 text-sm text-[color:var(--sll-b-tx-200)] sm:col-span-2">
              <input
                type="checkbox"
                className={checkCls}
                disabled={!editable}
                checked={roundUp}
                onChange={(e) => setRoundUp(e.target.checked)}
              />
              Arredondar valores de frete cotados para cima (próximo real inteiro)
            </label>
          </div>
        </div>
      )}
    </section>
  );
}