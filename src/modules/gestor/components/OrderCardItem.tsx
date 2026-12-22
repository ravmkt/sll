import { Calendar, Divide, FileText, Layers, MapPin, MessageCircle, Pencil, RefreshCw, Truck } from 'lucide-react';
import { cn } from '@/lib/utils';
import ChannelLogo from './ChannelLogo';
import OrderStatusTag, { resolveOrderStatus } from './OrderStatusTag';
import OrderStatusBadge from './OrderStatusBadge';
import type { OrderStatus } from '../services/orderStatuses';
import { brl, customerName, fulfillmentOf, paidTotal, pick } from '../services/pedidos';
import type { Row } from '../services/pedidos';

type Props = {
  order: Row;
  selected: boolean;
  onToggle: (id: string, shiftKey?: boolean) => void;
  statuses: OrderStatus[];
  onOpenDetail: (id: string) => void;
  onOpenWhatsApp: (order: Row) => void;
  onSendTracking: (order: Row) => void;
  onOpenNf: (order: Row) => void;
  onChangeStatus: (order: Row) => void;
  hasNf?: boolean;
};

const CHANNEL_LABEL: Record<string, string> = {
  nuvemshop: 'Nuvemshop',
  yampi: 'Yampi',
  shopify: 'Shopify',
  whatsapp: 'WhatsApp',
  pdv: 'PDV',
  balcao: 'PDV',
  mercadolivre: 'Mercado Livre',
  shopee: 'Shopee',
  amazon: 'Amazon',
  woocommerce: 'WooCommerce',
  tray: 'Tray',
  bagy: 'Bagy',
  cartpanda: 'Cartpanda',
};

function resolveReadableChannel(order: Row): { key: string; label: string } {
  const srcMod = String(order.source_module ?? '').trim().toLowerCase();
  const rawOrigin = String(pick(order, 'origin', 'sale_origin') ?? '').trim().toLowerCase();
  const rawChannel = String(order.channel ?? '').trim().toLowerCase();

  if (srcMod === 'pdv_whatsapp' || rawOrigin === 'whatsapp' || rawChannel === 'whatsapp') {
    return { key: 'whatsapp', label: 'WhatsApp' };
  }
  if (rawChannel.startsWith('pdv') || srcMod === 'pdv') {
    return { key: 'pdv', label: 'PDV' };
  }
  const clean = rawChannel.replace(/[-_].*$/, '');
  return {
    key: clean || 'pdv',
    label: CHANNEL_LABEL[clean] || CHANNEL_LABEL[rawChannel] || (order.channel ? String(order.channel) : 'PDV'),
  };
}

function resolvePaymentDisplay(order: Row): { label: string; isPix: boolean; isInstallment: boolean; installments: number | null } {
  const rawMethod = String(
    pick(order, 'payment_method', 'payment_type', 'payment_brand', 'card_brand') ?? ''
  ).toLowerCase();
  const rawBrand = String(pick(order, 'card_brand', 'payment_brand') ?? '').trim();
  const rawInst = pick(order, 'installments', 'payment_installments');
  const instNum = rawInst != null && rawInst !== '' && Number.isFinite(Number(rawInst)) ? Number(rawInst) : null;
  const isInstallment = instNum !== null && instNum > 1;
  const isPix = /pix/.test(rawMethod);

  if (isPix) {
    return {
      label: isInstallment ? `Pix ${instNum}x` : 'Pix',
      isPix: true,
      isInstallment,
      installments: instNum,
    };
  }
  if (/visa/.test(rawMethod) || /visa/i.test(rawBrand)) {
    return { label: isInstallment ? `Visa ${instNum}x` : 'Visa', isPix: false, isInstallment, installments: instNum };
  }
  if (/master/.test(rawMethod) || /master/i.test(rawBrand)) {
    return { label: isInstallment ? `Mastercard ${instNum}x` : 'Mastercard', isPix: false, isInstallment, installments: instNum };
  }
  if (/boleto|ticket/.test(rawMethod)) {
    return { label: 'Boleto', isPix: false, isInstallment: false, installments: null };
  }
  if (/credit|credito|cartao/.test(rawMethod)) {
    const base = rawBrand || 'Cartão';
    return { label: isInstallment ? `${base} ${instNum}x` : base, isPix: false, isInstallment, installments: instNum };
  }
  if (/debit|debito/.test(rawMethod)) {
    return { label: rawBrand ? `Débito ${rawBrand}` : 'Débito', isPix: false, isInstallment: false, installments: null };
  }
  if (/cash|dinheiro/.test(rawMethod)) {
    return { label: 'Dinheiro', isPix: false, isInstallment: false, installments: null };
  }
  const cleanMethod = rawMethod ? rawMethod.charAt(0).toUpperCase() + rawMethod.slice(1) : 'Pagamento'; return { label: rawBrand || cleanMethod, isPix: false, isInstallment, installments: instNum };
}

