import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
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
  const [f, setF] = useState<Form>({
    pix: initial.pix_enabled, debit: initial.debit_enabled, credit: initial.credit_enabled, boleto: initial.boleto_enabled,
    maxI: String(initial.max_installments), free: String(initial.max_interest_free), minV: str(initial.min_installment_value),
    pixPct: str(initial.pix_fee_pct), pixFix: str(initial.pix_fee_fixed), bolPct: str(initial.boleto_fee_pct), bolFix: str(initial.boleto_fee_fixed),
    debFee: '', credFees: {},
  });
  const [active, setActive] = useState(gateway.enabled);
  const [exp, setExp] = useState<PayExpiry | null>(null);
  const [expBase, setExpBase] = useState<PayExpiry | null>(null);
  const [ready, setReady] = useState(fromGw);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let off = false;
    if (!fromGw) {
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
    }
    if (isAsaas && canal) {
      void getPaymentExpiry(storeId, canal)
        .then((x) => { if (!off) { setExp(x); setExpBase(x); } })
        .catch(() => { if (!off) { setExp(null); setExpBase(null); } });
    }
    return () => { off = true; };
  }, [storeId, canal, item.provider, fromGw, isAsaas]);

  const set = (patch: Partial<Form>) => setF((p) => ({ ...p, ...patch }));
  const ro = !canEdit || busy;
  const maxN = Math.min(24, Math.max(0, Number.isInteger(Number(f.maxI)) ? Number(f.maxI) : 0));
  const expDirty = !!exp && !!expBase && JSON.stringify(exp) !== JSON.stringify(expBase);
  const feeInp = (v: string, on: (s: string) => void, ph = '0') => (
    <input className={sllFieldCls + ' text-center'} inputMode="decimal" disabled={ro} placeholder={ph} value={v} onChange={(e) => on(e.target.value)} />
  );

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
    if (!fromGw) {
      const deb = pctOf(f.debFee);
      if (deb === null) { showError('A taxa do débito deve ficar entre 0 e 99,999.'); return; }
      fees.push({ method: 'debit', installments: 1, fee_pct: deb });
      for (let n = 1; n <= 24; n++) {
        const v = pctOf(f.credFees[n] ?? '');
        if (v === null) { showError(`A taxa do crédito em ${n}x deve ficar entre 0 e 99,999.`); return; }
        if (n <= maxI || v > 0) fees.push({ method: 'credit', installments: n, fee_pct: v });
      }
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
      if (!fromGw) await saveGatewayFees(storeId, item.provider, fees);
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

  const disconnect = async () => {
    if (!window.confirm(`Desconectar o ${item.name}? Canais que usam este gateway ficam sem cobrança até você escolher outro. Pedidos já feitos não são afetados.`)) return;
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

  return (
    <SllModal
      open
      onOpenChange={(o) => { if (!o && !busy) onClose(); }}
      title={<GatewayLogo bare provider={item.provider} file={item.logo} name={item.name} size={72} />}
      size="lg"
      footer={(
        <>
          {canEdit && <button type="button" disabled={busy} onClick={() => void disconnect()} className="mr-auto cursor-pointer text-sm font-semibold text-[color:var(--sll-danger)] hover:underline disabled:opacity-50">Desconectar</button>}
          <button type="button" disabled={busy} onClick={onClose} className={sllBtnGhost}>{canEdit ? 'Cancelar' : 'Fechar'}</button>
          {canEdit && (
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
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-3">
            <span>
              <span className="font-semibold">Gateway ativo</span>
              <span className="sll-caption block">Só gateway ativo e com chave pode ser escolhido nos Canais. Ambiente: {gateway.mode === 'live' ? 'Produção' : 'Teste'}.</span>
            </span>
            <Switch on={active} onChange={setActive} disabled={ro} />
          </div>

          <p className="sll-caption">
            {fromGw
              ? `O ${item.name} informa a taxa real de cada cobrança, então não há taxas para preencher. Aqui você escolhe as formas de pagamento e as parcelas sem juros.`
              : `O ${item.name} não informa as taxas. Preencha abaixo para o Financeiro calcular o valor líquido de cada venda.`}
          </p>

          {isAsaas && exp && (
            <p className="sll-caption">As validades abaixo valem para o canal padrão de pagamentos. Os demais canais ajustam a sua em Canais.</p>
          )}

          <MethodRow title="Pix" on={f.pix} onToggle={(v) => set({ pix: v })} disabled={ro}>
            {(!fromGw || (isAsaas && exp)) ? (
              <>
                {fromGw ? null : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SllField label="Taxa (%)">{feeInp(f.pixPct, (s) => set({ pixPct: s }))}</SllField>
                    <SllField label="Taxa fixa por transação (R$)">{feeInp(f.pixFix, (s) => set({ pixFix: s }))}</SllField>
                  </div>
                )}
                {isAsaas && exp && (
                  <div className={cn(!fromGw && 'mt-3', 'border-t border-[color:var(--sll-tbl-border)] pt-3')}>
                    <ExpirationCard bare title="Validade do Pix" hint="Tempo que o cliente tem para pagar o Pix do Asaas. Depois do vencimento, o pedido aguarda mais 5 minutos (tolerância) antes de ser cancelado e ter o estoque liberado. Se o pagamento chegar nesse intervalo, a venda é concluída normalmente."
                      minutes={exp.pix_min} disabled={!exp.can_edit || busy} onChange={(m) => setExp((x) => (x ? { ...x, pix_min: m } : x))} />
                  </div>
                )}
              </>
            ) : null}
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
            {!fromGw && (
              <>
                <p className="sll-th mb-2 mt-4">Taxa por parcela (%)</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                  {Array.from({ length: maxN }, (_, i) => i + 1).map((n) => (
                    <SllField key={n} label={`Crédito ${n}x %`}>
                      {feeInp(f.credFees[n] ?? '', (s) => set({ credFees: { ...f.credFees, [n]: s } }))}
                    </SllField>
                  ))}
                  {maxN === 0 && <p className="col-span-full sll-caption">Informe o máximo de parcelas.</p>}
                </div>
              </>
            )}
            {isAsaas && exp && (
              <div className="mt-3 border-t border-[color:var(--sll-tbl-border)] pt-3">
                <ExpirationCard bare title="Validade do link de cartão" hint="Tempo que o cliente tem para pagar pelo link de cartão. Depois disso a cobrança expira."
                  minutes={exp.card_min} disabled={!exp.can_edit || busy} onChange={(m) => setExp((x) => (x ? { ...x, card_min: m } : x))} />
              </div>
            )}
          </MethodRow>

          <MethodRow title="Cartão de débito" on={f.debit} onToggle={(v) => set({ debit: v })} disabled={ro}>
            {fromGw ? null : (
              <div className="max-w-[12rem]"><SllField label="Taxa (%)">{feeInp(f.debFee, (s) => set({ debFee: s }))}</SllField></div>
            )}
          </MethodRow>

          <MethodRow title="Boleto" on={f.boleto} onToggle={(v) => set({ boleto: v })} disabled={ro}>
            {(!fromGw || (isAsaas && exp)) ? (
              <>
                {fromGw ? null : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SllField label="Taxa (%)">{feeInp(f.bolPct, (s) => set({ bolPct: s }))}</SllField>
                    <SllField label="Taxa fixa por transação (R$)">{feeInp(f.bolFix, (s) => set({ bolFix: s }))}</SllField>
                  </div>
                )}
                {isAsaas && exp && (
                  <div className={cn(!fromGw && 'mt-3', 'border-t border-[color:var(--sll-tbl-border)] pt-3')}>
                    <h3 className="sll-th">Validade do boleto</h3>
                    <p className="sll-caption mb-3 mt-1">Prazo em dias. O boleto vence às 23:59 do último dia e depois a cobrança é cancelada e a reserva de estoque é liberada.</p>
                    <div className="max-w-[12rem]">
                      <SllField label="Prazo (1 a 30 dias)">
                        <input className={sllFieldCls + ' text-center'} inputMode="numeric" maxLength={2} disabled={!exp.can_edit || busy}
                          value={exp.boleto_days > 0 ? String(exp.boleto_days) : ''}
                          onChange={(e) => { const v = Number(e.target.value.replace(/\D/g, '') || 0); setExp((x) => (x ? { ...x, boleto_days: v } : x)); }} />
                      </SllField>
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </MethodRow>

          {isAsaas && <AsaasWebhookPanel storeId={storeId} canEdit={canEdit} />}
        </div>
      )}
    </SllModal>
  );
}