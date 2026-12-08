import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, Plug, SlidersHorizontal } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { disconnectMelhorEnvio, getMelhorEnvioConnection, startMelhorEnvioConnect } from '../services/melhorEnvio';
import type { MelhorEnvioConnection } from '../services/melhorEnvio';
import { getOriginStatus } from '../services/freteQuote';
import type { OriginStatus } from '../services/freteQuote';

const sectionCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const innerGatewayCardCls =
  'flex flex-col justify-between rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm transition';

const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleDateString('pt-BR') : '—');

type IntegrationKey = 'melhorenvio' | 'frenet' | 'superfrete' | 'conectenvios';

type ProviderMeta = {
  key: IntegrationKey;
  name: string;
  logo: string;
  tags: string[];
  description: string;
  available: boolean;
};

const PROVIDERS: ProviderMeta[] = [
  {
    key: 'melhorenvio',
    name: 'Melhor Envio',
    logo: '/assets/platforms/log-melhorenvio.png',
    tags: ['Correios', 'Jadlog', 'J&T Express', 'Loggi', 'Etiquetas'],
    description: 'Cotação automática e emissão de etiquetas direto pelo pedido.',
    available: true,
  },
  {
    key: 'frenet',
    name: 'Frenet',
    logo: '/assets/platforms/log-frenet.png',
    tags: [],
    description: 'Integração em preparação.',
    available: false,
  },
  {
    key: 'superfrete',
    name: 'SuperFrete',
    logo: '/assets/platforms/log-superfrete.png',
    tags: [],
    description: 'Integração em preparação.',
    available: false,
  },
  {
    key: 'conectenvios',
    name: 'ConectEnvios',
    logo: '/assets/platforms/log-conectenvios.png',
    tags: [],
    description: 'Integração em preparação.',
    available: false,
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
          Integre quantos gateways de frete quiser. Depois de integrado, clique em Configurar para gerenciar a conexão.
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PROVIDERS.map((p) => {
            const isMe = p.key === 'melhorenvio';
            const isConnected = isMe && !!conn && !expired;
            const isExpired = isMe && !!conn && expired;

            return (
              <div
                key={p.key}
                onClick={p.available ? () => { setConfirming(false); setSelected(p.key); } : undefined}
                className={
                  innerGatewayCardCls +
                  (p.available ? ' cursor-pointer hover:border-[color:var(--sll-b-brand)]' : ' opacity-85')
                }
              >
                <div>
                  {/* Pill de status no canto superior direito */}
                  <div className="flex justify-end">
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
                    {!p.available && (
                      <span className="rounded-full border border-[color:var(--sll-b-card-bd)] px-3 py-0.5 text-xs font-medium text-[color:var(--sll-text-muted)]">
                        Em breve
                      </span>
                    )}
                  </div>

                  {/* Logotipo centralizado */}
                  <div className="my-3 flex h-16 items-center justify-center">
                    <img
                      src={p.logo}
                      alt={p.name}
                      className={
                        'max-h-16 w-auto max-w-[14rem] object-contain ' +
                        (!p.available ? 'grayscale opacity-75' : '')
                      }
                    />
                  </div>

                  {/* Chips informativos (estilo Meios de pagamento) */}
                  {p.tags.length > 0 && (
                    <div className="mb-3 flex flex-wrap gap-1.5">
                      {p.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-2.5 py-0.5 text-xs font-medium text-[color:var(--sll-b-tx-200)]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Descricao */}
                  <p className="sll-caption">{p.description}</p>
                </div>

                {/* Botao centralizado embaixo para integracoes disponiveis */}
                {p.available && (
                  <div className="mt-4 flex justify-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirming(false);
                        setSelected(p.key);
                      }}
                      className={sllBtnPrimary + ' px-6'}
                    >
                      <SlidersHorizontal size={15} /> Configurar
                    </button>
                  </div>
                )}
              </div>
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
            ) : (
              <button type="button" onClick={() => setSelected(null)} className={sllBtnPrimary}>
                Fechar
              </button>
            )
          }
        >
          <div className="space-y-4">
            <section className="flex items-center gap-4 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
              <div className="flex h-12 w-40 shrink-0 items-center justify-center rounded-lg border border-[color:var(--sll-b-bd-200)] bg-white px-3 py-2">
                <img
                  src={activeProvider.logo}
                  alt={activeProvider.name}
                  className="max-h-8 w-auto max-w-full object-contain"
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