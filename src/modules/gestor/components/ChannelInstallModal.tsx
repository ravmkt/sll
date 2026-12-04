import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import PlatformConnectCard from '@/components/configuracoes/PlatformConnectCard';
import { supabase } from '@/lib/supabase';
import { showSuccess } from '@/utils/toast';
import ChannelLogo from './ChannelLogo';

type Props = {
  storeId: string;
  channel: string;
  label: string;
  /** Recarrega a lista de canais quando a instalacao for confirmada. */
  onChanged: () => void | Promise<void>;
  onClose: () => void;
};

type InstallState = Record<string, { required?: boolean; installed?: boolean }>;

const POLL_MS = 8000;
const GTM_INSTRUCTIONS_ROUTE = '/dashboard/instalacao';

export default function ChannelInstallModal({ storeId, channel, label, onChanged, onClose }: Props) {
  const isYampi = channel === 'yampi';
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  const first = useRef(true);
  const changedRef = useRef(onChanged);
  changedRef.current = onChanged;

  const check = useCallback(async () => {
    setChecking(true);
    try {
      const { data } = await (supabase as any).rpc('gestor_channels_sync', { p_store: storeId });
      const ok = !!(data as InstallState | null)?.[channel]?.installed;
      setInstalled((prev) => {
        if (ok && prev === false && !first.current) showSuccess('Instalação confirmada. Canal ativado.');
        return ok;
      });
      if (ok) await changedRef.current();
      first.current = false;
    } catch { /* tenta de novo no proximo ciclo */ }
    finally { setChecking(false); }
  }, [storeId, channel]);

  useEffect(() => {
    void check();
    const id = window.setInterval(() => { void check(); }, POLL_MS);
    return () => window.clearInterval(id);
  }, [check]);

  return (
    <SllModal
      open
      onOpenChange={(v) => { if (!v) onClose(); }}
      title={isYampi ? 'Yampi' : `${label} (via GTM)`}
      size="md"
      footer={(
        <>
          {!isYampi && (
            <button type="button" disabled={checking} onClick={() => void check()} className={sllBtnGhost}>
              {checking ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}Verificar agora
            </button>
          )}
          <button type="button" onClick={onClose} className={sllBtnPrimary}>Fechar</button>
        </>
      )}
    >
      <div className="space-y-4 text-[color:var(--sll-p-text)]">
        <div className="flex items-center gap-3">
          <ChannelLogo channel={channel} label={label} size={40} />
          <div className="flex-1">
            <p className="text-sm font-bold">{label}</p>
            <p className="text-xs opacity-70">
              {installed
                ? 'Instalação confirmada. O canal já está ativo.'
                : 'Aguardando a instalação. O canal ativa sozinho assim que ela for confirmada.'}
            </p>
          </div>
          {installed && <CheckCircle2 size={22} className="text-[color:var(--sll-b-brand)]" />}
        </div>

        {isYampi ? (
          <PlatformConnectCard storeId={storeId} />
        ) : (
          <div className="space-y-3 rounded-xl border border-[color:var(--sll-b-card-bd)] p-4 text-sm">
            <p>Instale o script do SLL no Google Tag Manager da loja {label}. A verificação é automática: assim que o script carregar na loja, esta tela detecta sozinha.</p>
            <a href={GTM_INSTRUCTIONS_ROUTE} target="_blank" rel="noreferrer" className={sllBtnGhost}>
              <ExternalLink size={15} /> Abrir instruções de instalação
            </a>
          </div>
        )}
      </div>
    </SllModal>
  );
}