import { useCallback, useEffect, useState } from 'react';
import { Loader2, Webhook } from 'lucide-react';
import { cn } from '@/lib/utils';
import { sllBtnGhost } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { getAsaasWebhookStatus, setupAsaasWebhook } from '../services/asaasCharge';
import type { AsaasWebhookStatus } from '../services/asaasCharge';

type Props = { storeId: string | null; canEdit: boolean };

const LABEL: Record<AsaasWebhookStatus, string> = { active: 'Webhook ativo', pending: 'Webhook pendente', error: 'Webhook com erro' };

export default function AsaasWebhookPanel({ storeId, canEdit }: Props) {
  const [status, setStatus] = useState<AsaasWebhookStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    try { setStatus(await getAsaasWebhookStatus(storeId)); }
    catch { setStatus(null); }
    finally { setLoading(false); }
  }, [storeId]);

  useEffect(() => { void load(); }, [load]);

  const register = async () => {
    if (!storeId) return;
    setBusy(true);
    try {
      await setupAsaasWebhook(storeId);
      showSuccess('Webhook registrado no Asaas.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const active = status === 'active';

  return (
    <section className="rounded-xl border border-[color:var(--sll-tbl-border)] bg-[color:var(--sll-tbl-bg)] p-4 shadow-sm">
      <h3 className="sll-th">Asaas: confirmação automática de pagamento</h3>
      <p className="sll-caption mb-3 mt-1">
        O webhook avisa o SLL Hub quando um Pix ou cartão é pago, e o pedido é baixado sozinho. Registre uma vez por loja e de novo se trocar a chave do Asaas.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-2 rounded-full border border-[color:var(--sll-tbl-border)] px-3 py-1 text-[11px] font-bold text-[color:var(--sll-text)]">
          {loading ? <Loader2 size={12} className="animate-spin" /> : (
            <i className={cn('h-2 w-2 rounded-full',
              active ? 'bg-[color:var(--sll-success)]' : status === 'error' ? 'bg-[color:var(--sll-danger)]' : 'bg-[color:var(--sll-text-muted)]')} />
          )}
          {status ? LABEL[status] : 'Webhook não registrado'}
        </span>
        {canEdit && (
          <button type="button" disabled={busy || !storeId} onClick={() => void register()} className={sllBtnGhost}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Webhook size={15} />}
            {active ? 'Registrar de novo' : 'Registrar webhook'}
          </button>
        )}
      </div>
    </section>
  );
}