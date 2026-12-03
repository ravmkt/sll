// SLL-STATUS-HUB-V1
import { useCallback, useEffect, useState } from 'react';
import { GitBranch, ListChecks, Loader2 } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllModal } from '@/components/sll/SllModal';
import { showError } from '@/utils/toast';
import OrderStatusTag from '../components/OrderStatusTag';
import OrderTypeTabs from '../components/OrderTypeTabs';
import OrderStatusListPanel from '../components/OrderStatusListPanel';
import StatusTransitionsSection from '../components/StatusTransitionsSection';
import { listOrderStatuses } from '../services/orderStatuses';
import type { OrderStatus } from '../services/orderStatuses';
import { ORDER_TYPES, listStatusTransitions } from '../services/statusTransitions';
import type { OrderType } from '../services/statusTransitions';

const cardCls =
  'flex w-full cursor-pointer flex-col gap-3 rounded-xl border border-[color:var(--sll-tbl-border)] bg-[color:var(--sll-tbl-bg)] p-4 text-left shadow-sm transition-colors hover:bg-[color:var(--sll-primary-soft)]';
const MAX_TAGS = 8;

type ModalKind = 'status' | 'transitions' | null;

export default function OrderStatusConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [type, setType] = useState<OrderType>('sale');
  const [statuses, setStatuses] = useState<OrderStatus[]>([]);
  const [trCount, setTrCount] = useState(0);
  const [trOff, setTrOff] = useState(0);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<ModalKind>(null);

  const loadSummary = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    try {
      const [st, tr] = await Promise.all([
        listOrderStatuses(storeId, true, type),
        listStatusTransitions(storeId, type),
      ]);
      setStatuses(st);
      setTrCount(tr.length);
      setTrOff(tr.filter((x) => !x.active).length);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [storeId, type]);

  useEffect(() => {
    if (lojaLoading) return;
    setLoading(true);
    void loadSummary();
  }, [lojaLoading, loadSummary]);

  const closeModal = (open: boolean) => {
    if (open) return;
    setModal(null);
    void loadSummary();
  };

  const label = ORDER_TYPES.find((o) => o.value === type)?.label ?? '';

  if (lojaLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  return (
    <div className="space-y-6">
      <SllPageHeader
        title="Status dos pedidos"
        subtitle="Configure os status de cada tipo de pedido e o que acontece ao mudar de um status para outro."
      />
      <OrderTypeTabs value={type} onChange={setType} />

      <div className="grid gap-4 md:grid-cols-2">
        <button type="button" className={cardCls} onClick={() => setModal('status')}>
          <span className="flex items-center gap-2 text-[color:var(--sll-p-text)]">
            <ListChecks size={18} className="text-[color:var(--sll-b-brand)]" />
            <span className="sll-card-title">Status de pedido</span>
          </span>
          <span className="text-sm text-[color:var(--sll-text-muted)]">
            {loading ? 'Carregando...' : `${statuses.length} status ativos em ${label}. Clique para criar e editar.`}
          </span>
          <span className="flex flex-wrap gap-1.5">
            {statuses.slice(0, MAX_TAGS).map((s) => (
              <OrderStatusTag key={s.id} name={s.name} tone={s.tone} colorHex={s.color_hex} />
            ))}
            {statuses.length > MAX_TAGS && (
              <span className="text-xs font-semibold text-[color:var(--sll-text-muted)]">+{statuses.length - MAX_TAGS}</span>
            )}
          </span>
        </button>

        <button type="button" className={cardCls} onClick={() => setModal('transitions')}>
          <span className="flex items-center gap-2 text-[color:var(--sll-p-text)]">
            <GitBranch size={18} className="text-[color:var(--sll-b-brand)]" />
            <span className="sll-card-title">Transições de status</span>
          </span>
          <span className="text-sm text-[color:var(--sll-text-muted)]">
            Defina o que acontece ao ir de um status para outro (estoque, contas e nota fiscal).
          </span>
          <span className="text-xs font-semibold text-[color:var(--sll-text-muted)]">
            {loading ? '...' : `${trCount} configurada(s) · ${trOff} desativada(s)`}
          </span>
        </button>
      </div>

      <SllModal open={modal === 'status'} onOpenChange={closeModal} title={`Status · ${label}`} size="xl">
        {modal === 'status' && <OrderStatusListPanel type={type} />}
      </SllModal>
      <SllModal open={modal === 'transitions'} onOpenChange={closeModal} title={`Transições · ${label}`} size="lg">
        {modal === 'transitions' && <StatusTransitionsSection type={type} />}
      </SllModal>
    </div>
  );
}