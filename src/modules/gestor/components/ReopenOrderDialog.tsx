import { useEffect, useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { showError, showSuccess } from '@/utils/toast';
import { pushStockToYampi } from '../services/gestor';
import { reopenOrder } from '../services/pedidos';

interface Props {
  storeId: string;
  orderId: string | null;
  label: string;
  onClose: () => void;
  onDone: () => void;
}

export default function ReopenOrderDialog({ storeId, orderId, label, onClose, onDone }: Props) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);

  useEffect(() => {
    if (orderId) { setReason(''); setMissing([]); }
  }, [orderId]);

  const valid = reason.trim().length >= 3;

  async function confirm() {
    if (!orderId || !valid || busy) return;
    setBusy(true);
    setMissing([]);
    try {
      const res = await reopenOrder(orderId, reason.trim());
      if (!res.ok) {
        if (res.unavailable.length > 0) setMissing(res.unavailable);
        else showError(res.message || 'Não foi possível reabrir o pedido.');
        return;
      }
      const sync = await Promise.all(res.items.map((i) => pushStockToYampi(storeId, i.sku, i.balance)));
      const falhou = sync.includes('erro');
      showSuccess(`Pedido ${label} reaberto como pendente${falhou ? ' · ERP salvo, mas o envio à Yampi falhou' : ''}`);
      onDone();
      onClose();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SllModal
      open={!!orderId}
      onOpenChange={(v) => { if (!v && !busy) onClose(); }}
      size="md"
      title={`Reabrir pedido ${label}`}
      footer={(
        <>
          <button type="button" className={sllBtnGhost} disabled={busy} onClick={onClose}>Voltar</button>
          <button type="button" className={sllBtnPrimary} disabled={busy || !valid} onClick={() => void confirm()}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <RotateCcw size={16} />} Reabrir pedido
          </button>
        </>
      )}
    >
      <div className="space-y-3">
        <div className="rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-4 py-3 text-sm text-[color:var(--sll-p-text)]">
          O pedido volta como <b>Pendente</b> e o estoque dos itens é baixado novamente. Se o pagamento foi estornado, ele volta para pendente.
        </div>
        <SllField label="Motivo da reabertura (obrigatório)">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={sllFieldCls}
            placeholder="Ex.: cliente voltou e vai pagar"
            autoFocus
          />
        </SllField>
        {missing.length > 0 && (
          <div className="rounded-xl border border-[color:var(--sll-b-brand-border)] px-4 py-3 text-sm text-[color:var(--sll-p-text)]">
            <b>Sem saldo para reabrir.</b> Ajuste o estoque destes itens e tente novamente:
            <ul className="mt-1 list-disc pl-5 font-mono text-xs">
              {missing.map((s) => <li key={s}>{s}</li>)}
            </ul>
          </div>
        )}
      </div>
    </SllModal>
  );
}