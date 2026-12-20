import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Loader2, RefreshCw, Zap } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import PlatformConnectCard from '@/components/configuracoes/PlatformConnectCard';
import NuvemshopConnectCard from '@/components/configuracoes/NuvemshopConnectCard';
import { supabase } from '@/lib/supabase';
import { showError, showSuccess } from '@/utils/toast';
import ChannelLogo from './ChannelLogo';
import InstallInstructions from './InstallInstructions';

type Props = {
  storeId: string;
  channel: string;
  label: string;
  /** Quem pode editar canais pode forcar a ativacao (o banco valida de novo). */
  canEdit?: boolean;
  /** Recarrega a lista de canais quando a instalacao for confirmada. */
  onChanged: () => void | Promise<void>;
  onClose: () => void;
};

type InstallState = Record<string, { required?: boolean; installed?: boolean; forced?: boolean }>;

const POLL_MS = 8000;

export default function ChannelInstallModal({ storeId, channel, label, canEdit = false, onChanged, onClose }: Props) {
  const isYampi = channel === 'yampi';
  const isNuvemshop = channel === 'nuvemshop';
  const isNative = isYampi || isNuvemshop;
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [forced, setForced] = useState(false);
  const [checking, setChecking] = useState(false);
  const [forcing, setForcing] = useState(false);
  const was = useRef<boolean | null>(null);
  const quiet = useRef(false);
  const changedRef = useRef(onChanged);
  changedRef.current = onChanged;

  const check = useCallback(async () => {
    setChecking(true);
    try {
      const { data } = await (supabase as any).rpc('gestor_channels_sync', { p_store: storeId });
      const st = (data as InstallState | null)?.[channel];
      const ok = !!st?.installed;
      const prev = was.current;
      was.current = ok;
      setInstalled(ok);
      setForced(!!st?.forced);
      if (ok && prev === false && !quiet.current) showSuccess('Instalação confirmada. Canal ativado.');
      if (ok) await changedRef.current();
    } catch { /* tenta de novo no proximo ciclo */ }
    finally { setChecking(false); }
  }, [storeId, channel]);

  useEffect(() => {
    void check();
    const id = window.setInterval(() => { void check(); }, POLL_MS);
    return () => window.clearInterval(id);
  }, [check]);

  const force = async () => {
    if (!window.confirm(`Ativar o canal ${label} sem a confirmação automática do script?\n\nUse só se o script já está instalado e a verificação ainda não detectou. Sem o script, a loja não envia dados deste canal.`)) return;
    setForcing(true);
    quiet.current = true;
    try {
      const { error } = await (supabase as any).rpc('gestor_channel_force_activate', { p_store: storeId, p_channel: channel });
      if (error) throw new Error(error.message);
      showSuccess('Canal ativado manualmente.');
      await check();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      quiet.current = false;
      setForcing(false);
    }
  };

  const showForce = !isNative && installed === false && canEdit;

  return (
    <SllModal
      open
      onOpenChange={(v) => { if (!v) onClose(); }}
      title={isYampi ? 'Yampi' : isNuvemshop ? 'Nuvemshop' : `${label} (via GTM)`}
      size={isNative ? 'md' : 'lg'}
      footer={(
        <>
          {!isNative && (
            <button type="button" disabled={checking || forcing} onClick={() => void check()} className={sllBtnGhost}>
              {checking ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}Verificar agora
            </button>
          )}
          {showForce && (
            <button type="button" disabled={forcing} onClick={() => void force()} className={sllBtnGhost}>
              {forcing ? <Loader2 size={15} className="animate-spin" /> : <Zap size={15} />}Forçar ativação
            </button>
          )}
          <button type="button" onClick={onClose} className={sllBtnPrimary}>Fechar</button>
        </>
      )}
    >
      <div className="space-y-4 text-[color:var(--sll-text)]">
        <div className="flex items-center gap-3">
          <ChannelLogo channel={channel} label={label} size={40} />
          <div className="flex-1">
            <p className="text-sm font-bold">{label}</p>
            <p className="text-xs text-[color:var(--sll-text-muted)]">
              {installed
                ? 'Conexão saudável e ativa. O canal está apto a receber dados.'
                : isNative ? 'Gerencie a conexão e a instalação da loja abaixo.' : 'Conexão pendente ou inativa. Verifique a integração abaixo.'}
            </p>
          </div>
          {installed && <CheckCircle2 size={22} className="text-[color:var(--sll-success)]" />}
        </div>

        {isYampi ? (
          <PlatformConnectCard storeId={storeId} />
        ) : isNuvemshop ? (
          <NuvemshopConnectCard storeId={storeId} canEdit={canEdit} onChanged={onChanged} />
        ) : installed === null ? (
          <div className="flex justify-center py-6"><Loader2 size={20} className="animate-spin text-[color:var(--sll-b-brand)]" /></div>
        ) : installed ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-[color:var(--sll-success)] px-4 py-3 text-sm">
              <p className="flex items-center gap-1.5 font-semibold text-[color:var(--sll-success)]"><Activity size={15} /> Conexão saudável — tudo certo</p>
              <p className="text-[color:var(--sll-text-muted)]">
                {forced
                  ? 'Canal ativado manualmente. Quando o script SLL for detectado na loja, a verificação passa a ser automática.'
                  : 'O script SLL já está instalado e verificado nesta loja.'}
              </p>
            </div>
            <details className="rounded-xl border border-[color:var(--sll-b-card-bd)] px-4 py-2">
              <summary className="cursor-pointer text-sm font-semibold">Ver instruções de instalação</summary>
              <div className="mt-3"><InstallInstructions storeId={storeId} label={label} /></div>
            </details>
          </div>
        ) : (
          <InstallInstructions storeId={storeId} label={label} />
        )}
      </div>
    </SllModal>
  );
}