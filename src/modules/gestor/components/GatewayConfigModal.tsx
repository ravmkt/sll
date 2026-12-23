import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { CheckCircle2, KeyRound, Loader2, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { clearGatewayKey, expiryError, getPaymentExpiry, savePaymentExpiry } from '../services/financeiro';
import type { PayExpiry } from '../services/financeiro';
import { getGatewayFees, saveGatewayFees, saveGatewaySettings } from '../services/financeiroGateways';
import type { GatewayFee, GatewaySettings, StoreGateway } from '../services/financeiroGateways';
import type { GatewayCatalogItem } from '../services/gatewayCatalog';
import { setGatewayEnabled } from '../services/meiosPagamento';
import AsaasWebhookPanel from './AsaasWebhookPanel';
import AsaasBaasPanel from './AsaasBaasPanel';
import ExpirationCard from './ExpirationCard';
import GatewayLogo from './GatewayLogo';

type Props = {
  storeId: string;
  canal: string;
  canEdit: boolean;
  item: GatewayCatalogItem;
  gateway: StoreGateway;
  initial: GatewaySettings;
  onClose: () => void;
  onSaved: () => void;
};

type Form = {
  pix: boolean; debit: boolean; credit: boolean; boleto: boolean;
  maxI: string; free: string; minV: string;
  pixPct: string; pixFix: string; bolPct: string; bolFix: string;
  debFee: string; credFees: Record<number, string>;
};

// Tabela de referencia de repasse por parcela (cartao de credito + antecipacao Asaas)
const ASAAS_REF_FEES: Record<number, number> = {
  1: 2.99, 2: 5.49, 3: 6.99, 4: 8.49, 5: 9.99, 6: 11.49,
  7: 12.99, 8: 14.49, 9: 15.99, 10: 17.49, 11: 18.99, 12: 20.49,
  13: 21.99, 14: 23.49, 15: 24.99, 16: 26.49, 17: 27.99, 18: 29.49,
  19: 30.99, 20: 32.49, 21: 33.99, 22: 35.49, 23: 36.99, 24: 38.49,
};

const str = (n: number) => (n ? String(n).replace('.', ',') : '');
const num = (s: string) => { const t = s.trim().replace(',', '.'); return t === '' ? 0 : Number(t); };
const pctOf = (s: string): number | null => { const v = num(s); return Number.isFinite(v) && v >= 0 && v < 100 ? v : null; };
const fixOf = (s: string): number | null => { const v = num(s); return Number.isFinite(v) && v >= 0 ? v : null; };

function Switch({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}
      className={cn('relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition disabled:cursor-not-allowed disabled:opacity-50',
        on ? 'bg-[color:var(--sll-success)]' : 'bg-[color:var(--sll-text-muted)]')}>
      <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-[color:var(--sll-surface)] transition-all', on ? 'left-[22px]' : 'left-0.5')} />
    </button>
  );
}

function MethodRow({ title, on, onToggle, disabled, children }: { title: string; on: boolean; onToggle: (v: boolean) => void; disabled: boolean; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold text-[color:var(--sll-text)]">{title}</span>
        <Switch on={on} onChange={onToggle} disabled={disabled} />
      </div>
      {on && children && <div className="mt-3">{children}</div>}
    </div>
  );
}

