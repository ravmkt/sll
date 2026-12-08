import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, Plug, Settings2 } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { disconnectMelhorEnvio, getMelhorEnvioConnection, startMelhorEnvioConnect } from '../services/melhorEnvio';
import type { MelhorEnvioConnection } from '../services/melhorEnvio';
import { getOriginStatus } from '../services/freteQuote';
import type { OriginStatus } from '../services/freteQuote';

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';

const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleDateString('pt-BR') : '—');

type IntegrationKey = 'melhorenvio' | 'frenet' | 'superfrete' | 'conectenvios';

type ProviderMeta = {
  key: IntegrationKey;
  name: string;
  logo: string;
  description: string;
  available: boolean;
};

const PROVIDERS: ProviderMeta[] = [
  {
    key: 'melhorenvio',
    name: 'Melhor Envio',
    logo: '/assets/platforms/log-melhorenvio.png',
    description: 'Cotação automática de Correios e transportadoras e geração de etiquetas.',
    available: true,
  },
  {
    key: 'frenet',
    name: 'Frenet',
    logo: '/assets/platforms/log-frenet.png',
    description: 'Gateway de fretes multi-transportadoras e regras personalizadas.',
    available: false,
  },
  {
    key: 'superfrete',
    name: 'SuperFrete',
    logo: '/assets/platforms/log-superfrete.png',
    description: 'Fretes com desconto nos Correios e emissão rápida de etiquetas.',
    available: false,
  },
  {
    key: 'conectenvios',
    name: 'ConectEnvios',
    logo: '/assets/platforms/log-conectenvios.png',
    description: 'Hub de cotação e despacho integrado com transportadoras parceiras.',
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
    <section className={cardCls}>
      <div className="mb-3">
        <div className="flex items-center gap-2">
          <Plug size={18} className="text-[color:var(--sll-b-brand)]" />
          <h3 className="sll-card-title">Integrações</h3>
        </div>
        <p className="sll-caption mt-1">
          Conecte plataformas de cotação e etiquetas. Clique em uma integração para configurar ou gerenciar a conexão.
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

            return (
              <button
                key={p.key}
                type="button"
                onClick={() => { setConfirming(false); setSelected(p.key); }}
                className={
                  'group flex cursor-pointer flex-col justify-between rounded-xl border p-4 text-left transition ' +
                  (isConnected
                    ? 'border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] hover:border-[color:var(--sll-b-brand)]'
                    : 'border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] hover:border-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-bg-0)]')
                }
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex h-11 w-36 items-center justify-start rounded-lg bg-white px-2.5 py-1.5 shadow-xs">
                      <img
                        src={p.logo}
                        alt={p.name}
                        className="max-h-8 w-auto max-w-full object-contain"
                      />
                    </div>

                    {isConnected && (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                        Conectado
                      </span>
                    )}
                    {isExpired && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                        Expirado
                      </span>
                    )}
                    {isMe && !conn && (
                      <span className="rounded-full border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--sll-b-tx-400)]">
                        Disponível
                      </span>
                    )}
                    {!p.available && (
                      <span className="rounded-full border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--sll-b-tx-400)]">
                        Em breve
                      </span>
                    )}
                  </div>

                  <p className="mt-3 text-sm font-bold text-[color:var(--sll-b-tx-100)]">{p.name}</p>
                  <p className="sll-caption mt-1 line-clamp-2">{p.description}</p>
                </div>

                <div className="mt-4 flex items-center gap-1.5 text-xs font-semibold text-[color:var(--sll-b-brand)]">
                  <Settings2 size={13} />
                  {isConnected ? 'Configurar integração' : p.available ? 'Conectar integração' : 'Ver detalhes'}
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
                  A integração nativa com <strong>{activeProvider.name}</strong> está em preparação e será liberada em breve para cotação e geração de etiquetas diretamente no Gestor.
                </p>
              </section>
            )}
          </div>
        </SllModal>
      )}
    </section>
  );
}