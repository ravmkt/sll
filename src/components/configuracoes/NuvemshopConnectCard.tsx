import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Code2, Loader2, Plug, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { showError, showSuccess } from '@/utils/toast';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';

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

export default function NuvemshopConnectCard({ storeId, canEdit = true, onChanged }: Props) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [scriptBusy, setScriptBusy] = useState(false);
  const [conn, setConn] = useState<NsConnection | null>(null);
  const [nsStoreId, setNsStoreId] = useState('');
  const [accessToken, setAccessToken] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await invokeFn<{ connection: NsConnection | null }>('nuvemshop-connect', {
        action: 'status',
        store_id: storeId,
      });
      setConn(res.connection ?? null);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    void load();
  }, [load]);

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
      showError((e as Error).message);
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
      showError((e as Error).message);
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
      showError((e as Error).message);
    } finally {
      setScriptBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {conn ? (
        <>
          <section className="space-y-3 rounded-xl border border-[color:var(--sll-success)] bg-[color:color-mix(in_srgb,var(--sll-success)_8%,transparent)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={18} className="text-[color:var(--sll-success)]" />
                <div>
                  <p className="text-sm font-bold text-[color:var(--sll-text)]">
                    {conn.store_name || `Loja #${conn.nuvemshop_store_id}`}
                  </p>
                  <p className="text-xs text-[color:var(--sll-text-muted)]">
                    ID: {conn.nuvemshop_store_id}
                    {conn.store_domain ? ` · ${conn.store_domain}` : ''}
                  </p>
                </div>
              </div>
              {canEdit && (
                <button
                  type="button"
                  disabled={busy || scriptBusy}
                  onClick={() => void handleDisconnect()}
                  className={sllBtnGhost + ' inline-flex items-center gap-1.5 text-xs'}
                >
                  <Trash2 size={13} /> Desconectar
                </button>
              )}
            </div>
          </section>

          <section className="space-y-3 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-bold text-[color:var(--sll-text)]">
                  <Code2 size={16} className="text-[color:var(--sll-b-brand)]" />
                  Script na vitrine (Scripts API)
                </p>
                <p className="mt-1 text-xs text-[color:var(--sll-text-muted)]">
                  Instala automaticamente o <code>sll-loader.js</code> na sua loja Nuvemshop para habilitar{' '}
                  <strong>Vidlytics</strong>, <strong>Stream &amp; Sell (lives)</strong> e <strong>Pulse</strong>.
                </p>
              </div>
              <span
                className={
                  'shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ' +
                  (conn.script_id
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-[color:var(--sll-surface-2)] text-[color:var(--sll-text-muted)]')
                }
              >
                {conn.script_id ? 'Instalado' : 'Não instalado'}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!canEdit || scriptBusy}
                onClick={() => void handleScript('install')}
                className={sllBtnPrimary + ' inline-flex items-center gap-1.5 text-xs'}
              >
                {scriptBusy ? <Loader2 size={14} className="animate-spin" /> : <Code2 size={14} />}
                {conn.script_id ? 'Reinstalar / Atualizar script' : 'Instalar script na loja'}
              </button>

              {conn.script_id && (
                <button
                  type="button"
                  disabled={!canEdit || scriptBusy}
                  onClick={() => void handleScript('uninstall')}
                  className={sllBtnGhost + ' inline-flex items-center gap-1.5 text-xs'}
                >
                  Remover script
                </button>
              )}
            </div>
          </section>
        </>
      ) : (
        <section className="space-y-3 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4">
          <div className="flex items-start gap-2">
            <Plug size={16} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
            <p className="text-xs text-[color:var(--sll-text-muted)]">
              Informe o <strong>ID da loja</strong> e o <strong>Access Token</strong> da sua conta Nuvemshop (aplicativo sob medida ou token gerado na API). As credenciais ficam protegidas no servidor e nunca são expostas no navegador.
            </p>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-bold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
              ID da loja Nuvemshop *
            </span>
            <input
              type="text"
              inputMode="numeric"
              disabled={!canEdit || busy}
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
              disabled={!canEdit || busy}
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              placeholder="Cole o Access Token da Nuvemshop"
              className="w-full rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-sm text-[color:var(--sll-b-tx-100)]"
            />
          </label>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              disabled={!canEdit || busy || !nsStoreId.replace(/\D/g, '') || accessToken.trim().length < 10}
              onClick={() => void handleConnect()}
              className={sllBtnPrimary + ' inline-flex items-center gap-1.5'}
            >
              {busy && <Loader2 size={14} className="animate-spin" />}
              Conectar Nuvemshop
            </button>
          </div>
        </section>
      )}
    </div>
  );
}