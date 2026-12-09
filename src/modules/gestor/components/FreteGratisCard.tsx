import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Gift, Loader2, MapPin, Plus, Settings2, Trash2 } from 'lucide-react';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import {
  listFreeShippingRules, listShippingOptions, listShippingTables, saveFreeShippingRules,
} from '../services/logisticaFrete';
import type { CepRange, FreeShippingRule } from '../services/logisticaFrete';
import { getShippingCatalog } from '../services/fretesCatalogo';

type Props = { storeId: string; canEdit: boolean };

type RegionKey = 'norte' | 'nordeste' | 'centro_oeste' | 'sudeste' | 'sul';

type StateInfo = { uf: string; name: string };

const REGIONS: { key: RegionKey; title: string; states: StateInfo[] }[] = [
  {
    key: 'norte',
    title: 'Norte',
    states: [
      { uf: 'AC', name: 'Acre' },
      { uf: 'AP', name: 'Amapá' },
      { uf: 'AM', name: 'Amazonas' },
      { uf: 'PA', name: 'Pará' },
      { uf: 'RO', name: 'Rondônia' },
      { uf: 'RR', name: 'Roraima' },
      { uf: 'TO', name: 'Tocantins' },
    ],
  },
  {
    key: 'nordeste',
    title: 'Nordeste',
    states: [
      { uf: 'AL', name: 'Alagoas' },
      { uf: 'BA', name: 'Bahia' },
      { uf: 'CE', name: 'Ceará' },
      { uf: 'MA', name: 'Maranhão' },
      { uf: 'PB', name: 'Paraíba' },
      { uf: 'PE', name: 'Pernambuco' },
      { uf: 'PI', name: 'Piauí' },
      { uf: 'RN', name: 'Rio Grande do Norte' },
      { uf: 'SE', name: 'Sergipe' },
    ],
  },
  {
    key: 'centro_oeste',
    title: 'Centro-Oeste',
    states: [
      { uf: 'DF', name: 'Distrito Federal' },
      { uf: 'GO', name: 'Goiás' },
      { uf: 'MT', name: 'Mato Grosso' },
      { uf: 'MS', name: 'Mato Grosso do Sul' },
    ],
  },
  {
    key: 'sudeste',
    title: 'Sudeste',
    states: [
      { uf: 'ES', name: 'Espírito Santo' },
      { uf: 'MG', name: 'Minas Gerais' },
      { uf: 'RJ', name: 'Rio de Janeiro' },
      { uf: 'SP', name: 'São Paulo' },
    ],
  },
  {
    key: 'sul',
    title: 'Sul',
    states: [
      { uf: 'PR', name: 'Paraná' },
      { uf: 'RS', name: 'Rio Grande do Sul' },
      { uf: 'SC', name: 'Santa Catarina' },
    ],
  },
];

type StateRuleForm = {
  id: string | null;
  enabled: boolean;
  minOrder: string;
  serviceId: string;
  cepRanges: { from: string; to: string }[];
};

type ServiceOption = { id: string; label: string };

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';

const onlyDigits = (s: string) => s.replace(/\D/g, '').slice(0, 8);
const maskCep = (s: string) => {
  const d = onlyDigits(s);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};
const moneyStr = (n: number) => n.toFixed(2).replace('.', ',');
const parseMoney = (s: string): number => {
  const clean = s.trim().replace(/\./g, '').replace(',', '.');
  if (!clean) return 0;
  const v = Number(clean);
  return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : NaN;
};

const ALL_STATES = REGIONS.flatMap((r) => r.states);

const emptyStateForm = (): StateRuleForm => ({
  id: null,
  enabled: false,
  minOrder: '0,00',
  serviceId: '',
  cepRanges: [],
});

const closedRegions = (): Record<RegionKey, boolean> => ({
  norte: false,
  nordeste: false,
  centro_oeste: false,
  sudeste: false,
  sul: false,
});

