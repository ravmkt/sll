import { useCallback, useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import {
  BACKUP_DESTINATIONS,
  getBackupSettings,
  saveBackupSettings,
  startDropboxOAuth,
  startGoogleDriveOAuth,
  startOneDriveOAuth,
} from '../services/backupConfig';
import type { BackupDestinationMeta, BackupSettings, DestinationConfig } from '../services/backupConfig';

export function BackupDestinosPanel({ storeId }: { storeId: string }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Omit<BackupSettings, 'store_id'> | null>(null);
  const [activeDest, setActiveDest] = useState<BackupDestinationMeta | null>(null);
  const [draft, setDraft] = useState<DestinationConfig>({
    active: false,
    folder: '',
    token: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const s = await getBackupSettings(storeId);
      setForm({ ...s, destinations: s.destinations ?? {} });
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar destinos de backup.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const openDestination = (dest: BackupDestinationMeta) => {
    const existing = form?.destinations?.[dest.key];
    setDraft({
      ...existing,
      active: Boolean(existing?.active),
      folder: existing?.folder ?? '',
      token: existing?.token ?? '',
    });
    setActiveDest(dest);
  };

  const saveDestination = async () => {
    if (!activeDest || !form) return;
    setSaving(true);
    try {
      const nextForm = {
        ...form,
        destinations: {
          ...form.destinations,
          [activeDest.key]: {
            ...form.destinations[activeDest.key],
            ...draft,
          },
        },
      };
      await saveBackupSettings(storeId, nextForm);
      setForm(nextForm);
      setActiveDest(null);
      showSuccess(`Destino ${activeDest.name} salvo.`);
    } catch (e) {
      showError((e as Error).message || 'Erro ao salvar destino de backup.');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !form) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {BACKUP_DESTINATIONS.map((dest) => {
          const cfg = form.destinations[dest.key];
          const isConnected = Boolean(cfg?.active);
          return (
            <button
              key={dest.key}
              type="button"
              onClick={() => openDestination(dest)}
              className="flex min-h-[168px] flex-col items-center justify-between rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-4 text-center shadow-sm cursor-pointer transition hover:border-[color:var(--sll-b-brand)]"
            >
              <div className="flex w-full justify-end">
                {isConnected ? (
                  <span className="rounded-full border border-emerald-500/60 bg-emerald-500/10 px-3 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Conectado
                  </span>
                ) : (
                  <span className="rounded-full border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-text-muted)]">
                    Não conectado
                  </span>
                )}
              </div>

              <div className="my-3 flex h-24 w-full items-center justify-center">
                <img
                  src={dest.logo}
                  alt={dest.name}
                  loading="lazy"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                    const fb = e.currentTarget.nextElementSibling as HTMLElement | null;
                    if (fb) fb.style.display = 'inline-block';
                  }}
                  className="h-14 max-h-16 w-auto max-w-[72%] object-contain mix-blend-multiply"
                />
                <span
                  style={{ display: 'none' }}
                  className="text-xl font-extrabold text-[color:var(--sll-p-text)]"
                >
                  {dest.name}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {activeDest && (
        <SllModal
          open
          onOpenChange={(o) => {
            if (!o && !saving) setActiveDest(null);
          }}
          title={`Armazenamento — ${activeDest.name}`}
          size="md"
          footer={
            <div className="flex w-full items-center justify-end gap-2">
              <button
                type="button"
                className={sllBtnGhost}
                disabled={saving}
                onClick={() => setActiveDest(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className={sllBtnPrimary}
                disabled={saving}
                onClick={() => void saveDestination()}
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Salvar destino
              </button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] p-3 text-xs text-[color:var(--sll-text-muted)]">
              <p className="font-bold text-slate-800 dark:text-white">{activeDest.name}</p>
              <p className="mt-1">{activeDest.tagline}</p>
            </div>

            <label className="flex items-center gap-2 text-sm font-semibold text-[color:var(--sll-p-text)]">
              <input
                type="checkbox"
                checked={Boolean(draft.active)}
                onChange={(e) => setDraft((d) => ({ ...d, active: e.target.checked }))}
              />
              <span>Destino ativo</span>
            </label>

            {activeDest.key === 'google_drive' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={sllBtnPrimary}
                  onClick={() => void startGoogleDriveOAuth().catch((e) => showError((e as Error).message))}
                >
                  {draft.refresh_token || draft.access_token ? 'Reconectar / Trocar conta Google' : 'Conectar com Google Drive'}
                </button>
                {(draft.refresh_token || draft.access_token) && (
                  <button
                    type="button"
                    className="rounded-lg border border-red-300 bg-white px-3 py-2 text-xs font-bold text-red-600 transition hover:bg-red-50 dark:border-red-800 dark:bg-transparent dark:text-red-400 dark:hover:bg-red-950/40"
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        active: false,
                        access_token: '',
                        refresh_token: '',
                        account_email: '',
                      }))
                    }
                  >
                    Desconectar
                  </button>
                )}
              </div>
            )}

            {(activeDest.key === 'dropbox' || activeDest.key === 'onedrive') && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={sllBtnPrimary}
                  onClick={() =>
                    void (activeDest.key === 'dropbox'
                      ? startDropboxOAuth()
                      : startOneDriveOAuth()
                    ).catch((e) => showError((e as Error).message))
                  }
                >
                  {draft.refresh_token || draft.access_token
                    ? (activeDest.key === 'dropbox' ? 'Reconectar / Trocar conta Dropbox' : 'Reconectar / Trocar conta OneDrive')
                    : (activeDest.key === 'dropbox' ? 'Conectar com Dropbox' : 'Conectar com OneDrive')}
                </button>
                {(draft.refresh_token || draft.access_token) && (
                  <button
                    type="button"
                    className="rounded-lg border border-red-300 bg-white px-3 py-2 text-xs font-bold text-red-600 transition hover:bg-red-50 dark:border-red-800 dark:bg-transparent dark:text-red-400 dark:hover:bg-red-950/40"
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        active: false,
                        access_token: '',
                        refresh_token: '',
                        account_email: '',
                      }))
                    }
                  >
                    Desconectar
                  </button>
                )}
              </div>
            )}

            <SllField label="Pasta / caminho de destino">
              <input
                type="text"
                className={sllFieldCls}
                value={draft.folder ?? ''}
                onChange={(e) => setDraft((d) => ({ ...d, folder: e.target.value }))}
                placeholder="Ex.: /SLL-Backups"
              />
            </SllField>

            {activeDest.needsToken && (
              <SllField label="Token / Chave de acesso">
                <input
                  type="password"
                  className={sllFieldCls}
                  value={draft.token ?? ''}
                  onChange={(e) => setDraft((d) => ({ ...d, token: e.target.value }))}
                  placeholder="Cole aqui o token de acesso"
                />
              </SllField>
            )}
          </div>
        </SllModal>
      )}
    </>
  );
}

