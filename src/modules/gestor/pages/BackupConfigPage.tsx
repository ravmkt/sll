import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Clock, Cloud, DatabaseBackup, Download,
  FolderSync, HardDriveDownload, History, Loader2, Plug, RotateCcw,
  Save, ShieldCheck, Upload,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { useGestorAccess } from '../hooks/useGestorAccess';
import {
  BACKUP_DESTINATIONS, BACKUP_MODULES, DEFAULT_BACKUP_MODULES, EMPTY_BACKUP_SETTINGS,
  fmtBytes, getBackupSettings, getBackupSnapshot, listBackupHistory,
  restoreBackupSnapshot, runManualBackup, saveBackupSettings,
} from '../services/backupConfig';
import type {
  BackupDestinationMeta, BackupFrequency, BackupHistoryItem,
  BackupSettings, DestinationConfig,
} from '../services/backupConfig';

const WEEKDAYS = [
  { value: 0, label: 'Domingo' },
  { value: 1, label: 'Segunda-feira' },
  { value: 2, label: 'Terça-feira' },
  { value: 3, label: 'Quarta-feira' },
  { value: 4, label: 'Quinta-feira' },
  { value: 5, label: 'Sexta-feira' },
  { value: 6, label: 'Sábado' },
];

const MONTHDAYS = Array.from({ length: 28 }, (_, i) => ({
  value: i + 1,
  label: `Dia ${String(i + 1).padStart(2, '0')} de cada mês`,
}));

const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR') : 'Nenhum backup realizado ainda';

