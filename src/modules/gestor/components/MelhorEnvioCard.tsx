import { supabase } from '@/lib/supabase';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink, Loader2, Plug } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { disconnectMelhorEnvio, getMelhorEnvioConnection, startMelhorEnvioConnect } from '../services/melhorEnvio';
import type { MelhorEnvioConnection } from '../services/melhorEnvio';
import { getOriginStatus } from '../services/freteQuote';
import type { OriginStatus } from '../services/freteQuote';

const sectionCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const innerGatewayCardCls =
  'flex cursor-pointer flex-col justify-between rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm transition hover:border-[color:var(--sll-b-brand)]';

const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleDateString('pt-BR') : '—');

type TokenProviderKey = 'frenet' | 'superfrete' | 'freterapido' | 'intelipost' | 'smartenvios' | 'mandae';
type IntegrationKey = 'melhorenvio' | TokenProviderKey | 'conectenvios';

const TOKEN_PROVIDER_KEYS = new Set<string>([
  'frenet',
  'superfrete',
  'freterapido',
  'intelipost',
  'smartenvios',
  'mandae',
]);

function isTokenProvider(key: IntegrationKey): key is TokenProviderKey {
  return TOKEN_PROVIDER_KEYS.has(key);
}

const PROVIDER_LABELS: Record<TokenProviderKey, string> = {
  frenet: 'Frenet',
  superfrete: 'SuperFrete',
  freterapido: 'Frete Rápido',
  intelipost: 'Intelipost',
  smartenvios: 'SmartEnvios',
  mandae: 'Mandaê',
};

interface ShippingIntegrationMeta {
  id: string;
  provider: string;
  environment: 'production' | 'sandbox';
  status: string;
  is_active: boolean;
  is_default: boolean;
}

