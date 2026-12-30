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

type Props = {
  storeId: string;
  canal: string;
  item: GatewayCatalogItem;
  registered: boolean;
  onClose: () => void;
  onConnected: (provider: string) => void;
};

type Step = 'ask' | 'yes' | 'no_intro' | 'no_form';

export default function GatewayConnectModal({ storeId, canal, item, registered, onClose, onConnected }: Props) {
  const isAsaas = item.provider === 'asaas';
  const isPagarme = item.provider === 'pagarme';
  const hasWizard = isAsaas || isPagarme;
  const [step, setStep] = useState<Step>(hasWizard ? 'ask' : 'yes');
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
      title={`Integração · ${item.name}`}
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
        {hasWizard && step !== 'ask' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setStep(step === 'no_form' ? 'no_intro' : 'ask')}
            className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[color:var(--sll-text-muted)] hover:text-[color:var(--sll-text)]"
          >
            <ArrowLeft size={14} /> Voltar
          </button>
        )}

        {hasWizard && (step === 'ask' || step === 'no_intro') && (
          <div className="flex justify-center pt-1">
            <img
              src={isAsaas ? 'https://baas.asaas.com/selos/Servicos_financeiros_Asaas-Reduzida-Positivo.svg?id=bc6f17b8-6e46-4dad-b027-cb0d177924ac' : `/assets/platforms/${item.logo}`}
              alt={item.name}
              className="h-16 w-auto object-contain mix-blend-multiply"
            />
          </div>
        )}

        {hasWizard && step === 'ask' && (
          <div className="flex flex-col items-center space-y-5 pb-3 text-center">
            <h2 className="text-lg font-semibold text-[color:var(--sll-text)]">
              Você já possui conta no {item.name}?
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
            {isPagarme && (
              <p className="mt-3 rounded-lg border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-3 py-2 text-xs text-[color:var(--sll-text)]">
                Recomendamos começar pela chave de <strong>teste (sk_test_...)</strong> para validar Pix, cartão e estorno antes de ativar em produção.
              </p>
            )}
          </div>
        )}

        {isAsaas && step === 'no_intro' && (
          <div className="space-y-4 pb-2 text-center">
            <p className="text-base leading-relaxed text-[color:var(--sll-text)]">
              A gente cria pra você aqui dentro.<br />
              <strong>Taxa única de abertura R$ 12,90</strong>, sem mensalidade.
            </p>
            <div className="space-y-3 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-5 text-left">
              <p className="text-base font-semibold text-[color:var(--sll-text)]">
                Depois, só paga quando vender:
              </p>
              <ul className="space-y-2 text-sm text-[color:var(--sll-text-muted)]">
                <li className="flex flex-col sm:flex-row sm:justify-between sm:gap-2">
                  <strong className="text-[color:var(--sll-text)]">Pix e Boleto</strong>
                  <span>R$ 0,99 (3 primeiros meses; depois R$ 1,99)</span>
                </li>
                <li className="flex flex-col sm:flex-row sm:justify-between sm:gap-2">
                  <strong className="text-[color:var(--sll-text)]">Cartão à vista</strong>
                  <span>R$ 0,49 + 1,99% promo (2,99%)</span>
                </li>
                <li className="flex flex-col sm:flex-row sm:justify-between sm:gap-2">
                  <strong className="text-[color:var(--sll-text)]">Cartão parcelado</strong>
                  <span>2–6x 3,49% · 7–12x 3,99% · 13–21x 4,29%</span>
                </li>
                <li className="flex flex-col sm:flex-row sm:justify-between sm:gap-2">
                  <strong className="text-[color:var(--sll-text)]">Débito</strong>
                  <span>R$ 0,35 + 1,89%</span>
                </li>
              </ul>
              <p className="mt-3 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-sm font-medium text-emerald-800 dark:text-emerald-300">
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

        {isPagarme && step === 'no_intro' && (
          <div className="space-y-4 pb-2 text-center">
            <p className="text-base leading-relaxed text-[color:var(--sll-text)]">
              Taxas diretas do seu contrato Pagar.me.<br />
              Sem taxa extra do SLL Hub nesta etapa.
            </p>
            <div className="space-y-3 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-5 text-left">
              <p className="text-base font-semibold text-[color:var(--sll-text)]">
                Simulação prática de venda (R$ 100,00):
              </p>
              <ul className="space-y-2 text-sm text-[color:var(--sll-text-muted)]">
                <li className="flex flex-col sm:flex-row sm:justify-between sm:gap-2">
                  <strong className="text-[color:var(--sll-text)]">Pix</strong>
                  <span>Consulte a taxa do seu plano no painel Pagar.me</span>
                </li>
                <li className="flex flex-col sm:flex-row sm:justify-between sm:gap-2">
                  <strong className="text-[color:var(--sll-text)]">Boleto</strong>
                  <span>Taxa fixa por boleto pago</span>
                </li>
                <li className="flex flex-col sm:flex-row sm:justify-between sm:gap-2">
                  <strong className="text-[color:var(--sll-text)]">Cartão à vista e parcelado</strong>
                  <span>% + tarifa conforme seu recebimento</span>
                </li>
              </ul>
              <p className="mt-3 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-sm font-medium text-emerald-800 dark:text-emerald-300">
                Exemplo ilustrativo (Pix 0,99%): vendeu <strong>R$ 100,00</strong> → recebe cerca de <strong>R$ 99,01</strong>.
              </p>
              <details className="text-xs text-[color:var(--sll-text-muted)]">
                <summary className="cursor-pointer font-medium text-[color:var(--sll-text)]">Saiba mais (split e estorno)</summary>
                <p className="mt-1 leading-relaxed">
                  Quando sua loja usa divisão automática (split), o pagamento só é liberado depois que seu cadastro de recebedor estiver aprovado no Pagar.me. Estornos e contestações aparecem em linguagem simples no pedido.
                </p>
              </details>
            </div>
            <button
              type="button"
              onClick={() => setStep('yes')}
              className="w-full cursor-pointer rounded-xl bg-[color:var(--sll-b-brand)] px-8 py-3.5 text-base font-semibold text-white transition hover:opacity-90 sm:w-auto"
            >
              Já tenho minha chave de teste
            </button>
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