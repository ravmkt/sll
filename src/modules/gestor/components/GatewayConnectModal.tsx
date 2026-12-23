import { useState } from 'react';
import { Loader2, ArrowLeft, X } from 'lucide-react';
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

  // Tela 1 e Tela 2 (intro) do Asaas: card único cinza-claro azulado, sem faixa branca de título em cima
  if (isAsaas && (step === 'ask' || step === 'no_intro')) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
        onClick={() => { if (!busy) onClose(); }}
      >
        <div
          className="relative w-full max-w-xl rounded-2xl border border-slate-200/80 bg-[#eef4fb] p-6 shadow-2xl sm:p-8"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Fechar"
            className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800"
          >
            <X size={20} />
          </button>

          {step === 'no_intro' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setStep('ask')}
              className="absolute left-4 top-4 inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900"
            >
              <ArrowLeft size={14} /> Voltar
            </button>
          )}

          {/* Logo do Asaas centralizado nas duas telas */}
          <div className="mb-5 flex justify-center pt-1">
            <img
              src="/assets/platforms/gate-asaas.png"
              alt="Asaas"
              className="h-16 w-auto object-contain mix-blend-multiply"
              onError={(e) => {
                // Fallback para o GatewayLogo caso o path do svg seja diferente
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>

          {step === 'ask' && (
            <div className="flex flex-col items-center space-y-6 pb-2 text-center">
              <h2 className="text-xl font-semibold text-slate-900">
                Você já possui conta no Asaas?
              </h2>
              <div className="flex w-full max-w-xs flex-col gap-3 sm:flex-row sm:justify-center">
                <button
                  type="button"
                  onClick={() => setStep('yes')}
                  className="flex-1 cursor-pointer rounded-xl border-2 border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-800 transition hover:border-[color:var(--sll-b-brand)]"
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

          {step === 'no_intro' && (
            <div className="space-y-5 text-center">
              <p className="text-base leading-relaxed text-slate-700">
                A gente cria pra você aqui dentro.<br />
                <strong className="text-slate-900">Taxa única de abertura R$ 12,90</strong>, sem mensalidade.
              </p>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-white/90 p-5 text-left shadow-sm">
                <p className="text-base font-semibold text-slate-900">
                  Depois, só paga quando vender:
                </p>
                <ul className="space-y-2 text-sm text-slate-700">
                  <li className="flex flex-col sm:flex-row sm:justify-between sm:gap-2">
                    <strong className="text-slate-900">Pix e Boleto</strong>
                    <span>R$ 0,99 (3 primeiros meses; depois R$ 1,99)</span>
                  </li>
                  <li className="flex flex-col sm:flex-row sm:justify-between sm:gap-2">
                    <strong className="text-slate-900">Cartão à vista</strong>
                    <span>R$ 0,49 + 1,99% promo (2,99%)</span>
                  </li>
                  <li className="flex flex-col sm:flex-row sm:justify-between sm:gap-2">
                    <strong className="text-slate-900">Cartão parcelado</strong>
                    <span>2–6x 3,49% · 7–12x 3,99% · 13–21x 4,29%</span>
                  </li>
                  <li className="flex flex-col sm:flex-row sm:justify-between sm:gap-2">
                    <strong className="text-slate-900">Débito</strong>
                    <span>R$ 0,35 + 1,89%</span>
                  </li>
                </ul>
                <p className="mt-3 rounded-lg border border-emerald-500/35 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
                  Exemplo: vendeu <strong>R$ 100,00 no Pix</strong> → você recebe <strong>R$ 99,01</strong>.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setStep('no_form')}
                className="w-full cursor-pointer rounded-xl bg-[color:var(--sll-b-brand)] px-8 py-3.5 text-base font-semibold text-white transition hover:opacity-90 sm:w-auto"
              >
                Criar minha conta
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <SllModal
      open
      onOpenChange={(o) => { if (!o && !busy) onClose(); }}
      title={<GatewayLogo bare provider={item.provider} file={item.logo} name={item.name} size={40} />}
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
        {isAsaas && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setStep(step === 'no_form' ? 'no_intro' : 'ask')}
            className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[color:var(--sll-text-muted)] hover:text-[color:var(--sll-text)]"
          >
            <ArrowLeft size={14} /> Voltar
          </button>
        )}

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