import { useEffect, useMemo, useState } from 'react';
import { Building2, Copy, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';

type DayKey = 'seg' | 'ter' | 'qua' | 'qui' | 'sex' | 'sab' | 'dom';

type DaySchedule = {
  open: boolean;
  start: string;
  end: string;
  hasBreak: boolean;
  breakStart: string;
  breakEnd: string;
};

type WeekSchedule = Record<DayKey, DaySchedule>;

const DAYS: { key: DayKey; label: string; short: string }[] = [
  { key: 'seg', label: 'Segunda-feira', short: 'Seg' },
  { key: 'ter', label: 'Terça-feira', short: 'Ter' },
  { key: 'qua', label: 'Quarta-feira', short: 'Qua' },
  { key: 'qui', label: 'Quinta-feira', short: 'Qui' },
  { key: 'sex', label: 'Sexta-feira', short: 'Sex' },
  { key: 'sab', label: 'Sábado', short: 'Sáb' },
  { key: 'dom', label: 'Domingo', short: 'Dom' },
];

const defaultDay = (open = false): DaySchedule => ({
  open,
  start: '08:00',
  end: '18:00',
  hasBreak: false,
  breakStart: '12:00',
  breakEnd: '13:30',
});

const emptyWeek = (): WeekSchedule => ({
  seg: defaultDay(false),
  ter: defaultDay(false),
  qua: defaultDay(false),
  qui: defaultDay(false),
  sex: defaultDay(false),
  sab: defaultDay(false),
  dom: defaultDay(false),
});

function formatDaySlot(d: DaySchedule): string {
  if (!d.hasBreak) return `${d.start}–${d.end}`;
  return `${d.start}–${d.breakStart} e ${d.breakEnd}–${d.end}`;
}

function serializeWeek(w: WeekSchedule): string {
  const active = DAYS.filter((d) => w[d.key].open);
  if (active.length === 0) return '';

  // Agrupa dias consecutivos com exatamente o mesmo horario
  const groups: { from: string; to: string; slot: string }[] = [];
  for (const d of active) {
    const slot = formatDaySlot(w[d.key]);
    const last = groups[groups.length - 1];
    if (last && last.slot === slot) {
      last.to = d.short;
    } else {
      groups.push({ from: d.short, to: d.short, slot });
    }
  }

  return groups
    .map((g) => (g.from === g.to ? `${g.from}: ${g.slot}` : `${g.from} a ${g.to}: ${g.slot}`))
    .join(' · ');
}

function parseWeek(raw: string): WeekSchedule {
  const week = emptyWeek();
  const text = (raw || '').trim();
  if (!text) return week;

  const shortToIndex = new Map(DAYS.map((d, i) => [d.short.toLowerCase(), i]));

  for (const part of text.split('·')) {
    const m = part.trim().match(/^([A-Za-zÀ-ÿ]{3})(?:\s+a\s+([A-Za-zÀ-ÿ]{3}))?:\s*(.+)$/i);
    if (!m) continue;
    const i1 = shortToIndex.get(m[1].toLowerCase());
    const i2 = m[2] ? shortToIndex.get(m[2].toLowerCase()) : i1;
    if (i1 === undefined || i2 === undefined) continue;

    const times = m[3].trim();
    const withBreak = times.match(/^(\d{2}:\d{2})[–-](\d{2}:\d{2})\s+e\s+(\d{2}:\d{2})[–-](\d{2}:\d{2})$/);
    const single = times.match(/^(\d{2}:\d{2})[–-](\d{2}:\d{2})$/);

    for (let i = Math.min(i1, i2); i <= Math.max(i1, i2); i++) {
      const k = DAYS[i].key;
      if (withBreak) {
        week[k] = {
          open: true,
          start: withBreak[1],
          breakStart: withBreak[2],
          breakEnd: withBreak[3],
          end: withBreak[4],
          hasBreak: true,
        };
      } else if (single) {
        week[k] = {
          ...defaultDay(true),
          start: single[1],
          end: single[2],
          hasBreak: false,
        };
      }
    }
  }
  return week;
}

type Props = {
  storeId: string | null;
  address: string;
  hours: string;
  onChangeAddress: (val: string) => void;
  onChangeHours: (val: string) => void;
};

const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]';

