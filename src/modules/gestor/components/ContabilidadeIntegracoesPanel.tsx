import { useCallback, useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import {
  ACCOUNTING_INTEGRATIONS,
  EMPTY_CONTABILIDADE,
  getContabilidadeSettings,
  saveContabilidadeSettings,
} from '../services/contabilidadeConfig';
import type {
  AccountingIntegrationMeta,
  ContabilidadeSettings,
  IntegrationConfig,
} from '../services/contabilidadeConfig';

export function ContabilidadeIntegracoesPanel({ storeId }: { storeId: string }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Omit<ContabilidadeSettings, 'store_id'>>(EMPTY_CONTABILIDADE);
  const [activeModal, setActiveModal] = useState<AccountingIntegrationMeta | null>(null);
  const [draft, setDraft] = useState<IntegrationConfig>({
    active: true,
    api_key: '',
    company_code: '',
    auto_sync_xml: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const s = await getContabilidadeSettings(storeId);
      setForm({
        ...EMPTY_CONTABILIDADE,
        ...s,
        integrations: s.integrations ?? {},
      });
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar integrações contábeis.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const openIntegration = (item: AccountingIntegrationMeta) => {
    const existing = form.integrations[item.key];
    setDraft({
      active: existing?.active ?? true,
      api_key: existing?.api_key ?? '',
      company_code: existing?.company_code ?? '',
      auto_sync_xml: existing?.auto_sync_xml ?? true,
    });
    setActiveModal(item);
  };

  const saveModal = async () => {
    if (!activeModal) return;
    if (draft.active && !draft.api_key?.trim()) {
      showError('Informe a chave API / Token da integração para ativar.');
      return;
    }
    setSaving(true);
    try {
      const nextForm = {
        ...form,
        integrations: {
          ...form.integrations,
          [activeModal.key]: {
            ...draft,
            api_key: draft.api_key?.trim() ?? '',
            company_code: draft.company_code?.trim() ?? '',
          },
        },
      };
      await saveContabilidadeSettings(storeId, nextForm);
      setForm(nextForm);
      setActiveModal(null);
      showSuccess(`Integração ${activeModal.name} salva.`);
    } catch (e) {
      showError((e as Error).message || 'Erro ao salvar integração.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {ACCOUNTING_INTEGRATIONS.map((item) => {
          const cfg = form.integrations[item.key];
          const isConnected = Boolean(cfg?.active && cfg?.api_key);
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => openIntegration(item)}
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
                  src={`/assets/platforms/cont-${item.key}.png`}
                  alt={item.name}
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
                  {item.name}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {activeModal && (
        <SllModal
          open
          onOpenChange={(o) => {
            if (!o && !saving) setActiveModal(null);
          }}
          title={`Integração — ${activeModal.name}`}
          size="md"
          footer={
            <div className="flex w-full items-center justify-end gap-2">
              <button
                type="button"
                className={sllBtnGhost}
                disabled={saving}
                onClick={() => setActiveModal(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className={sllBtnPrimary}
                disabled={saving}
                onClick={() => void saveModal()}
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Salvar integração
              </button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] p-3 text-xs text-[color:var(--sll-text-muted)]">
              <p className="font-bold text-slate-800 dark:text-white">{activeModal.tagline}</p>
              <p className="mt-1">{activeModal.docsHint}</p>
            </div>

            <label className="flex items-center gap-2 text-sm font-semibold text-[color:var(--sll-p-text)]">
              <input
                type="checkbox"
                checked={draft.active}
                onChange={(e) => setDraft((d) => ({ ...d, active: e.target.checked }))}
              />
              <span>Integração ativa</span>
            </label>

            <SllField label="Token / Chave API da Integração *">
              <input
                type="password"
                className={sllFieldCls}
                value={draft.api_key ?? ''}
                onChange={(e) => setDraft((d) => ({ ...d, api_key: e.target.value }))}
                placeholder="Cole aqui o token ou chave API"
              />
            </SllField>

            {activeModal.needsCompanyCode && (
              <SllField label="Código da empresa">
                <input
                  type="text"
                  className={sllFieldCls}
                  value={draft.company_code ?? ''}
                  onChange={(e) => setDraft((d) => ({ ...d, company_code: e.target.value }))}
                  placeholder="Ex.: 12345"
                />
              </SllField>
            )}

            <label className="flex items-center gap-2 text-sm text-[color:var(--sll-p-text)]">
              <input
                type="checkbox"
                checked={draft.auto_sync_xml}
                onChange={(e) => setDraft((d) => ({ ...d, auto_sync_xml: e.target.checked }))}
              />
              <span>Sincronizar XMLs automaticamente</span>
            </label>
          </div>
        </SllModal>
      )}
    </>
  );
}
