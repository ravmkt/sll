import { runIsolatedRestoreTest } from '../services/backupIntegrity';
import { exportAllGestorToExcel } from '../services/exportPlanilhas';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Clock, Cloud, DatabaseBackup, Download,
  FolderOpen, FolderSync, HardDriveDownload, History, Loader2, Plug, RotateCcw,
  Save, Send, ShieldCheck, Upload,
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
  dispatchBackupToCloud, finishDropboxOAuth, finishGoogleDriveOAuth, finishOneDriveOAuth, fmtBytes, getBackupSettings, getBackupSnapshot,
  isScheduledBackupOverdue, startDropboxOAuth, startGoogleDriveOAuth, startOneDriveOAuth,
  getSelectedLocalDirectoryName, listBackupHistory, pickLocalBackupDirectory,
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
  const [dirty, setDirty] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [testingCloud, setTestingCloud] = useState(false);

  const [form, setForm] = useState<Omit<BackupSettings, 'store_id'>>(EMPTY_BACKUP_SETTINGS);
  const [history, setHistory] = useState<BackupHistoryItem[]>([]);
  const [pickedFolderName, setPickedFolderName] = useState<string | null>(() => getSelectedLocalDirectoryName());

  const [destModal, setDestModal] = useState<BackupDestinationMeta | null>(null);
  const [destDraft, setDestDraft] = useState<DestinationConfig>({ active: true, folder: '' });

  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreSource, setRestoreSource] = useState<'history' | 'file'>('history');
  const [selectedHistoryId, setSelectedHistoryId] = useState<string>('');
  const [uploadedSnapshot, setUploadedSnapshot] = useState<any>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [restoreModules, setRestoreModules] = useState<Record<string, boolean>>({ ...DEFAULT_BACKUP_MODULES });
  const [restoring, setRestoring] = useState(false);
  const [testingRestore, setTestingRestore] = useState(false);
  const [lastTestInfo, setLastTestInfo] = useState<{ ok: boolean; text: string } | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [manualBackupModal, setManualBackupModal] = useState<{
    ok: boolean;
    title: string;
    message: string;
    details?: string[];
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // OAuth Google Drive: controle do retorno ?code=...&state=sll_gdrive_oauth
  const oauthHandledRef = useRef(false);
  const [oauthStatus, setOauthStatus] = useState<'idle' | 'connecting' | 'ok' | 'error'>('idle');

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
      setDirty(false);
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
  // OAuth backup: consome o ?code= retornado (Google Drive, Dropbox ou OneDrive) e persiste os tokens
  useEffect(() => {
    if (lojaLoading || oauthHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const providerMap: Record<string, 'google_drive' | 'dropbox' | 'onedrive'> = {
      sll_gdrive_oauth: 'google_drive',
      sll_dropbox_oauth: 'dropbox',
      sll_onedrive_oauth: 'onedrive',
    };
    const provider = providerMap[params.get('state') || ''];
    if (!code || !provider) return;
    if (!storeId) return; // espera o LojaContext resolver o store_id antes de persistir
    oauthHandledRef.current = true;
    // Limpa a URL na hora: evita reprocessar o mesmo code em refresh/F5
    window.history.replaceState({}, '', window.location.pathname);
    setOauthStatus('connecting');
    void (async () => {
      try {
        const tokens = provider === 'google_drive'
          ? await finishGoogleDriveOAuth(code, storeId)
          : provider === 'dropbox'
            ? await finishDropboxOAuth(code, storeId)
            : await finishOneDriveOAuth(code, storeId);
        // Le o estado mais recente do banco e faz merge apenas do destino conectado
        const fresh = await getBackupSettings(storeId);
        const previous = fresh.destinations[provider] || {};
        const destCfg = {
          ...previous,
          active: true,
          access_token: tokens.access_token,
          refresh_token: tokens.refresh_token || previous.refresh_token || '',
          account_email: tokens.email || previous.account_email || '',
          updated_at: new Date().toISOString(),
        };
        const nextDestinations = { ...fresh.destinations, [provider]: destCfg };
        await saveBackupSettings(storeId, { ...fresh, destinations: nextDestinations });
        setForm((f) => ({ ...f, destinations: { ...f.destinations, ...nextDestinations } }));
        setDestDraft((d) => ({ ...d, ...destCfg }));
        setOauthStatus('ok');
        const label = provider === 'google_drive' ? 'Google Drive' : provider === 'dropbox' ? 'Dropbox' : 'OneDrive';
        showSuccess(`${label} conectado${destCfg.account_email ? ` (${destCfg.account_email})` : ''}! Tokens salvos com renovacao automatica.`);
      } catch (e) {
        setOauthStatus('error');
        showError(`Falha ao concluir a conexao: ${(e as Error).message}`);
      }
    })();
  }, [lojaLoading, storeId]);

  const activeDestinationsCount = useMemo(
    () => Object.values(form.destinations).filter((d) => d?.active).length,
    [form.destinations],
  );

  const handleSave = async () => {
    if (!storeId) return;
    setSaving(true);
    try {
      await saveBackupSettings(storeId, form);
      setDirty(false);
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
      const { item, cloudMessages } = await runManualBackup(storeId, form, true);
      await loadAll();
      setManualBackupModal({
        ok: true,
        title: 'Backup realizado com sucesso',
        message: `Foram salvos ${item.records_count} registros (${fmtBytes(item.size_bytes)}).`,
        details: [
          ...(form.destinations.sll_cloud?.active ? ['SLL Hub Cloud: salvo no histórico interno'] : []),
          ...(form.destinations.s3_custom?.active
            ? [`Servidor / Computador: salvo na pasta ${pickedFolderName || form.destinations.s3_custom?.folder || 'selecionada'}`]
            : []),
          ...(cloudMessages && cloudMessages.length > 0 ? cloudMessages : []),
        ],
      });
    } catch (e) {
      const msg = (e as Error).message || 'Erro desconhecido ao gerar backup.';
      setManualBackupModal({
        ok: false,
        title: 'Falha ao realizar o backup',
        message: msg,
      });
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

  const handlePickLocalFolder = async () => {
    try {
      const folderName = await pickLocalBackupDirectory();
      setPickedFolderName(folderName);
      setDestDraft((d) => ({ ...d, active: true, folder: folderName }));
      showSuccess(`Pasta "${folderName}" vinculada! Os próximos backups manuais gravarão direto nela.`);
    } catch (e) {
      showError((e as Error).message);
    }
  };

  const handleTestCloudSend = async () => {
    if (!destModal || !storeId) return;
    setTestingCloud(true);
    try {
      const testPayload = JSON.stringify({
        test: true,
        app: 'SLL Hub — Gestor',
        store_id: storeId,
        tested_at: new Date().toISOString(),
      }, null, 2);
      const res = await dispatchBackupToCloud(destModal.key, destDraft, 'sll-teste-conexao.json', testPayload);
      if (res.ok) {
        showSuccess(`Conexão validada! Arquivo de teste enviado para ${destModal.name}.`);
      } else {
        showError(res.message);
      }
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setTestingCloud(false);
    }
  };

  const saveDestinationModal = async () => {
    if (!destModal || !storeId) return;
    if (destModal.needsToken && destDraft.active && !destDraft.access_token?.trim()) {
      showError(`Informe o ${destModal.tokenLabel || 'token'} para ativar ${destModal.name}.`);
      return;
    }
    if (destModal.isWebhookOrS3 && destDraft.active && !destDraft.endpoint?.trim() && !destDraft.bucket?.trim()) {
      showError('Informe a URL do Servidor / Webhook ou o nome do Bucket.');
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
    setDirty(true);
    setDestModal(null);
    showSuccess(`Destino ${destModal.name} alterado. Clique em "Salvar configurações" para gravar.`);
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
        subtitle="Proteja os dados do seu Gestor com backups automáticos agendados, salvamento em HD externo/servidor local ou nuvem."
        actions={
          canEdit ? (
            <div className="flex flex-wrap items-center gap-2">
              {dirty && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200">
                  <AlertTriangle size={12} /> Alterações não salvas
                </span>
              )}
              <button type="button" disabled={saving} onClick={() => void handleSave()} className={sllBtnPrimary}>
                {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                Salvar configurações
              </button>
            </div>
          ) : undefined
        }
      />

      {/* ==================== CARD 2: LOCAL DO BACKUP & INTEGRAÇÕES ==================== */}
      <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Cloud size={19} className="text-[color:var(--sll-b-brand)]" />
            <div>
              <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Local do Backup (Computador, HD Externo, Servidor & Nuvem)</h2>
              <p className="text-xs text-slate-500">
                Escolha onde salvar seus backups ({activeDestinationsCount} destino(s) ativo(s)). Clique em um card para configurar.
                {activeDestinationsCount === 0 && (
                  <span className="mt-2 block rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                    Agendamento pausado: nenhum local de backup está ativo no momento. Ative pelo menos um destino abaixo para poder ligar o backup automático.
                  </span>
                )}
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {BACKUP_DESTINATIONS.map((dest) => {
            const cfg = form.destinations[dest.key];
            const isConnected = Boolean(cfg?.active);
            const subtitleFolder =
              dest.isLocalFolder && pickedFolderName
                ? `Pasta vinculada: ${pickedFolderName}`
                : cfg?.folder
                  ? (dest.isNative ? "Salvo na lista visual abaixo" : `Pasta: ${cfg.folder}`)
                  : null;

            return (
              <button
                key={dest.key}
                type="button"
                onClick={() => openDestinationModal(dest)}
                className={cn(
                  'group flex cursor-pointer flex-col items-center justify-between gap-3 rounded-2xl border bg-white p-5 text-center transition hover:shadow-md dark:bg-slate-900',
                  isConnected
                    ? 'border-emerald-400 dark:border-emerald-600'
                    : 'border-slate-200 hover:border-[color:var(--sll-b-brand)] dark:border-slate-700',
                )}
              >
                <div className="flex h-20 w-full items-center justify-center">
                  <img
                    src={dest.logo}
                    alt={dest.name}
                    className="max-h-20 w-full object-contain mix-blend-multiply dark:mix-blend-normal transition group-hover:scale-105"
                  />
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

                <div>
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {dest.tagline}
                  </p>
                  {isConnected && subtitleFolder && (
                    <p className="mt-2 truncate font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      {subtitleFolder}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
          </div>
        </section>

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

          <button
            type="button"
            disabled={!canEdit}
            onClick={() => {
              if (!form.enabled && activeDestinationsCount === 0) {
                showError('Ative pelo menos um local de backup (SLLhub cloud, Google Drive, Dropbox ou Servidor) antes de ligar o backup automático.');
                return;
              }
              setForm((f) => ({ ...f, enabled: !f.enabled }));
              setDirty(true);
            }}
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

        <div className={cn('grid gap-4 sm:grid-cols-2 lg:grid-cols-4', !form.enabled && 'opacity-65')}>
          <SllField label="Frequência *">
            <select
              disabled={!canEdit || !form.enabled}
              className={sllFieldCls}
              value={form.frequency}
              onChange={(e) => { setForm((f) => ({ ...f, frequency: e.target.value as BackupFrequency })); setDirty(true); }}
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
                onChange={(e) => { setForm((f) => ({ ...f, weekday: Number(e.target.value) })); setDirty(true); }}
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
                onChange={(e) => { setForm((f) => ({ ...f, monthday: Number(e.target.value) })); setDirty(true); }}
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
              onChange={(e) => { setForm((f) => ({ ...f, schedule_time: e.target.value })); setDirty(true); }}
            />
          </SllField>

          <SllField label="Manter histórico de">
            <select
              disabled={!canEdit || !form.enabled}
              className={sllFieldCls}
              value={form.retention_count}
              onChange={(e) => { setForm((f) => ({ ...f, retention_count: Number(e.target.value) })); setDirty(true); }}
            >
              <option value={5}>Últimos 5 backups</option>
              <option value={10}>Últimos 10 backups</option>
              <option value={30}>Últimos 30 backups</option>
            </select>
          </SllField>
        </div>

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
                    {
                      setForm((f) => ({
                        ...f,
                        included_modules: { ...f.included_modules, [m.key]: !checked },
                      }));
                      setDirty(true);
                    }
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

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-700 dark:bg-slate-800/40">
          <div className="flex items-start gap-3">
            <Clock size={20} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
            <div className="text-xs">
              <p className="font-extrabold text-slate-800 dark:text-white">
                Último backup: <span className="text-[color:var(--sll-b-brand)]">{fmtDateTime(form.last_backup_at)}</span>
              </p>
              <p className="mt-0.5 text-slate-500">
                {form.last_backup_at
                  ? `${form.last_backup_records ?? 0} registro(s) salvos · Tamanho: ${fmtBytes(form.last_backup_size_bytes)} · Destino: ${form.last_backup_destination || 'Nuvem SLL'}`
                  : 'Clique em "Fazer backup manual" para gerar sua primeira cópia de segurança agora.'}
              </p>
            
                {lastTestInfo && (
                  <p className={`mt-1 text-xs font-bold ${lastTestInfo.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                    {lastTestInfo.text}
                  </p>
                )}</div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <>
              <button
                type="button"
                disabled={testingRestore || history.length === 0}
                onClick={() => {
                  if (!history.length) return;
                  setTestingRestore(true);
                  void (async () => {
                    try {
                      const latest = history[0];
                      const snap = await getBackupSnapshot(latest.id);
                      const res = await runIsolatedRestoreTest(snap, latest.records_count);
                      const nowStr = new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
                      if (res.ok) {
                        setLastTestInfo({ ok: true, text: `Último teste OK: ${nowStr} (${res.actualRecords} registros íntegros)` });
                        showSuccess(`Teste isolado OK! ${res.actualRecords} registros validados com SHA-256.`);
                      } else {
                        setLastTestInfo({ ok: false, text: `Falha no teste (${nowStr}): ${res.error}` });
                        showError(`Backup com problema detectado: ${res.error}`);
                      }
                    } catch (e) {
                      showError(`Erro ao testar restauração: ${(e as Error).message}`);
                    } finally {
                      setTestingRestore(false);
                    }
                  })();
                }}
                className={sllBtnGhost + ' !py-2 !text-xs'}
              >
                {testingRestore ? <Loader2 size={14} className="animate-spin" /> : null}
                Testar restauração
              </button>
              <button
                type="button"
                disabled={exportingExcel || !storeId}
                onClick={() => {
                  if (!storeId) return;
                  setExportingExcel(true);
                  void exportAllGestorToExcel(storeId)
                    .then((r) => showSuccess(`Planilha completa exportada (${r.total} registros).`))
                    .catch((e) => showError(`Erro ao exportar planilha: ${(e as Error).message}`))
                    .finally(() => setExportingExcel(false));
                }}
                className={sllBtnGhost + ' !py-2 !text-xs'}
              >
                {exportingExcel ? <Loader2 size={14} className="animate-spin" /> : null}
                Exportar Excel
              </button>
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
              </>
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

      {/* ==================== MODAL: CONFIGURAR DESTINO DE BACKUP ==================== */}
      {destModal && (
        <SllModal
          open
          size="md"
          onOpenChange={(o) => { if (!o) setDestModal(null); }}
          title={
            destModal.key === 'sll_cloud'
              ? 'SLL Hub Cloud - Backup interno'
              : destModal.key === 'google_drive'
                ? 'Google Drive'
                : destModal.key === 'dropbox'
                  ? 'Dropbox'
                  : destModal.isLocalFolder
                    ? 'Servidor/computador - Backup externo'
                    : destModal.name
          }
          footer={
            <div className="flex w-full items-center justify-end gap-2">
              <button
                type="button"
                className={sllBtnGhost}
                onClick={() => setDestModal(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className={sllBtnPrimary}
                disabled={!canEdit}
                onClick={() => {
                  if (!destModal || !storeId) return;
                  const nextDestinations = { ...form.destinations, [destModal.key]: destDraft };
                  const nextActiveCount = Object.values(nextDestinations).filter((d) => d?.active).length;
                  const pausedByZero = nextActiveCount === 0 && form.enabled;
                  const nextForm = {
                    ...form,
                    destinations: nextDestinations,
                    enabled: nextActiveCount === 0 ? false : form.enabled,
                  };
                  setForm(nextForm);
                  setDestModal(null);
                  void saveBackupSettings(storeId, nextForm)
                    .then(() => {
                      setDirty(false);
                      if (pausedByZero) {
                        showError('Agendamento pausado: você desligou todos os locais de backup. Ative pelo menos um destino para reativar o backup automático.');
                      } else {
                        showSuccess(destModal.name + ' salvo com sucesso!');
                      }
                    })
                    .catch((e) => showError('Erro ao salvar ' + destModal.name + ': ' + (e as Error).message));
                }}
              >
                Salvar
              </button>
            </div>
          }
        >
          <div className="space-y-5 py-2 text-center">
            {destModal.logo && (
              <div className="flex justify-center">
                <img
                  src={destModal.logo}
                  alt={destModal.name}
                  className="h-16 w-auto bg-transparent object-contain mix-blend-multiply dark:mix-blend-normal dark:drop-shadow-[0_0_8px_rgba(255,255,255,0.12)]"
                />
              </div>
            )}

            <p className="mx-auto max-w-sm text-sm leading-relaxed text-[color:var(--sll-p-text-muted)]">
              {destModal.key === 'dropbox' && (
                <>Cópia de segurança guardada dentro do seu Dropbox.<br />Não ocupa o armazenamento do seu plano.</>
              )}
              {destModal.key === 'google_drive' && (
                <>Cópia de segurança guardada dentro do seu Google Drive.<br />Não ocupa o armazenamento do seu plano.</>
              )}
              {destModal.key === 'sll_cloud' && (
                <>Cópia de segurança guardada dentro do próprio SLL Hub.<br />Ocupa o armazenamento do seu plano.</>
              )}
              {destModal.isLocalFolder && (
                <>Cópia de segurança guardada dentro do seu computador/servidor.<br />Não ocupa o armazenamento do seu plano.</>
              )}
            </p>

            {(destModal.key === 'dropbox' || destModal.key === 'google_drive') && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)]/30 px-4 py-3 text-left">
                <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                  {destDraft.refresh_token || destDraft.access_token
                    ? (destDraft.account_email
                        ? `Conta conectada: ${destDraft.account_email}`
                        : `Conta ${destModal.key === 'dropbox' ? 'Dropbox' : 'Google Drive'} conectada`)
                    : `Autorize o acesso à sua conta ${destModal.key === 'dropbox' ? 'Dropbox' : 'Google Drive'}:`}
                </span>

                {destDraft.refresh_token || destDraft.access_token ? (
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => {
                      const cleared = {
                        ...destDraft,
                        active: false,
                        access_token: '',
                        refresh_token: '',
                        account_email: '',
                        updated_at: new Date().toISOString(),
                      };
                      setDestDraft(cleared);
                      if (storeId) {
                        const nextDestinations = { ...form.destinations, [destModal.key]: cleared };
                        const nextActiveCount = Object.values(nextDestinations).filter((d) => d?.active).length;
                        const pausedByZero = nextActiveCount === 0 && form.enabled;
                        const nextForm = {
                          ...form,
                          destinations: nextDestinations,
                          enabled: nextActiveCount === 0 ? false : form.enabled,
                        };
                        setForm(nextForm);
                        void saveBackupSettings(storeId, nextForm)
                          .then(() => {
                            if (pausedByZero) {
                              showError('Agendamento pausado: você desconectou todos os locais de backup.');
                            } else {
                              showSuccess(`${destModal.name} desconectado com sucesso!`);
                            }
                          })
                          .catch((e) => showError(`Erro ao desconectar: ${(e as Error).message}`));
                      }
                    }}
                    className="shrink-0 rounded-lg border border-red-300 bg-white px-5 py-2 text-xs font-bold text-red-600 transition hover:bg-red-50 dark:border-red-800 dark:bg-transparent dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    Desconectar
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() =>
                      void (destModal.key === 'dropbox'
                        ? startDropboxOAuth()
                        : startGoogleDriveOAuth()
                      ).catch((e) => showError((e as Error).message))
                    }
                    className={sllBtnPrimary + ' shrink-0 !px-6 !py-2 !text-xs'}
                  >
                    Conectar
                  </button>
                )}
              </div>
            )}

            {(destModal.key === 'sll_cloud' || destModal.isLocalFolder) && (
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => {
                  const nextActive = !destDraft.active;
                  setDestDraft((d) => ({ ...d, active: nextActive }));
                  if (destModal.isLocalFolder && nextActive && !pickedFolderName) {
                    void handlePickLocalFolder();
                  }
                }}
                className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition ${
                  destDraft.active
                    ? 'border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)]/30'
                    : 'border-slate-200 bg-transparent dark:border-slate-700'
                }`}
              >
                <span className="text-base font-bold text-slate-800 dark:text-white">
                  Ativar backup
                </span>
                <span className="flex items-center gap-2.5">
                  <span className={`text-xs font-bold ${destDraft.active ? 'text-[color:var(--sll-b-brand)]' : 'text-slate-500 dark:text-slate-400'}`}>
                    {destDraft.active ? 'Ligado' : 'Desligado'}
                  </span>
                  <span
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                      destDraft.active ? 'bg-[color:var(--sll-b-brand)]' : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        destDraft.active ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </span>
              </button>
            )}

            {(destModal.key === 'google_drive' || destModal.key === 'dropbox') && (
              <div className="text-left">
                <SllField label={destModal.key === 'dropbox' ? 'Pasta no Dropbox (começando com /)' : 'Pasta de destino no Google Drive'}>
                  <input
                    disabled={!canEdit}
                    className={sllFieldCls}
                    placeholder={destModal.key === 'dropbox' ? '/SLL Hub Backups' : 'SLL Hub Backups'}
                    value={destDraft.folder || ''}
                    onChange={(e) => setDestDraft((d) => ({ ...d, folder: e.target.value }))}
                  />
                </SllField>
              </div>
            )}

            {destModal.isLocalFolder && (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left dark:border-slate-700 dark:bg-slate-800/40">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs">
                    <span className="font-bold text-slate-700 dark:text-slate-200">Pasta selecionada: </span>
                    <span className="font-mono text-slate-600 dark:text-slate-300">
                      {pickedFolderName || destDraft.folder || 'Nenhuma pasta escolhida ainda'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => void handlePickLocalFolder()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[color:var(--sll-b-brand-border)] bg-white px-3 py-1.5 text-xs font-bold text-[color:var(--sll-b-brand)] transition hover:bg-[color:var(--sll-b-brand-soft)] dark:bg-transparent"
                  >
                    <FolderOpen size={13} />
                    {pickedFolderName || destDraft.folder ? 'Trocar pasta' : 'Escolher pasta'}
                  </button>
                </div>
              </div>
            )}

            {oauthStatus === 'connecting' && (destModal.key === 'dropbox' || destModal.key === 'google_drive') && (
              <p className="flex items-center justify-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                <Loader2 size={13} className="animate-spin" />
                Concluindo autorização...
              </p>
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
            <div className="flex items-start gap-3 rounded-2xl border-2 border-rose-500 bg-rose-50 p-4 text-rose-950 shadow-sm dark:border-rose-600 dark:bg-rose-950/40 dark:text-rose-100">
              <AlertTriangle size={24} className="mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
              <div className="space-y-1 text-sm">
                <p className="font-extrabold uppercase tracking-wide text-rose-700 dark:text-rose-300">
                  Atenção: faça um backup manual antes de restaurar!
                </p>
                <p className="text-xs leading-relaxed">
                  Ao confirmar a restauração, <strong>suas informações voltarão para a data do backup selecionado</strong>. Qualquer alteração feita depois dessa data poderá ser sobrescrita pelos dados antigos. Recomendamos gerar um <strong>backup manual agora</strong> antes de prosseguir.
                </p>
              </div>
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
      {manualBackupModal && (
        <SllModal
          open
          size="md"
          onOpenChange={(o) => { if (!o) setManualBackupModal(null); }}
          title={manualBackupModal.title}
          footer={
            <div className="flex w-full justify-end">
              <button
                type="button"
                className={sllBtnPrimary}
                onClick={() => setManualBackupModal(null)}
              >
                OK
              </button>
            </div>
          }
        >
          <div className="space-y-4 py-2 text-center">
            <div
              className={`mx-auto flex h-12 w-12 items-center justify-center rounded-full ${
                manualBackupModal.ok
                  ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400'
                  : 'bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-400'
              }`}
            >
              {manualBackupModal.ok ? <CheckCircle2 size={26} /> : <AlertTriangle size={26} />}
            </div>
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              {manualBackupModal.message}
            </p>
            {manualBackupModal.details && manualBackupModal.details.length > 0 && (
              <ul className="space-y-1 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-300">
                {manualBackupModal.details.map((d, idx) => (
                  <li key={idx}>• {d}</li>
                ))}
              </ul>
            )}
          </div>
        </SllModal>
      )}
    </div>
  );
}





