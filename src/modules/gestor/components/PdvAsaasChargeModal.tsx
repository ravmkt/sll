import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, ExternalLink, Loader2 } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { brl } from '../services/clientes';
import { cancelAsaasCharge, getAsaasCharge } from '../services/asaasCharge';
import type { AsaasChargeStatus, AsaasPending } from '../services/asaasCharge';

type Props = {
  charge: AsaasPending | null;
  onPaid: () => void;
  onClosed: (msg: string, tone: 'info' | 'error') => void;
};

type Tone = 'info' | 'error';

const POLL_MS = 4000;

const clock = (s: number): string => {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}min`;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}min`;
  return `${m}:${String(sec).padStart(2, '0')}`;
};

export default function PdvAsaasChargeModal({ charge, onPaid, onClosed }: Props) {
  const [qr, setQr] = useState<string | null>(null);
  const [status, setStatus] = useState<AsaasChargeStatus>('pending');
  const [left, setLeft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const finished = useRef(false);
  const expiring = useRef(false);
  const cb = useRef({ onPaid, onClosed });
  cb.current = { onPaid, onClosed };

  const chargeId = charge?.chargeId ?? null;
  const dueAt = charge?.dueAt ?? null;
  const isPix = charge?.method === 'pix';
  const code = charge ? (isPix ? charge.pixPayload : charge.url) : null;

  // consulta a cobranca ate pagar / cancelar / expirar
  useEffect(() => {
    if (!chargeId) return;
    finished.current = false;
    expiring.current = false;
    setConfirmOpen(false);
    setStatus('pending');
    const tick = async () => {
      if (finished.current) return;
      try {
        const r = await getAsaasCharge(chargeId);
        if (!r || finished.current) return;
        setStatus(r.status);
        if (r.status === 'received' || r.status === 'confirmed') {
          finished.current = true;
          cb.current.onPaid();
        } else if (r.status === 'canceled' || r.status === 'overdue' || r.status === 'refunded') {
          finished.current = true;
          cb.current.onClosed('Cobrança expirada ou cancelada. O estoque reservado foi devolvido.', 'error');
        }
      } catch { /* tenta no proximo ciclo */ }
    };
    void tick();
    const h = window.setInterval(() => void tick(), POLL_MS);
    return () => window.clearInterval(h);
  }, [chargeId]);

  // contagem regressiva
  useEffect(() => {
    if (!chargeId || !dueAt) { setLeft(null); return; }
    const calc = () => Math.max(0, Math.floor((new Date(dueAt).getTime() - Date.now()) / 1000));
    setLeft(calc());
    const h = window.setInterval(() => setLeft(calc()), 1000);
    return () => window.clearInterval(h);
  }, [chargeId, dueAt]);

  // QR (preto sobre branco: contraste fixo para o app do banco / camera)
  useEffect(() => {
    if (!code) { setQr(null); return; }
    let on = true;
    QRCode.toDataURL(code, { errorCorrectionLevel: 'M', margin: 2, width: 240, color: { dark: '#000000', light: '#ffffff' } })
      .then((img) => { if (on) setQr(img); })
      .catch(() => { if (on) setQr(null); });
    return () => { on = false; };
  }, [code]);

  const copy = async (text: string, okMsg: string) => {
    try { await navigator.clipboard.writeText(text); showSuccess(okMsg); }
    catch { showError('Não foi possível copiar.'); }
  };

  // cancela a cobranca (pedido cancelado + estoque devolvido)
  const doCancel = async (msg: string, tone: Tone) => {
    if (!charge || finished.current) return;
    setBusy(true);
    try {
      await cancelAsaasCharge(charge.chargeId);
      finished.current = true;
      setConfirmOpen(false);
      cb.current.onClosed(msg, tone);
    } catch (e) {
      // se o pagamento entrou no meio do caminho, a consulta acima resolve
      expiring.current = false;
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const doCancelRef = useRef(doCancel);
  doCancelRef.current = doCancel;

  // tempo esgotado: cancela sozinho
  useEffect(() => {
    if (left !== 0 || finished.current || expiring.current) return;
    expiring.current = true;
    void doCancelRef.current('Tempo esgotado. A cobrança foi cancelada e o estoque reservado foi devolvido.', 'error');
  }, [left]);

  if (!charge) return null;

  return (
    <>
      <SllModal
        open
        // X, Esc e clique fora pedem confirmacao em vez de fechar direto
        onOpenChange={(o) => { if (!o && !busy) setConfirmOpen(true); }}
        title={isPix ? 'Pagamento via Pix (Asaas)' : 'Pagamento no cartão (Asaas)'}
        size="md"
        footer={(
          <button type="button" disabled={busy} onClick={() => setConfirmOpen(true)} className={sllBtnGhost}>
            {busy && <Loader2 size={15} className="animate-spin" />}Cancelar cobrança
          </button>
        )}
      >
        <div className="space-y-3 text-center">
          <div>
            <p className="text-xs text-[color:var(--sll-b-tx-400)]">Pedido #{String(charge.number).padStart(4, '0')}</p>
            <p className="font-mono text-3xl font-black text-[color:var(--sll-p-text)]">{brl(charge.charged)}</p>
            {!isPix && charge.installments > 1 && (
              <p className="text-xs text-[color:var(--sll-b-tx-400)]">{charge.installments}x de {brl(charge.charged / charge.installments)}</p>
            )}
          </div>

          {qr ? (
            <img src={qr} alt={isPix ? 'QR Code Pix' : 'QR Code do link de pagamento'} className="mx-auto h-56 w-56 rounded-xl" />
          ) : (
            <div className="flex h-56 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
            </div>
          )}

          {isPix && charge.pixPayload && (
            <button type="button" className={sllBtnGhost} onClick={() => void copy(charge.pixPayload as string, 'Código Pix copiado.')}>
              <Copy size={15} /> Copiar código Pix
            </button>
          )}

          {!isPix && charge.url && (
            <div className="space-y-2">
              <p className="text-xs text-[color:var(--sll-b-tx-400)]">
                O cliente lê o QR com o celular, ou você abre o link e digita os dados do cartão.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" className={sllBtnPrimary} onClick={() => window.open(charge.url as string, '_blank', 'noopener,noreferrer')}>
                  <ExternalLink size={15} /> Abrir link de pagamento
                </button>
                <button type="button" className={sllBtnGhost} onClick={() => void copy(charge.url as string, 'Link copiado.')}>
                  <Copy size={15} /> Copiar link
                </button>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] px-3 py-2 text-sm">
            {status === 'failed' ? (
              <p className="font-semibold text-[color:var(--sll-danger)]">Pagamento recusado. O cliente pode tentar de novo no mesmo link, ou cancele a cobrança.</p>
            ) : (
              <p className="flex items-center justify-center gap-2 font-semibold text-[color:var(--sll-p-text)]">
                <Loader2 size={15} className="animate-spin text-[color:var(--sll-b-brand)]" />
                Aguardando o pagamento...
              </p>
            )}
            {left != null && (
              <p className="mt-1 text-xs text-[color:var(--sll-b-tx-400)]">
                {left > 0 ? `Expira em ${clock(left)}` : 'Expirando...'} · o pedido é baixado sozinho quando o pagamento confirmar.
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
              Voltar ao QR Code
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