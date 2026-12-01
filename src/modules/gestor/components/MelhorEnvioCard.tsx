import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, Truck } from 'lucide-react';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { disconnectMelhorEnvio, getMelhorEnvioConnection, startMelhorEnvioConnect } from '../services/melhorEnvio';
import type { MelhorEnvioConnection } from '../services/melhorEnvio';
import { getOriginStatus } from '../services/freteQuote';
import type { OriginStatus } from '../services/freteQuote';
import PackageDefaultsCard from './PackageDefaultsCard';

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';

const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleDateString('pt-BR') : '—');

export default function MelhorEnvioCard({ storeId, canEdit }: { storeId: string; canEdit: boolean }) {
  const [params, setParams] = useSearchParams();
  const [conn, setConn] = useState<MelhorEnvioConnection | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [origin, setOrigin] = useState<OriginStatus | null>(null);

  const load = useCallback(async () => {
    try {
      setConn(await getMelhorEnvioConnection(storeId));
      setOrigin(await getOriginStatus(storeId).catch(() => null));
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar o Melhor Envio.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { void load(); }, [load]);

  // Retorno do OAuth: ?melhorenvio=connected|error&message=...
  useEffect(() => {
    const r = params.get('melhorenvio');
    if (!r) return;
    if (r === 'connected') { showSuccess('Melhor Envio conectado.'); void load(); }
    else showError(params.get('message') || 'Não foi possível conectar o Melhor Envio.');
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

  return (
    <>
    <section className={cardCls}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Truck size={18} className="text-[color:var(--sll-b-brand)]" />
          <h3 className="sll-card-title">Melhor Envio</h3>
          {conn && (
            <span className={'rounded-full px-2 py-0.5 text-[11px] font-bold ' + (expired ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800')}>
              {expired ? 'Expirado' : 'Conectado'}
            </span>
          )}
          {conn?.env === 'sandbox' && (
            <span className="rounded-full bg-[color:var(--sll-surface-2)] px-2 py-0.5 text-[11px] font-bold text-[color:var(--sll-text)]">Sandbox</span>
          )}
        </div>

        {canEdit && (
          <div className="flex items-center gap-2">
            {conn && !confirming && (
              <button type="button" className={sllBtnGhost} onClick={() => setConfirming(true)}>Desconectar</button>
            )}
            {conn && confirming && (
              <>
                <button type="button" className={sllBtnGhost} disabled={busy} onClick={() => setConfirming(false)}>Cancelar</button>
                <button type="button" className={sllBtnPrimary} disabled={busy} onClick={() => void disconnect()}>
                  {busy && <Loader2 size={15} className="animate-spin" />}Confirmar desconexão
                </button>
              </>
            )}
            {(!conn || expired) && (
              <button type="button" className={sllBtnPrimary} disabled={busy} onClick={() => void connect()}>
                {busy && <Loader2 size={15} className="animate-spin" />}
                {expired ? 'Reconectar' : 'Conectar'}
              </button>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>
      ) : conn ? (
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <p className="sll-body-muted">Conectado em <b>{fmtDate(conn.connected_at)}</b></p>
          <p className="sll-body-muted">Acesso válido até <b>{fmtDate(conn.token_expires_at)}</b></p>
          <p className="sll-body-muted">Última renovação <b>{fmtDate(conn.last_refresh_at)}</b></p>
          {expired && (
            <p className="sll-body-muted sm:col-span-3">
              A sessão expirou{conn.last_error ? ` (${conn.last_error})` : ''}. Reconecte a conta para voltar a cotar e emitir etiquetas.
            </p>
          )}
        </div>
      ) : (
        <p className="sll-caption mt-2">
          Conecte a conta do Melhor Envio para cotar Correios e transportadoras e emitir etiquetas pelo pedido. Os dados da empresa e o endereço de origem vêm do cadastro da loja no Gestor.
        </p>
      )}
      {origin && (
        <p className="sll-caption mt-2">
          {origin.complete
            ? `Origem das cotações: ${origin.label}.`
            : `Endereço da empresa incompleto (faltam: ${origin.missing.join(', ')}). Preencha em Dados da empresa antes de conectar.`}
        </p>
      )}
    </section>
    <PackageDefaultsCard storeId={storeId} canEdit={canEdit} />
    </>
  );
}