import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2, CalendarClock, CheckCircle2, Download, FileArchive, FileSpreadsheet,
  FileText, Loader2, Plug, Save, Send, ShieldCheck, UserCheck,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { useGestorAccess } from '../hooks/useGestorAccess';
import { fetchCep, fmtCep, fmtCnpjCpf, onlyDigits } from '../services/fornecedoresLookup';
import {
  ACCOUNTING_INTEGRATIONS, EMPTY_CONTABILIDADE, FILE_GROUPS, getContabilidadeSettings,
  saveContabilidadeSettings, validateManualAccountant,
} from '../services/contabilidadeConfig';
import type {
  AccountingIntegrationMeta, ContabilidadeSettings, IntegrationConfig, ScheduleFrequency,
} from '../services/contabilidadeConfig';

type TabKey = 'contador' | 'agendamento' | 'arquivos';

const WEEKDAYS = [
  { value: 1, label: 'Segunda-feira' },
  { value: 2, label: 'Terça-feira' },
  { value: 3, label: 'Quarta-feira' },
  { value: 4, label: 'Quinta-feira' },
  { value: 5, label: 'Sexta-feira' },
  { value: 6, label: 'Sábado' },
  { value: 0, label: 'Domingo' },
];

const MONTHDAYS = [
  ...Array.from({ length: 28 }, (_, i) => ({ value: i + 1, label: `Dia ${String(i + 1).padStart(2, '0')} de cada mês` })),
  { value: 0, label: 'Último dia útil do mês' },
];

const maskDoc = (v: string) => {
  const d = onlyDigits(v).slice(0, 14);
  if (d.length <= 11) {
    return d
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1-$2');
  }
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
};