export default function FreteGratisCard({ storeId, canEdit }: Props) {
  const [byUf, setByUf] = useState<Record<string, StateRuleForm>>(() =>
    Object.fromEntries(ALL_STATES.map((s) => [s.uf, emptyStateForm()])),
  );
  const [baseSnapshot, setBaseSnapshot] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [openRegions, setOpenRegions] = useState<Record<RegionKey, boolean>>(closedRegions);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [editable, setEditable] = useState(canEdit);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cepModalUf, setCepModalUf] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [freeRes, optRes, tblRes, catRes] = await Promise.all([
        listFreeShippingRules(storeId),
        listShippingOptions(storeId).catch(() => null),
        listShippingTables(storeId).catch(() => null),
        getShippingCatalog(storeId).catch(() => null),
      ]);

      const svcMap = new Map<string, string>();
      for (const o of optRes?.options ?? []) {
        if (o.id) svcMap.set(o.id, `Frete fixo · ${o.label}`);
      }
      for (const t of tblRes?.tables ?? []) {
        if (t.id) svcMap.set(t.id, `Planilha · ${t.name}`);
      }
      for (const m of catRes?.methods ?? []) {
        if (m.active && m.name) {
          svcMap.set(`name:${m.name.toLowerCase()}`, `Integração · ${m.name}`);
        }
      }
      // Servicos padrao das integracoes (Melhor Envio / transportadoras)
      const builtInIntegrations = [
        'J&T Express',
        'Jadlog .Com',
        'Jadlog .Package',
        'Correios PAC',
        'Correios SEDEX',
        'Loggi Express',
        'Azul Cargo',
      ];
      for (const label of builtInIntegrations) {
        const key = `name:${label.toLowerCase()}`;
        if (!svcMap.has(key)) svcMap.set(key, `Integração · ${label}`);
      }
      setServices(Array.from(svcMap.entries()).map(([id, label]) => ({ id, label })));

      const map: Record<string, StateRuleForm> = Object.fromEntries(
        ALL_STATES.map((s) => [s.uf, emptyStateForm()]),
      );

      for (const r of freeRes.rules) {
        const ufs = r.states.length > 0 ? r.states : ALL_STATES.map((s) => s.uf);
        for (const uf of ufs) {
          if (!map[uf]) continue;
          map[uf] = {
            id: r.states.length === 1 ? r.id : null,
            enabled: r.active,
            minOrder: moneyStr(r.min_order),
            serviceId: r.service_match || r.option_ids[0] || '',
            cepRanges: (r.cep_ranges ?? []).map((c) => ({
              from: maskCep(String(c.from ?? '')),
              to: maskCep(String(c.to ?? '')),
            })),
          };
        }
      }

      setByUf(map);
      setBaseSnapshot(JSON.stringify(map));
      setEditable(canEdit && freeRes.can_edit);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar regras de frete grátis.');
    } finally {
      setLoading(false);
    }
  }, [storeId, canEdit]);

  useEffect(() => { void load(); }, [load]);

  const dirty = useMemo(() => JSON.stringify(byUf) !== baseSnapshot, [byUf, baseSnapshot]);

  const activeUfs = useMemo(
    () => ALL_STATES.filter((s) => byUf[s.uf]?.enabled).map((s) => s.uf),
    [byUf],
  );

  const openModal = () => {
    setOpenRegions(closedRegions());
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    if (dirty && baseSnapshot) {
      setByUf(JSON.parse(baseSnapshot) as Record<string, StateRuleForm>);
    }
    setModalOpen(false);
  };

  const patchUf = (uf: string, patch: Partial<StateRuleForm>) =>
    setByUf((prev) => ({ ...prev, [uf]: { ...prev[uf], ...patch } }));

  const toggleRegion = (key: RegionKey) =>
    setOpenRegions((prev) => ({ ...prev, [key]: !prev[key] }));

  const toggleRegionAllStates = (reg: typeof REGIONS[number], nextEnabled: boolean) => {
    setByUf((prev) => {
      const next = { ...prev };
      for (const s of reg.states) {
        next[s.uf] = { ...next[s.uf], enabled: nextEnabled };
      }
      return next;
    });
    if (nextEnabled) {
      setOpenRegions((prev) => ({ ...prev, [reg.key]: true }));
    }
  };

  const replicateFirstInRegion = (reg: typeof REGIONS[number]) => {
    const firstEnabled = reg.states.find((s) => byUf[s.uf]?.enabled) ?? reg.states[0];
    const source = byUf[firstEnabled.uf];
    if (!source) return;
    setByUf((prev) => {
      const next = { ...prev };
      for (const s of reg.states) {
        next[s.uf] = {
          ...next[s.uf],
          enabled: true,
          minOrder: source.minOrder,
          serviceId: source.serviceId,
        };
      }
      return next;
    });
    showSuccess(`Valores replicados para toda a região ${reg.title}.`);
  };

  const save = async () => {
    const rulesToSave: FreeShippingRule[] = [];

    for (const st of ALL_STATES) {
      const f = byUf[st.uf];
      if (!f || (!f.enabled && !f.id && parseMoney(f.minOrder) === 0 && f.cepRanges.length === 0)) {
        continue;
      }
      const min = parseMoney(f.minOrder);
      if (!Number.isFinite(min) || min < 0) {
        showError(`Valor de compra mínima inválido em ${st.name} (${st.uf}).`);
        return;
      }

      const cepRanges: CepRange[] = [];
      for (const c of f.cepRanges) {
        const a = onlyDigits(c.from);
        const b = onlyDigits(c.to);
        if (!a && !b) continue;
        if (a.length !== 8 || (b !== '' && b.length !== 8)) {
          showError(`Faixa de CEP inválida em ${st.name} (${st.uf}): informe 8 dígitos.`);
          return;
        }
        const finalTo = b || a;
        if (Number(a) > Number(finalTo)) {
          showError(`CEP inicial maior que o final em ${st.name} (${st.uf}).`);
          return;
        }
        cepRanges.push({ from: a, to: finalTo });
      }

      if (!f.enabled && cepRanges.length === 0 && min === 0) continue;

      rulesToSave.push({
        id: f.id,
        name: `Frete Grátis · ${st.name} (${st.uf})`,
        active: f.enabled,
        min_order: min,
        states: [st.uf],
        cep_ranges: cepRanges,
        option_ids: f.serviceId && !f.serviceId.startsWith('name:') ? [f.serviceId] : [],
        service_match: f.serviceId || '',
        exclude_product_ids: [],
        starts_at: null,
        ends_at: null,
      });
    }

    if (rulesToSave.length > 20) {
      showError('O limite atual do sistema é de até 20 estados configurados simultaneamente.');
      return;
    }

    setSaving(true);
    try {
      await saveFreeShippingRules(storeId, rulesToSave);
      showSuccess('Regras de frete grátis salvas.');
      await load();
      setModalOpen(false);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const cepStateInfo = cepModalUf ? ALL_STATES.find((s) => s.uf === cepModalUf) ?? null : null;
  const cepStateForm = cepModalUf ? byUf[cepModalUf] ?? null : null;

  return (
    <section className={cardCls}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Gift size={18} className="text-[color:var(--sll-b-brand)]" />
            <h3 className="sll-card-title">Frete Grátis</h3>
          </div>
          <p className="sll-caption mt-1">
            Determine os valores mínimos de compra, os serviços elegíveis e as faixas de CEP por região para liberar o frete grátis.
          </p>
          {!loading && (
            <p className="mt-1.5 text-xs font-medium text-[color:var(--sll-b-tx-200)]">
              {activeUfs.length > 0
                ? `${activeUfs.length} estado(s) com frete grátis ativo: ${activeUfs.join(', ')}.`
                : 'Nenhum estado com frete grátis ativo no momento.'}
            </p>
          )}
        </div>

        <button type="button" disabled={loading} onClick={openModal} className={sllBtnPrimary}>
          {loading ? <Loader2 size={15} className="animate-spin" /> : <Settings2 size={15} />}
          {editable ? 'Configurar frete grátis' : 'Ver regras'}
        </button>
      </div>

      {modalOpen && (
        <SllModal
          open
          onOpenChange={(v) => { if (!v) closeModal(); }}
          title="Gerenciar frete grátis"
          size="lg"
          footer={editable ? (
            <>
              <button type="button" disabled={saving} onClick={closeModal} className={sllBtnGhost}>
                Cancelar
              </button>
              <button type="button" disabled={!dirty || saving} onClick={() => void save()} className={sllBtnPrimary}>
                {saving && <Loader2 size={15} className="animate-spin" />}Salvar regras
              </button>
            </>
          ) : (
            <button type="button" onClick={closeModal} className={sllBtnPrimary}>
              Fechar
            </button>
          )}
        >
          <div className="space-y-3">
            <p className="sll-caption">
              Selecione uma região abaixo para definir a compra mínima, o serviço elegível e eventuais faixas de CEP por estado.
            </p>

            {REGIONS.map((reg) => {
              const isOpen = openRegions[reg.key];
              const activeCount = reg.states.filter((s) => byUf[s.uf]?.enabled).length;
              const allChecked = activeCount === reg.states.length;
              const someChecked = activeCount > 0 && !allChecked;

              return (
                <div
                  key={reg.key}
                  className="overflow-hidden rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] shadow-sm"
                >
                  <div className="flex w-full items-center justify-between gap-3 px-4 py-3 transition hover:bg-[color:var(--sll-surface-2)]">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        className={checkCls}
                        disabled={!editable}
                        checked={allChecked}
                        ref={(el) => { if (el) el.indeterminate = someChecked; }}
                        aria-label={`Ativar ou desativar frete grátis na região ${reg.title}`}
                        onChange={(e) => toggleRegionAllStates(reg, e.target.checked)}
                      />
                      <button
                        type="button"
                        onClick={() => toggleRegion(reg.key)}
                        className="flex cursor-pointer items-center gap-2.5 text-left"
                      >
                        <span className="text-xs font-extrabold uppercase tracking-wider text-[color:var(--sll-b-tx-100)]">
                          {reg.title}
                        </span>
                        {activeCount > 0 && (
                          <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-brand)]">
                            {activeCount} {activeCount === 1 ? 'estado ativo' : 'estados ativos'}
                          </span>
                        )}
                      </button>
                    </div>

                    <button
                      type="button"
                      aria-label={`Expandir região ${reg.title}`}
                      onClick={() => toggleRegion(reg.key)}
                      className="flex flex-1 cursor-pointer items-center justify-end py-0.5"
                    >
                      {isOpen ? (
                        <ChevronDown size={16} className="text-[color:var(--sll-text-muted)]" />
                      ) : (
                        <ChevronRight size={16} className="text-[color:var(--sll-text-muted)]" />
                      )}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="border-t border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] px-4 py-3">
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[38rem] text-sm">
                          <thead>
                            <tr className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">
                              <th className="w-10 py-2 text-left" />
                              <th className="py-2 text-left">Estado</th>
                              <th className="w-40 py-2 text-left">Compra mínima</th>
                              <th className="w-56 py-2 text-left">Serviço / Planilha</th>
                              <th className="w-28 py-2 text-center">Faixa de CEP</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[color:var(--sll-border)]">
                            {reg.states.map((st) => {
                              const f = byUf[st.uf] ?? emptyStateForm();
                              const cepCount = f.cepRanges.filter((c) => onlyDigits(c.from).length === 8).length;

                              return (
                                <tr key={st.uf} className={f.enabled ? '' : 'opacity-75'}>
                                  <td className="py-2.5">
                                    <input
                                      type="checkbox"
                                      className={checkCls}
                                      disabled={!editable}
                                      checked={f.enabled}
                                      aria-label={`Ativar frete grátis em ${st.name}`}
                                      onChange={(e) => patchUf(st.uf, { enabled: e.target.checked })}
                                    />
                                  </td>
                                  <td className="py-2.5 pr-3">
                                    <span className="font-semibold text-[color:var(--sll-b-tx-100)]">{st.name}</span>
                                    <span className="ml-1.5 text-xs text-[color:var(--sll-text-muted)]">({st.uf})</span>
                                  </td>
                                  <td className="py-2.5 pr-3">
                                    <div className="flex items-center overflow-hidden rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] focus-within:border-[color:var(--sll-b-brand)]">
                                      <span className="border-r border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-100)] px-2.5 py-2 text-xs font-semibold text-[color:var(--sll-text-muted)]">
                                        R$
                                      </span>
                                      <input
                                        className="w-full bg-transparent px-2.5 py-1.5 font-mono text-sm text-[color:var(--sll-text)] outline-none disabled:opacity-60"
                                        inputMode="decimal"
                                        disabled={!editable}
                                        placeholder="0,00"
                                        value={f.minOrder}
                                        onChange={(e) => patchUf(st.uf, { minOrder: e.target.value, enabled: true })}
                                      />
                                    </div>
                                  </td>
                                  <td className="py-2.5 pr-3">
                                    <select
                                      className={sllFieldCls + ' cursor-pointer'}
                                      disabled={!editable}
                                      value={f.serviceId}
                                      onChange={(e) => patchUf(st.uf, { serviceId: e.target.value, enabled: true })}
                                    >
                                      <option value="">Frete Padrão (qualquer)</option>
                                      {services.map((s) => (
                                        <option key={s.id} value={s.id}>{s.label}</option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="py-2.5 text-center">
                                    <button
                                      type="button"
                                      onClick={() => setCepModalUf(st.uf)}
                                      title="Configurar faixas de CEP deste estado"
                                      className={
                                        'inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition ' +
                                        (cepCount > 0
                                          ? 'border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                                          : 'border-[color:var(--sll-b-card-bd)] text-[color:var(--sll-text-muted)] hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]')
                                      }
                                    >
                                      <MapPin size={13} />
                                      {cepCount > 0 ? `${cepCount}` : 'Todo UF'}
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {editable && reg.states.length > 1 && (
                        <div className="mt-3 flex justify-end border-t border-[color:var(--sll-border)] pt-2.5">
                          <button
                            type="button"
                            onClick={() => replicateFirstInRegion(reg)}
                            className={sllBtnGhost + ' !h-8 !px-3 !py-1 text-xs'}
                          >
                            <Copy size={13} /> Aplicar mesmo valor e serviço para toda a região {reg.title}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </SllModal>
      )}

      {cepModalUf && cepStateInfo && cepStateForm && (
        <SllModal
          open
          onOpenChange={(v) => { if (!v) setCepModalUf(null); }}
          title={`Faixas de CEP · ${cepStateInfo.name} (${cepStateInfo.uf})`}
          size="md"
          footer={
            <button type="button" className={sllBtnPrimary} onClick={() => setCepModalUf(null)}>
              Concluir
            </button>
          }
        >
          <div className="space-y-3">
            <p className="sll-caption">
              Deixe sem faixas para aplicar o frete grátis em todo o estado de <b>{cepStateInfo.name}</b>, ou informe faixas específicas de CEP.
            </p>

            <div className="space-y-2">
              {cepStateForm.cepRanges.map((range, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    className={sllFieldCls}
                    inputMode="numeric"
                    disabled={!editable}
                    placeholder="CEP inicial"
                    value={range.from}
                    onChange={(e) => {
                      const next = cepStateForm.cepRanges.map((r, j) =>
                        j === idx ? { ...r, from: maskCep(e.target.value) } : r,
                      );
                      patchUf(cepModalUf, { cepRanges: next, enabled: true });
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
                      const next = cepStateForm.cepRanges.map((r, j) =>
                        j === idx ? { ...r, to: maskCep(e.target.value) } : r,
                      );
                      patchUf(cepModalUf, { cepRanges: next, enabled: true });
                    }}
                  />
                  {editable && (
                    <button
                      type="button"
                      title="Remover faixa"
                      onClick={() => {
                        const next = cepStateForm.cepRanges.filter((_, j) => j !== idx);
                        patchUf(cepModalUf, { cepRanges: next });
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
                onClick={() =>
                  patchUf(cepModalUf, {
                    cepRanges: [...cepStateForm.cepRanges, { from: '', to: '' }],
                    enabled: true,
                  })
                }
                className={sllBtnGhost + ' w-full'}
              >
                <Plus size={15} /> Adicionar faixa de CEP
              </button>
            )}
          </div>
        </SllModal>
      )}
    </section>
  );
}