export default function PickupDetailsSection({ storeId, address, hours, onChangeAddress, onChangeHours }: Props) {
  const [fetchingAddr, setFetchingAddr] = useState(false);
  const [week, setWeek] = useState<WeekSchedule>(() => parseWeek(hours));

  // Sincroniza caso o modal abra com um valor salvo diferente
  const parsedFromProp = useMemo(() => serializeWeek(parseWeek(hours)), [hours]);
  useEffect(() => {
    if (hours && parsedFromProp === hours) {
      setWeek(parseWeek(hours));
    } else if (!hours) {
      setWeek(emptyWeek());
    }
  }, [hours, parsedFromProp]);

  const applyWeek = (next: WeekSchedule, toastMsg?: string) => {
    setWeek(next);
    onChangeHours(serializeWeek(next));
    if (toastMsg) showSuccess(toastMsg);
  };

  const updateDay = (key: DayKey, patch: Partial<DaySchedule>) => {
    const next: WeekSchedule = { ...week, [key]: { ...week[key], ...patch } };
    applyWeek(next);
  };

  const applyPreset = (preset: 'comercial_intervalo' | 'comercial_direto' | 'seg_sab') => {
    const next = emptyWeek();
    const weekdays: DayKey[] = ['seg', 'ter', 'qua', 'qui', 'sex'];
    if (preset === 'comercial_intervalo') {
      for (const k of weekdays) {
        next[k] = { open: true, start: '08:00', end: '18:00', hasBreak: true, breakStart: '12:00', breakEnd: '13:30' };
      }
      applyWeek(next, 'Horário Seg–Sex com intervalo aplicado.');
    } else if (preset === 'comercial_direto') {
      for (const k of weekdays) {
        next[k] = { ...defaultDay(true), start: '08:00', end: '18:00', hasBreak: false };
      }
      applyWeek(next, 'Horário Seg–Sex direto aplicado.');
    } else {
      for (const k of weekdays) {
        next[k] = { ...defaultDay(true), start: '08:00', end: '18:00', hasBreak: false };
      }
      next.sab = { ...defaultDay(true), start: '08:00', end: '12:00', hasBreak: false };
      applyWeek(next, 'Horário Seg–Sex + Sábado até 12:00 aplicado.');
    }
  };

  const replicateFirstOpen = (targets: DayKey[], label: string) => {
    const first = DAYS.find((d) => week[d.key].open);
    if (!first) return;
    const src = week[first.key];
    const next: WeekSchedule = { ...week };
    for (const k of targets) {
      next[k] = { ...src, open: true };
    }
    applyWeek(next, `Horário de ${first.short} replicado para ${label}.`);
  };

  const pullCompanyAddress = async () => {
    if (!storeId) return;
    setFetchingAddr(true);
    try {
      const { data, error } = await (supabase as any).rpc('gestor_company_get', { p_store: storeId });
      if (error) throw new Error(error.message);
      const c = (data?.company ?? {}) as Record<string, string | null>;
      const street = String(c.street ?? '').trim();
      const number = String(c.number ?? '').trim();
      const complement = String(c.complement ?? '').trim();
      const district = String(c.district ?? '').trim();
      const city = String(c.city ?? '').trim();
      const state = String(c.state ?? '').trim().toUpperCase();
      const zipDigits = String(c.zip ?? '').replace(/\D/g, '');
      const cep = zipDigits.length === 8 ? `${zipDigits.slice(0, 5)}-${zipDigits.slice(5)}` : zipDigits;

      const line1 = [street, number].filter(Boolean).join(', ');
      const line2 = [complement, district].filter(Boolean).join(' - ');
      const line3 = [city && state ? `${city}/${state}` : city, cep ? `CEP ${cep}` : ''].filter(Boolean).join(' · ');
      const full = [line1, line2, line3].filter(Boolean).join(' — ');

      if (!full) {
        showError('Nenhum endereço cadastrado em Configurações > Empresa.');
        return;
      }
      onChangeAddress(full);
      showSuccess('Endereço da empresa preenchido.');
    } catch (e) {
      showError((e as Error).message || 'Não foi possível buscar o endereço da empresa.');
    } finally {
      setFetchingAddr(false);
    }
  };

  return (
    <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
      <h3 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">Dados de retirada</h3>

      <div className="space-y-4">
        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <label className="text-sm font-medium text-[color:var(--sll-b-tx-200)]">Endereço do ponto de retirada</label>
            {storeId && (
              <button
                type="button"
                disabled={fetchingAddr}
                onClick={() => void pullCompanyAddress()}
                className={sllBtnGhost + ' !h-8 !px-3 !py-1 text-xs'}
              >
                {fetchingAddr ? <Loader2 size={13} className="animate-spin" /> : <Building2 size={13} />}
                Usar endereço da empresa
              </button>
            )}
          </div>
          <input
            className={sllFieldCls}
            placeholder="Rua, número, bairro, cidade/UF e CEP"
            value={address}
            onChange={(e) => onChangeAddress(e.target.value)}
          />
        </div>

        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-[color:var(--sll-b-tx-200)]">Horário de funcionamento</span>
            {hours && (
              <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--sll-b-brand)]">
                {hours}
              </span>
            )}
          </div>

          <div className="mb-2.5 flex flex-wrap items-center gap-1.5 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-2">
            <span className="px-1 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">
              Rápido:
            </span>
            <button
              type="button"
              onClick={() => applyPreset('comercial_intervalo')}
              className={sllBtnGhost + ' !h-7 !px-2.5 !py-0.5 text-xs'}
            >
              Seg–Sex c/ intervalo
            </button>
            <button
              type="button"
              onClick={() => applyPreset('comercial_direto')}
              className={sllBtnGhost + ' !h-7 !px-2.5 !py-0.5 text-xs'}
            >
              Seg–Sex direto
            </button>
            <button
              type="button"
              onClick={() => applyPreset('seg_sab')}
              className={sllBtnGhost + ' !h-7 !px-2.5 !py-0.5 text-xs'}
            >
              Seg–Sáb
            </button>

            {DAYS.some((d) => week[d.key].open) && (
              <button
                type="button"
                onClick={() => replicateFirstOpen(['seg', 'ter', 'qua', 'qui', 'sex'], 'Seg–Sex')}
                className={sllBtnGhost + ' ml-auto !h-7 !px-2.5 !py-0.5 text-xs'}
                title="Copia o horário do primeiro dia marcado para segunda a sexta"
              >
                <Copy size={12} /> Replicar p/ Seg–Sex
              </button>
            )}
          </div>

          <div className="divide-y divide-[color:var(--sll-b-bd-200)] rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)]">
            {DAYS.map(({ key, label }) => {
              const d = week[key];
              return (
                <div key={key} className="px-3 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="flex min-w-[9.5rem] cursor-pointer items-center gap-2 text-sm font-semibold text-[color:var(--sll-b-tx-100)]">
                      <input
                        type="checkbox"
                        className={checkCls}
                        checked={d.open}
                        onChange={(e) => updateDay(key, { open: e.target.checked })}
                      />
                      {label}
                    </label>

                    {!d.open ? (
                      <span className="text-xs text-[color:var(--sll-text-muted)]">Fechado</span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[color:var(--sll-b-tx-200)]">
                          <input
                            type="checkbox"
                            className={checkCls}
                            checked={d.hasBreak}
                            onChange={(e) => updateDay(key, { hasBreak: e.target.checked })}
                          />
                          Com intervalo
                        </label>
                      </div>
                    )}
                  </div>

                  {d.open && !d.hasBreak && (
                    <div className="mt-2.5 grid grid-cols-2 gap-2 pl-6 sm:max-w-xs">
                      <SllField label="Abre">
                        <input
                          type="time"
                          className={sllFieldCls}
                          value={d.start}
                          onChange={(e) => updateDay(key, { start: e.target.value })}
                        />
                      </SllField>
                      <SllField label="Fecha">
                        <input
                          type="time"
                          className={sllFieldCls}
                          value={d.end}
                          onChange={(e) => updateDay(key, { end: e.target.value })}
                        />
                      </SllField>
                    </div>
                  )}

                  {d.open && d.hasBreak && (
                    <div className="mt-2.5 grid gap-3 pl-6 sm:grid-cols-2">
                      <div className="rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] p-2.5">
                        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">Manhã</p>
                        <div className="grid grid-cols-2 gap-2">
                          <SllField label="Abre">
                            <input
                              type="time"
                              className={sllFieldCls}
                              value={d.start}
                              onChange={(e) => updateDay(key, { start: e.target.value })}
                            />
                          </SllField>
                          <SllField label="Intervalo">
                            <input
                              type="time"
                              className={sllFieldCls}
                              value={d.breakStart}
                              onChange={(e) => updateDay(key, { breakStart: e.target.value })}
                            />
                          </SllField>
                        </div>
                      </div>

                      <div className="rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] p-2.5">
                        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">Tarde</p>
                        <div className="grid grid-cols-2 gap-2">
                          <SllField label="Retorno">
                            <input
                              type="time"
                              className={sllFieldCls}
                              value={d.breakEnd}
                              onChange={(e) => updateDay(key, { breakEnd: e.target.value })}
                            />
                          </SllField>
                          <SllField label="Fecha">
                            <input
                              type="time"
                              className={sllFieldCls}
                              value={d.end}
                              onChange={(e) => updateDay(key, { end: e.target.value })}
                            />
                          </SllField>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}