const maskPhone = (v: string) => {
  const d = onlyDigits(v).slice(0, 11);
  if (d.length <= 10) return d.replace(/^(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3').trim();
  return d.replace(/^(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3').trim();
};

const maskCep = (v: string) => onlyDigits(v).slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');

export default function ContabilidadeConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const { can } = useGestorAccess();
  const canEdit = can('configuracoes', 'editar');

  const [tab, setTab] = useState<TabKey>('contador');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cepLoading, setCepLoading] = useState(false);

  const [form, setForm] = useState<Omit<ContabilidadeSettings, 'store_id'>>(EMPTY_CONTABILIDADE);
  const [activeIntegrationModal, setActiveIntegrationModal] = useState<AccountingIntegrationMeta | null>(null);
  const [modalDraft, setModalDraft] = useState<IntegrationConfig>({ active: true, api_key: '', company_code: '', auto_sync_xml: true });

  const [exportMonth, setExportMonth] = useState(() => new Date().toISOString().slice(0, 7));

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const s = await getContabilidadeSettings(storeId);
      const { store_id: _ignored, ...rest } = s;
      setForm({
        ...rest,
        accountant_document: fmtCnpjCpf(rest.accountant_document),
        accountant_whatsapp: rest.accountant_whatsapp ? maskPhone(rest.accountant_whatsapp) : '',
        zip: fmtCep(rest.zip),
      });
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar configurações de contabilidade.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    if (!lojaLoading) void load();
  }, [lojaLoading, load]);

  const setField = <K extends keyof Omit<ContabilidadeSettings, 'store_id'>>(
    key: K,
    value: Omit<ContabilidadeSettings, 'store_id'>[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleCepLookup = async (raw: string) => {
    if (onlyDigits(raw).length !== 8) return;
    setCepLoading(true);
    try {
      const res = await fetchCep(raw);
      if (!res) {
        showError('CEP não encontrado. Preencha o endereço manualmente.');
        return;
      }
      setForm((prev) => ({
        ...prev,
        zip: fmtCep(raw),
        street: res.street || prev.street,
        district: res.district || prev.district,
        city: res.city || prev.city,
        state: res.state || prev.state,
      }));
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setCepLoading(false);
    }
  };

  const openIntegration = (item: AccountingIntegrationMeta) => {
    const existing = form.integrations[item.key];
    setModalDraft(
      existing
        ? { ...existing }
        : { active: true, api_key: '', company_code: '', auto_sync_xml: true },
    );
    setActiveIntegrationModal(item);
  };

  const saveIntegrationModal = async () => {
    if (!activeIntegrationModal || !storeId) return;
    if (modalDraft.active && !modalDraft.api_key?.trim()) {
      showError('Informe a chave API / Token da integração para ativar.');
      return;
    }
    const nextIntegrations = {
      ...form.integrations,
      [activeIntegrationModal.key]: {
        ...modalDraft,
        updated_at: new Date().toISOString(),
      },
    };
    const nextForm = { ...form, integrations: nextIntegrations };
    setForm(nextForm);
    setActiveIntegrationModal(null);

    setSaving(true);
    try {
      await saveContabilidadeSettings(storeId, nextForm);
      showSuccess(`Integração ${activeIntegrationModal.name} salva.`);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAll = async () => {
    if (!storeId) return;
    if (tab === 'contador') {
      const err = validateManualAccountant(form);
      if (err) {
        showError(err);
        return;
      }
    }
    setSaving(true);
    try {
      await saveContabilidadeSettings(storeId, form);
      showSuccess('Configurações de contabilidade salvas com sucesso.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const toggleFile = (key: string) => {
    if (!canEdit) return;
    setForm((prev) => ({
      ...prev,
      selected_files: {
        ...prev.selected_files,
        [key]: !prev.selected_files[key],
      },
    }));
  };

  const toggleGroupAll = (keys: string[], value: boolean) => {
    if (!canEdit) return;
    setForm((prev) => {
      const next = { ...prev.selected_files };
      for (const k of keys) next[k] = value;
      return { ...prev, selected_files: next };
    });
  };

  const selectedCount = useMemo(
    () => Object.values(form.selected_files).filter(Boolean).length,
    [form.selected_files],
  );

  const handleDownloadPack = () => {
    if (selectedCount === 0) {
      showError('Selecione pelo menos 1 arquivo para gerar o pacote contábil.');
      return;
    }
    showSuccess(`Preparando pacote contábil de ${exportMonth} (${selectedCount} item(ns) selecionado(s))...`);
  };

  if (loading || lojaLoading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  const tabs: { key: TabKey; label: string; icon: any }[] = [
    { key: 'contador', label: 'Dados do contador', icon: UserCheck },
    { key: 'agendamento', label: 'Agendamento', icon: CalendarClock },
    { key: 'arquivos', label: `Arquivos (${selectedCount})`, icon: FileArchive },
  ];

  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Contabilidade"
        subtitle="Configure seu contador, integre com o sistema contábil e automatize o envio de XMLs e relatórios."
        actions={
          canEdit ? (
            <button type="button" disabled={saving} onClick={() => void handleSaveAll()} className={sllBtnPrimary}>
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              Salvar configurações
            </button>
          ) : undefined
        }
      />

      {/* Navegação das 3 abas */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-700">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition',
                active
                  ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm'
                  : 'border border-slate-200 bg-[color:var(--sll-b-bg-0)] text-slate-600 hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:text-slate-300',
              )}
            >
              <Icon size={15} />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ==================== ABA 1: DADOS DO CONTADOR ==================== */}
      {tab === 'contador' && (
        <div className="space-y-5">
          {/* Card 1: Contador Manual */}
          <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
                  <Building2 size={18} />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Contador / Escritório Contábil (Manual)</h2>
                  <p className="text-xs text-slate-500">Receberá os pacotes fiscais por e-mail e terá os dados vinculados no SPED/Sintegra.</p>
                </div>
              </div>
              <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-3 py-1 text-[11px] font-bold text-[color:var(--sll-b-brand)]">
                Envio por E-mail
              </span>
            </div>

            {/* Campos obrigatórios */}
            <div className="grid gap-3 sm:grid-cols-3">
              <SllField label="Nome do contador / escritório *">
                <input
                  disabled={!canEdit}
                  className={sllFieldCls}
                  placeholder="Ex.: Silva & Associados Contabilidade"
                  value={form.accountant_name}
                  onChange={(e) => setField('accountant_name', e.target.value)}
                />
              </SllField>

              <SllField label="CPF / CNPJ *">
                <input
                  disabled={!canEdit}
                  className={sllFieldCls}
                  inputMode="numeric"
                  maxLength={18}
                  placeholder="000.000.000-00 ou 00.000.000/0000-00"
                  value={form.accountant_document}
                  onChange={(e) => setField('accountant_document', maskDoc(e.target.value))}
                />
              </SllField>

              <SllField label="E-mail *">
                <input
                  type="email"
                  disabled={!canEdit}
                  className={sllFieldCls}
                  placeholder="fiscal@contabilidade.com.br"
                  value={form.accountant_email}
                  onChange={(e) => setField('accountant_email', e.target.value)}
                />
              </SllField>
            </div>

            {/* Endereço + WhatsApp */}
            <div className="grid gap-3 pt-1 sm:grid-cols-12">
              <SllField label="CEP" className="sm:col-span-3">
                <div className="relative">
                  <input
                    disabled={!canEdit}
                    className={sllFieldCls}
                    inputMode="numeric"
                    maxLength={9}
                    placeholder="00000-000"
                    value={form.zip}
                    onChange={(e) => {
                      const m = maskCep(e.target.value);
                      setField('zip', m);
                      if (onlyDigits(m).length === 8) void handleCepLookup(m);
                    }}
                  />
                  {cepLoading && (
                    <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-[color:var(--sll-b-brand)]" />
                  )}
                </div>
              </SllField>

              <SllField label="Cidade" className="sm:col-span-4">
                <input
                  disabled={!canEdit}
                  className={sllFieldCls}
                  value={form.city}
                  onChange={(e) => setField('city', e.target.value)}
                />
              </SllField>

              <SllField label="UF" className="sm:col-span-2">
                <input
                  disabled={!canEdit}
                  className={sllFieldCls + ' uppercase'}
                  maxLength={2}
                  placeholder="PR"
                  value={form.state}
                  onChange={(e) => setField('state', e.target.value.toUpperCase())}
                />
              </SllField>

              <SllField label="Bairro" className="sm:col-span-3">
                <input
                  disabled={!canEdit}
                  className={sllFieldCls}
                  value={form.district}
                  onChange={(e) => setField('district', e.target.value)}
                />
              </SllField>

              <SllField label="Endereço (Rua / Av.)" className="sm:col-span-5">
                <input
                  disabled={!canEdit}
                  className={sllFieldCls}
                  value={form.street}
                  onChange={(e) => setField('street', e.target.value)}
                />
              </SllField>

              <SllField label="Número" className="sm:col-span-2">
                <input
                  disabled={!canEdit}
                  className={sllFieldCls}
                  placeholder="100"
                  value={form.number}
                  onChange={(e) => setField('number', e.target.value)}
                />
              </SllField>

              <SllField label="Complemento" className="sm:col-span-2">
                <input
                  disabled={!canEdit}
                  className={sllFieldCls}
                  placeholder="Sala 02"
                  value={form.complement}
                  onChange={(e) => setField('complement', e.target.value)}
                />
              </SllField>

              <SllField label="WhatsApp" className="sm:col-span-3">
                <input
                  disabled={!canEdit}
                  className={sllFieldCls}
                  inputMode="tel"
                  placeholder="(00) 00000-0000"
                  value={form.accountant_whatsapp}
                  onChange={(e) => setField('accountant_whatsapp', maskPhone(e.target.value))}
                />
              </SllField>
            </div>
          </section>

          {/* Cards de Integrações Contábeis Disponíveis */}
          <section className="space-y-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div>
              <h3 className="text-base font-extrabold text-slate-800 dark:text-white">Integrações com Sistemas Contábeis</h3>
              <p className="text-xs text-slate-500">
                Clique em uma plataforma abaixo para conectar via API e sincronizar XMLs e lançamentos direto com o sistema do seu contador.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {ACCOUNTING_INTEGRATIONS.map((item) => {
                const cfg = form.integrations[item.key];
                const isConnected = Boolean(cfg?.active && cfg?.api_key);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => openIntegration(item)}
                    className={cn(
                      'group flex cursor-pointer flex-col justify-between rounded-2xl border p-4 text-left transition hover:shadow-md',
                      isConnected
                        ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-700/60 dark:bg-emerald-950/20'
                        : 'border-slate-200 bg-[color:var(--sll-b-bg-0)] hover:border-[color:var(--sll-b-brand)] dark:border-slate-700',
                    )}
                  >
                    <div>
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <div className={cn('flex h-11 w-11 items-center justify-center rounded-xl text-sm font-black tracking-tight', item.accentBg, item.accentText)}>
                          {item.initials}
                        </div>
                        {isConnected ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
                            <CheckCircle2 size={11} /> Conectado
                          </span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                            {item.badge}
                          </span>
                        )}
                      </div>

                      <h4 className="text-sm font-extrabold text-slate-800 group-hover:text-[color:var(--sll-b-brand)] dark:text-white">
                        {item.name}
                      </h4>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                        {item.tagline}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center gap-1.5 border-t border-slate-100 pt-2.5 text-xs font-bold text-[color:var(--sll-b-brand)] dark:border-slate-800">
                      <Plug size={13} />
                      <span>{isConnected ? 'Gerenciar integração' : 'Configurar integração'}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* ==================== ABA 2: AGENDAMENTO ==================== */}
      {tab === 'agendamento' && (
        <div className="space-y-4">
          <section className="space-y-5 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Envio Automático para a Contabilidade</h2>
                <p className="text-xs text-slate-500">
                  O SLL empacota os XMLs e relatórios marcados na aba <strong>Arquivos</strong> e dispara automaticamente no dia programado.
                </p>
              </div>

              {/* Seletor Ativar / Desativar */}
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => setField('auto_send_enabled', !form.auto_send_enabled)}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-2.5 text-sm font-bold transition',
                  form.auto_send_enabled
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                    : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800/50',
                )}
              >
                <span
                  className={cn(
                    'relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors',
                    form.auto_send_enabled ? 'bg-[color:var(--sll-b-brand)]' : 'bg-slate-300 dark:bg-slate-600',
                  )}
                >
                  <span
                    className={cn(
                      'inline-block h-4 w-4 translate-y-0.5 rounded-full bg-white shadow transition-transform',
                      form.auto_send_enabled ? 'translate-x-4.5' : 'translate-x-0.5',
                    )}
                  />
                </span>
                <span>{form.auto_send_enabled ? 'Envio automático ativado' : 'Envio automático desativado'}</span>
              </button>
            </div>

            <div className={cn('grid gap-4 sm:grid-cols-2', !form.auto_send_enabled && 'opacity-60')}>
              <SllField label="Frequência de envio *">
                <select
                  disabled={!canEdit || !form.auto_send_enabled}
                  className={sllFieldCls}
                  value={form.schedule_frequency}
                  onChange={(e) => setField('schedule_frequency', e.target.value as ScheduleFrequency)}
                >
                  <option value="mensal">Mensal (Fechamento do mês anterior)</option>
                  <option value="semanal">Semanal (Movimentação dos últimos 7 dias)</option>
                </select>
              </SllField>

              {form.schedule_frequency === 'semanal' ? (
                <SllField label="Dia da semana *">
                  <select
                    disabled={!canEdit || !form.auto_send_enabled}
                    className={sllFieldCls}
                    value={form.schedule_weekday}
                    onChange={(e) => setField('schedule_weekday', Number(e.target.value))}
                  >
                    {WEEKDAYS.map((w) => (
                      <option key={w.value} value={w.value}>{w.label}</option>
                    ))}
                  </select>
                </SllField>
              ) : (
                <SllField label="Dia do mês *">
                  <select
                    disabled={!canEdit || !form.auto_send_enabled}
                    className={sllFieldCls}
                    value={form.schedule_monthday}
                    onChange={(e) => setField('schedule_monthday', Number(e.target.value))}
                  >
                    {MONTHDAYS.map((d) => (
                      <option key={d.value} value={d.value}>{d.label}</option>
                    ))}
                  </select>
                </SllField>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs dark:border-slate-700 dark:bg-slate-800/40">
              <div className="space-y-0.5">
                <p className="font-bold text-slate-800 dark:text-white">
                  Destinatário: {form.accountant_email || 'Nenhum e-mail de contador cadastrado ainda'}
                </p>
                <p className="text-slate-500">
                  {form.auto_send_enabled
                    ? form.schedule_frequency === 'semanal'
                      ? `Programado toda ${WEEKDAYS.find((w) => w.value === form.schedule_weekday)?.label} às 08:00.`
                      : `Programado todo ${MONTHDAYS.find((d) => d.value === form.schedule_monthday)?.label?.toLowerCase()} às 08:00.`
                    : 'Ative o seletor acima para iniciar os disparos automáticos.'}
                </p>
              </div>

              <button
                type="button"
                disabled={!form.accountant_email}
                onClick={() => showSuccess(`Pacote de teste enviado para ${form.accountant_email}!`)}
                className={sllBtnGhost + ' !py-2 !text-xs'}
              >
                <Send size={14} /> Disparar envio agora
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ==================== ABA 3: ARQUIVOS (ESTILO BLING APRIMORADO) ==================== */}
      {tab === 'arquivos' && (
        <div className="space-y-4">
          {/* Barra de exportação imediata por competência */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
            <div>
              <h2 className="text-sm font-extrabold text-slate-800 dark:text-white">Pacote de Arquivos Contábeis</h2>
              <p className="text-xs text-slate-500">
                Clique nos itens abaixo para marcar o que será enviado automaticamente ao contador ou baixe agora mesmo.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="month"
                className={sllFieldCls + ' !w-40'}
                value={exportMonth}
                onChange={(e) => setExportMonth(e.target.value)}
              />
              <button type="button" onClick={handleDownloadPack} className={sllBtnGhost}>
                <Download size={15} /> Baixar pacote ({selectedCount})
              </button>
            </div>
          </section>

          {/* Grupos: XML, Relatórios, Outros */}
          {FILE_GROUPS.map((group) => {
            const keys = group.items.map((i) => i.key);
            const allSelected = keys.every((k) => Boolean(form.selected_files[k]));
            return (
              <section
                key={group.key}
                className="space-y-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-800 dark:text-white">{group.title}</h3>
                    <p className="text-xs text-slate-500">{group.subtitle}</p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => toggleGroupAll(keys, !allSelected)}
                      className="cursor-pointer text-xs font-bold text-[color:var(--sll-b-brand)] hover:underline"
                    >
                      {allSelected ? 'Desmarcar todos' : 'Selecionar todos'}
                    </button>
                  )}
                </div>

                <div className={cn("grid gap-3", group.key === "outros" ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3")}>
                  {group.items.map((item) => {
                    const checked = Boolean(form.selected_files[item.key]);
                    const Icon = group.key === 'xml' ? FileArchive : group.key === 'relatorios' ? FileSpreadsheet : FileText;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => toggleFile(item.key)}
                        className={cn(
                          'flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition',
                          checked
                            ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] ring-1 ring-[color:var(--sll-b-brand)]'
                            : 'border-slate-200 bg-slate-50/50 hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800/30',
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Icon
                            size={17}
                            className={cn('shrink-0', checked ? 'text-[color:var(--sll-b-brand)]' : 'text-slate-400')}
                          />
                          <span className="text-sm font-bold leading-snug text-slate-800 dark:text-slate-100">
                            {item.label}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <span className="rounded-md bg-white/80 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                            {item.format}
                          </span>
                          <CheckCircle2
                            size={17}
                            className={cn(checked ? 'text-[color:var(--sll-b-brand)]' : 'text-slate-300 dark:text-slate-600')}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* ==================== MODAL DE CONFIGURAÇÃO DA INTEGRAÇÃO ==================== */}
      {activeIntegrationModal && (
        <SllModal
          open
          onOpenChange={(o) => { if (!o && !saving) setActiveIntegrationModal(null); }}
          title={`Integração — ${activeIntegrationModal.name}`}
          footer={
            <>
              <button
                type="button"
                className={sllBtnGhost}
                disabled={saving}
                onClick={() => setActiveIntegrationModal(null)}
              >
                Cancelar
              </button>
              {canEdit && (
                <button
                  type="button"
                  className={sllBtnPrimary}
                  disabled={saving}
                  onClick={() => void saveIntegrationModal()}
                >
                  {saving && <Loader2 size={15} className="animate-spin" />}
                  Salvar integração
                </button>
              )}
            </>
          }
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
              <ShieldCheck size={18} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
              <div>
                <p className="font-bold text-slate-800 dark:text-white">{activeIntegrationModal.tagline}</p>
                <p className="mt-1">{activeIntegrationModal.docsHint}</p>
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-slate-700">
              <span>Integração ativa</span>
              <input
                type="checkbox"
                disabled={!canEdit}
                className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                checked={modalDraft.active}
                onChange={(e) => setModalDraft((d) => ({ ...d, active: e.target.checked }))}
              />
            </label>

            <SllField label="Token / Chave API da Integração *">
              <input
                disabled={!canEdit}
                className={sllFieldCls + ' font-mono'}
                placeholder="Cole aqui o token gerado no painel contábil"
                value={modalDraft.api_key || ''}
                onChange={(e) => setModalDraft((d) => ({ ...d, api_key: e.target.value }))}
              />
            </SllField>

            {activeIntegrationModal.needsCompanyCode && (
              <SllField label="Código da Empresa / Filial no Sistema Contábil">
                <input
                  disabled={!canEdit}
                  className={sllFieldCls}
                  placeholder="Ex.: 00142"
                  value={modalDraft.company_code || ''}
                  onChange={(e) => setModalDraft((d) => ({ ...d, company_code: e.target.value }))}
                />
              </SllField>
            )}

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
              <input
                type="checkbox"
                disabled={!canEdit}
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[color:var(--sll-b-brand)]"
                checked={modalDraft.auto_sync_xml ?? true}
                onChange={(e) => setModalDraft((d) => ({ ...d, auto_sync_xml: e.target.checked }))}
              />
              <div>
                <p className="font-bold text-slate-800 dark:text-white">Sincronizar XMLs em tempo real ao autorizar nota</p>
                <p className="text-slate-500">Envia cada NF-e/NFC-e imediatamente após a autorização da SEFAZ.</p>
              </div>
            </label>
          </div>
        </SllModal>
      )}
    </div>
  );
}

