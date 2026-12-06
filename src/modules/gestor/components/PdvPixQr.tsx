import { QR_DARK, QR_LIGHT } from '../services/qrColors';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Loader2 } from 'lucide-react';
import { sllBtnGhost } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import type { PixInfo } from '../services/canaisConfig';
import { pixEffectiveCached } from '../services/pdvPix';
import { buildPixBrCode } from '../services/pixBrCode';

type Props = { storeId: string; channel: string; amount: number };
type View =
  | { s: 'loading' }
  | { s: 'missing'; msg: string }
  | { s: 'ok'; code: string; img: string; receiver: string };

const money = (v: number): string => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function PdvPixQr({ storeId, channel, amount }: Props) {
  const [pix, setPix] = useState<PixInfo | null | undefined>(undefined);
  const [view, setView] = useState<View>({ s: 'loading' });

  useEffect(() => {
    let on = true;
    setPix(undefined);
    pixEffectiveCached(storeId, channel)
      .then((p) => { if (on) setPix(p); })
      .catch(() => { if (on) setPix(null); });
    return () => { on = false; };
  }, [storeId, channel]);

  useEffect(() => {
    if (pix === undefined) { setView({ s: 'loading' }); return; }
    if (!pix || !pix.pix_key) {
      setView({ s: 'missing', msg: 'Nenhuma chave Pix configurada para este canal. Registre o pagamento normalmente.' });
      return;
    }
    if (!pix.pix_receiver_name || !pix.pix_city) {
      setView({ s: 'missing', msg: 'Faltam o nome do recebedor ou a cidade do Pix em Configurações › Financeiro.' });
      return;
    }
    let on = true;
    try {
      const code = buildPixBrCode({
        key: pix.pix_key, keyType: pix.pix_key_type,
        name: pix.pix_receiver_name, city: pix.pix_city, amount,
      });
      // QR precisa de contraste fixo (preto sobre branco) para ser lido pelo app do banco.
      QRCode.toDataURL(code, { errorCorrectionLevel: 'M', margin: 2, width: 240, color: { dark: QR_DARK, light: QR_LIGHT } })
        .then((img) => { if (on) setView({ s: 'ok', code, img, receiver: pix.pix_receiver_name ?? '' }); })
        .catch(() => { if (on) setView({ s: 'missing', msg: 'Não foi possível gerar o QR Code.' }); });
    } catch (e) {
      setView({ s: 'missing', msg: (e as Error).message });
    }
    return () => { on = false; };
  }, [pix, amount]);

  const copy = async (code: string) => {
    try { await navigator.clipboard.writeText(code); showSuccess('Código Pix copiado.'); }
    catch { showError('Não foi possível copiar.'); }
  };

  if (view.s === 'loading') {
    return <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }
  if (view.s === 'missing') {
    return <p className="rounded-xl border border-[color:var(--sll-b-card-bd)] px-3 py-2 text-xs text-[color:var(--sll-b-tx-400)]">{view.msg}</p>;
  }
  return (
    <div className="space-y-2 text-center">
      <img src={view.img} alt="QR Code Pix" className="mx-auto h-52 w-52 rounded-xl" />
      <p className="text-sm font-bold text-[color:var(--sll-p-text)]">{money(amount)}</p>
      <p className="text-[11px] text-[color:var(--sll-b-tx-400)]">Recebedor: {view.receiver}. A confirmação do recebimento é manual.</p>
      <button type="button" className={sllBtnGhost} onClick={() => void copy(view.code)}>
        <Copy size={15} /> Copiar código Pix
      </button>
    </div>
  );
}