import { useState } from 'react';
import { Loader2, ArrowLeft } from 'lucide-react';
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

type AsaasStep = 'ask' | 'yes' | 'no_intro' | 'no_form';

export default function GatewayConnectModal({ storeId, canal, item, registered, onClose, onConnected }: Props) {
  const isAsaas = item.provider === 'asaas';
  const [step, setStep] = useState<AsaasStep>(isAsaas ? 'ask' : 'yes');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);

  const submitKey = async () => {
    if (!key.trim()) { showError(`Cole a chave do ${item.name}.`); return; }
    setBusy(true);
    try {
      if (!registered) await addGateway(storeId, item.provider);
      const mode = await saveGatewayKey(storeId, item.provider, key.trim());
      await setGatewayEnabled(storeId, canal, item.provider, true);
      if (isAsaas) sessionStorage.setItem('sll_asaas_mode_' + storeId, 'byok');
      showSuccess(`${item.name} conectado (${mode === 'live' ? 'produção' : 'teste'}).`);
      onConnected(item.provider);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const finishApprovedBaas = async () => {
    setBusy(true);
    try {
      if (!registered) await addGateway(storeId, item.provider);
      sessionStorage.setItem('sll_asaas_mode_' + storeId, 'baas');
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
      title={
        isAsaas && step === 'ask'
          ? ''
          : <GatewayLogo bare provider={item.provider} file={item.logo} name={item.name} size={40} />
      }
      size={step === 'no_form' ? 'lg' : 'md'}
      footer={
        step === 'yes' ? (
          <>
            <button type="button" disabled={busy} onClick={onClose} className={sllBtnGhost}>Cancelar</button>
            <button type="button" disabled={busy} onClick={() => void submitKey()} className={sllBtnPrimary}>
              {busy && <Loader2 size={15} className="animate-spin" />}
              Conectar
            </button>
          </>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {isAsaas && step !== 'ask' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setStep(step === 'no_form' ? 'no_intro' : 'ask')}
            className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[color:var(--sll-text-muted)] hover:text-[color:var(--sll-text)]"
          >
            <ArrowLeft size={14} /> Voltar
          </button>
        )}

        {/* TELA 1: Logo do Asaas no meio + pergunta simples + Sim / Não */}
        {isAsaas && step === 'ask' && (
          <div className="flex flex-col items-center space-y-5 py-4 text-center">
            <GatewayLogo bare provider={item.provider} file={item.logo} name={item.name} size={52} />
            <h2 className="text-lg font-semibold text-[color:var(--sll-text)]">
              Você já possui conta no Asaas?
            </h2>
            <div className="flex w-full max-w-xs flex-col gap-3 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={() => setStep('yes')}
                className="flex-1 cursor-pointer rounded-xl border-2 border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-6 py-3 text-sm font-semibold text-[color:var(--sll-text)] transition hover:border-[color:var(--sll-b-brand)]"
              >
                Sim
              </button>
              <button
                type="button"
                onClick={() => setStep('no_intro')}
                className="flex-1 cursor-pointer rounded-xl bg-[color:var(--sll-b-brand)] px-6 py-3 text-sm font-semibold text-white transition hover:opacity-90"
              >
                Não
              </button>
            </div>
          </div>
        )}

        {/* SIM: cola chave, pronto */}
        {step === 'yes' && (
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
          </div>
        )}

        {/* NÃO (intro): Taxas claras na frente + exemplo em reais + botão Criar minha conta */}
        {isAsaas && step === 'no_intro' && (
          <div className="space-y-4 py-2 text-center">
            <p className="text-base text-[color:var(--sll-text)]">
              A gente cria pra você aqui dentro.<br />
              <strong>Taxa única de abertura R$ 12,90</strong>, sem mensalidade.
            </p>

            <div className="space-y-2 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-4 text-left text-xs text-[color:var(--sll-text-muted)]">
              <p className="font-semibold text-[color:var(--sll-text)]">
                Depois, só paga quando vender:
              </p>
              <ul className="space-y-1">
                <li><strong className="text-[color:var(--sll-text)]">Pix e Boleto:</strong> R$ 0,99 (nos 3 primeiros meses; depois R$ 1,99)</li>
                <li><strong className="text-[color:var(--sll-text)]">Cartão à vista:</strong> R$ 0,49 + 1,99% promo (2,99%)</li>
                <li><strong className="text-[color:var(--sll-text)]">Cartão parcelado:</strong> 2–6x 3,49% · 7–12x 3,99% · 13–21x 4,29%</li>
                <li><strong className="text-[color:var(--sll-text)]">Débito:</strong> R$ 0,35 + 1,89%</li>
              </ul>
              <p className="mt-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 font-medium text-emerald-800 dark:text-emerald-300">
                Exemplo: vendeu <strong>R$ 100,00 no Pix</strong> → você recebe <strong>R$ 99,01</strong>.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setStep('no_form')}
              className="w-full cursor-pointer rounded-xl bg-[color:var(--sll-b-brand)] px-6 py-3 text-sm font-semibold text-white transition hover:opacity-90 sm:w-auto"
            >
              Criar minha conta
            </button>
          </div>
        )}

        {/* NÃO (form / status): Tela 2 e Tela 3 */}
        {isAsaas && step === 'no_form' && (
          <AsaasBaasPanel
            storeId={storeId}
            canEdit
            onContinueApproved={() => void finishApprovedBaas()}
          />
        )}
      </div>
    </SllModal>
  );
}