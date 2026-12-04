import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react';
import { SllModal, sllBtnGhost } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { checkChannelDelete, deleteChannel } from '../services/canaisConfig';
import type { ChannelDeleteCheck } from '../services/canaisConfig';

type Props = {
  storeId: string;
  channel: string;
  label: string;
  onDeleted: () => void | Promise<void>;
  onClose: () => void;
};

const CFG_LABEL: Record<string, string> = {
  'erp.product_channels': 'vínculo(s) de produto com o canal',
  'erp.category_mappings': 'mapeamento(s) de categoria',
  'erp.channel_availability_rules': 'regra(s) de disponibilidade de estoque',
  'erp.channel_stock_rules': 'regra(s) de estoque',
  'public.gestor_channel_status_map': 'status mapeado(s)',
  'public.gestor_fin_methods': 'forma(s) de pagamento',
  'public.gestor_fin_card_fees': 'taxa(s) de cartão',
  'public.gestor_fin_settings': 'configuração(ões) financeira(s)',
};

const dangerBtn =
  'inline-flex h-[var(--sll-control-h)] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[color:var(--sll-danger)] px-4 text-sm font-semibold text-[color:var(--sll-on-primary)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50';

export default function DeleteChannelModal({ storeId, channel, label, onDeleted, onClose }: Props) {
  const [chk, setChk] = useState<ChannelDeleteCheck | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    checkChannelDelete(storeId, channel)
      .then((r) => { if (alive) setChk(r); })
      .catch((e: Error) => { if (alive) { showError(e.message); onClose(); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, channel]);

  const confirm = async () => {
    setBusy(true);
    try {
      await deleteChannel(storeId, channel);
      showSuccess(`${label} excluído.`);
      await onDeleted();
      onClose();
    } catch (e) {
      showError((e as Error).message);
      setBusy(false);
    }
  };

  const items = Object.entries(chk?.config ?? {}).filter(([, n]) => n > 0);

  return (
    <SllModal
      open
      onOpenChange={(v) => { if (!v && !busy) onClose(); }}
      title={`Excluir ${label}?`}
      size="md"
      footer={(
        <>
          <button type="button" disabled={busy} onClick={onClose} className={sllBtnGhost}>
            {chk?.can_delete ? 'Cancelar' : 'Fechar'}
          </button>
          {chk?.can_delete && (
            <button type="button" disabled={busy} onClick={() => void confirm()} className={dangerBtn}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}Excluir canal
            </button>
          )}
        </>
      )}
    >
      <div className="space-y-3 text-sm text-[color:var(--sll-text)]">
        {loading && (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
          </div>
        )}

        {!loading && chk && !chk.can_delete && (
          <>
            <div className="flex items-start gap-2 rounded-xl border border-[color:var(--sll-danger)] bg-[color:var(--sll-surface-2)] p-3">
              <AlertTriangle size={18} className="mt-0.5 shrink-0 text-[color:var(--sll-danger)]" />
              <div className="space-y-1">
                <p className="font-semibold">Este canal não pode ser excluído:</p>
                <ul className="list-disc space-y-0.5 pl-5">
                  {chk.reasons.map((r) => <li key={r}>{r}</li>)}
                </ul>
              </div>
            </div>
            <p className="text-xs text-[color:var(--sll-text-muted)]">
              Para preservar o histórico, desative o canal em “Canal ativo”. Ele deixa de receber pedidos e estoque, e nada é apagado.
            </p>
          </>
        )}

        {!loading && chk?.can_delete && (
          <>
            <p>
              Esta ação é <strong>permanente</strong>. O canal <strong>{label}</strong> não tem pedidos, caixa nem notas fiscais.
            </p>
            {items.length > 0 ? (
              <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] p-3">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-[color:var(--sll-text-muted)]">Será apagado junto</p>
                <ul className="list-disc space-y-0.5 pl-5">
                  {items.map(([k, n]) => <li key={k}>{n} {CFG_LABEL[k] ?? k}</li>)}
                </ul>
              </div>
            ) : (
              <p className="text-xs text-[color:var(--sll-text-muted)]">O canal não tem configurações vinculadas.</p>
            )}
          </>
        )}
      </div>
    </SllModal>
  );
}