function formatShortDate(v: string | null | undefined): string {
  if (!v) return '-';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('pt-BR');
}

function resolveCityUf(order: Row): string {
  const addr = order.shipping_address && typeof order.shipping_address === 'object' ? order.shipping_address : {};
  const city = pick(addr, 'city') || pick(order, 'shipping_city', 'customer_city');
  const uf = pick(addr, 'uf', 'state') || pick(order, 'shipping_state', 'customer_state');
  if (city && uf) return `${city}/${uf}`;
  return String(city || uf || '-');
}

export default function OrderCardItem({
  order,
  selected,
  onToggle,
  statuses,
  onOpenDetail,
  onOpenWhatsApp,
  onSendTracking,
  onOpenNf,
  onChangeStatus,
  hasNf,
}: Props) {
  const id = String(order.id);
  const number = pick(order, 'number', 'external_id') ?? id.slice(0, 6);
  const addrObj = order.shipping_address && typeof order.shipping_address === 'object' ? order.shipping_address : null;
  const nameFromCust = customerName(order, order.customer ?? null);
  const name = nameFromCust && nameFromCust !== '-' ? nameFromCust : (pick(addrObj, 'receiver', 'name') || '-');
  const ch = resolveReadableChannel(order);
  const pay = resolvePaymentDisplay(order);
  const itemsCount = Number(pick(order, 'items_count', 'item_count', 'total_items') ?? 0);
  const dateStr = formatShortDate(pick(order, 'created_at', 'ordered_at'));
  const cityUf = resolveCityUf(order);
  const total = paidTotal(order);
  const rawCarrier = String(pick(order, 'shipping_provider', 'carrier', 'shipping_service') ?? '').trim();
  const carrier = /^ME_/i.test(rawCarrier)
    ? `Melhor Envio · ${rawCarrier.replace(/^ME_/i, '').replace(/_\d+$/, '').replace(/_/g, ' ')}`
    : rawCarrier;
  const hasTracking = Boolean(String(order.tracking_code ?? '').trim());

  const stage = fulfillmentOf(order);
  const configuredStatus = resolveOrderStatus(order, statuses, stage);
  const pickup = /retir/i.test(String(order.shipping_service ?? ''));

  const iconBtn =
    'inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-[color:var(--sll-b-tx-400)] transition-colors hover:bg-[color:var(--sll-b-brand-soft)] hover:text-[color:var(--sll-b-brand)]';

  return (
    <div
      onClick={() => onOpenDetail(id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenDetail(id);
        }
      }}
      className={cn(
        'grid cursor-pointer grid-cols-1 items-center gap-3 rounded-2xl border bg-[color:var(--sll-b-card-bg)] px-4 py-3.5 shadow-sm transition-colors hover:border-[color:var(--sll-b-brand-border)] lg:grid-cols-[minmax(220px,1.2fr)_minmax(140px,0.85fr)_minmax(150px,0.9fr)_minmax(140px,0.95fr)_minmax(155px,0.95fr)_auto] lg:gap-4',
        selected
          ? 'border-[color:var(--sll-b-brand)] ring-1 ring-[color:var(--sll-b-brand-border)]'
          : 'border-[color:var(--sll-b-card-bd)]'
      )}
    >
      {/* Esquerda: Checkbox + Número + Cliente + Canal */}
      <div className="flex min-w-0 items-center gap-3.5">
        <input
          type="checkbox"
          checked={selected}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(id, e.shiftKey);
          }}
          onChange={() => {}}
          aria-label={`Selecionar pedido #${number}`}
          className="h-5 w-5 shrink-0 cursor-pointer accent-[color:var(--sll-b-brand)]"
        />
        <button
          type="button"
          onClick={() => onOpenDetail(id)}
          className="flex min-w-0 flex-1 cursor-pointer flex-col items-start text-left"
        >
          <span className="text-2xl font-extrabold leading-tight tracking-tight text-[color:var(--sll-b-brand)]">
            #{number}
          </span>
          <span className="block w-full truncate text-base font-semibold text-[color:var(--sll-p-text)]">
            {name}
          </span>
          <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-[color:var(--sll-text-muted)]">
            <ChannelLogo channel={ch.key} label={ch.label} size={18} />
            <span>{ch.label}</span>
          </span>
        </button>
      </div>

      {/* Meta: Data / Itens / Cidade-UF */}
      <div className="flex flex-col items-start gap-1 text-left text-sm font-medium text-[color:var(--sll-b-brand)] lg:border-l lg:border-[color:var(--sll-b-card-bd)] lg:pl-4">
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <Calendar size={14} /> {dateStr}
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <Layers size={14} /> {itemsCount > 0 ? `${itemsCount} ${itemsCount === 1 ? 'item' : 'itens'}` : 'Ver itens'}
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <MapPin size={14} /> {cityUf}
        </span>
      </div>

      {/* Total + Forma de pagamento */}
      <div className="flex flex-col items-start text-left lg:border-l lg:border-[color:var(--sll-b-card-bd)] lg:pl-4">
        <span className="text-xs font-semibold text-[color:var(--sll-b-brand)]">Total</span>
        <span className="text-2xl font-extrabold leading-tight tabular-nums text-[color:var(--sll-b-brand)]">
          {brl(total)}
        </span>
        <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-bold text-[color:var(--sll-p-text)]">
          {pay.isPix && (
            <span className="inline-flex items-center gap-0.5 text-emerald-600" title={pay.label}>
              <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-emerald-500/15 text-[10px] font-black">
                ◆
              </span>
              {pay.isInstallment && (
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-violet-600 text-white" title="Pix parcelado">
                  <Divide size={10} />
                </span>
              )}
            </span>
          )}
          <span>{pay.label}</span>
        </span>
      </div>

      {/* Integradora / Transportadora */}
      <div className="flex items-center justify-center text-center">
        {carrier ? (
          <span className="rounded-lg bg-[color:var(--sll-bg)] px-2.5 py-1 text-xs font-bold text-[color:var(--sll-p-text)]">
            {carrier}
          </span>
        ) : (
          <span className="text-xs text-[color:var(--sll-text-muted)]">—</span>
        )}
      </div>

      {/* Pílula de Status (exibição apenas, cor vinda da configuração) */}
      <div className="flex items-center justify-center text-center">
        {configuredStatus ? (
          <div className="scale-110">
            <OrderStatusTag
              name={configuredStatus.name}
              tone={configuredStatus.tone}
              colorHex={configuredStatus.color_hex}
            />
          </div>
        ) : (
          <div className="scale-110">
            <OrderStatusBadge status={stage} pickup={pickup} />
          </div>
        )}
      </div>

      {/* Ações à direita na ordem exata: Editar, WhatsApp, Caminhão (rastreio), NF, Alterar status */}
      <div
        className="flex items-center justify-end gap-0.5"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => onOpenDetail(id)}
          title="Editar pedido"
          aria-label="Editar pedido"
          className={cn(iconBtn, 'text-[color:var(--sll-b-brand)]')}
        >
          <Pencil size={18} />
        </button>

        <button
          type="button"
          onClick={() => onOpenWhatsApp(order)}
          title="Abrir conversa no WhatsApp com o cliente"
          aria-label="Abrir WhatsApp do cliente"
          className={cn(iconBtn, 'text-[color:var(--sll-b-brand)]')}
        >
          <MessageCircle size={20} />
        </button>

        <button
          type="button"
          onClick={() => onSendTracking(order)}
          title={hasTracking ? `Enviar rastreio (${order.tracking_code}) no WhatsApp` : 'Sem código de rastreio ainda'}
          aria-label="Enviar rastreio no WhatsApp"
          className={cn(iconBtn, hasTracking ? 'text-[color:var(--sll-b-brand)]' : 'opacity-45')}
        >
          <Truck size={20} />
        </button>

        <button
          type="button"
          onClick={() => onOpenNf(order)}
          title={hasNf ? 'Ver Nota Fiscal' : 'Gerar Nota Fiscal'}
          aria-label={hasNf ? 'Ver Nota Fiscal' : 'Gerar Nota Fiscal'}
          className={cn(iconBtn, hasNf ? 'text-emerald-600' : 'text-[color:var(--sll-b-brand)]')}
        >
          <FileText size={20} />
        </button>

        <button
          type="button"
          onClick={() => onChangeStatus(order)}
          title="Alterar status do pedido"
          aria-label="Alterar status do pedido"
          className={cn(iconBtn, 'text-[color:var(--sll-b-brand)]')}
        >
          <RefreshCw size={20} />
        </button>
      </div>
    </div>
  );
}






