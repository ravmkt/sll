import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { saveGatewayKey } from '../services/financeiro';
import { addGateway } from '../services/financeiroGateways';
import type { GatewayCatalogItem } from '../services/gatewayCatalog';
import { setGatewayEnabled } from '../services/meiosPagamento';
import GatewayLogo from './GatewayLogo';

type Props = {
  storeId: string;
  canal: string;
  item: GatewayCatalogItem;
  registered: boolean;
  onClose: () => void;
  onConnected: (provider: string) => void;
};

export default function GatewayConnectModal({ storeId, canal, item, registered, onClose, onConnected }: Props) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!key.trim()) { showError(`Cole a chave do ${item.name}.`); return; }
    setBusy(true);
    try {
      if (!registered) await addGateway(storeId, item.provider);
      const mode = await saveGatewayKey(storeId, item.provider, key.trim());
      await setGatewayEnabled(storeId, canal, item.provider, true);
      showSuccess(`${item.name} conectado (${mode === 'live' ? 'produção' : 'teste'}).`);
      onConnected(item.provider);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SllModal
      open
      onOpenChange={(o) => { if (!o && !busy) onClose(); }}
      title={<span className="flex items-center gap-3"><GatewayLogo file={item.logo} name={item.name} size={36} />Integrar {item.name}</span>}
      size="md"
      footer={(
        <>
          <button type="button" disabled={busy} onClick={onClose} className={sllBtnGhost}>Cancelar</button>
          <button type="button" disabled={busy} onClick={() => void submit()} className={sllBtnPrimary}>
            {busy && <Loader2 size={15} className="animate-spin" />}Validar e conectar
          </button>
        </>
      )}
    >
      <SllField label={item.keyLabel ?? 'Chave de API'}>
        <input type="password" autoComplete="off" className={sllFieldCls} value={key}
          onChange={(e) => setKey(e.target.value)} placeholder={item.keyPlaceholder} />
      </SllField>
      <p className="sll-caption mt-2">{item.keyHelp}</p>
      <p className="sll-caption mt-2">
        A chave é testada no {item.name} e guardada em cofre no servidor. Ela nunca aparece nesta tela depois de salva. O ambiente (teste ou produção) é detectado pela própria chave.
      </p>
    </SllModal>
  );
}