export default function GatewayConfigModal({ storeId, canal, canEdit, item, gateway, initial, onClose, onSaved }: Props) {
  const fromGw = !!item.feesFromGateway;
  const isAsaas = item.provider === 'asaas';
  const supportsExpiry = isAsaas;
  const [f, setF] = useState<Form>({
    pix: initial.pix_enabled, debit: initial.debit_enabled, credit: initial.credit_enabled, boleto: initial.boleto_enabled,
    maxI: String(initial.max_installments), free: String(initial.max_interest_free), minV: str(initial.min_installment_value),
    pixPct: str(initial.pix_fee_pct), pixFix: str(initial.pix_fee_fixed), bolPct: str(initial.boleto_fee_pct), bolFix: str(initial.boleto_fee_fixed),
    debFee: '', credFees: {},
  });
  const [active, setActive] = useState(gateway.enabled);
  const [exp, setExp] = useState<PayExpiry | null>(null);
  const [expBase, setExpBase] = useState<PayExpiry | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  // Escolha grande sempre visível no topo para Asaas.
  // Se desconectado (gateway.enabled = false), abre sem prender em BYOK (null)
  // permitindo clicar livremente em qualquer um dos dois modos.
  const [asaasMode, setAsaasMode] = useState<'byok' | 'baas' | null>(() => {
    if (!isAsaas) return 'byok';
    const saved = sessionStorage.getItem('sll_asaas_mode_' + storeId);
    if (saved === 'byok' || saved === 'baas') return saved;
    return gateway.enabled ? 'byok' : null;
  });
  const [pendingMode, setPendingMode] = useState<'byok' | 'baas' | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [baasApproved, setBaasApproved] = useState(false);

  const selectAsaasMode = (next: 'byok' | 'baas') => {
    if (asaasMode === next) return;
    // Só pede confirmação se o gateway já estiver conectado/ativo no modo atual
    if (gateway.enabled && asaasMode !== null) {
      setPendingMode(next);
      return;
    }
    if (isAsaas) sessionStorage.setItem('sll_asaas_mode_' + storeId, next); setAsaasMode(next);
  };

  const applyPendingMode = () => {
    if (!pendingMode) return;
    if (isAsaas) sessionStorage.setItem('sll_asaas_mode_' + storeId, pendingMode); setAsaasMode(pendingMode);
    setPendingMode(null);
  };

  useEffect(() => {
    let off = false;
    void getGatewayFees(storeId, item.provider)
      .then((fees) => {
        if (off) return;
        const credFees: Record<number, string> = {};
        for (let n = 1; n <= 24; n++) credFees[n] = str(fees.find((x) => x.method === 'credit' && x.installments === n)?.fee_pct ?? 0);
        const debFee = str(fees.find((x) => x.method === 'debit' && x.installments === 1)?.fee_pct ?? 0);
        setF((p) => ({ ...p, debFee, credFees }));
        setReady(true);
      })
      .catch((e: Error) => { if (!off) { showError(e.message || 'Erro ao carregar as taxas.'); setReady(true); } });

    if (supportsExpiry && canal) {
      void getPaymentExpiry(storeId, canal)
        .then((x) => { if (!off) { setExp(x); setExpBase(x); } })
        .catch(() => { if (!off) { setExp(null); setExpBase(null); } });
    }
    return () => { off = true; };
  }, [storeId, canal, item.provider, supportsExpiry]);

  const set = (patch: Partial<Form>) => setF((p) => ({ ...p, ...patch }));
  const ro = !canEdit || busy;
  const maxN = Math.min(24, Math.max(0, Number.isInteger(Number(f.maxI)) ? Number(f.maxI) : 0));
  const expDirty = !!exp && !!expBase && JSON.stringify(exp) !== JSON.stringify(expBase);
  const expOn = supportsExpiry ? exp : null;
  const expLocked = !expOn?.can_edit || busy;
  const feeInp = (v: string, on: (s: string) => void, ph = '0') => (
    <input className={sllFieldCls + ' text-center'} inputMode="decimal" disabled={ro} placeholder={ph} value={v} onChange={(e) => on(e.target.value)} />
  );

  const applyAsaasDefaultFees = () => {
    const credFees: Record<number, string> = {};
    for (let n = 1; n <= 24; n++) credFees[n] = str(ASAAS_REF_FEES[n] ?? 0);
    set({ credFees });
    showSuccess('Tabela padrão de juros por parcela preenchida. Revise se desejar e clique em Salvar.');
  };

  const save = async () => {
    const maxI = Number(f.maxI); const free = Number(f.free); const minV = num(f.minV);
    if (!Number.isInteger(maxI) || maxI < 1 || maxI > 24) { showError('O máximo de parcelas deve ficar entre 1 e 24.'); return; }
    if (!Number.isInteger(free) || free < 1 || free > maxI) { showError('As parcelas sem juros devem ficar entre 1 e o máximo de parcelas.'); return; }
    if (!Number.isFinite(minV) || minV < 0) { showError('Parcela mínima inválida.'); return; }
    const pp = fromGw ? initial.pix_fee_pct : pctOf(f.pixPct);
    const bp = fromGw ? initial.boleto_fee_pct : pctOf(f.bolPct);
    const pf = fromGw ? initial.pix_fee_fixed : fixOf(f.pixFix);
    const bf = fromGw ? initial.boleto_fee_fixed : fixOf(f.bolFix);
    if (pp === null || bp === null) { showError('Taxa em %: use um valor entre 0 e 99,999.'); return; }
    if (pf === null || bf === null) { showError('Taxa fixa não pode ser negativa.'); return; }

    const fees: GatewayFee[] = [];
    const deb = fromGw ? 0 : pctOf(f.debFee);
    if (deb === null) { showError('A taxa do débito deve ficar entre 0 e 99,999.'); return; }
    fees.push({ method: 'debit', installments: 1, fee_pct: deb });
    for (let n = 1; n <= 24; n++) {
      const v = pctOf(f.credFees[n] ?? '');
      if (v === null) { showError(`A taxa do crédito em ${n}x deve ficar entre 0 e 99,999.`); return; }
      if (n <= maxI || v > 0) fees.push({ method: 'credit', installments: n, fee_pct: v });
    }
    if (exp && expDirty && exp.can_edit) {
      const err = expiryError(exp);
      if (err) { showError(err); return; }
    }

    const s: GatewaySettings = {
      pix_enabled: f.pix, debit_enabled: f.debit, credit_enabled: f.credit, boleto_enabled: f.boleto,
      max_installments: maxI, max_interest_free: free, min_installment_value: minV,
      fees_source: fromGw ? 'gateway' : 'manual',
      pix_fee_pct: pp, pix_fee_fixed: pf, boleto_fee_pct: bp, boleto_fee_fixed: bf,
    };
    setBusy(true);
    try {
      await saveGatewaySettings(storeId, item.provider, s);
      await saveGatewayFees(storeId, item.provider, fees);
      if (exp && expDirty && exp.can_edit) await savePaymentExpiry(storeId, canal, exp);
      if (active !== gateway.enabled) await setGatewayEnabled(storeId, canal, item.provider, active);
      showSuccess(`Configuração de ${item.name} salva.`);
      onSaved();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const executeDisconnect = async () => {
    setConfirmDisconnect(false);
    setBusy(true);
    try {
      await clearGatewayKey(storeId, item.provider);
      showSuccess(`${item.name} desconectado.`);
      onSaved();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pixBody = (!fromGw || expOn) ? (
    <div className="space-y-3">
      {!fromGw && (
        <div className="grid gap-3 sm:grid-cols-2">
          <SllField label="Taxa (%)">{feeInp(f.pixPct, (s) => set({ pixPct: s }))}</SllField>
          <SllField label="Taxa fixa por transação (R$)">{feeInp(f.pixFix, (s) => set({ pixFix: s }))}</SllField>
        </div>
      )}
      {expOn && (
        <ExpirationCard bare title="Validade do Pix"
          hint={`Tempo que o cliente tem para pagar o Pix do ${item.name}. Depois do vencimento, o pedido aguarda mais 5 minutos (tolerância) antes de ser cancelado e ter o estoque liberado. Se o pagamento chegar nesse intervalo, a venda é concluída normalmente.`}
          minutes={expOn.pix_min} disabled={expLocked} onChange={(m) => setExp((x) => (x ? { ...x, pix_min: m } : x))} />
      )}
    </div>
  ) : null;

  const boletoBody = (!fromGw || expOn) ? (
    <div className="space-y-3">
      {!fromGw && (
        <div className="grid gap-3 sm:grid-cols-2">
          <SllField label="Taxa (%)">{feeInp(f.bolPct, (s) => set({ bolPct: s }))}</SllField>
          <SllField label="Taxa fixa por transação (R$)">{feeInp(f.bolFix, (s) => set({ bolFix: s }))}</SllField>
        </div>
      )}
      {expOn && (
        <div className="border-t border-[color:var(--sll-tbl-border)] pt-3">
          <h3 className="sll-th">Validade do boleto</h3>
          <p className="sll-caption mb-3 mt-1">Prazo em dias. O boleto vence às 23:59 do último dia e depois a cobrança é cancelada e a reserva de estoque é liberada.</p>
          <div className="max-w-[12rem]">
            <SllField label="Prazo (1 a 30 dias)">
              <input className={sllFieldCls + ' text-center'} inputMode="numeric" maxLength={2} disabled={expLocked}
                value={expOn.boleto_days > 0 ? String(expOn.boleto_days) : ''}
                onChange={(e) => { const v = Number(e.target.value.replace(/\D/g, '') || 0); setExp((x) => (x ? { ...x, boleto_days: v } : x)); }} />
            </SllField>
          </div>
        </div>
      )}
    </div>
  ) : null;

  const showChargeConfig = !isAsaas || asaasMode === 'byok' || (asaasMode === 'baas' && baasApproved);

  return (
    <>
      <SllModal
        open
        onOpenChange={(o) => { if (!o && !busy) onClose(); }}
        title={<GatewayLogo bare provider={item.provider} file={item.logo} name={item.name} size={44} />}
        size="lg"
        footer={(
          <>
            {canEdit && gateway.enabled && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDisconnect(true)}
                className="mr-auto cursor-pointer text-sm font-semibold text-[color:var(--sll-danger)] hover:underline disabled:opacity-50"
              >
                Desconectar
              </button>
            )}
            <button type="button" disabled={busy} onClick={onClose} className={sllBtnGhost}>{canEdit ? 'Cancelar' : 'Fechar'}</button>
            {canEdit && showChargeConfig && (
              <button type="button" disabled={busy || !ready} onClick={() => void save()} className={sllBtnPrimary}>
                {busy && <Loader2 size={15} className="animate-spin" />}Salvar
              </button>
            )}
          </>
        )}
      >
        {!ready ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>
        ) : (
          <div className="space-y-3 text-sm text-[color:var(--sll-text)]">
            {isAsaas && (
              <div className="space-y-2">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => selectAsaasMode('byok')}
                    className={cn(
                      'flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border-2 p-4 text-left transition',
                      asaasMode === 'byok'
                        ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                        : 'border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] hover:border-[color:var(--sll-b-brand)]',
                    )}
                  >
                    <span className="flex w-full items-center justify-between gap-2 font-semibold text-[color:var(--sll-text)]">
                      <span className="flex items-center gap-2"><KeyRound size={16} /> Já tenho conta Asaas</span>
                      {gateway.enabled && asaasMode === 'byok' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 size={12} /> Modo ativo
                        </span>
                      )}
                    </span>
                    <span className="sll-caption">Você usa sua própria chave de API. O dinheiro cai direto na sua conta e o SLL Hub não retém split.</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => selectAsaasMode('baas')}
                    className={cn(
                      'flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border-2 p-4 text-left transition',
                      asaasMode === 'baas'
                        ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                        : 'border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] hover:border-[color:var(--sll-b-brand)]',
                    )}
                  >
                    <span className="flex w-full items-center justify-between gap-2 font-semibold text-[color:var(--sll-text)]">
                      <span className="flex items-center gap-2"><Wallet size={16} /> Quero receber pelo Gestor</span>
                      {gateway.enabled && asaasMode === 'baas' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 size={12} /> Modo ativo
                        </span>
                      )}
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

            {/* Formulário exclusivo do modo BaaS (Quero receber pelo Gestor) */}
            {isAsaas && asaasMode === 'baas' && (
              <AsaasBaasPanel storeId={storeId} canEdit={canEdit} onStatusChange={(st) => setBaasApproved(!!(st?.exists && st.kyc_status === 'APPROVED'))} />
            )}

            {/* Configurações de cobrança (aparece após escolher um modo no Asaas, ou sempre nos outros gateways) */}
            {showChargeConfig && (
              <>
                <div className="flex items-center justify-between gap-3 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-3">
                  <span>
                    <span className="font-semibold">Gateway ativo</span>
                    <span className="sll-caption block">Só gateway ativo (com chave própria ou subconta aprovada pelo Gestor) pode ser escolhido nos Canais. Ambiente: {gateway.mode === 'live' ? 'Produção' : 'Teste'}.</span>
                  </span>
                  <Switch on={active} onChange={setActive} disabled={ro} />
                </div>

                <div className="pt-1">
                  <h3 className="sll-th">Como você cobra</h3>
                </div>

                <p className="rounded-xl border border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] p-3 text-sm font-bold text-[color:var(--sll-text)]">
                  {fromGw
                    ? `O ${item.name} informa a taxa líquida real após a venda. Defina abaixo as parcelas sem juros e, se quiser repassar juros nas parcelas seguintes, preencha a taxa por parcela (%).`
                    : `O ${item.name} não informa as taxas. Preencha abaixo para o Financeiro calcular o valor líquido de cada venda.`}
                </p>

                <MethodRow title="Pix" on={f.pix} onToggle={(v) => set({ pix: v })} disabled={ro}>
                  {pixBody}
                </MethodRow>

                <MethodRow title="Cartão de crédito" on={f.credit} onToggle={(v) => set({ credit: v })} disabled={ro}>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <SllField label="Máximo de parcelas (1 a 24)">
                      <input className={sllFieldCls + ' text-center'} inputMode="numeric" disabled={ro} value={f.maxI} onChange={(e) => set({ maxI: e.target.value.replace(/\D/g, '') })} />
                    </SllField>
                    <SllField label="Parcelas sem juros (até)">
                      <input className={sllFieldCls + ' text-center'} inputMode="numeric" disabled={ro} value={f.free} onChange={(e) => set({ free: e.target.value.replace(/\D/g, '') })} />
                    </SllField>
                    <SllField label="Parcela mínima (R$)">{feeInp(f.minV, (s) => set({ minV: s }), '0,00')}</SllField>
                  </div>

                  <div className="mb-2 mt-4 flex flex-wrap items-center justify-between gap-2">
                    <p className="sll-th">Taxa por parcela (%) — repasse acima das parcelas sem juros</p>
                    {isAsaas && canEdit && (
                      <button type="button" disabled={ro} onClick={applyAsaasDefaultFees} className={sllBtnGhost + ' !py-1 !text-xs'}>
                        Preencher tabela padrão Asaas
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                    {Array.from({ length: maxN }, (_, i) => i + 1).map((n) => (
                      <SllField key={n} label={`Crédito ${n}x %`}>
                        {feeInp(f.credFees[n] ?? '', (s) => set({ credFees: { ...f.credFees, [n]: s } }))}
                      </SllField>
                    ))}
                    {maxN === 0 && <p className="col-span-full sll-caption">Informe o máximo de parcelas.</p>}
                  </div>
                </MethodRow>

                {expOn && f.credit && (
                  <ExpirationCard rowTitle title="Validade do link de cartão"
                    hint="Tempo que o cliente tem para pagar pelo link de cartão. Depois disso a cobrança expira."
                    minutes={expOn.card_min} disabled={expLocked} onChange={(m) => setExp((x) => (x ? { ...x, card_min: m } : x))} />
                )}

                <MethodRow title="Cartão de débito" on={f.debit} onToggle={(v) => set({ debit: v })} disabled={ro}>
                  {fromGw ? null : (
                    <div className="max-w-[12rem]"><SllField label="Taxa (%)">{feeInp(f.debFee, (s) => set({ debFee: s }))}</SllField></div>
                  )}
                </MethodRow>

                <MethodRow title="Boleto" on={f.boleto} onToggle={(v) => set({ boleto: v })} disabled={ro}>
                  {boletoBody}
                </MethodRow>

                {/* Painel de webhook manual só faz sentido no modo BYOK */}
                {isAsaas && asaasMode === 'byok' && <AsaasWebhookPanel storeId={storeId} canEdit={canEdit} />}
              </>
            )}
          </div>
        )}
      </SllModal>

      {/* Modal de confirmação de troca de modo */}
      {pendingMode && (
        <SllModal
          open
          onOpenChange={(o) => { if (!o) setPendingMode(null); }}
          title={
            pendingMode === 'baas'
              ? 'Trocar para "Quero receber pelo Gestor"?'
              : 'Trocar para "Já tenho conta Asaas"?'
          }
          size="sm"
          footer={(
            <>
              <button type="button" onClick={() => setPendingMode(null)} className={sllBtnGhost}>
                Cancelar
              </button>
              <button type="button" onClick={applyPendingMode} className={sllBtnPrimary}>
                Confirmar troca
              </button>
            </>
          )}
        >
          <div className="space-y-3 text-sm text-[color:var(--sll-text)]">
            <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-3">
              <p className="font-semibold">O que muda</p>
              <p className="mt-1 text-[color:var(--sll-text-muted)]">
                {pendingMode === 'baas'
                  ? 'Suas próximas vendas passam a usar a subconta gerenciada pelo Gestor (com split da SLL Hub e confirmação automática).'
                  : 'O dinheiro volta a cair direto na sua conta Asaas própria (sem split da SLL Hub).'}
              </p>
            </div>
            <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-3">
              <p className="font-semibold">O que não muda</p>
              <p className="mt-1 text-[color:var(--sll-text-muted)]">
                Suas configurações de Pix, cartão, parcelas e boleto continuam salvas.
              </p>
            </div>
          </div>
        </SllModal>
      )}

      {/* Modal de confirmação de desconexão */}
      {confirmDisconnect && (
        <SllModal
          open
          onOpenChange={(o) => { if (!o) setConfirmDisconnect(false); }}
          title={`Desconectar o ${item.name}?`}
          size="sm"
          footer={(
            <>
              <button type="button" onClick={() => setConfirmDisconnect(false)} className={sllBtnGhost}>
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void executeDisconnect()}
                className="cursor-pointer rounded-lg bg-[color:var(--sll-danger)] px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90"
              >
                Desconectar
              </button>
            </>
          )}
        >
          <div className="space-y-2 text-sm text-[color:var(--sll-text)]">
            <p>
              <strong>O que para de funcionar:</strong> novas cobranças de Pix, cartão e boleto por este gateway.
            </p>
            <p className="text-[color:var(--sll-text-muted)]">
              Pedidos já pagos não são afetados. Você poderá reconectar quando quiser.
            </p>
          </div>
        </SllModal>
      )}
    </>
  );
}