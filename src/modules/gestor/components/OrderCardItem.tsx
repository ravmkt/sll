import { Calendar, Divide, FileText, Layers, MapPin, MessageCircle, Pencil, RefreshCw, Trash2, Truck } from 'lucide-react';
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
  onDelete?: (order: Row) => void;
  hasNf?: boolean;
};

const ORIGIN_TAG: Record<string, { label: string; cls: string }> = {
  balcao: { label: 'Balcão', cls: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700' },
  whatsapp: { label: 'WhatsApp', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30' },
  live: { label: 'Live', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30' },
  evento: { label: 'Evento', cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30' },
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

const PAYMENT_ICON_BASE = '/assets/platforms/payment/flat-rounded/';

function resolvePaymentDisplay(order: Row): {
  label: string;
  icon: string | null;
  isInstallment: boolean;
  installments: number | null;
} {
  const rawMethod = String(
    pick(order, 'payment_method_structured', 'payment_method', 'payment_type', 'payment_brand', 'card_brand') ?? ''
  ).toLowerCase();
  const rawBrand = String(pick(order, 'card_brand', 'payment_brand') ?? '').toLowerCase();
  const combined = `${rawMethod} ${rawBrand}`;
  const rawInst = pick(order, 'installments', 'payment_installments');
  let instNum = rawInst != null && rawInst !== '' && Number.isFinite(Number(rawInst)) ? Number(rawInst) : null;
  if (instNum === null) {
    const matchInst = combined.match(/\b(\d+)\s*x\b/);
    if (matchInst) instNum = Number(matchInst[1]);
  }
  const isInstallment = instNum !== null && instNum > 1;

  if (/pix/.test(combined)) {
    const isPixParc = isInstallment || /parcel/.test(combined);
    return {
      label: isPixParc ? (isInstallment ? `Pix parcelado ${instNum}x` : 'Pix parcelado') : 'Pix',
      icon: `${PAYMENT_ICON_BASE}${isPixParc ? 'pix-parcelado.svg' : 'pix.svg'}`,
      isInstallment: isPixParc,
      installments: instNum,
    };
  }
  if (/visa/.test(combined)) return { label: 'Visa', icon: `${PAYMENT_ICON_BASE}visa.svg`, isInstallment, installments: instNum };
  if (/master/.test(combined)) return { label: 'Mastercard', icon: `${PAYMENT_ICON_BASE}mastercard.svg`, isInstallment, installments: instNum };
  if (/maestro/.test(combined)) return { label: 'Maestro', icon: `${PAYMENT_ICON_BASE}maestro.svg`, isInstallment, installments: instNum };
  if (/elo/.test(combined)) return { label: 'Elo', icon: `${PAYMENT_ICON_BASE}elo.svg`, isInstallment, installments: instNum };
  if (/hipercard/.test(combined)) return { label: 'Hipercard', icon: `${PAYMENT_ICON_BASE}hipercard.svg`, isInstallment, installments: instNum };
  if (/hiper/.test(combined)) return { label: 'Hiper', icon: `${PAYMENT_ICON_BASE}hiper.svg`, isInstallment, installments: instNum };
  if (/amex|american/.test(combined)) return { label: 'American Express', icon: `${PAYMENT_ICON_BASE}amex.svg`, isInstallment, installments: instNum };
  if (/diners/.test(combined)) return { label: 'Diners', icon: `${PAYMENT_ICON_BASE}diners.svg`, isInstallment, installments: instNum };
  if (/discover/.test(combined)) return { label: 'Discover', icon: `${PAYMENT_ICON_BASE}discover.svg`, isInstallment, installments: instNum };
  if (/jcb/.test(combined)) return { label: 'JCB', icon: `${PAYMENT_ICON_BASE}jcb.svg`, isInstallment, installments: instNum };
  if (/unionpay/.test(combined)) return { label: 'UnionPay', icon: `${PAYMENT_ICON_BASE}unionpay.svg`, isInstallment, installments: instNum };
  if (/paypal/.test(combined)) return { label: 'PayPal', icon: `${PAYMENT_ICON_BASE}paypal.svg`, isInstallment, installments: instNum };
  if (/alipay/.test(combined)) return { label: 'Alipay', icon: `${PAYMENT_ICON_BASE}alipay.svg`, isInstallment, installments: instNum };
  if (/mir/.test(combined)) return { label: 'MIR', icon: `${PAYMENT_ICON_BASE}mir.svg`, isInstallment, installments: instNum };
  if (/credit|credito|crédito|debit|debito|débito|cart[aã]o/.test(combined)) {
    return { label: 'Cartão', icon: `${PAYMENT_ICON_BASE}cartao-credito-claro.svg`, isInstallment, installments: instNum };
  }
  if (/boleto|ticket/.test(combined)) return { label: 'Boleto', icon: null, isInstallment: false, installments: null };
  if (/cash|dinheiro/.test(combined)) return { label: 'Dinheiro', icon: `${PAYMENT_ICON_BASE}dinheiro.svg`, isInstallment: false, installments: null };

  const clean = rawMethod ? rawMethod.charAt(0).toUpperCase() + rawMethod.slice(1) : 'Pagamento';
  return { label: clean, icon: null, isInstallment, installments: instNum };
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
  onDelete,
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
  const rawProvider = String(pick(order, 'shipping_provider', 'label_provider') ?? '').trim();
  const rawCarrier = String(pick(order, 'carrier', 'shipping_service', 'shipping_provider') ?? '').trim();
  const rawService = String(pick(order, 'shipping_service', 'carrier') ?? '').trim();
  const carrierHaystack = `${rawProvider} ${rawCarrier} ${rawService}`.toLowerCase();

  let freightLogo: string | null = null;
  let freightProviderName = '';
  if (/^me_/i.test(rawProvider) || /^me_/i.test(rawCarrier) || carrierHaystack.includes('melhor envio') || carrierHaystack.includes('melhorenvio')) {
    freightLogo = '/assets/platforms/log-melhorenvio-close.png';
    freightProviderName = 'Melhor Envio';
  } else if (carrierHaystack.includes('superfrete') || carrierHaystack.includes('super frete')) {
    freightLogo = '/assets/platforms/log-superfrete-close.png';
    freightProviderName = 'SuperFrete';
  } else if (carrierHaystack.includes('conectenvios') || carrierHaystack.includes('connect envios') || carrierHaystack.includes('conect envios')) {
    freightLogo = '/assets/platforms/log-conectenvios-close.png';
    freightProviderName = 'ConectEnvios';
  } else if (carrierHaystack.includes('frenet')) {
    freightLogo = '/assets/platforms/log-frenet-close.png';
    freightProviderName = 'Frenet';
  } else if (carrierHaystack.includes('freterapido') || carrierHaystack.includes('frete rapido') || carrierHaystack.includes('frete rápido')) {
    freightLogo = '/assets/platforms/log-freterapido-close.png';
    freightProviderName = 'Frete Rápido';
  } else if (carrierHaystack.includes('intelipost')) {
    freightLogo = '/assets/platforms/log-Intelipost-close.png';
    freightProviderName = 'Intelipost';
  } else if (carrierHaystack.includes('mandae') || carrierHaystack.includes('mandaê')) {
    freightLogo = '/assets/platforms/log-mandae-close.png';
    freightProviderName = 'Mandaê';
  } else if (carrierHaystack.includes('smartenvios') || carrierHaystack.includes('smart envios')) {
    freightLogo = '/assets/platforms/log-SmartEnvios-close.png';
    freightProviderName = 'SmartEnvios';
  }

  const cleanSub = (s: string) => s
    .replace(/^ME_/i, '')
    .replace(/_\d+$/, '')
    .replace(/_/g, ' ')
    .replace(/melhor\s*envio|super\s*frete|conect\s*envios|connect\s*envios|frenet|frete\s*r[aá]pido|intelipost|manda[eê]|smart\s*envios/gi, '')
    .replace(/^[\s·\-–]+|[\s·\-–]+$/g, '')
    .trim();

  const carrier = freightLogo
    ? (cleanSub(rawService) || cleanSub(rawCarrier) || '')
    : (/^ME_/i.test(rawCarrier)
        ? `Melhor Envio · ${rawCarrier.replace(/^ME_/i, '').replace(/_\d+$/, '').replace(/_/g, ' ')}`
        : rawCarrier);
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
          <span className="mt-1 inline-flex items-center">
            <div className="flex flex-wrap items-center gap-1.5">
              <ChannelLogo channel={ch.key} label={ch.label} size={26} variant="wordmark" />
              {(() => {
                const srcMod = String(pick(order, 'source_module') ?? '').trim().toLowerCase();
                const rawOrg = srcMod === 'pdv' ? 'balcao'
                  : srcMod === 'pdv_whatsapp' ? 'whatsapp'
                  : srcMod === 'pdv_live' ? 'live'
                  : srcMod === 'pdv_evento' ? 'evento'
                  : String(pick(order, 'origin', 'sale_origin') ?? '').trim().toLowerCase();
                const tag = ORIGIN_TAG[rawOrg];
                if (!tag) return null;
                return (
                  <span className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${tag.cls}`}>
                    {tag.label}
                  </span>
                );
              })()}
            </div>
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
        <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-bold text-[color:var(--sll-p-text)]" title={pay.label}>
          {pay.icon ? (
            <img
              src={pay.icon}
              alt={pay.label}
              title={pay.label}
              loading="lazy"
              className="h-5 w-auto object-contain"
            />
          ) : (
            <span>{pay.label}</span>
          )}
          {pay.installments && (pay.installments > 1 || (pay.icon && !/pix|dinheiro/i.test(pay.icon))) && (
            <span className="text-[11px] font-bold text-[color:var(--sll-text-muted)]">{pay.installments}x</span>
          )}
        </span>
      </div>
      {/* Integradora / Transportadora */}
      <div className="flex flex-col items-center justify-center gap-0.5 text-center">
        {freightLogo ? (
          <>
            <img
              src={freightLogo}
              alt={freightProviderName}
              title={freightProviderName}
              loading="lazy"
              className="h-14 w-auto max-w-[200px] object-contain"
            />
            {carrier && (
              <span className="text-[11px] font-semibold leading-tight text-[color:var(--sll-text-muted)]">
                {carrier}
              </span>
            )}
          </>
        ) : carrier ? (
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

        {onDelete && (
          <button
            type="button"
            onClick={() => onDelete(order)}
            title="Excluir pedido"
            aria-label="Excluir pedido"
            className={cn(iconBtn, 'text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30')}
          >
            <Trash2 size={18} />
          </button>
        )}
      </div>
    </div>
  );
}






