async function invokeShippingManage<T>(body: Record<string, unknown>): Promise<T> {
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

type ProviderMeta = {
  key: IntegrationKey;
  name: string;
  logo: string;
  description: string;
  available: boolean;
  supportsSandbox?: boolean;
  signupUrl?: string;
  tokenUrl?: string;
  tokenPlaceholder?: string;
  tokenSteps?: string[];
};

const PROVIDERS: ProviderMeta[] = [
  {
    key: 'melhorenvio',
    name: 'Melhor Envio',
    logo: '/assets/platforms/log-melhorenvio.png',
    description: 'Cotação automática de Correios e transportadoras e emissão de etiquetas direto pelo pedido.',
    available: true,
    signupUrl: 'https://melhorenvio.com.br/',
  },
  {
    key: 'frenet',
    name: 'Frenet',
    logo: '/assets/platforms/log-frenet.png',
    description: 'Gateway de fretes multi-transportadoras e regras personalizadas.',
    available: true,
    signupUrl: 'https://www.frenet.com.br/',
    tokenUrl: 'https://painel.frenet.com.br/',
    tokenPlaceholder: 'Painel Frenet → Dados Cadastrais → Token',
    tokenSteps: [
      'Acesse sua conta em painel.frenet.com.br.',
      'No canto superior direito, clique no ícone de usuário e abra Dados Cadastrais.',
      'Role até Chaves de acesso, copie o Token e cole no campo abaixo.',
    ],
  },
  {
    key: 'superfrete',
    name: 'SuperFrete',
    logo: '/assets/platforms/log-superfrete.png',
    description: 'Fretes com desconto nos Correios e emissão rápida de etiquetas.',
    available: true,
    supportsSandbox: true,
    signupUrl: 'https://web.superfrete.com/',
    tokenUrl: 'https://web.superfrete.com/#/integrations/select-integration-platform',
    tokenPlaceholder: 'Painel SuperFrete → Integrações → API',
    tokenSteps: [
      'Acesse sua conta em web.superfrete.com e vá em Integrações.',
      'No rodapé da página, em "Tem um site ou app próprio?", clique em Integrar.',
      'Preencha os dados da loja, clique em Criar token e cole o código abaixo.',
    ],
  },
  {
    key: 'freterapido',
    name: 'Frete Rápido',
    logo: '/assets/platforms/log-freterapido.png',
    description: 'Cotação em tempo real via API v3 com múltiplos contratos e transportadoras.',
    available: true,
    signupUrl: 'https://freterapido.com/',
    tokenPlaceholder: 'Token JWT (Painel Frete Rápido → Integrações → API v3)',
    tokenSteps: [
      'Acesse sua conta no painel da Frete Rápido.',
      'Vá em Integrações → API v3 e gere/copie o seu Token JWT.',
      'Cole o token no campo abaixo para ativar na multi-cotação.',
    ],
  },
  {
    key: 'intelipost',
    name: 'Intelipost',
    logo: '/assets/platforms/log-Intelipost.png',
    description: 'Gestão de fretes multi-transportadoras com cotação via API Intelipost.',
    available: true,
    signupUrl: 'https://www.intelipost.com.br/',
    tokenPlaceholder: 'API Key (Painel Intelipost / suporte Intelipost)',
    tokenSteps: [
      'Acesse sua conta Intelipost ou solicite a API Key ao suporte.',
      'Copie a chave (api-key) da sua conta de produção.',
      'Cole a chave no campo abaixo para ativar na multi-cotação.',
    ],
  },
  {
    key: 'smartenvios',
    name: 'SmartEnvios',
    logo: '/assets/platforms/log-SmartEnvios.png',
    description: 'Hub de fretes integrado com o Token Embarcador da SmartEnvios.',
    available: true,
    signupUrl: 'https://www.smartenvios.com/',
    tokenPlaceholder: 'Token Embarcador (Painel SmartEnvios → Integrações)',
    tokenSteps: [
      'Acesse sua conta no painel da SmartEnvios.',
      'Entre em Integrações e copie o Token Embarcador.',
      'Cole o token no campo abaixo para salvar a conexão com segurança.',
    ],
  },
  {
    key: 'mandae',
    name: 'Mandaê',
    logo: '/assets/platforms/log-mandae.png',
    description: 'API v2 da Mandaê com suporte a Sandbox e Produção.',
    available: true,
    supportsSandbox: true,
    signupUrl: 'https://www.mandae.com.br/',
    tokenPlaceholder: 'Token da API (Painel Mandaê → Configurações → API)',
    tokenSteps: [
      'Acesse sua conta no painel da Mandaê.',
      'Abra Configurações → API e copie o token de acesso.',
      'Escolha o ambiente (Produção ou Sandbox) e cole o token abaixo.',
    ],
  },
  {
    key: 'conectenvios',
    name: 'ConectEnvios',
    logo: '/assets/platforms/log-conectenvios.png',
    description: 'Hub de cotação e despacho integrado com transportadoras parceiras.',
    available: false,
    signupUrl: 'https://www.conectenvios.com.br/',
  },
];

export default function MelhorEnvioCard({ storeId, canEdit }: { storeId: string; canEdit: boolean }) {
  const [params, setParams] = useSearchParams();
  const [conn, setConn] = useState<MelhorEnvioConnection | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [origin, setOrigin] = useState<OriginStatus | null>(null);
  const [selected, setSelected] = useState<IntegrationKey | null>(null);
  const [extraIntegrations, setExtraIntegrations] = useState<ShippingIntegrationMeta[]>([]);
  const [extraToken, setExtraToken] = useState('');
  const [extraEnv, setExtraEnv] = useState<'production' | 'sandbox'>('production');
  const [extraBusy, setExtraBusy] = useState(false);

  const loadExtras = useCallback(async () => {
    if (!storeId) return;
    try {
      const res = await invokeShippingManage<{ integrations: ShippingIntegrationMeta[] }>({
        action: 'list',
        store_id: storeId,
      });
      setExtraIntegrations(res.integrations ?? []);
    } catch { /* mantém lista atual */ }
  }, [storeId]);

  useEffect(() => {
    void loadExtras();
  }, [loadExtras]);

  const getExtra = (key: IntegrationKey) =>
    extraIntegrations.find((r) => r.provider === key) ?? null;

  async function saveExtra(provider: TokenProviderKey) {
    const token = extraToken.trim();
    if (token.length < 8) {
      showError('Cole um token válido antes de salvar.');
      return;
    }
    setExtraBusy(true);
    try {
      const supportsSandbox = provider === 'superfrete' || provider === 'mandae';
      await invokeShippingManage({
        action: 'upsert',
        store_id: storeId,
        provider,
        environment: supportsSandbox ? extraEnv : 'production',
        token,
      });
      setExtraToken('');
      showSuccess(`${PROVIDER_LABELS[provider]} conectado com segurança.`);
      await loadExtras();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setExtraBusy(false);
    }
  }

  async function setExtraDefault(provider: TokenProviderKey) {
    setExtraBusy(true);
    try {
      await invokeShippingManage({ action: 'set_default', store_id: storeId, provider });
      showSuccess('Integradora padrão atualizada para cálculo de economia.');
      await loadExtras();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setExtraBusy(false);
    }
  }

  async function disconnectExtra(provider: TokenProviderKey) {
    setExtraBusy(true);
    try {
      await invokeShippingManage({ action: 'disconnect', store_id: storeId, provider });
      setConfirming(false);
      showSuccess(`${PROVIDER_LABELS[provider]} desconectado.`);
      await loadExtras();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setExtraBusy(false);
    }
  }

  const load = useCallback(async () => {
    try {
      setConn(await getMelhorEnvioConnection(storeId));
      setOrigin(await getOriginStatus(storeId).catch(() => null));
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar as integrações.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { void load(); }, [load]);

  // Retorno do OAuth: ?melhorenvio=connected|error&message=...
  useEffect(() => {
    const r = params.get('melhorenvio');
    if (!r) return;
    if (r === 'connected') {
      showSuccess('Melhor Envio conectado.');
      setSelected('melhorenvio');
      void load();
    } else {
      showError(params.get('message') || 'Não foi possível conectar o Melhor Envio.');
      setSelected('melhorenvio');
    }
    const next = new URLSearchParams(params);
    next.delete('melhorenvio'); next.delete('message');
    setParams(next, { replace: true });
  }, [params, setParams, load]);

  const disconnect = async () => {
    setBusy(true);
    try {
      await disconnectMelhorEnvio(storeId);
      setConn(null); setConfirming(false);
      showSuccess('Melhor Envio desconectado.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    setBusy(true);
    try {
      const o0 = await getOriginStatus(storeId);
      setOrigin(o0);
      if (!o0.complete) throw new Error('Complete o endereço da empresa antes de conectar. Faltam: ' + o0.missing.join(', ') + '.');
      const r = (await startMelhorEnvioConnect(storeId)) as unknown;
      const o = (r ?? {}) as { url?: string; authorize_url?: string; authorizeUrl?: string };
      const url = typeof r === 'string' ? r : (o.url ?? o.authorize_url ?? o.authorizeUrl);
      if (!url) throw new Error('A função não retornou a URL de autorização.');
      window.location.href = url;
    } catch (e) {
      showError((e as Error).message || 'Não foi possível iniciar a conexão.');
      setBusy(false);
    }
  };

  const expired = conn?.status === 'expired';
  const activeProvider = selected ? PROVIDERS.find((p) => p.key === selected) ?? null : null;

  return (
    <section className={sectionCls}>
      <div className="mb-4">
        <div className="flex items-center gap-2">
          <Plug size={18} className="text-[color:var(--sll-b-brand)]" />
          <h3 className="sll-card-title">Integrações</h3>
        </div>
        <p className="sll-caption mt-1">
          Clique em uma integração para configurar ou gerenciar a conexão.
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-6">
          <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PROVIDERS.map((p) => {
            const isMe = p.key === 'melhorenvio';
            const isConnected = isMe && !!conn && !expired;
            const isExpired = isMe && !!conn && expired;
            const isTok = isTokenProvider(p.key);
            const tokConnected = isTok && getExtra(p.key)?.status === 'connected';

            return (
              <button
                key={p.key}
                type="button"
                onClick={() => {
                  setConfirming(false);
                  setExtraToken('');
                  const ex = getExtra(p.key);
                  setExtraEnv(ex?.environment === 'sandbox' ? 'sandbox' : 'production');
                  setSelected(p.key);
                }}
                className={innerGatewayCardCls + (!p.available ? ' opacity-85' : '')}
              >
                <div className="flex w-full justify-end">
                  {isConnected && (
                    <span className="rounded-full border border-emerald-500/60 bg-emerald-500/10 px-3 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      Conectado
                    </span>
                  )}
                  {isExpired && (
                    <span className="rounded-full border border-amber-500/60 bg-amber-500/10 px-3 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                      Expirado
                    </span>
                  )}
                  {isMe && !conn && (
                    <span className="rounded-full border border-[color:var(--sll-b-card-bd)] px-3 py-0.5 text-xs font-medium text-[color:var(--sll-text-muted)]">
                      Não conectado
                    </span>
                  )}
                  {isTok && (
                    tokConnected ? (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                        Conectado
                      </span>
                    ) : (
                      <span className="rounded-full border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--sll-text-muted)]">
                        Não conectado
                      </span>
                    )
                  )}
                  {!p.available && (
                    <span className="rounded-full border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--sll-text-muted)]">
                      Em breve
                    </span>
                  )}
                </div>

                <div className="my-3 flex h-24 w-full items-center justify-center px-6 py-4">
                  <img
                    src={p.logo}
                    alt={p.name}
                    className={
                      'h-20 max-h-24 w-auto max-w-[85%] object-contain mix-blend-multiply ' +
                      (!p.available ? 'grayscale opacity-75' : '')
                    }
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {activeProvider && (
        <SllModal
          open
          onOpenChange={(v) => { if (!v && !busy) { setSelected(null); setConfirming(false); } }}
          title={`Integração · ${activeProvider.name}`}
          size="md"
          footer={
            activeProvider.key === 'melhorenvio' && canEdit ? (
              <div className="flex w-full flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => { setSelected(null); setConfirming(false); }}
                  className={sllBtnGhost}
                >
                  Fechar
                </button>

                <div className="flex items-center gap-2">
                  {conn && !confirming && (
                    <button type="button" className={sllBtnGhost} onClick={() => setConfirming(true)}>
                      Desconectar
                    </button>
                  )}
                  {conn && confirming && (
                    <>
                      <button type="button" className={sllBtnGhost} disabled={busy} onClick={() => setConfirming(false)}>
                        Cancelar
                      </button>
                      <button type="button" className={sllBtnPrimary} disabled={busy} onClick={() => void disconnect()}>
                        {busy && <Loader2 size={15} className="animate-spin" />}Confirmar desconexão
                      </button>
                    </>
                  )}
                  {(!conn || expired) && (
                    <button type="button" className={sllBtnPrimary} disabled={busy} onClick={() => void connect()}>
                      {busy && <Loader2 size={15} className="animate-spin" />}
                      {expired ? 'Reconectar conta' : 'Conectar Melhor Envio'}
                    </button>
                  )}
                </div>
              </div>
            ) : isTokenProvider(activeProvider.key) ? (() => {
              const ex = getExtra(activeProvider.key);
              const isConn = ex?.status === 'connected';
              const pKey = activeProvider.key;
              return (
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <button type="button" className={sllBtnGhost} disabled={extraBusy} onClick={() => { setSelected(null); setConfirming(false); }}>
                    Fechar
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    {isConn && !confirming && (
                      <button type="button" className={sllBtnGhost} disabled={!canEdit || extraBusy} onClick={() => setConfirming(true)}>
                        Desconectar
                      </button>
                    )}
                    {isConn && confirming && (
                      <>
                        <button type="button" className={sllBtnGhost} disabled={extraBusy} onClick={() => setConfirming(false)}>
                          Cancelar
                        </button>
                        <button type="button" className={sllBtnPrimary} disabled={!canEdit || extraBusy} onClick={() => void disconnectExtra(pKey)}>
                          {extraBusy && <Loader2 size={15} className="animate-spin" />} Confirmar desconexão
                        </button>
                      </>
                    )}
                    {isConn && !ex?.is_default && !confirming && (
                      <button type="button" className={sllBtnGhost} disabled={!canEdit || extraBusy} onClick={() => void setExtraDefault(pKey)}>
                        Definir como padrão
                      </button>
                    )}
                    <button
                      type="button"
                      className={sllBtnPrimary}
                      disabled={!canEdit || extraBusy || extraToken.trim().length < 8}
                      onClick={() => void saveExtra(pKey)}
                    >
                      {extraBusy && <Loader2 size={15} className="animate-spin" />}
                      {isConn ? 'Atualizar token' : `Conectar ${activeProvider.name}`}
                    </button>
                  </div>
                </div>
              );
            })() : (
              <button type="button" onClick={() => setSelected(null)} className={sllBtnPrimary}>
                Fechar
              </button>
            )
          }
        >
          <div className="space-y-4">
            <section className="flex items-center gap-4 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
              <div className="flex h-16 w-44 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[color:var(--sll-b-bd-200)] bg-white p-1.5">
                <img
                  src={activeProvider.logo}
                  alt={activeProvider.name}
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-base font-bold text-[color:var(--sll-b-tx-100)]">{activeProvider.name}</h4>
                  {activeProvider.key === 'melhorenvio' && conn && (
                    <span className={'rounded-full px-2.5 py-0.5 text-[11px] font-bold ' + (expired ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800')}>
                      {expired ? 'Expirado' : 'Conectado'}
                    </span>
                  )}
                  {activeProvider.key === 'melhorenvio' && conn?.env === 'sandbox' && (
                    <span className="rounded-full bg-[color:var(--sll-surface-2)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-text)]">
                      Sandbox
                    </span>
                  )}
                  {isTokenProvider(activeProvider.key) && (() => {
                    const ex = getExtra(activeProvider.key);
                    const isConn = ex?.status === 'connected';
                    return (
                      <>
                        <span className={'rounded-full px-2.5 py-0.5 text-[11px] font-bold ' + (isConn ? 'bg-emerald-100 text-emerald-800' : 'bg-[color:var(--sll-surface-2)] text-[color:var(--sll-text-muted)]')}>
                          {isConn ? 'Conectado' : 'Não conectado'}
                        </span>
                        {ex?.is_default && (
                          <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-brand)]">
                            Padrão (economia)
                          </span>
                        )}
                      </>
                    );
                  })()}
                </div>
                <p className="sll-caption mt-1">{activeProvider.description}</p>
              </div>
            </section>

            {activeProvider.key === 'melhorenvio' ? (
              <>
                {conn ? (
                  <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
                    <h4 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">
                      Status da conexão
                    </h4>
                    <div className="grid gap-3 text-sm sm:grid-cols-3">
                      <div className="rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-2.5">
                        <span className="sll-caption block">Conectado em</span>
                        <b className="text-[color:var(--sll-b-tx-100)]">{fmtDate(conn.connected_at)}</b>
                      </div>
                      <div className="rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-2.5">
                        <span className="sll-caption block">Acesso válido até</span>
                        <b className="text-[color:var(--sll-b-tx-100)]">{fmtDate(conn.token_expires_at)}</b>
                      </div>
                      <div className="rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-2.5">
                        <span className="sll-caption block">Última renovação</span>
                        <b className="text-[color:var(--sll-b-tx-100)]">{fmtDate(conn.last_refresh_at)}</b>
                      </div>
                    </div>
                    {expired && (
                      <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                        A sessão expirou{conn.last_error ? ` (${conn.last_error})` : ''}. Reconecte a conta para voltar a cotar e emitir etiquetas.
                      </p>
                    )}
                  </section>
                ) : (
                  <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
                    <p className="text-sm text-[color:var(--sll-b-tx-200)]">
                      Conecte a conta do Melhor Envio para cotar Correios e transportadoras e emitir etiquetas pelo pedido. Os dados da empresa e o endereço de origem vêm do cadastro da loja no Gestor.
                    </p>
                  </section>
                )}

                {origin && (
                  <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
                    <h4 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">
                      Endereço de origem das cotações
                    </h4>
                    <p className="text-sm text-[color:var(--sll-b-tx-100)]">
                      {origin.complete
                        ? origin.label
                        : `Endereço da empresa incompleto (faltam: ${origin.missing.join(', ')}). Preencha em Configurações > Empresa antes de conectar.`}
                    </p>
                  </section>
                )}
              </>
            ) : isTokenProvider(activeProvider.key) ? (
              <section className="space-y-3 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
                <p className="text-sm text-[color:var(--sll-b-tx-200)]">
                  Conecte seu token da API da <strong>{activeProvider.name}</strong> para comparar preços em paralelo na multi-cotação de frete. O token é criptografado com AES-256 no servidor e nunca fica exposto no navegador.
                </p>

                {(activeProvider.signupUrl || activeProvider.tokenUrl) && (
                  <div className="flex flex-wrap gap-2">
                    {activeProvider.tokenUrl && (
                      <a
                        href={activeProvider.tokenUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--sll-b-brand)] hover:opacity-90"
                      >
                        <ExternalLink size={13} /> Abrir painel para pegar token
                      </a>
                    )}
                    {activeProvider.signupUrl && (
                      <a
                        href={activeProvider.signupUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3 py-1.5 text-xs font-semibold text-[color:var(--sll-b-tx-100)] hover:opacity-90"
                      >
                        <ExternalLink size={13} /> Criar conta na {activeProvider.name}
                      </a>
                    )}
                  </div>
                )}

                {activeProvider.tokenSteps && activeProvider.tokenSteps.length > 0 && (
                  <div className="rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3">
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
                      Onde pegar o token
                    </p>
                    <ol className="list-decimal space-y-1 pl-4 text-xs text-[color:var(--sll-b-tx-200)]">
                      {activeProvider.tokenSteps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )}

                {activeProvider.supportsSandbox && (
                  <label className="block space-y-1">
                    <span className="text-xs font-bold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Ambiente</span>
                    <select
                      value={extraEnv}
                      disabled={!canEdit || extraBusy}
                      onChange={(e) => setExtraEnv(e.target.value as 'production' | 'sandbox')}
                      className="w-full rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-sm text-[color:var(--sll-b-tx-100)]"
                    >
                      <option value="production">Produção</option>
                      <option value="sandbox">Sandbox (testes)</option>
                    </select>
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-xs font-bold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
                    {getExtra(activeProvider.key)?.status === 'connected' ? 'Atualizar token (opcional)' : 'Token da API *'}
                  </span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    disabled={!canEdit || extraBusy}
                    value={extraToken}
                    onChange={(e) => setExtraToken(e.target.value)}
                    placeholder={
                      getExtra(activeProvider.key)?.status === 'connected'
                        ? '•••••••••••••••• (cole para substituir)'
                        : (activeProvider.tokenPlaceholder || 'Cole o token da API')
                    }
                    className="w-full rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-sm text-[color:var(--sll-b-tx-100)]"
                  />
                </label>
              </section>
            ) : (
              <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
                <p className="text-sm text-[color:var(--sll-b-tx-200)]">
                  A integração nativa com <strong>{activeProvider.name}</strong> está em preparação e será liberada em breve.
                </p>
              </section>
            )}
          </div>
        </SllModal>
      )}
    </section>
  );
}
