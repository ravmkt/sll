import FrenetFeeSimulationCard from './FrenetFeeSimulationCard';
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, ShieldCheck, Star, Trash2, Unplug } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { showError, showSuccess } from '@/utils/toast';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';

interface IntegrationRow {
  id: string;
  store_id: string;
  provider: string;
  environment: 'production' | 'sandbox';
  label: string | null;
  status: string;
  is_active: boolean;
  is_default: boolean;
  updated_at: string | null;
}

const PROVIDERS = [
  {
    key: 'superfrete' as const,
    logo: '/assets/platforms/log-superfrete.png',
    name: 'SuperFrete',
    desc: 'Compare preços de Correios e transportadoras via API oficial da SuperFrete.',
    supportsSandbox: true,
    tokenHint: 'Token da API (Painel SuperFrete → Integrações → API)',
  },
  {
    key: 'frenet' as const,
    logo: '/assets/platforms/log-frenet.png',
    name: 'Frenet',
    desc: 'Conecte seu token da Frenet para cotar múltiplos contratos e transportadoras.',
    supportsSandbox: false,
    tokenHint: 'Token da API (Painel Frenet → Dados Cadastrais → Token)',
  },
  {
    key: 'freterapido' as const,
    logo: '/assets/platforms/log-freterapido.png',
    name: 'Frete Rápido',
    desc: 'Conecte seu token JWT da Frete Rápido (API v3) para cotar em paralelo na Expedição.',
    supportsSandbox: false,
    tokenHint: 'Token JWT (Painel Frete Rápido → Integrações → API v3)',
  },
  {
    key: 'intelipost' as const,
    logo: '/assets/platforms/log-Intelipost.png',
    name: 'Intelipost',
    desc: 'Conecte sua API Key da Intelipost para cotar múltiplos contratos e transportadoras.',
    supportsSandbox: false,
    tokenHint: 'API Key (Painel Intelipost / suporte Intelipost)',
  },
  {
    key: 'smartenvios' as const,
    logo: '/assets/platforms/log-SmartEnvios.png',
    name: 'SmartEnvios',
    desc: 'Conecte seu Token Embarcador da SmartEnvios (https://api.smartenvios.com).',
    supportsSandbox: false,
    tokenHint: 'Token Embarcador (Painel SmartEnvios → Integrações)',
  },
  {
    key: 'mandae' as const,
    logo: '/assets/platforms/log-mandae.png',
    name: 'Mandaê',
    desc: 'Conecte seu token da API v2 da Mandaê (suporta Sandbox e Produção).',
    supportsSandbox: true,
    tokenHint: 'Token da API (Painel Mandaê → Configurações → API)',
  },
];

