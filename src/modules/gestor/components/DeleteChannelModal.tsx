import { useEffect, useState } from 'react';
import { AlertTriangle, Archive, Loader2, Trash2 } from 'lucide-react';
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

const HIST_LABEL: Record<string, string> = {
  'public.orders': 'pedido(s) / venda(s)',
  'public.gestor_cash_sessions': 'sessão(ões) de caixa',
  'erp.stock_movements': 'movimentação(ões) de estoque',
  'public.gestor_nf_notas': 'nota(s) fiscal(is)',
};

const CFG_LABEL: Record<string, string> = {
  'erp.product_channels': 'vínculo(s) de produto com o canal',
  'erp.category_mappings': 'mapeamento(s) de categoria',
  'erp.channel_availability_rules': 'regra(s) de disponibilidade de estoque',
  'erp.channel_stock_rules': 'regra(s) de estoque',
  'public.gestor_channel_status_map': 'status mapeado(s)',
  'public.gestor_fin_card_fees': 'taxa(s) de cartão',
  'public.gestor_fin_methods': 'forma(s) de pagamento',
  'public.gestor_fin_settings': 'configuração(ões) financeira(s)',
  'public.gestor_seller_channels': 'vínculo(s) de acesso de vendedor',
  'public.gestor_channel_payment_settings': 'configuração(ões) de pagamento do canal',
  'public.gestor_channel_shipping_off': 'regra(s) de frete do canal',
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
      const hasHist = Object.values(chk?.history ?? {}).some((n) => n > 0);
      await deleteChannel(storeId, channel);
      showSuccess(hasHist ? `${label} excluído. Vendas e histórico movidos para Legado.` : `${label} excluído.`);
      await onDeleted();
      onClose();
    } catch (e) {
      showError((e as Error).message);
      setBusy(false);
    }
  };

  const histItems = Object.entries(chk?.history ?? {}).filter(([, n]) => n > 0);
  const cfgItems = Object.entries(chk?.config ?? {}).filter(([, n]) => n > 0);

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
          <div className="flex items-start gap-2 rounded-xl border border-[color:var(--sll-danger)] bg-[color:var(--sll-surface-2)] p-3">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-[color:var(--sll-danger)]" />
            <div className="space-y-1">
              <p className="font-semibold">Este canal não pode ser excluído:</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {chk.reasons.map((r) => <li key={r}>{r}</li>)}
              </ul>
            </div>
          </div>
        )}

        {!loading && chk?.can_delete && (
          <>
            <p>
              O canal <strong>{label}</strong> será removido permanentemente das configurações da loja.
            </p>

            {histItems.length > 0 ? (
              <div className="rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-3">
                <p className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[color:var(--sll-b-brand)]">
                  <Archive size={14} /> Histórico preservado em Legado
                </p>
                <p className="mb-1.5 text-xs text-[color:var(--sll-text)]">
                  Para não perder seu histórico financeiro e fiscal, os registros abaixo serão transferidos automaticamente para o canal <strong>Legado</strong>:
                </p>
                <ul className="list-disc space-y-0.5 pl-5 text-xs font-medium">
                  {histItems.map(([k, n]) => <li key={k}>{n} {HIST_LABEL[k] ?? k}</li>)}
                </ul>
              </div>
            ) : (
              <p className="text-xs text-[color:var(--sll-text-muted)]">
                Este canal não possui vendas, sessões de caixa ou notas fiscais vinculadas.
              </p>
            )}

            {cfgItems.length > 0 && (
              <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] p-3">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-[color:var(--sll-text-muted)]">Configurações que serão apagadas</p>
                <ul className="list-disc space-y-0.5 pl-5 text-xs">
                  {cfgItems.map(([k, n]) => <li key={k}>{n} {CFG_LABEL[k] ?? k}</li>)}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </SllModal>
  );
}