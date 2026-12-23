import { useState } from 'react';
import { KeyRound, Loader2, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { saveGatewayKey } from '../services/financeiro';
import { addGateway } from '../services/financeiroGateways';
import type { GatewayCatalogItem } from '../services/gatewayCatalog';
import { setGatewayEnabled } from '../services/meiosPagamento';
import AsaasBaasPanel from './AsaasBaasPanel';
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
  const isAsaas = item.provider === 'asaas';
  const [asaasMode, setAsaasMode] = useState<'byok' | 'baas' | null>(isAsaas ? null : 'byok');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [baasApproved, setBaasApproved] = useState(false);

  const submit = async () => {
    if (!key.trim()) { showError(`Cole a chave do ${item.name}.`); return; }
    setBusy(true);
    try {
      if (!registered) await addGateway(storeId, item.provider);
      const mode = await saveGatewayKey(storeId, item.provider, key.trim());
      await setGatewayEnabled(storeId, canal, item.provider, true);
      showSuccess(`${item.name} conectado (${mode === 'live' ? 'produção' : 'teste'}).`);
      if (isAsaas && asaasMode) sessionStorage.setItem('sll_asaas_mode_' + storeId, asaasMode); onConnected(item.provider);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const finishBaas = async () => {
    setBusy(true);
    try {
      if (!registered) await addGateway(storeId, item.provider);
      if (isAsaas && asaasMode) sessionStorage.setItem('sll_asaas_mode_' + storeId, asaasMode); onConnected(item.provider);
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
      title={<GatewayLogo bare provider={item.provider} file={item.logo} name={item.name} size={44} />}
      size={isAsaas ? 'lg' : 'md'}
      footer={(
        <>
          <button type="button" disabled={busy} onClick={onClose} className={sllBtnGhost}>Cancelar</button>
          {(!isAsaas || asaasMode === 'byok') && (
            <button type="button" disabled={busy} onClick={() => void submit()} className={sllBtnPrimary}>
              {busy && <Loader2 size={15} className="animate-spin" />}Validar e conectar
            </button>
          )}
          {isAsaas && asaasMode === 'baas' && baasApproved && (
            <button type="button" disabled={busy} onClick={() => void finishBaas()} className={sllBtnPrimary}>
              {busy && <Loader2 size={15} className="animate-spin" />}Concluir e configurar
            </button>
          )}
        </>
      )}
    >
      <div className="space-y-4">
        {isAsaas && (
          <div className="space-y-2">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setAsaasMode('byok')}
                className={cn(
                  'flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border-2 p-4 text-left transition',
                  asaasMode === 'byok'
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                    : 'border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] hover:border-[color:var(--sll-b-brand)]',
                )}
              >
                <span className="flex items-center gap-2 font-semibold text-[color:var(--sll-text)]">
                  <KeyRound size={16} /> Já tenho conta Asaas
                </span>
                <span className="sll-caption">Você usa sua própria chave de API. O dinheiro cai direto na sua conta e o SLL Hub não retém split.</span>
              </button>

              <button
                type="button"
                onClick={() => setAsaasMode('baas')}
                className={cn(
                  'flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border-2 p-4 text-left transition',
                  asaasMode === 'baas'
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                    : 'border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] hover:border-[color:var(--sll-b-brand)]',
                )}
              >
                <span className="flex items-center gap-2 font-semibold text-[color:var(--sll-text)]">
                  <Wallet size={16} /> Quero receber pelo Gestor
                </span>
                <span className="sll-caption">Sem chave de API. Criamos sua subconta aqui; taxa única R$ 12,90 e split aplicado nas vendas.</span>
              </button>
            </div>

            {asaasMode === null && (
              <p className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-3 text-center text-xs text-[color:var(--sll-text-muted)]">
                Escolha acima como deseja receber pelo Asaas para continuar.
              </p>
            )}
          </div>
        )}

        {(!isAsaas || asaasMode === 'byok') && (
          <div>
            <SllField label={item.keyLabel ?? 'Chave de API'}>
              <input
                type="password"
                autoComplete="off"
                className={sllFieldCls}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder={item.keyPlaceholder}
              />
            </SllField>
            <p className="sll-caption mt-2">{item.keyHelp}</p>
            <p className="sll-caption mt-2">
              A chave é testada no {item.name} e guardada em cofre no servidor. Ela nunca aparece nesta tela depois de salva. O ambiente (teste ou produção) é detectado pela própria chave.
            </p>
          </div>
        )}

        {isAsaas && asaasMode === 'baas' && baasApproved && (
          <AsaasBaasPanel storeId={storeId} canEdit onStatusChange={(st) => setBaasApproved(!!(st?.exists && st.kyc_status === 'APPROVED'))} />
        )}
      </div>
    </SllModal>
  );
}