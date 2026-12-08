import { QR_DARK, QR_LIGHT } from '../services/qrColors';
import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, Copy, ExternalLink, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { brl } from '../services/clientes';
import { METHOD_LABEL } from '../services/financeiro';
import { cancelAsaasCharge, getAsaasCharge } from '../services/asaasCharge';
import type { AsaasChargeStatus, AsaasPending } from '../services/asaasCharge';

type Props = {
  charge: AsaasPending | null;
  onPaid: () => void;
  onClosed: (msg: string, tone: 'info' | 'error') => void;
  /** Boleto: concluir a venda deixando o pedido pendente (nao cancela a cobranca). */
  onKeep: (msg: string) => void;
};

type Tone = 'info' | 'error';

const POLL_MS = 4000;
const PIX_GRACE_MS = 5 * 60 * 1000;

const clock = (s: number): string => {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}min`;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}min`;
  return `${m}:${String(sec).padStart(2, '0')}`;
};

const dueLabel = (iso: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(d);
};

export default function PdvAsaasChargeModal({ charge, onPaid, onClosed, onKeep }: Props) {
  const items = charge?.items?.length ? charge.items : (charge ? [charge] : []);
  const [activeIdx, setActiveIdx] = useState(0);
  const [qr, setQr] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<Record<string, AsaasChargeStatus>>({});
  const [left, setLeft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const finished = useRef(false);
  const expiring = useRef(false);
  const cb = useRef({ onPaid, onClosed, onKeep });
  cb.current = { onPaid, onClosed, onKeep };

  const orderId = charge?.orderId ?? null;
  const active = items[activeIdx] ?? items[0] ?? null;
  const activeChargeId = active?.chargeId ?? null;
  const dueAt = active?.dueAt ?? null;
  const isPix = active?.method === 'pix';
  const isBoleto = active?.method === 'boleto';
  const boletoRef = useRef(false);
  boletoRef.current = !!isBoleto;
  const code = !active || isBoleto ? null : (isPix ? active.pixPayload : active.url);
  const activeStatus: AsaasChargeStatus = activeChargeId ? (statuses[activeChargeId] ?? 'pending') : 'pending';

  // Reseta aba ativa ao abrir novo pedido
  useEffect(() => {
    setActiveIdx(0);
    setStatuses({});
  }, [orderId]);

  // Consulta todas as cobrancas do pedido ate todas pagarem / cancelarem / expirarem
  useEffect(() => {
    if (!orderId || items.length === 0) return;
    finished.current = false;
    expiring.current = false;
    setConfirmOpen(false);

    const ids = items.map((x) => x.chargeId);
    const tick = async () => {
      if (finished.current) return;
      try {
        const results = await Promise.all(ids.map((id) => getAsaasCharge(id)));
        if (finished.current) return;

        const nextMap: Record<string, AsaasChargeStatus> = {};
        let paidCount = 0;
        let firstUnpaidIdx = -1;

        results.forEach((r, idx) => {
          const st: AsaasChargeStatus = r?.status ?? 'pending';
          nextMap[ids[idx]] = st;
          if (st === 'received' || st === 'confirmed') {
            paidCount += 1;
          } else if (firstUnpaidIdx === -1) {
            firstUnpaidIdx = idx;
          }
          if (st === 'canceled' || st === 'refunded' || (st === 'overdue' && !boletoRef.current)) {
            finished.current = true;
            cb.current.onClosed('Cobrança expirada ou cancelada. O estoque reservado foi devolvido.', 'error');
          }
        });

        setStatuses(nextMap);

        if (finished.current) return;
        if (paidCount === ids.length) {
          finished.current = true;
          cb.current.onPaid();
        } else if (firstUnpaidIdx !== -1 && (nextMap[ids[activeIdx]] === 'received' || nextMap[ids[activeIdx]] === 'confirmed')) {
          setActiveIdx(firstUnpaidIdx);
        }
      } catch { /* tenta no proximo ciclo */ }
    };

    void tick();
    const h = window.setInterval(() => void tick(), POLL_MS);
    return () => window.clearInterval(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  // contagem regressiva (so Pix e cartao)
  useEffect(() => {
    if (!activeChargeId || !dueAt || isBoleto) { setLeft(null); return; }
    const calc = () => Math.max(0, Math.floor((new Date(dueAt).getTime() - Date.now()) / 1000));
    setLeft(calc());
    const h = window.setInterval(() => setLeft(calc()), 1000);
    return () => window.clearInterval(h);
  }, [activeChargeId, dueAt, isBoleto]);

  // QR Code (link de pagamento ou Pix)
  useEffect(() => {
    if (!code) { setQr(null); return; }
    let on = true;
    QRCode.toDataURL(code, { errorCorrectionLevel: 'M', margin: 2, width: 240, color: { dark: QR_DARK, light: QR_LIGHT } })
      .then((img) => { if (on) setQr(img); })
      .catch(() => { if (on) setQr(null); });
    return () => { on = false; };
  }, [code]);

  const copy = async (text: string, okMsg: string) => {
    try { await navigator.clipboard.writeText(text); showSuccess(okMsg); }
    catch { showError('Não foi possível copiar.'); }
  };

  // cancela todas as cobrancas pendentes (pedido cancelado + estoque devolvido)
  const doCancel = async (msg: string, tone: Tone) => {
    if (!charge || finished.current) return;
    setBusy(true);
    try {
      for (const it of items) {
        const st = statuses[it.chargeId];
        if (st !== 'received' && st !== 'confirmed') {
          await cancelAsaasCharge(it.chargeId);
        }
      }
      finished.current = true;
      setConfirmOpen(false);
      cb.current.onClosed(msg, tone);
    } catch (e) {
      expiring.current = false;
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const doCancelRef = useRef(doCancel);
  doCancelRef.current = doCancel;

  // tempo esgotado (Pix e cartao): cancela sozinho
  useEffect(() => {
    if (isBoleto || left !== 0 || finished.current || expiring.current) return;
    const h = window.setTimeout(() => {
      if (finished.current || expiring.current) return;
      expiring.current = true;
      void doCancelRef.current('Tempo esgotado. A cobrança foi cancelada e o estoque reservado foi devolvido.', 'error');
    }, isPix ? PIX_GRACE_MS : 0);
    return () => window.clearTimeout(h);
  }, [left, isBoleto, isPix]);

  const keep = () => {
    if (!charge || busy || finished.current) return;
    finished.current = true;
    cb.current.onKeep(`Boleto gerado. O pedido #${String(charge.number).padStart(4, '0')} fica pendente e o estoque segue reservado até o pagamento.`);
  };

  if (!charge || !active) return null;

  const slipUrl = active.bankSlipUrl ?? active.url;
  const due = dueLabel(dueAt);
  const isMulti = items.length > 1;
  const paidCount = items.filter((x) => statuses[x.chargeId] === 'received' || statuses[x.chargeId] === 'confirmed').length;
  const title = isMulti
    ? `Cobrança combinada Asaas (${paidCount}/${items.length} pagas)`
    : isPix ? 'Pagamento via Pix (Asaas)' : isBoleto ? 'Boleto (Asaas)' : 'Pagamento no cartão (Asaas)';

  return (
    <>
      <SllModal
        open
        onOpenChange={(o) => { if (!o && !busy) { if (isBoleto && !isMulti) keep(); else setConfirmOpen(true); } }}
        title={title}
        size="md"
        footer={isBoleto && !isMulti ? (
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={busy} onClick={() => setConfirmOpen(true)} className={sllBtnGhost}>
              {busy && <Loader2 size={15} className="animate-spin" />}Cancelar cobrança
            </button>
            <button type="button" disabled={busy} onClick={keep} className={sllBtnPrimary}>
              Concluir e deixar pendente
            </button>
          </div>
        ) : (
          <button type="button" disabled={busy} onClick={() => setConfirmOpen(true)} className={sllBtnGhost}>
            {busy && <Loader2 size={15} className="animate-spin" />}Cancelar cobrança
          </button>
        )}
      >
        <div className="space-y-3 text-center">
          {isMulti && (
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[color:var(--sll-b-bg-100)] p-1">
              {items.map((it, idx) => {
                const st = statuses[it.chargeId];
                const isPaid = st === 'received' || st === 'confirmed';
                return (
                  <button
                    key={it.chargeId}
                    type="button"
                    onClick={() => setActiveIdx(idx)}
                    className={cn(
                      'flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-bold transition',
                      activeIdx === idx
                        ? 'bg-[color:var(--sll-b-card-bg)] text-[color:var(--sll-b-brand)] shadow-sm'
                        : 'text-[color:var(--sll-b-tx-400)] hover:text-[color:var(--sll-p-text)]',
                    )}
                  >
                    {isPaid && <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />}
                    <span className="truncate">
                      #{idx + 1} · {METHOD_LABEL[it.method]} ({brl(it.charged)})
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div>
            <p className="text-xs text-[color:var(--sll-b-tx-400)]">
              Pedido #{String(charge.number).padStart(4, '0')} · Aguardando pagamento (estoque reservado)
            </p>
            <p className="font-mono text-3xl font-black text-[color:var(--sll-p-text)]">{brl(active.charged)}</p>
            {!isPix && !isBoleto && active.installments > 1 && (
              <p className="text-xs text-[color:var(--sll-b-tx-400)]">{active.installments}x de {brl(active.charged / active.installments)}</p>
            )}
          </div>

          {!isBoleto && (qr ? (
            <img src={qr} alt={isPix ? 'QR Code Pix' : 'QR Code do link de pagamento'} className="mx-auto h-56 w-56 rounded-xl" />
          ) : (
            <div className="flex h-56 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
            </div>
          ))}

          {isPix && active.pixPayload && (
            <button type="button" className={sllBtnGhost} onClick={() => void copy(active.pixPayload as string, 'Código Pix copiado.')}>
              <Copy size={15} /> Copiar código Pix
            </button>
          )}

          {isPix && (
            <p className="text-xs text-[color:var(--sll-b-tx-400)]">
              Pagamentos até 5 minutos após o vencimento ainda são aceitos.
            </p>
          )}

          {isBoleto && (
            <div className="space-y-3">
              {active.boletoLine ? (
                <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] p-3 text-left">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-b-tx-400)]">Linha digitável</p>
                  <p className="mt-1 break-all font-mono text-sm text-[color:var(--sll-p-text)]">{active.boletoLine}</p>
                </div>
              ) : (
                <p className="rounded-xl border border-[color:var(--sll-b-card-bd)] px-3 py-2 text-xs text-[color:var(--sll-b-tx-400)]">
                  A linha digitável ainda não está disponível. Abra o boleto em PDF.
                </p>
              )}
              <div className="flex flex-wrap justify-center gap-2">
                {active.boletoLine && (
                  <button type="button" className={sllBtnGhost} onClick={() => void copy(active.boletoLine as string, 'Linha digitável copiada.')}>
                    <Copy size={15} /> Copiar linha digitável
                  </button>
                )}
                {slipUrl && (
                  <button type="button" className={sllBtnPrimary} onClick={() => window.open(slipUrl, '_blank', 'noopener,noreferrer')}>
                    <ExternalLink size={15} /> Abrir boleto (PDF)
                  </button>
                )}
              </div>
              {due && <p className="text-sm text-[color:var(--sll-p-text)]">Vencimento: <b>{due}</b></p>}
            </div>
          )}

          {!isPix && !isBoleto && active.url && (
            <div className="space-y-2">
              <p className="text-xs text-[color:var(--sll-b-tx-400)]">
                Na loja física, o cliente lê o QR Code com o celular. Na venda online, copie ou abra o link para enviar.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" className={sllBtnPrimary} onClick={() => window.open(active.url as string, '_blank', 'noopener,noreferrer')}>
                  <ExternalLink size={15} /> Abrir link de pagamento
                </button>
                <button type="button" className={sllBtnGhost} onClick={() => void copy(active.url as string, 'Link de pagamento copiado.')}>
                  <Copy size={15} /> Copiar link
                </button>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] px-3 py-2 text-sm">
            {activeStatus === 'received' || activeStatus === 'confirmed' ? (
              <p className="flex items-center justify-center gap-2 font-semibold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 size={16} /> Parcela confirmada! Aguardando as demais...
              </p>
            ) : activeStatus === 'failed' ? (
              <p className="font-semibold text-[color:var(--sll-danger)]">Pagamento recusado. O cliente pode tentar de novo no mesmo link, ou cancele a cobrança.</p>
            ) : (
              <p className="flex items-center justify-center gap-2 font-semibold text-[color:var(--sll-p-text)]">
                <Loader2 size={15} className="animate-spin text-[color:var(--sll-b-brand)]" />
                {isBoleto ? 'Aguardando o pagamento do boleto...' : 'Aguardando o pagamento...'}
              </p>
            )}
            {!isBoleto && left != null && (
              <p className="mt-1 text-xs text-[color:var(--sll-b-tx-400)]">
                {left > 0 ? `Expira em ${clock(left)}` : 'Expirando...'} · o pedido só é liberado/retirado após a confirmação.
              </p>
            )}
          </div>
        </div>
      </SllModal>

      <SllModal
        open={confirmOpen}
        onOpenChange={(o) => { if (!busy) setConfirmOpen(o); }}
        title="Cancelar a cobrança?"
        size="md"
        footer={(
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={busy} onClick={() => setConfirmOpen(false)} className={sllBtnGhost}>
              {isBoleto ? 'Voltar ao boleto' : 'Voltar ao QR Code'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void doCancel('Cobrança cancelada. O estoque reservado foi devolvido.', 'info')}
              className={sllBtnPrimary}
            >
              {busy && <Loader2 size={15} className="animate-spin" />}Sim, cancelar cobrança
            </button>
          </div>
        )}
      >
        <p className="text-sm text-[color:var(--sll-p-text)]">
          O pedido #{String(charge.number).padStart(4, '0')} será cancelado e o estoque reservado volta para o saldo.
          Se o cliente já estiver pagando, aguarde alguns segundos antes de cancelar.
        </p>
      </SllModal>
    </>
  );
}