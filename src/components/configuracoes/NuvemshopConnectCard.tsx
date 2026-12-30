import { humanizeChannelError } from '@/utils/humanizeChannelError';
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Code2, ExternalLink, Loader2, Plug, RefreshCw, Unlink } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { showError, showSuccess } from '@/utils/toast';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import ChannelSyncModal from '@/modules/gestor/components/ChannelSyncModal';

type Props = {
  storeId: string;
  canEdit?: boolean;
  onChanged?: () => void | Promise<void>;
};

type NsConnection = {
  nuvemshop_store_id: string;
  store_name: string | null;
  store_domain: string | null;
  script_id: string | null;
  script_updated_at: string | null;
  status: string;
  connected_at: string;
  updated_at: string;
};

async function invokeFn<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body });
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

const LOGO_SRCS = [
  '/assets/platforms/nuvemshop.svg',
  '/assets/platforms/nuvemshop.png',
  '/assets/platforms/nuvemshop.webp',
];

export default function NuvemshopConnectCard({ storeId, canEdit = true, onChanged }: Props) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [scriptBusy, setScriptBusy] = useState(false);
  const [conn, setConn] = useState<NsConnection | null>(null);
  const [nsStoreId, setNsStoreId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [logoIdx, setLogoIdx] = useState(0);
  const [syncOpen, setSyncOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await invokeFn<{ connection: NsConnection | null }>('nuvemshop-connect', {
        action: 'status',
        store_id: storeId,
      });
      setConn(res.connection ?? null);
    } catch (e) {
      showError(humanizeChannelError((e as Error).message));
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRefresh = async () => {
    setBusy(true);
    try {
      const res = await invokeFn<{ products_count?: number; orders_count?: number }>('nuvemshop-sync', {
        store_id: storeId,
      });
      await load();
      await onChanged?.();
      showSuccess(
        `Nuvemshop sincronizada (${res.products_count ?? 0} produtos · ${res.orders_count ?? 0} pedidos).`,
      );
    } catch (e) {
      showError(humanizeChannelError((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const handleOAuthConnect = async () => {
    setOauthBusy(true);
    try {
      const res = await invokeFn<{ url?: string }>('nuvemshop-oauth-start', {
        store_id: storeId,
      });
      if (!res?.url) {
        throw new Error('O servidor não retornou a URL de autorização da Nuvemshop.');
      }
      window.location.href = res.url;
    } catch (e) {
      showError(humanizeChannelError((e as Error).message));
      setOauthBusy(false);
    }
  };

  const handleConnect = async () => {
    const idDigits = nsStoreId.replace(/\D/g, '');
    const tok = accessToken.trim();
    if (!idDigits) {
      showError('Informe o ID da loja na Nuvemshop (somente números).');
      return;
    }
    if (tok.length < 10) {
      showError('Informe um Access Token válido.');
      return;
    }
    setBusy(true);
    try {
      await invokeFn('nuvemshop-connect', {
        action: 'connect_token',
        store_id: storeId,
        nuvemshop_store_id: idDigits,
        access_token: tok,
      });
      setAccessToken('');
      setNsStoreId('');
      showSuccess('Loja Nuvemshop conectada com sucesso.');
      await load();
      await onChanged?.();
    } catch (e) {
      showError(humanizeChannelError((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    if (!window.confirm('Desconectar a loja Nuvemshop? O script não será removido automaticamente se não clicar em remover antes.')) return;
    setBusy(true);
    try {
      await invokeFn('nuvemshop-connect', { action: 'disconnect', store_id: storeId });
      showSuccess('Nuvemshop desconectada.');
      await load();
      await onChanged?.();
    } catch (e) {
      showError(humanizeChannelError((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const handleScript = async (action: 'install' | 'uninstall') => {
    setScriptBusy(true);
    try {
      await invokeFn('nuvemshop-install-script', { action, store_id: storeId });
      showSuccess(
        action === 'install'
          ? 'Script SLL Hub instalado na loja (Vidlytics, Stream & Sell e Pulse).'
          : 'Script removido da loja Nuvemshop.',
      );
      await load();
      await onChanged?.();
    } catch (e) {
      showError(humanizeChannelError((e as Error).message));
    } finally {
      setScriptBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  if (conn && conn.status === 'connected') {
    const accountLabel = conn.store_name || conn.store_domain || `#${conn.nuvemshop_store_id}`;
    const lastUpdate = conn.updated_at
      ? new Date(conn.updated_at).toLocaleString('pt-BR')
      : null;

    return (
      <div className="flex flex-col items-center rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-6 py-8 text-center shadow-sm">
        {/* Logo centralizado no mesmo destaque da Yampi */}
        <div className="mb-5 flex h-16 items-center justify-center">
          {logoIdx < LOGO_SRCS.length ? (
            <img
              src={LOGO_SRCS[logoIdx]}
              alt="Nuvemshop"
              className="max-h-16 w-auto max-w-[240px] object-contain"
              onError={() => setLogoIdx((i) => i + 1)}
            />
          ) : (
            <span className="text-3xl font-black tracking-tight text-[color:var(--sll-b-brand)]">nuvemshop</span>
          )}
        </div>

        {/* Selo verde Conectado · loja */}
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1 text-xs font-bold text-emerald-700">
          <CheckCircle2 size={13} />
          Conectado · {accountLabel}
        </span>

        {/* 3 botões exatamente no padrão da Yampi */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            disabled={busy || scriptBusy || oauthBusy}
            onClick={() => setSyncOpen(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-bg-0)] px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-[color:var(--sll-b-brand)] transition hover:bg-[color:var(--sll-b-brand-soft)] disabled:opacity-50"
          >
            <RefreshCw size={14} />
            Sincronizar agora
          </button>

          <button
            type="button"
            disabled={!canEdit || busy || scriptBusy || oauthBusy}
            onClick={() => void handleOAuthConnect()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[color:var(--sll-b-brand)] px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-white shadow-sm transition hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-50"
          >
            {oauthBusy ? <Loader2 size={14} className="animate-spin" /> : <ExternalLink size={14} />}
            Atualizar credenciais
          </button>

          {canEdit && (
            <button
              type="button"
              disabled={busy || scriptBusy || oauthBusy}
              onClick={() => void handleDisconnect()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-200 bg-[color:var(--sll-b-bg-0)] px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
            >
              <Unlink size={14} />
              Desconectar
            </button>
          )}
        </div>

        {/* Rodapé em linha única no padrão da Yampi */}
        <p className="mt-5 text-xs text-[color:var(--sll-text-muted)]">
          {lastUpdate ? `Última sincronização: ${lastUpdate} · ` : ''}
          Script na vitrine:{' '}
          <strong className={conn.script_id ? 'text-emerald-700' : 'text-[color:var(--sll-text-muted)]'}>
            {conn.script_id ? 'Instalado' : 'Não instalado'}
          </strong>
          {canEdit && (
            <>
              {' · '}
              <button
                type="button"
                disabled={scriptBusy}
                onClick={() => void handleScript('install')}
                className="cursor-pointer font-semibold text-[color:var(--sll-b-brand)] underline hover:text-[color:var(--sll-b-brand-hover)] disabled:opacity-50"
              >
                {scriptBusy ? 'Instalando...' : conn.script_id ? 'Atualizar script' : 'Instalar script'}
              </button>
              {conn.script_id && (
                <>
                  {' · '}
                  <button
                    type="button"
                    disabled={scriptBusy}
                    onClick={() => void handleScript('uninstall')}
                    className="cursor-pointer font-semibold text-rose-600 underline hover:text-rose-700 disabled:opacity-50"
                  >
                    Remover
                  </button>
                </>
              )}
            </>
          )}
        </p>

        <ChannelSyncModal
          open={syncOpen}
          onOpenChange={setSyncOpen}
          storeId={storeId}
          channel="nuvemshop"
          channelLabel="Nuvemshop"
          onSynced={async () => { await load(); await onChanged?.(); }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <section className="space-y-3 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4">
        <div className="flex items-start gap-2">
          <Plug size={16} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
          <div>
            <p className="text-sm font-bold text-[color:var(--sll-text)]">
              Conexão rápida via Nuvemshop (OAuth)
            </p>
            <p className="mt-0.5 text-xs text-[color:var(--sll-text-muted)]">
              Você será redirecionado para a Nuvemshop para autorizar o aplicativo <strong>SLL Hub</strong> com um clique. Isso libera o Gestor (ERP), <strong>Vidlytics</strong>, <strong>Stream &amp; Sell</strong> e <strong>Pulse</strong>.
            </p>
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            disabled={!canEdit || oauthBusy || busy}
            onClick={() => void handleOAuthConnect()}
            className={sllBtnPrimary + ' inline-flex items-center gap-1.5'}
          >
            {oauthBusy ? <Loader2 size={14} className="animate-spin" /> : <ExternalLink size={14} />}
            Conectar com Nuvemshop
          </button>
        </div>
      </section>

      <details className="rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3">
        <summary className="cursor-pointer text-xs font-semibold text-[color:var(--sll-text-muted)]">
          Ou conectar manualmente com ID da loja e Access Token
        </summary>
        <div className="mt-3 space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-bold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
              ID da loja Nuvemshop *
            </span>
            <input
              type="text"
              inputMode="numeric"
              disabled={!canEdit || busy || oauthBusy}
              value={nsStoreId}
              onChange={(e) => setNsStoreId(e.target.value)}
              placeholder="Ex.: 1234567"
              className="w-full rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-sm text-[color:var(--sll-b-tx-100)]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
              Access Token *
            </span>
            <input
              type="password"
              autoComplete="new-password"
              disabled={!canEdit || busy || oauthBusy}
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              placeholder="Cole o Access Token da Nuvemshop"
              className="w-full rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-sm text-[color:var(--sll-b-tx-100)]"
            />
          </label>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={!canEdit || busy || oauthBusy || !nsStoreId.replace(/\D/g, '') || accessToken.trim().length < 10}
              onClick={() => void handleConnect()}
              className={sllBtnGhost + ' inline-flex items-center gap-1.5'}
            >
              {busy && <Loader2 size={14} className="animate-spin" />}
              Conectar com token
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}