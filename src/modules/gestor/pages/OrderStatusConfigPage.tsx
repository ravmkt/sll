// SLL-STATUS-HUB-V3
import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowRight, Boxes, FileText, GitBranch, Layers, ListChecks, Loader2, Palette, ShieldCheck, ToggleRight, Wallet,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllModal } from '@/components/sll/SllModal';
import OrderTypeTabs from '../components/OrderTypeTabs';
import OrderStatusListPanel from '../components/OrderStatusListPanel';
import StatusTransitionsSection from '../components/StatusTransitionsSection';
import { ORDER_TYPES } from '../services/statusTransitions';
import type { OrderType } from '../services/statusTransitions';

const cardCls =
  'group flex w-full cursor-pointer flex-col gap-4 rounded-xl border border-[color:var(--sll-tbl-border)] bg-[color:var(--sll-tbl-bg)] p-5 text-left shadow-sm transition-colors hover:bg-[color:var(--sll-primary-soft)]';

type ModalKind = 'status' | 'transitions' | null;
type Feature = { icon: ReactNode; text: string };

const STATUS_FEATURES: Feature[] = [
  { icon: <Palette size={16} />, text: 'Nomes e cores próprios para cada status' },
  { icon: <Layers size={16} />, text: 'Etapa do fluxo: separação, envio, entrega e outras' },
  { icon: <ShieldCheck size={16} />, text: 'Status padrão protegidos contra edição e exclusão' },
  { icon: <ToggleRight size={16} />, text: 'Ative ou desative sem perder o histórico dos pedidos' },
];

const TRANSITION_FEATURES: Feature[] = [
  { icon: <Boxes size={16} />, text: 'Lançar ou estornar o estoque ao mudar de status' },
  { icon: <Wallet size={16} />, text: 'Lançar ou estornar contas a receber e a pagar' },
  { icon: <FileText size={16} />, text: 'Gerar nota fiscal automaticamente' },
  { icon: <ToggleRight size={16} />, text: 'Desative caminhos que não fazem sentido para a loja' },
];

function FeatureList({ items }: { items: Feature[] }) {
  return (
    <ul className="space-y-2">
      {items.map((f) => (
        <li key={f.text} className="flex items-start gap-2.5 text-sm text-[color:var(--sll-text-muted)]">
          <span className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]">{f.icon}</span>
          <span>{f.text}</span>
        </li>
      ))}
    </ul>
  );
}

type CardProps = { icon: ReactNode; title: string; description: string; items: Feature[]; onClick: () => void };

function HubCard({ icon, title, description, items, onClick }: CardProps) {
  return (
    <button type="button" className={cardCls} onClick={onClick}>
      <span className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[color:var(--sll-primary-soft)] text-[color:var(--sll-b-brand)]">
          {icon}
        </span>
        <span className="min-w-0">
          <span className="sll-card-title block">{title}</span>
          <span className="block text-sm text-[color:var(--sll-text-muted)]">{description}</span>
        </span>
      </span>
      <FeatureList items={items} />
      <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-[color:var(--sll-b-brand)]">
        Abrir configuração
        <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
      </span>
    </button>
  );
}

export default function OrderStatusConfigPage() {
  const { loading: lojaLoading } = useLoja();
  const [type, setType] = useState<OrderType>('sale');
  const [modal, setModal] = useState<ModalKind>(null);

  const closeModal = (open: boolean) => {
    if (!open) setModal(null);
  };

  if (lojaLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  const scope = ORDER_TYPES.map((o) => o.label.replace(/^Pedidos? de |^Ordens? de /, '')).join(' · ');

  return (
    <div className="space-y-6">
      <SllPageHeader
        title="Status dos pedidos"
        subtitle="Configure os status de cada tipo de pedido e o que acontece ao mudar de um status para outro."
      />

      <div className="grid gap-4 md:grid-cols-2">
        <HubCard
          icon={<ListChecks size={20} />}
          title="Status de pedido"
          description="Crie e edite os status de cada tipo de pedido."
          items={STATUS_FEATURES}
          onClick={() => { setType('sale'); setModal('status'); }}
        />
        <HubCard
          icon={<GitBranch size={20} />}
          title="Transições de status"
          description="Defina o que acontece ao ir de um status para outro."
          items={TRANSITION_FEATURES}
          onClick={() => { setType('sale'); setModal('transitions'); }}
        />
      </div>

      <p className="text-xs text-[color:var(--sll-text-muted)]">Vale para: {scope}.</p>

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