export default function BackupConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const { can } = useGestorAccess();
  const canEdit = can('configuracoes', 'editar');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [backingUp, setBackingUp] = useState(false);

  const [form, setForm] = useState<Omit<BackupSettings, 'store_id'>>(EMPTY_BACKUP_SETTINGS);
  const [history, setHistory] = useState<BackupHistoryItem[]>([]);

  // Modal de Integração de Destino (Google Drive, Dropbox, OneDrive, S3...)
  const [destModal, setDestModal] = useState<BackupDestinationMeta | null>(null);
  const [destDraft, setDestDraft] = useState<DestinationConfig>({ active: true, folder: '' });

  // Modal de Restauração de Backup
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreSource, setRestoreSource] = useState<'history' | 'file'>('history');
  const [selectedHistoryId, setSelectedHistoryId] = useState<string>('');
  const [uploadedSnapshot, setUploadedSnapshot] = useState<any>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [restoreModules, setRestoreModules] = useState<Record<string, boolean>>({ ...DEFAULT_BACKUP_MODULES });
  const [restoring, setRestoring] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadAll = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const [cfg, hist] = await Promise.all([
        getBackupSettings(storeId),
        listBackupHistory(storeId).catch(() => [] as BackupHistoryItem[]),
      ]);
      const { store_id: _ignored, ...rest } = cfg;
      setForm(rest);
      setHistory(hist);
      if (hist.length > 0) setSelectedHistoryId(hist[0].id);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar configurações de backup.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    if (!lojaLoading) void loadAll();
  }, [lojaLoading, loadAll]);

  const activeDestinationsCount = useMemo(
    () => Object.values(form.destinations).filter((d) => d?.active).length,
    [form.destinations],
  );

  const handleSave = async () => {
    if (!storeId) return;
    setSaving(true);
    try {
      await saveBackupSettings(storeId, form);
      showSuccess('Configurações de backup salvas com sucesso.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleManualBackup = async () => {
    if (!storeId) return;
    setBackingUp(true);
    try {
      const item = await runManualBackup(storeId, form, true);
      showSuccess(`Backup gerado (${item.records_count} registros · ${fmtBytes(item.size_bytes)}) e baixado!`);
      await loadAll();
    } catch (e) {
      showError((e as Error).message || 'Erro ao gerar backup.');
    } finally {
      setBackingUp(false);
    }
  };

  const openDestinationModal = (meta: BackupDestinationMeta) => {
    const current = form.destinations[meta.key];
    setDestDraft(
      current
        ? { ...current }
        : { active: true, folder: meta.folderPlaceholder },
    );
    setDestModal(meta);
  };

  const saveDestinationModal = async () => {
    if (!destModal || !storeId) return;
    if (destModal.needsToken && destDraft.active && !destDraft.access_token?.trim()) {
      showError(`Informe o ${destModal.tokenLabel || 'token/conta'} para ativar ${destModal.name}.`);
      return;
    }
    if (destModal.isS3 && destDraft.active && !destDraft.bucket?.trim()) {
      showError('Informe o nome do Bucket S3 / R2.');
      return;
    }

    const nextForm: Omit<BackupSettings, 'store_id'> = {
      ...form,
      destinations: {
        ...form.destinations,
        [destModal.key]: {
          ...destDraft,
          updated_at: new Date().toISOString(),
        },
      },
    };
    setForm(nextForm);
    setDestModal(null);

    setSaving(true);
    try {
      await saveBackupSettings(storeId, nextForm);
      showSuccess(`Destino ${destModal.name} atualizado.`);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handlePickRestoreFile = async (file?: File) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed?.tables) {
        showError('Este arquivo JSON não é um backup válido do SLL Gestor.');
        return;
      }
      setUploadedSnapshot(parsed);
      setUploadedFileName(file.name);
      showSuccess('Arquivo de backup carregado. Confira os módulos abaixo antes de restaurar.');
    } catch {
      showError('Não foi possível ler o arquivo JSON.');
    }
  };

  const handleConfirmRestore = async () => {
    if (!storeId) return;
    setRestoring(true);
    try {
      let snapshot = uploadedSnapshot;
      if (restoreSource === 'history') {
        if (!selectedHistoryId) throw new Error('Selecione um ponto de restauração na lista.');
        const row = await getBackupSnapshot(selectedHistoryId);
        snapshot = row?.snapshot_data;
      }
      if (!snapshot) throw new Error('Selecione um backup válido para restaurar.');

      const count = await restoreBackupSnapshot(storeId, snapshot, restoreModules);
      showSuccess(`Restauração concluída! ${count} registro(s) restaurado(s) com segurança.`);
      setRestoreOpen(false);
      await loadAll();
    } catch (e) {
      showError((e as Error).message || 'Erro ao restaurar backup.');
    } finally {
      setRestoring(false);
    }
  };

  const handleDownloadHistoryItem = async (item: BackupHistoryItem) => {
    try {
      const row = await getBackupSnapshot(item.id);
      if (!row?.snapshot_data) {
        showError('Snapshot não disponível para download.');
        return;
      }
      const blob = new Blob([JSON.stringify(row.snapshot_data, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.file_name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      showError((e as Error).message);
    }
  };

  if (loading || lojaLoading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Backup & Restauração"
        subtitle="Proteja os dados do seu Gestor com backups automáticos agendados e cópias em nuvem."
        actions={
          canEdit ? (
            <button type="button" disabled={saving} onClick={() => void handleSave()} className={sllBtnPrimary}>
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              Salvar configurações
            </button>
          ) : undefined
        }
      />

      {/* ==================== CARD 1: AGENDAMENTO, STATUS E AÇÕES ==================== */}
      <section className="space-y-5 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
              <DatabaseBackup size={20} />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Backup Automático & Restauração</h2>
              <p className="text-xs text-slate-500">Agende cópias periódicas de segurança ou gere/restaure um backup manualmente a qualquer momento.</p>
            </div>
          </div>

          {/* Seletor Ativar / Desativar */}
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => setForm((f) => ({ ...f, enabled: !f.enabled }))}
            className={cn(
              'inline-flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-2.5 text-sm font-bold transition',
              form.enabled
                ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800/50',
            )}
          >
            <span
              className={cn(
                'relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors',
                form.enabled ? 'bg-[color:var(--sll-b-brand)]' : 'bg-slate-300 dark:bg-slate-600',
              )}
            >
              <span
                className={cn(
                  'inline-block h-4 w-4 translate-y-0.5 rounded-full bg-white shadow transition-transform',
                  form.enabled ? 'translate-x-4.5' : 'translate-x-0.5',
                )}
              />
            </span>
            <span>{form.enabled ? 'Backup automático ativado' : 'Backup automático desativado'}</span>
          </button>
        </div>

        {/* Agendamento por Dia e Hora */}
        <div className={cn('grid gap-4 sm:grid-cols-2 lg:grid-cols-4', !form.enabled && 'opacity-65')}>
          <SllField label="Frequência *">
            <select
              disabled={!canEdit || !form.enabled}
              className={sllFieldCls}
              value={form.frequency}
              onChange={(e) => setForm((f) => ({ ...f, frequency: e.target.value as BackupFrequency }))}
            >
              <option value="diario">Diário (Todos os dias)</option>
              <option value="semanal">Semanal (1× por semana)</option>
              <option value="mensal">Mensal (1× por mês)</option>
            </select>
          </SllField>

          {form.frequency === 'semanal' && (
            <SllField label="Dia da semana *">
              <select
                disabled={!canEdit || !form.enabled}
                className={sllFieldCls}
                value={form.weekday}
                onChange={(e) => setForm((f) => ({ ...f, weekday: Number(e.target.value) }))}
              >
                {WEEKDAYS.map((w) => (
                  <option key={w.value} value={w.value}>{w.label}</option>
                ))}
              </select>
            </SllField>
          )}

          {form.frequency === 'mensal' && (
            <SllField label="Dia do mês *">
              <select
                disabled={!canEdit || !form.enabled}
                className={sllFieldCls}
                value={form.monthday}
                onChange={(e) => setForm((f) => ({ ...f, monthday: Number(e.target.value) }))}
              >
                {MONTHDAYS.map((d) => (
                  <option key={d.value} value={d.value}>{d.label}</option>
                ))}
              </select>
            </SllField>
          )}

          {form.frequency === 'diario' && (
            <SllField label="Dias de execução">
              <input disabled className={sllFieldCls} value="Todos os dias (Seg a Dom)" />
            </SllField>
          )}

          <SllField label="Horário do backup *">
            <input
              type="time"
              disabled={!canEdit || !form.enabled}
              className={sllFieldCls + ' font-mono'}
              value={form.schedule_time}
              onChange={(e) => setForm((f) => ({ ...f, schedule_time: e.target.value }))}
            />
          </SllField>

          <SllField label="Manter histórico de">
            <select
              disabled={!canEdit || !form.enabled}
              className={sllFieldCls}
              value={form.retention_count}
              onChange={(e) => setForm((f) => ({ ...f, retention_count: Number(e.target.value) }))}
            >
              <option value={5}>Últimos 5 backups</option>
              <option value={10}>Últimos 10 backups</option>
              <option value={30}>Últimos 30 backups</option>
            </select>
          </SllField>
        </div>

        {/* Módulos incluídos no backup */}
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Dados incluídos no backup:</p>
          <div className="flex flex-wrap gap-2">
            {BACKUP_MODULES.map((m) => {
              const checked = Boolean(form.included_modules[m.key]);
              return (
                <button
                  key={m.key}
                  type="button"
                  disabled={!canEdit}
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      included_modules: { ...f.included_modules, [m.key]: !checked },
                    }))
                  }
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition',
                    checked
                      ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                      : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800/40',
                  )}
                >
                  <CheckCircle2 size={13} className={checked ? 'opacity-100' : 'opacity-30'} />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Barra de Status do Último Backup + Botões Manual e Restaurar */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-700 dark:bg-slate-800/40">
          <div className="flex items-start gap-3">
            <Clock size={20} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
            <div className="text-xs">
              <p className="font-extrabold text-slate-800 dark:text-white">
                Último backup: <span className="text-[color:var(--sll-b-brand)]">{fmtDateTime(form.last_backup_at)}</span>
              </p>
              <p className="mt-0.5 text-slate-500">
                {form.last_backup_at
                  ? `${form.last_backup_records ?? 0} registro(s) salvos · Tamanho: ${fmtBytes(form.last_backup_size_bytes)} · Destino: ${form.last_backup_destination || 'SLL Cloud'}`
                  : 'Clique em "Fazer backup manual" para gerar sua primeira cópia de segurança agora.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setRestoreSource(history.length > 0 ? 'history' : 'file');
                  setRestoreOpen(true);
                }}
                className={sllBtnGhost}
              >
                <RotateCcw size={15} /> Restaurar backup
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                disabled={backingUp}
                onClick={() => void handleManualBackup()}
                className={sllBtnPrimary}
              >
                {backingUp ? <Loader2 size={15} className="animate-spin" /> : <HardDriveDownload size={15} />}
                Fazer backup manual
              </button>
            )}
          </div>
        </div>
      </section>

      {/* ==================== CARD 2: LOCAL DO BACKUP & INTEGRAÇÕES ==================== */}
      <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Cloud size={19} className="text-[color:var(--sll-b-brand)]" />
            <div>
              <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Local do Backup (Nuvem & Integrações)</h2>
              <p className="text-xs text-slate-500">
                Escolha onde os arquivos de backup serão armazenados automaticamente ({activeDestinationsCount} destino(s) ativo(s)).
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {BACKUP_DESTINATIONS.map((dest) => {
            const cfg = form.destinations[dest.key];
            const isConnected = Boolean(cfg?.active);
            return (
              <button
                key={dest.key}
                type="button"
                onClick={() => openDestinationModal(dest)}
                className={cn(
                  'group flex cursor-pointer flex-col justify-between rounded-2xl border p-4 text-left transition hover:shadow-md',
                  isConnected
                    ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-700/60 dark:bg-emerald-950/20'
                    : 'border-slate-200 bg-[color:var(--sll-b-bg-0)] hover:border-[color:var(--sll-b-brand)] dark:border-slate-700',
                )}
              >
                <div>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div className={cn('flex h-11 w-11 items-center justify-center rounded-xl text-sm font-black tracking-tight', dest.accentBg, dest.accentText)}>
                      {dest.initials}
                    </div>
                    {isConnected ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
                        <CheckCircle2 size={11} /> Ativo
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        {dest.badge}
                      </span>
                    )}
                  </div>

                  <h3 className="text-sm font-extrabold text-slate-800 group-hover:text-[color:var(--sll-b-brand)] dark:text-white">
                    {dest.name}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {dest.tagline}
                  </p>
                </div>

                <div className="mt-4 flex items-center gap-1.5 border-t border-slate-100 pt-2.5 text-xs font-bold text-[color:var(--sll-b-brand)] dark:border-slate-800">
                  <Plug size={13} />
                  <span>{isConnected ? 'Configurar pasta / destino' : 'Conectar destino'}</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* ==================== HISTÓRICO DE BACKUPS RECENTES ==================== */}
      {history.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <History size={17} className="text-[color:var(--sll-b-brand)]" />
            <h3 className="text-sm font-extrabold text-slate-800 dark:text-white">Histórico de Backups Realizados</h3>
          </div>

          <div className="space-y-2">
            {history.map((h) => (
              <div
                key={h.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-2.5 text-xs dark:border-slate-700"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-slate-800 dark:text-white">{h.file_name}</span>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                      {h.trigger_type === 'manual' ? 'Manual' : 'Agendado'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-slate-500">
                    {fmtDateTime(h.created_at)} · {h.records_count} registro(s) · {fmtBytes(h.size_bytes)} · Destino: {h.destination}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleDownloadHistoryItem(h)}
                  className={sllBtnGhost + ' !py-1.5 !text-xs'}
                >
                  <Download size={13} /> Baixar arquivo
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ==================== MODAL: CONFIGURAR DESTINO DE NUVEM ==================== */}
      {destModal && (
        <SllModal
          open
          onOpenChange={(o) => { if (!o && !saving) setDestModal(null); }}
          title={`Local do Backup — ${destModal.name}`}
          footer={
            <>
              <button type="button" className={sllBtnGhost} disabled={saving} onClick={() => setDestModal(null)}>
                Cancelar
              </button>
              {canEdit && (
                <button type="button" className={sllBtnPrimary} disabled={saving} onClick={() => void saveDestinationModal()}>
                  {saving && <Loader2 size={15} className="animate-spin" />}
                  Salvar destino
                </button>
              )}
            </>
          }
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
              <FolderSync size={18} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
              <p>{destModal.tagline}</p>
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold dark:border-slate-700">
              <span>Enviar backups para {destModal.name}</span>
              <input
                type="checkbox"
                disabled={!canEdit}
                className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                checked={destDraft.active}
                onChange={(e) => setDestDraft((d) => ({ ...d, active: e.target.checked }))}
              />
            </label>

            <SllField label={destModal.folderLabel}>
              <input
                disabled={!canEdit}
                className={sllFieldCls}
                placeholder={destModal.folderPlaceholder}
                value={destDraft.folder || ''}
                onChange={(e) => setDestDraft((d) => ({ ...d, folder: e.target.value }))}
              />
            </SllField>

            {destModal.needsToken && (
              <SllField label={`${destModal.tokenLabel || 'Credencial / Token'} *`}>
                <input
                  disabled={!canEdit}
                  className={sllFieldCls + ' font-mono'}
                  placeholder="Cole o token ou e-mail vinculado"
                  value={destDraft.access_token || ''}
                  onChange={(e) => setDestDraft((d) => ({ ...d, access_token: e.target.value }))}
                />
              </SllField>
            )}

            {destModal.isS3 && (
              <>
                <SllField label="Nome do Bucket S3 / R2 *">
                  <input
                    disabled={!canEdit}
                    className={sllFieldCls + ' font-mono'}
                    placeholder="ex: minha-empresa-backups"
                    value={destDraft.bucket || ''}
                    onChange={(e) => setDestDraft((d) => ({ ...d, bucket: e.target.value }))}
                  />
                </SllField>
                <SllField label="Endpoint / URL (opcional para AWS)">
                  <input
                    disabled={!canEdit}
                    className={sllFieldCls + ' font-mono'}
                    placeholder="https://s3.sa-east-1.amazonaws.com"
                    value={destDraft.endpoint || ''}
                    onChange={(e) => setDestDraft((d) => ({ ...d, endpoint: e.target.value }))}
                  />
                </SllField>
              </>
            )}
          </div>
        </SllModal>
      )}

      {/* ==================== MODAL: RESTAURAR BACKUP ==================== */}
      {restoreOpen && (
        <SllModal
          open
          size="lg"
          onOpenChange={(o) => { if (!o && !restoring) setRestoreOpen(false); }}
          title="Restaurar Backup do Gestor"
          footer={
            <>
              <button type="button" className={sllBtnGhost} disabled={restoring} onClick={() => setRestoreOpen(false)}>
                Cancelar
              </button>
              <button
                type="button"
                className={sllBtnPrimary}
                disabled={restoring || (restoreSource === 'history' && !selectedHistoryId) || (restoreSource === 'file' && !uploadedSnapshot)}
                onClick={() => void handleConfirmRestore()}
              >
                {restoring ? <Loader2 size={15} className="animate-spin" /> : <RotateCcw size={15} />}
                Confirmar restauração
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/20 dark:text-amber-200">
              <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-600" />
              <p>
                A restauração atualiza os registros existentes com os valores salvos na data do backup selecionado e recria itens que tenham sido excluídos.
              </p>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setRestoreSource('history')}
                className={cn(
                  'cursor-pointer rounded-xl border px-4 py-2 text-xs font-bold transition',
                  restoreSource === 'history'
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                    : 'border-slate-200 dark:border-slate-700',
                )}
              >
                Escolher do Histórico ({history.length})
              </button>
              <button
                type="button"
                onClick={() => setRestoreSource('file')}
                className={cn(
                  'cursor-pointer rounded-xl border px-4 py-2 text-xs font-bold transition',
                  restoreSource === 'file'
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                    : 'border-slate-200 dark:border-slate-700',
                )}
              >
                Enviar Arquivo (.JSON)
              </button>
            </div>

            {restoreSource === 'history' ? (
              history.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
                  Nenhum backup salvo no histórico ainda. Envie um arquivo .JSON na aba ao lado.
                </p>
              ) : (
                <SllField label="Selecione o ponto de restauração">
                  <select
                    className={sllFieldCls}
                    value={selectedHistoryId}
                    onChange={(e) => setSelectedHistoryId(e.target.value)}
                  >
                    {history.map((h) => (
                      <option key={h.id} value={h.id}>
                        {fmtDateTime(h.created_at)} — {h.file_name} ({h.records_count} registros)
                      </option>
                    ))}
                  </select>
                </SllField>
              )
            ) : (
              <div>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => void handlePickRestoreFile(e.target.files?.[0])}
                />
                <div
                  onClick={() => fileRef.current?.click()}
                  className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 text-center transition hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800/40"
                >
                  <Upload size={24} className="mb-2 text-[color:var(--sll-b-brand)]" />
                  <p className="text-xs font-bold text-slate-800 dark:text-white">
                    {uploadedFileName || 'Clique para selecionar o arquivo de backup (.json)'}
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Selecione o que deseja restaurar:</p>
              <div className="flex flex-wrap gap-2">
                {BACKUP_MODULES.filter((m) => m.key !== 'pedidos' && m.key !== 'notas_fiscais').map((m) => {
                  const checked = Boolean(restoreModules[m.key]);
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setRestoreModules((r) => ({ ...r, [m.key]: !checked }))}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold',
                        checked
                          ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                          : 'border-slate-200 text-slate-500 dark:border-slate-700',
                      )}
                    >
                      <ShieldCheck size={13} />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </SllModal>
      )}
    </div>
  );
}
