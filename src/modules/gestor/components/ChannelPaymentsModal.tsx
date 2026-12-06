import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SllModal, sllBtnGhost } from '@/components/sll/SllModal';
import ChannelPixCard from './ChannelPixCard';

type Props = {
  storeId: string;
  channel: string;
  label: string;
  canEdit: boolean;
  onClose: () => void;
};

type Tab = 'pay' | 'pix';

const tabCls = (on: boolean) =>
  'cursor-pointer border-b-2 px-3 py-2 text-sm font-bold transition ' +
  (on
    ? 'border-[color:var(--sll-b-brand)] text-[color:var(--sll-b-brand)]'
    : 'border-transparent text-[color:var(--sll-b-tx-400)] hover:text-[color:var(--sll-p-text)]');

export default function ChannelPaymentsModal({ storeId, channel, label, canEdit, onClose }: Props) {
  const [tab, setTab] = useState<Tab>('pay');

  return (
    <SllModal
      open
      onOpenChange={(o) => { if (!o) onClose(); }}
      title={`Pagamentos · ${label}`}
      size="md"
      footer={<button type="button" onClick={onClose} className={sllBtnGhost}>Fechar</button>}
    >
      <div className="mb-4 flex gap-1.5 border-b border-[color:var(--sll-b-card-bd)]">
        <button type="button" className={tabCls(tab === 'pay')} onClick={() => setTab('pay')}>Meios de pagamento</button>
        <button type="button" className={tabCls(tab === 'pix')} onClick={() => setTab('pix')}>Chave Pix</button>
      </div>

      {tab === 'pay' ? (
        <div className="space-y-3">
          <p className="text-sm text-[color:var(--sll-p-text)]">
            Formas de pagamento, parcelas sem juros, descontos e taxas deste canal ficam em Meios de pagamento.
          </p>
          <Link
            to={`/dashboard/modules/gestor/meios-pagamento?canal=${encodeURIComponent(channel)}`}
            className={sllBtnGhost}
          >
            Abrir Meios de pagamento
          </Link>
        </div>
      ) : (
        <ChannelPixCard storeId={storeId} channel={channel} canEdit={canEdit} />
      )}
    </SllModal>
  );
}