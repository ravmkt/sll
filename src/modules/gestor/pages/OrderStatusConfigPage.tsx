// SLL-STATUS-HUB-V2
import { useCallback, useEffect, useState } from 'react';
import { GitBranch, ListChecks, Loader2 } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllModal } from '@/components/sll/SllModal';
import { showError } from '@/utils/toast';
import OrderTypeTabs from '../components/OrderTypeTabs';
import OrderStatusListPanel from '../components/OrderStatusListPanel';
import StatusTransitionsSection from '../components/StatusTransitionsSection';
import { listOrderStatuses } from '../services/orderStatuses';
import { ORDER_TYPES, listStatusTransitions } from '../services/statusTransitions';
import type { OrderType } from '../services/statusTransitions';

const cardCls =
  'flex w-full cursor-pointer flex-col gap-3 rounded-xl border border-[color:var(--sll-tbl-border)] bg-[color:var(--sll-tbl-bg)] p-4 text-left shadow-sm transition-colors hover:bg-[color:var(--sll-primary-soft)]';
const chipCls =
  'inline-flex items-center gap-1.5 rounded-full border border-[color:var(--sll-tbl-border)] px-2.5 py-0.5 text-xs text-[color:var(--sll-text-muted)]';

type ModalKind = 'status' | 'transitions' | null;
type Summary = { st: number; tr: number; off: number };

export default function OrderStatusConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [type, setType] = useState<OrderType>('sale');
  const [summary, setSummary] = useState<Partial<Record<OrderType, Summary>>>({});
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<ModalKind>(null);

  const loadSummary = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    try {
      const entries = await Promise.all(
        ORDER_TYPES.map(async (o) => {
          const [st, tr] = await Promise.all([
            listOrderStatuses(storeId, true, o.value),
            listStatusTransitions(storeId, o.value),
          ]);
          const s: Summary = { st: st.length, tr: tr.length, off: tr.filter((x) => !x.active).length };
          return [o.value, s] as const;
        }),
      );
      setSummary(Object.fromEntries(entries) as Partial<Record<OrderType, Summary>>);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [storeId]);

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

  if (lojaLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  return (
    <div className="space-y-6">
      <SllPageHeader
        title="Status dos pedidos"
        subtitle="Configure os status de cada tipo de pedido e o que acontece ao mudar de um status para outro."
      />

      <div className="grid gap-4 md:grid-cols-2">
        <button type="button" className={cardCls} onClick={() => setModal('status')}>
          <span className="flex items-center gap-2 text-[color:var(--sll-p-text)]">
            <ListChecks size={18} className="text-[color:var(--sll-b-brand)]" />
            <span className="sll-card-title">Status de pedido</span>
          </span>
          <span className="text-sm text-[color:var(--sll-text-muted)]">
            Crie e edite os status de cada tipo de pedido. Clique para abrir.
          </span>
          <span className="flex flex-wrap gap-1.5">
            {ORDER_TYPES.map((o) => (
              <span key={o.value} className={chipCls}>
                {o.label} <b className="text-[color:var(--sll-p-text)]">{loading ? '…' : (summary[o.value]?.st ?? 0)}</b>
              </span>
            ))}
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
          <span className="flex flex-wrap gap-1.5">
            {ORDER_TYPES.map((o) => {
              const s = summary[o.value];
              return (
                <span key={o.value} className={chipCls}>
                  {o.label}{' '}
                  <b className="text-[color:var(--sll-p-text)]">{loading ? '…' : `${s?.tr ?? 0}`}</b>
                  {!loading && (s?.off ?? 0) > 0 && <span>({s?.off} off)</span>}
                </span>
              );
            })}
          </span>
        </button>
      </div>

      <SllModal open={modal === 'status'} onOpenChange={closeModal} title="Status de pedido" size="xl">
        {modal === 'status' && (
          <div className="space-y-4">
            <OrderTypeTabs value={type} onChange={setType} />
            <OrderStatusListPanel key={type} type={type} />
          </div>
        )}
      </SllModal>

      <SllModal open={modal === 'transitions'} onOpenChange={closeModal} title="Transições de status" size="lg">
        {modal === 'transitions' && (
          <div className="space-y-4">
            <OrderTypeTabs value={type} onChange={setType} />
            <StatusTransitionsSection key={type} type={type} />
          </div>
        )}
      </SllModal>
    </div>
  );
}