async function invokeManage<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('shipping-integrations-manage', { body });
  if (error) {
    let msg = error.message || 'Erro ao comunicar com o servidor.';
    try {
      const b = await error.context?.json?.();
      if (b?.error) msg = String(b.error);
    } catch { /* sem corpo JSON */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

export default function ShippingIntegrationsCard({
  storeId,
  canEdit,
}: {
  storeId: string;
  canEdit: boolean;
}) {
  const [rows, setRows] = useState<IntegrationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingProvider, setSavingProvider] = useState<string | null>(null);
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [envs, setEnvs] = useState<Record<string, 'production' | 'sandbox'>>({
    superfrete: 'production',
    frenet: 'production',
    mandae: 'production',
  });

  const load = useCallback(async () => {
    if (!storeId) return;
    setLoading(true);
    try {
      const res = await invokeManage<{ integrations: IntegrationRow[] }>({
        action: 'list',
        store_id: storeId,
      });
      setRows(res.integrations ?? []);
      const nextEnvs: Record<string, 'production' | 'sandbox'> = {
        superfrete: 'production',
        frenet: 'production',
      };
      for (const r of res.integrations ?? []) {
        if ((r.provider === 'superfrete' || r.provider === 'mandae') && (r.environment === 'sandbox' || r.environment === 'production')) {
          nextEnvs[r.provider] = r.environment;
        }
      }
      setEnvs(nextEnvs);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar integradoras de frete.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const byProvider = (p: string) => rows.find((r) => r.provider === p) ?? null;

  async function handleSave(provider: 'superfrete' | 'frenet' | 'freterapido' | 'intelipost' | 'smartenvios' | 'mandae') {
    const token = (tokens[provider] ?? '').trim();
    if (token.length < 8) {
      showError('Cole um token válido antes de salvar.');
      return;
    }
    setSavingProvider(provider);
    try {
      await invokeManage({
        action: 'upsert',
        store_id: storeId,
        provider,
        environment: (provider === 'frenet' || provider === 'freterapido' || provider === 'intelipost' || provider === 'smartenvios') ? 'production' : (envs[provider] ?? 'production'),
        token,
      });
      setTokens((prev) => ({ ...prev, [provider]: '' }));
      showSuccess(`${provider === 'superfrete' ? 'SuperFrete' : provider === 'freterapido' ? 'Frete Rápido' : provider === 'intelipost' ? 'Intelipost' : provider === 'smartenvios' ? 'SmartEnvios' : provider === 'mandae' ? 'Mandaê' : 'Frenet'} conectado com segurança.`);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSavingProvider(null);
    }
  }

  async function handleSetDefault(provider: string) {
    setSavingProvider(provider);
    try {
      await invokeManage({ action: 'set_default', store_id: storeId, provider });
      showSuccess('Integradora padrão atualizada para cálculo de economia.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSavingProvider(null);
    }
  }

  async function handleDisconnect(provider: 'superfrete' | 'frenet' | 'freterapido' | 'intelipost' | 'smartenvios' | 'mandae') {
    setSavingProvider(provider);
    try {
      await invokeManage({ action: 'disconnect', store_id: storeId, provider });
      showSuccess(`${provider === 'superfrete' ? 'SuperFrete' : provider === 'freterapido' ? 'Frete Rápido' : provider === 'intelipost' ? 'Intelipost' : provider === 'smartenvios' ? 'SmartEnvios' : provider === 'mandae' ? 'Mandaê' : 'Frenet'} desconectado.`);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSavingProvider(null);
    }
  }

  return (
    <div className="mt-4 space-y-4 rounded-xl border border-[color:var(--sll-b-border,var(--sll-border))] bg-[color:var(--sll-b-surface,var(--sll-surface))] p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-[color:var(--sll-text)]">
            <ShieldCheck size={18} className="text-[color:var(--sll-b-brand)]" />
            Multi-cotação · Integradoras adicionais
          </h3>
          <p className="mt-1 text-xs text-[color:var(--sll-text-muted)]">
            Conecte SuperFrete e Frenet para comparar preços em paralelo no painel de envio. Os tokens são criptografados com AES-256 no servidor e nunca ficam expostos no navegador.
          </p>
        </div>
        {loading && <Loader2 size={16} className="animate-spin text-[color:var(--sll-text-muted)]" />}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {PROVIDERS.map((p) => {
          const item = byProvider(p.key);
          const connected = item?.status === 'connected';
          const busy = savingProvider === p.key;

          return (
            <div
              key={p.key}
              className="flex flex-col justify-between gap-3 rounded-lg border border-[color:var(--sll-b-border,var(--sll-border))] p-4"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex h-24 w-full items-center justify-center py-2">
  <img
    src={p.logo}
    alt={p.name}
    loading="lazy"
    className="h-20 max-h-24 w-auto max-w-[85%] object-contain mix-blend-multiply"
  />
</div>
                  <div className="flex items-center gap-1.5">
                    {item?.is_default && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--sll-b-brand-soft)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-brand)]">
                        <Star size={10} /> Padrão (economia)
                      </span>
                    )}
                    {connected ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 size={11} /> Conectado
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[color:var(--sll-b-border,var(--sll-border))] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--sll-text-muted)]">
                        <Unplug size={11} /> Não conectado
                      </span>
                    )}
                  </div>
                </div>

                <p className="text-xs text-[color:var(--sll-text-muted)]">{p.desc}</p>

                {p.supportsSandbox && (
                  <SllField label="Ambiente" className="w-full">
                    <select
                      className={sllFieldCls}
                      value={envs[p.key] ?? 'production'}
                      disabled={!canEdit || busy}
                      onChange={(e) =>
                        setEnvs((prev) => ({ ...prev, [p.key]: e.target.value as 'production' | 'sandbox' }))
                      }
                    >
                      <option value="production">Produção</option>
                      <option value="sandbox">Sandbox (testes)</option>
                    </select>
                  </SllField>
                )}

                <SllField label={connected ? 'Atualizar token (opcional)' : 'Token da API *'} className="w-full">
                  <input
                    type="password"
                    className={sllFieldCls}
                    disabled={!canEdit || busy}
                    value={tokens[p.key] ?? ''}
                    onChange={(e) => setTokens((prev) => ({ ...prev, [p.key]: e.target.value }))}
                    placeholder={connected ? '•••••••••••••••• (cole para substituir)' : p.tokenHint}
                    autoComplete="new-password"
                  />
                </SllField>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={!canEdit || busy || (tokens[p.key] ?? '').trim().length < 8}
                  onClick={() => void handleSave(p.key)}
                  className={sllBtnPrimary + ' inline-flex items-center gap-1.5 text-xs'}
                >
                  {busy ? <Loader2 size={13} className="animate-spin" /> : <KeyRound size={13} />}
                  {connected ? 'Atualizar token' : 'Conectar'}
                </button>

                {connected && !item?.is_default && (
                  <button
                    type="button"
                    disabled={!canEdit || busy}
                    onClick={() => void handleSetDefault(p.key)}
                    className={sllBtnGhost + ' inline-flex items-center gap-1 text-xs'}
                  >
                    <Star size={12} /> Definir como padrão
                  </button>
                )}

                {connected && (
                  <button
                    type="button"
                    disabled={!canEdit || busy}
                    onClick={() => void handleDisconnect(p.key)}
                    className={sllBtnGhost + ' inline-flex items-center gap-1 text-xs text-rose-600 dark:text-rose-400'}
                  >
                    <Trash2 size={12} /> Desconectar
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}


