import VidlyticsAcademy from '@/components/vidlytics/VidlyticsAcademy';
import { BeforeSellingChecklistCard } from '../components/BeforeSellingChecklistCard';
import { useShowMigrated } from '../context/ShowMigratedContext';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle, AlertTriangle, ArrowUpRight, Bell, Boxes, CheckCircle2, ChevronLeft, ChevronRight, Clock, Eye, EyeOff,
  FileText, Loader2, PackageX, Plug, RefreshCw, ServerCrash, ShieldAlert, ShoppingCart,
  Store, TrendingUp, Truck,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { ShippingSavingsCard } from '../components/ShippingSavingsCard';
import { supabase } from '@/lib/supabase';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { Badge } from '@/components/ui/badge';
import { showError } from '@/utils/toast';
import { LowStockRow, listLowStock } from '../services/cadastros';
import { fmtQty } from '../services/suprimentosConfig';
import { listReverseLogistics } from '../services/logisticaReversa';
import { useGestorAccess } from '../hooks/useGestorAccess';
import GestorBannerCarousel from '../components/GestorBannerCarousel';

const sb: any = supabase;
const HIDE_VALUES_KEY = 'sll_gestor_hide_values';

type PeriodDays = 7 | 30 | 90 | 180 | 365;

interface DashboardOverview {
  orders_today: {
    total_count: number;
    total_amount: number;
    pending_count: number;
    in_progress_count: number;
    canceled_count: number;
  };
  nf_today: {
    issued_today: number;
    pending_total: number;
    rejected_total: number;
  };
  fin_today: {
    receivable: number;
    payable: number;
    receivable_count: number;
    payable_count: number;
  };
  period_kpis: {
    revenue: number;
    orders_count: number;
    avg_ticket: number;
  };
  legacy_bridge?: { include_legacy: boolean; native_orders: number; native_revenue: number; legacy_orders: number; legacy_revenue: number; total_orders_all: number; total_revenue_all: number; interest_total: number };
  series: { date: string; revenue: number; orders: number; ticket: number }[];
  top_skus: { sku: string; name: string; qty: number; total: number }[];
  cert_status: 'missing' | 'expired' | 'expiring' | 'valid';
  cert_valid_until: string | null;
}

const EMPTY_OVERVIEW: DashboardOverview = {
  orders_today: { total_count: 0, total_amount: 0, pending_count: 0, in_progress_count: 0, canceled_count: 0 },
  nf_today: { issued_today: 0, pending_total: 0, rejected_total: 0 },
  fin_today: { receivable: 0, payable: 0, receivable_count: 0, payable_count: 0 },
  period_kpis: { revenue: 0, orders_count: 0, avg_ticket: 0 },
  series: [],
  top_skus: [],
  cert_status: 'missing',
  cert_valid_until: null,
};

const brl = (v: number) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const PERIOD_OPTIONS: { days: PeriodDays; label: string }[] = [
  { days: 7, label: '7D' },
  { days: 30, label: '30D' },
  { days: 90, label: '3M' },
  { days: 180, label: '6M' },
  { days: 365, label: '12M' },
];

function TrendLineChart({
  points,
  gradId,
  formatTooltip,
}: {
  points: { label: string; value: number }[];
  gradId: string;
  formatTooltip: (label: string, value: number) => string;
}) {
  const data = points.slice(-18);
  const W = 520;
  const H = 148;
  const padL = 10;
  const padR = 10;
  const padT = 14;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxVal = Math.max(1, ...data.map((d) => Number(d.value || 0)));
  const coords = data.map((d, idx) => {
    const x = data.length === 1 ? padL + plotW / 2 : padL + (idx / (data.length - 1)) * plotW;
    const ratio = Math.max(0, Number(d.value || 0)) / maxVal;
    const y = padT + plotH - ratio * plotH;
    return { x, y, label: d.label, value: Number(d.value || 0) };
  });

  const buildSmoothPath = (pts: { x: number; y: number }[]) => {
    if (pts.length === 0) return '';
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const cx = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return d;
  };

  const linePath = buildSmoothPath(coords);
  const first = coords[0];
  const last = coords[coords.length - 1];
  const baseLineY = padT + plotH;
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${last.x.toFixed(1)} ${baseLineY} L ${first.x.toFixed(1)} ${baseLineY} Z`
      : '';

  const stepLabel = data.length > 10 ? 2 : 1;

  return (
    <div className="mt-4 w-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-44 w-full overflow-visible" role="img">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--sll-b-brand)" stopOpacity="0.26" />
            <stop offset="100%" stopColor="var(--sll-b-brand)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0, 0.5, 1].map((g) => {
          const gy = padT + plotH * g;
          return (
            <line
              key={g}
              x1={padL}
              x2={W - padR}
              y1={gy}
              y2={gy}
              stroke="var(--sll-border)"
              strokeDasharray={g === 1 ? undefined : '3 3'}
              strokeWidth="1"
            />
          );
        })}

        {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}

        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="var(--sll-b-brand)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {coords.map((pt, idx) => (
          <g key={`${pt.label}-${idx}`} className="group">
            <circle
              cx={pt.x}
              cy={pt.y}
              r="3.5"
              fill="var(--sll-surface)"
              stroke="var(--sll-b-brand)"
              strokeWidth="2.2"
              className="transition-all"
            >
              <title>{formatTooltip(pt.label, pt.value)}</title>
            </circle>
            <circle cx={pt.x} cy={pt.y} r="10" fill="transparent">
              <title>{formatTooltip(pt.label, pt.value)}</title>
            </circle>
            {(idx % stepLabel === 0 || idx === coords.length - 1) && (
              <text
                x={pt.x}
                y={H - 4}
                textAnchor="middle"
                fill="var(--sll-text-muted)"
                fontSize="10"
                fontWeight="500"
              >
                {pt.label}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

function daysUntilExpiry(expiresAt: string | null): number | null {
  if (!expiresAt) return null;
  const iso = expiresAt.slice(0, 10);
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(y, m - 1, d);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export default function GestorHomePage() {
  const { can } = useGestorAccess();
  const { storeId, loading: lojaLoading } = useLoja();

  const [days, setDays] = useState(30 as PeriodDays);
  const { showMigrated: includeLegacy, setShowMigrated: setIncludeLegacy } = useShowMigrated();
  const [overview, setOverview] = useState(EMPTY_OVERVIEW as DashboardOverview);
  const [lowStock, setLowStock] = useState([] as LowStockRow[]);
  const [lowSupplies, setLowSupplies] = useState<{
    id: string;
    name: string;
    sku: string | null;
    unit: string;
    current_stock: number;
    min_stock: number;
  }[]>([]);
  const [criticalTab, setCriticalTab] = useState<'produtos' | 'suprimentos'>('produtos');
  const [opAlerts, setOpAlerts] = useState<{
    toShipCount: number;
    delayedShipmentsCount: number;
    lostOrdersCount: number;
    expiringReturnsCount: number;
    expiredReturnsCount: number;
    disconnectedChannels: string[];
    externalNotices: { id: string; title: string; message: string; severity: 'warning' | 'danger' }[];
  }>({
    toShipCount: 0,
    delayedShipmentsCount: 0,
    lostOrdersCount: 0,
    expiringReturnsCount: 0,
    expiredReturnsCount: 0,
    disconnectedChannels: [],
    externalNotices: [],
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const prevStoreIdRef = useRef<string | null>(null);
  const loadReqRef = useRef(0);

  useEffect(() => {
    if (prevStoreIdRef.current !== storeId) {
      prevStoreIdRef.current = storeId ?? null;
      loadReqRef.current += 1;
      setOverview(EMPTY_OVERVIEW);
      setLowStock([]);
      setLowSupplies([]);
      setOpAlerts({
        toShipCount: 0,
        delayedShipmentsCount: 0,
        lostOrdersCount: 0,
        expiringReturnsCount: 0,
        expiredReturnsCount: 0,
        disconnectedChannels: [],
        externalNotices: [],
      });
      setLoading(true);
    }
  }, [storeId]);

  const [hideValues, setHideValues] = useState(() => {
    try { return localStorage.getItem(HIDE_VALUES_KEY) === '1'; } catch { return false; }
  });

  const toggleHideValues = () => {
    const next = !hideValues;
    setHideValues(next);
    try { localStorage.setItem(HIDE_VALUES_KEY, next ? '1' : '0'); } catch { /* ignora */ }
  };

  const money = (v: number) => (hideValues ? 'R$ •••••' : brl(v));

  const loadData = useCallback(async (isRefresh = false) => {
    if (!storeId) { if (!lojaLoading) setLoading(false); return; }
    const reqId = ++loadReqRef.current;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const canSeeSupplies = can('estoque', 'ver') || can('configuracoes', 'ver');
      const [ovRes, stockRows, suppliesRes] = await Promise.all([
        sb.rpc('gestor_dashboard_overview', { p_store: storeId, p_days: days, p_include_legacy: includeLegacy }),
        can('estoque', 'ver') ? listLowStock(storeId).catch(() => [] as LowStockRow[]) : Promise.resolve([] as LowStockRow[]),
        canSeeSupplies
          ? sb
              .from('gestor_supplies')
              .select('id,name,sku,unit,current_stock,min_stock')
              .eq('store_id', storeId)
              .eq('active', true)
              .order('current_stock', { ascending: true })
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (ovRes.error) throw new Error(ovRes.error.message);
      if (reqId !== loadReqRef.current) return;
      const d = (ovRes.data ?? {}) as Partial<DashboardOverview>;
      setOverview({
        orders_today: { ...EMPTY_OVERVIEW.orders_today, ...(d.orders_today ?? {}) },
        nf_today: { ...EMPTY_OVERVIEW.nf_today, ...(d.nf_today ?? {}) },
        fin_today: { ...EMPTY_OVERVIEW.fin_today, ...(d.fin_today ?? {}) },
        period_kpis: { ...EMPTY_OVERVIEW.period_kpis, ...(d.period_kpis ?? {}) },
        legacy_bridge: d.legacy_bridge,
        series: Array.isArray(d.series) ? d.series : [],
        top_skus: Array.isArray(d.top_skus) ? d.top_skus : [],
        cert_status: d.cert_status ?? 'missing',
        cert_valid_until: d.cert_valid_until ?? null,
      });
      setLowStock(stockRows);
      if (suppliesRes && !suppliesRes.error && Array.isArray(suppliesRes.data)) {
        const crit = suppliesRes.data
          .map((r: any) => ({
            id: String(r.id),
            name: String(r.name || ''),
            sku: r.sku ?? null,
            unit: String(r.unit || 'un'),
            current_stock: Number(r.current_stock ?? 0),
            min_stock: Number(r.min_stock ?? 0),
          }))
          .filter((r: any) => r.current_stock <= r.min_stock);
        setLowSupplies(crit);
      } else {
        setLowSupplies([]);
      }

      const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString();
      const [toShipRes, delayedRes, channelsSyncRes, reverseRes] = await Promise.allSettled([
        sb
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('store_id', storeId)
          .not('paid_at', 'is', null)
          .is('canceled_at', null)
          .in('fulfillment_status', ['pending', 'production', 'separating', 'ready']),
        sb
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('store_id', storeId)
          .not('paid_at', 'is', null)
          .is('canceled_at', null)
          .in('fulfillment_status', ['shipped', 'out_for_delivery'])
          .lt('updated_at', sevenDaysAgo),
        sb.rpc('gestor_channels_sync', { p_store: storeId }),
        listReverseLogistics({ storeId, status: 'all' }),
      ]);

      const toShipCount =
        toShipRes.status === 'fulfilled' && !toShipRes.value.error ? Number(toShipRes.value.count ?? 0) : 0;
      const delayedShipmentsCount =
        delayedRes.status === 'fulfilled' && !delayedRes.value.error ? Number(delayedRes.value.count ?? 0) : 0;
      let lostOrdersCount = 0;
      const disconnectedChannels: string[] = [];
      if (channelsSyncRes.status === 'fulfilled' && !channelsSyncRes.value.error && channelsSyncRes.value.data) {
        const syncMap = channelsSyncRes.value.data as Record<string, { required?: boolean; installed?: boolean }>;
        for (const [chKey, info] of Object.entries(syncMap)) {
          if (info?.required && !info?.installed) {
            disconnectedChannels.push(chKey.toUpperCase());
          }
        }
      }

      const externalNotices: { id: string; title: string; message: string; severity: 'warning' | 'danger' }[] = [];

      let expiringReturnsCount = 0;
      let expiredReturnsCount = 0;
      if (reverseRes.status === 'rejected') {
        console.error('[GestorHome][reverseRes]', reverseRes.reason);
      } else if (Array.isArray(reverseRes.value)) {
        for (const r of reverseRes.value) {
          const isOpen = r.status !== 'concluida' && r.status !== 'cancelada';
          if (isOpen && (r.reason_type === 'avaria' || (r.reason_type as string) === 'extravio')) {
            lostOrdersCount++;
          }
          const awaiting = r.status === 'aguardando_postagem' || r.status === 'solicitada';
          const isLocal = r.modality === 'balcao_pdv' || r.modality === 'coleta';
          if (!awaiting || isLocal || !r.expires_at) continue;
          const dl = daysUntilExpiry(r.expires_at);
          if (dl === null) continue;
          if (dl < 0) expiredReturnsCount++;
          else if (dl <= 2) expiringReturnsCount++;
        }
      }

      if (reqId !== loadReqRef.current) return;
      setOpAlerts({
        toShipCount,
        delayedShipmentsCount,
        lostOrdersCount,
        expiringReturnsCount,
        expiredReturnsCount,
        disconnectedChannels,
        externalNotices,
      });
    } catch (e) {
      if (reqId !== loadReqRef.current) return;
      console.error('[GestorHome]', e);
      showError('Erro ao carregar resumo operacional do Gestor.');
    } finally {
      if (reqId === loadReqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [storeId, lojaLoading, days, includeLegacy, can]);

  useEffect(() => {
    if (!lojaLoading) void loadData();
  }, [lojaLoading, loadData]);

  // 4 atalhos principais de 1 clique
  const quickActions = useMemo(() => {
    const list = [
      {
        key: 'pdv',
        label: 'Abrir PDV',
        desc: 'Frente de caixa rápida',
        href: '/dashboard/modules/pdv',
        newTab: true,
        primary: true,
        icon: Store,
        show: can('pedidos', 'criar') || can('pedidos', 'ver'),
      },
      {
        key: 'pedidos',
        label: 'Pedidos de Vendas',
        desc: 'Gestão e acompanhamento',
        to: '/dashboard/modules/gestor/vendas',
        icon: ShoppingCart,
        show: can('pedidos', 'ver'),
      },
      {
        key: 'notas',
        label: 'Notas Fiscais',
        desc: 'Emitir e consultar NF-e',
        to: '/dashboard/modules/gestor/notas-fiscais',
        icon: FileText,
        show: can('notas_fiscais', 'ver'),
      },
      {
        key: 'expedicao',
        label: 'Expedição',
        desc: 'Separar e despachar',
        to: '/dashboard/modules/gestor/expedicao',
        icon: Truck,
        show: can('expedicao', 'ver'),
      },
    ];
    return list.filter((item) => item.show);
  }, [can]);

  // Lista consolidada de alertas operacionais e de integrações
  const alertItems = useMemo(() => {
    const items: {
      id: string;
      tone: 'danger' | 'warning' | 'info';
      title: string;
      detail: string;
      to: string;
      cta: string;
      icon: any;
    }[] = [];

    if (opAlerts.lostOrdersCount > 0) {
      items.push({
        id: 'lost-orders',
        tone: 'danger',
        title: `${opAlerts.lostOrdersCount} pedido(s) com extravio ou avaria`,
        detail: 'Exige tratativa imediata com a transportadora ou reenvio.',
        to: '/dashboard/modules/gestor/trocas-e-devolucoes',
        cta: 'Resolver',
        icon: PackageX,
      });
    }

    if (opAlerts.expiredReturnsCount > 0) {
      items.push({
        id: 'returns-expired',
        tone: 'danger',
        title: `${opAlerts.expiredReturnsCount} código(s) de devolução vencido(s)`,
        detail: 'Cliente ainda não postou e o prazo da logística reversa expirou.',
        to: '/dashboard/modules/gestor/trocas-e-devolucoes',
        cta: 'Verificar',
        icon: Clock,
      });
    }

    if (opAlerts.expiringReturnsCount > 0) {
      items.push({
        id: 'returns-expiring',
        tone: 'warning',
        title: `${opAlerts.expiringReturnsCount} código(s) de devolução prestes a vencer`,
        detail: 'Vence hoje, amanhã ou em até 2 dias — envie o lembrete ao cliente.',
        to: '/dashboard/modules/gestor/trocas-e-devolucoes',
        cta: 'Lembrar',
        icon: Clock,
      });
    }

    if (opAlerts.delayedShipmentsCount > 0) {
      items.push({
        id: 'delayed-shipments',
        tone: 'danger',
        title: `${opAlerts.delayedShipmentsCount} entrega(s) com possível atraso`,
        detail: 'Pedidos em trânsito há mais de 7 dias sem baixa de entrega.',
        to: '/dashboard/modules/gestor/expedicao?alerta=atraso',
        cta: 'Rastrear',
        icon: Clock,
      });
    }

    if (overview.nf_today.rejected_total > 0) {
      items.push({
        id: 'nf-rejected',
        tone: 'danger',
        title: `${overview.nf_today.rejected_total} NF-e rejeitada(s) pela SEFAZ`,
        detail: 'Corrija os dados fiscais para liberar o faturamento e envio.',
        to: '/dashboard/modules/gestor/notas-fiscais',
        cta: 'Corrigir',
        icon: ServerCrash,
      });
    }

    if (overview.cert_status === 'expired' || overview.cert_status === 'expiring') {
      items.push({
        id: 'cert-alert',
        tone: overview.cert_status === 'expired' ? 'danger' : 'warning',
        title: overview.cert_status === 'expired' ? 'Certificado Digital A1 vencido' : 'Certificado Digital A1 próximo do vencimento',
        detail: 'A emissão de NF-e/NFC-e será interrompida sem certificado válido.',
        to: '/dashboard/modules/gestor/config-certificado',
        cta: 'Verificar',
        icon: ShieldAlert,
      });
    }

    if (opAlerts.disconnectedChannels.length > 0) {
      items.push({
        id: 'channels-sync',
        tone: 'warning',
        title: `Integração pendente: ${opAlerts.disconnectedChannels.join(', ')}`,
        detail: 'Sincronização de pedidos ou webhooks requer atenção.',
        to: '/dashboard/modules/gestor/integracoes',
        cta: 'Conferir',
        icon: Plug,
      });
    }

    for (const notice of opAlerts.externalNotices) {
      items.push({
        id: `notice-${notice.id}`,
        tone: notice.severity,
        title: notice.title,
        detail: notice.message || 'Comunicado operacional de serviços externos (SEFAZ / Correios).',
        to: '/dashboard/modules/gestor/integracoes',
        cta: 'Detalhes',
        icon: AlertCircle,
      });
    }

    if (opAlerts.toShipCount > 0) {
      items.push({
        id: 'to-ship',
        tone: 'info',
        title: `${opAlerts.toShipCount} pedido(s) aguardando envio`,
        detail: 'Fila de separação, embalagem e postagem na expedição.',
        to: '/dashboard/modules/gestor/expedicao?alerta=aguardando_envio',
        cta: 'Expedir',
        icon: Truck,
      });
    }

    if (overview.nf_today.pending_total > 0) {
      items.push({
        id: 'nf-pending',
        tone: 'warning',
        title: `${overview.nf_today.pending_total} NF-e pendente(s) de emissão`,
        detail: 'Pedidos aguardando autorização fiscal para despacho.',
        to: '/dashboard/modules/gestor/notas-fiscais',
        cta: 'Emitir',
        icon: FileText,
      });
    }

    if (lowSupplies.length > 0) {
      const zeroCount = lowSupplies.filter((s) => s.current_stock <= 0).length;
      const belowCount = lowSupplies.length - zeroCount;
      const detailParts: string[] = [];
      if (zeroCount > 0) detailParts.push(`${zeroCount} esgotado(s)`);
      if (belowCount > 0) detailParts.push(`${belowCount} no/abaixo do mínimo`);
      items.push({
        id: 'low-supplies',
        tone: zeroCount > 0 ? 'danger' : 'warning',
        title: `${lowSupplies.length} insumo(s) em alerta de estoque`,
        detail: `${detailParts.join(' e ')}. Reposição necessária para não travar a produção.`,
        to: '/dashboard/modules/gestor/config-suprimentos',
        cta: 'Repor',
        icon: Boxes,
      });
    }

    return items;
  }, [opAlerts, overview.nf_today, overview.cert_status, lowSupplies]);

  const alertsTrackRef = useRef<HTMLDivElement | null>(null);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);

  const updateAlertScroll = useCallback(() => {
    const el = alertsTrackRef.current;
    if (!el) {
      setCanScrollPrev(false);
      setCanScrollNext(false);
      return;
    }
    setCanScrollPrev(el.scrollLeft > 4);
    setCanScrollNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateAlertScroll();
    window.addEventListener('resize', updateAlertScroll);
    return () => window.removeEventListener('resize', updateAlertScroll);
  }, [alertItems.length, loading, updateAlertScroll]);

  const scrollAlerts = (dir: -1 | 1) => {
    const el = alertsTrackRef.current;
    if (!el) return;
    const step = Math.max(280, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  const maxSkuQty = useMemo(
    () => Math.max(1, ...overview.top_skus.map((s) => Number(s.qty || 0))),
    [overview.top_skus],
  );

  return (
    <div className="space-y-6 pb-12">
      {/* 0. CARROSSEL DE BANNERS DO MASTER */}
      <GestorBannerCarousel storeId={storeId} />

      {/* Cabeçalho com controle de privacidade e atualização */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SllPageHeader
          className="mb-0"
          title="Visão Geral"
          subtitle="Central de atalhos rápidos, resumo operacional do dia e desempenho da loja."
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleHideValues}
            title={hideValues ? 'Mostrar valores financeiros' : 'Ocultar valores financeiros'}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:text-slate-300"
          >
            {hideValues ? <Eye size={15} /> : <EyeOff size={15} />}
            <span>{hideValues ? 'Mostrar valores' : 'Ocultar valores'}</span>
          </button>

          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void loadData(true)}
            title="Atualizar indicadores agora"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] disabled:opacity-50 dark:text-slate-300"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            <span>Atualizar</span>
          </button>
        </div>
      </div>

      {/* 1. CENTRAL DE ATALHOS RÁPIDOS (LARGURA TOTAL) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="px-1 text-xl font-bold leading-tight text-[color:var(--sll-text)]">Acesso rápido</h2>
          <span className="text-[11px] text-[color:var(--sll-text-muted)]">Operações mais usadas no dia a dia</span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {quickActions.map((act) => {
            const Icon = act.icon;
            const cardCls = act.primary
              ? 'group flex min-h-[124px] flex-col justify-between rounded-2xl bg-[color:var(--sll-b-brand)] p-4 text-[color:var(--sll-on-primary)] shadow-md transition hover:bg-[color:var(--sll-b-brand-hover)]'
              : 'group flex min-h-[124px] flex-col justify-between rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 transition hover:border-[color:var(--sll-b-brand)] hover:shadow-sm';

            const inner = (
              <>
                <div className="flex items-center justify-between">
                  <span
                    className={
                      act.primary
                        ? 'flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-[color:var(--sll-on-primary)]'
                        : 'flex h-10 w-10 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                    }
                  >
                    <Icon size={20} />
                  </span>
                  <ArrowUpRight
                    size={16}
                    className={
                      act.primary
                        ? 'text-white/80 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5'
                        : 'text-[color:var(--sll-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[color:var(--sll-b-brand)]'
                    }
                  />
                </div>
                <div className="mt-3">
                  <p className={act.primary ? 'text-sm font-black text-[color:var(--sll-on-primary)]' : 'text-sm font-black text-[color:var(--sll-text)]'}>
                    {act.label}
                  </p>
                  <p className={act.primary ? 'mt-0.5 text-[11px] text-white/85' : 'mt-0.5 text-[11px] text-[color:var(--sll-text-muted)]'}>
                    {act.desc}
                  </p>
                </div>
              </>
            );

            if (act.newTab && act.href) {
              return (
                <a key={act.key} href={act.href} target="_blank" rel="noopener noreferrer" className={cardCls}>
                  {inner}
                </a>
              );
            }
            return (
              <Link key={act.key} to={act.to!} className={cardCls}>
                {inner}
              </Link>
            );
          })}
        </div>
      </section>

      <BeforeSellingChecklistCard storeId={storeId} />

      {/* 1.5 CENTRAL DE ALERTAS OPERACIONAIS (CARROSSEL HORIZONTAL COM PEEK) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="px-1 text-xl font-bold leading-tight text-[color:var(--sll-text)]">Alertas</h2>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[color:var(--sll-text-muted)]">
              <Bell size={12} className="text-[color:var(--sll-b-brand)]" />
              {loading ? 'Carregando...' : alertItems.length > 0 ? `${alertItems.length} aviso(s)` : 'Tudo em dia'}
            </span>
          </div>

          {!loading && (canScrollPrev || canScrollNext) && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => scrollAlerts(-1)}
                disabled={!canScrollPrev}
                aria-label="Alertas anteriores"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] text-[color:var(--sll-text)] transition hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => scrollAlerts(1)}
                disabled={!canScrollNext}
                aria-label="Próximos alertas"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] text-[color:var(--sll-text)] transition hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] py-6 shadow-xs">
            <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
          </div>
        ) : alertItems.length === 0 ? (
          <div className="flex items-center gap-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-4 py-3.5 shadow-xs">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
              <CheckCircle2 size={20} />
            </span>
            <div>
              <p className="text-xs font-black text-[color:var(--sll-text)]">Nenhum alerta operacional</p>
              <p className="mt-0.5 text-[11px] leading-snug text-[color:var(--sll-text-muted)]">
                Entregas, SEFAZ, Correios e integrações operando sem pendências.
              </p>
            </div>
          </div>
        ) : (
          <div className="relative">
            <div
              ref={alertsTrackRef}
              onScroll={updateAlertScroll}
              className="flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {alertItems.map((al) => {
                const AlertIcon = al.icon;
                const toneBadge =
                  al.tone === 'danger'
                    ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400'
                    : al.tone === 'warning'
                      ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400'
                      : 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]';

                const widthCls =
                  alertItems.length === 1
                    ? 'w-full'
                    : alertItems.length === 2
                      ? 'w-[86%] sm:w-[calc(50%-0.375rem)]'
                      : alertItems.length === 3
                        ? 'w-[86%] md:w-[46%] xl:w-[calc(33.333%-0.5rem)]'
                        : 'w-[84%] md:w-[45%] xl:w-[30.5%]';

                return (
                  <Link
                    key={al.id}
                    to={al.to}
                    className={`group flex shrink-0 snap-start items-center justify-between gap-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3.5 shadow-xs transition hover:border-[color:var(--sll-b-brand)] hover:shadow-sm ${widthCls}`}
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${toneBadge}`}>
                        <AlertIcon size={17} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold leading-snug text-[color:var(--sll-text)]">{al.title}</p>
                        <p className="mt-0.5 text-[11px] leading-snug text-[color:var(--sll-text-muted)]">{al.detail}</p>
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-bold text-[color:var(--sll-b-brand)] group-hover:underline">
                      {al.cta} →
                    </span>
                  </Link>
                );
              })}
            </div>

            {canScrollNext && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-10 rounded-r-2xl bg-gradient-to-l from-[color:var(--sll-b-bg-0)]/90 to-transparent"
              />
            )}
          </div>
        )}
      </section>

      {/* 2. RESUMO OPERACIONAL DO DIA */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="px-1 text-xl font-bold leading-tight text-[color:var(--sll-text)]">Resumo diário</h2>
          <span className="text-xs text-slate-400">Movimentação de hoje</span>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {/* Card Pedidos de hoje */}
          <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Pedidos de venda</span>
              <Link to="/dashboard/modules/gestor/vendas" className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline">
                Ver todos
              </Link>
            </div>
            <p className="mt-2 text-2xl font-black text-[color:var(--sll-text)]">
              {loading ? '—' : money(overview.orders_today.total_amount)}
            </p>
            <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <li className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="h-2 w-2 rounded-full bg-[color:var(--sll-b-brand)]" /> Total hoje
                </span>
                <strong className="font-bold">{loading ? '—' : overview.orders_today.total_count}</strong>
              </li>
              <li className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="h-2 w-2 rounded-full bg-amber-500" /> Pendentes / Produção
                </span>
                <strong className="font-bold">{loading ? '—' : overview.orders_today.pending_count}</strong>
              </li>
              <li className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" /> Em andamento / Enviados
                </span>
                <strong className="font-bold">{loading ? '—' : overview.orders_today.in_progress_count}</strong>
              </li>
              <li className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="h-2 w-2 rounded-full bg-rose-500" /> Cancelados
                </span>
                <strong className="font-bold">{loading ? '—' : overview.orders_today.canceled_count}</strong>
              </li>
            </ul>
          </div>

          {/* Card Financeiro do dia */}
          <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Financeiro</span>
              <Link to="/dashboard/modules/gestor/controle-de-caixa" className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline">
                Controle de caixa
              </Link>
            </div>
            <p className="mt-1 text-[11px] text-[color:var(--sll-text-muted)]">
              Vencidos e a vencer hoje · {includeLegacy ? 'base atual + migrado' : 'somente base atual'}
            </p>
            <p className="mt-1.5 text-2xl font-black text-[color:var(--sll-success)]">
              {loading ? '—' : money(overview.fin_today.receivable - overview.fin_today.payable)}
            </p>
            <ul className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <li className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-300">
                  A receber ({loading ? '—' : overview.fin_today.receivable_count})
                </span>
                <strong className="font-bold text-emerald-600">
                  {loading ? '—' : money(overview.fin_today.receivable)}
                </strong>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-300">
                  A pagar ({loading ? '—' : overview.fin_today.payable_count})
                </span>
                <strong className="font-bold text-rose-600">
                  {loading ? '—' : money(overview.fin_today.payable)}
                </strong>
              </li>
            </ul>
          </div>

          {/* Card Notas Fiscais & Certificado */}
          <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Notas Fiscais</span>
              <Link to="/dashboard/modules/gestor/notas-fiscais" className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline">
                Gerenciar
              </Link>
            </div>
            <p className="mt-2 text-2xl font-black text-[color:var(--sll-text)]">
              {loading ? '—' : `${overview.nf_today.issued_today} emitida(s) hoje`}
            </p>
            <ul className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <li className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-300">Pendentes de emissão</span>
                <strong className="font-bold text-amber-600">{loading ? '—' : overview.nf_today.pending_total}</strong>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-300">Rejeitadas</span>
                <strong className="font-bold text-rose-600">{loading ? '—' : overview.nf_today.rejected_total}</strong>
              </li>
              <li className="flex items-center justify-between pt-1">
                <span className="text-slate-500">Certificado A1</span>
                <Link
                  to="/dashboard/modules/gestor/config-certificado"
                  className={
                    loading
                      ? 'font-bold text-[color:var(--sll-text-muted)] hover:underline'
                      : overview.cert_status === 'valid'
                        ? 'font-bold text-emerald-600 hover:underline'
                        : 'font-bold text-amber-600 hover:underline'
                  }
                >
                  {loading
                    ? '—'
                    : overview.cert_status === 'valid'
                      ? 'Ativo'
                      : overview.cert_status === 'expired'
                        ? 'Vencido · Renovar'
                        : 'Configurar'}
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* 3. GRÁFICOS DE DESEMPENHO (LINHA) E TOP 5 SKUS */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="px-1 text-xl font-bold leading-tight text-[color:var(--sll-text)]">Desempenho e produtos mais vendidos</h2>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--sll-text-muted)]">
              <input type="checkbox" checked={includeLegacy} onChange={(e) => setIncludeLegacy(e.target.checked)} className="h-3.5 w-3.5 cursor-pointer accent-[color:var(--sll-b-brand)]" />
              Mostrar histórico migrado
            </label>
          </div>
          <div
            className={
              includeLegacy
                ? 'flex items-center gap-1 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-1 opacity-60'
                : 'flex items-center gap-1 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-1'
            }
            title={includeLegacy ? 'Filtro de período desabilitado enquanto o histórico migrado (acumulado) estiver ativo' : undefined}
          >
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                type="button"
                disabled={includeLegacy}
                onClick={() => setDays(opt.days)}
                className={
                  includeLegacy
                    ? 'cursor-not-allowed rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-400 dark:text-slate-500'
                    : days === opt.days
                      ? 'cursor-pointer rounded-lg bg-[color:var(--sll-b-brand)] px-2.5 py-1 text-xs font-bold text-white'
                      : 'cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {overview.legacy_bridge && overview.legacy_bridge.legacy_orders > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-[11px] text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
            <span>
              <strong>{includeLegacy ? 'Ponte acumulado' : `Base do período`} (mesma regra de Relatórios):</strong>{' '}
              Base atual: <strong>{money(overview.legacy_bridge.native_revenue)}</strong> ({overview.legacy_bridge.native_orders} ped.) ·{' '}
              Migrado: <strong>{money(overview.legacy_bridge.legacy_revenue)}</strong> ({overview.legacy_bridge.legacy_orders.toLocaleString('pt-BR')} ped.) ·{' '}
              Total geral: <strong>{money(overview.legacy_bridge.total_revenue_all)}</strong> ({overview.legacy_bridge.total_orders_all.toLocaleString('pt-BR')} ped.)
            </span>
            <Link to="/dashboard/modules/gestor/relatorios" className="font-bold underline">Abrir Relatórios →</Link>
          </div>
        )}
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Valor Faturado */}
          <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">{includeLegacy ? 'Valor faturado (histórico acumulado)' : `Valor faturado (${days}d)`}</p>
                <p className="mt-1 text-2xl font-black text-[color:var(--sll-text)]">
                  {loading ? '—' : money(overview.period_kpis.revenue)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-semibold text-slate-400">Ticket médio</p>
                <p className="text-sm font-bold text-[color:var(--sll-b-brand)]">
                  {loading ? '—' : money(overview.period_kpis.avg_ticket)}
                </p>
              </div>
            </div>

            {loading ? (
              <div className="flex h-44 items-center justify-center text-xs text-[color:var(--sll-text-muted)]">
                Carregando...
              </div>
            ) : overview.series.length === 0 ? (
              <div className="flex h-44 items-center justify-center text-xs text-[color:var(--sll-text-muted)]">
                Sem vendas registradas neste período.
              </div>
            ) : (
              <TrendLineChart
                gradId="sll-grad-revenue"
                points={overview.series.map((pt) => ({ label: pt.date, value: Number(pt.revenue || 0) }))}
                formatTooltip={(label, val) => `${label}: ${hideValues ? 'R$ •••••' : brl(val)}`}
              />
            )}
          </div>

          {/* Quantidade de Pedidos */}
          <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">{includeLegacy ? 'Quantidade de pedidos (histórico acumulado)' : `Quantidade de pedidos (${days}d)`}</p>
                <p className="mt-1 text-2xl font-black text-[color:var(--sll-text)]">
                  {loading ? '—' : `${overview.period_kpis.orders_count.toLocaleString('pt-BR')} pedidos`}
                </p>
              </div>
              <TrendingUp size={18} className="text-[color:var(--sll-b-brand)]" />
            </div>

            {loading ? (
              <div className="flex h-44 items-center justify-center text-xs text-[color:var(--sll-text-muted)]">
                Carregando...
              </div>
            ) : overview.series.length === 0 ? (
              <div className="flex h-44 items-center justify-center text-xs text-[color:var(--sll-text-muted)]">
                Sem pedidos registrados neste período.
              </div>
            ) : (
              <TrendLineChart
                gradId="sll-grad-orders"
                points={overview.series.map((pt) => ({ label: pt.date, value: Number(pt.orders || 0) }))}
                formatTooltip={(label, val) => `${label}: ${val.toLocaleString('pt-BR')} pedido(s)`}
              />
            )}
          </div>

          {/* Top 5 SKUs mais vendidos */}
          <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Top 5 SKUs mais vendidos</p>
                <p className="mt-0.5 text-xs text-slate-500">{includeLegacy ? 'Ranking por quantidade vendida (histórico acumulado)' : `Ranking por quantidade vendida nos últimos ${days} dias`}</p>
              </div>
              <Link to="/dashboard/modules/gestor/relatorios" className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline">
                Relatórios
              </Link>
            </div>

            {loading ? (
              <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>
            ) : overview.top_skus.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">Nenhum item vendido no período selecionado.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {overview.top_skus.map((item, idx) => {
                  const pct = Math.max(6, Math.round((Number(item.qty || 0) / maxSkuQty) * 100));
                  return (
                    <div key={`${item.sku}-${idx}`} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
                          <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-[color:var(--sll-b-brand-soft)] text-[10px] font-bold text-[color:var(--sll-b-brand)]">
                            {idx + 1}
                          </span>
                          {item.sku} · <span className="font-normal text-slate-500">{item.name}</span>
                        </span>
                        <span className="shrink-0 font-bold text-slate-800 dark:text-white">{item.qty} un</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div style={{ width: `${pct}%` }} className="h-full rounded-full bg-[color:var(--sll-b-brand)]" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Estoque Crítico (Produtos + Suprimentos) */}
          {can('estoque', 'ver') && (
            <div className="flex flex-col justify-between rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-500" />
                    <h3 className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Estoque crítico</h3>
                    <Badge variant={!loading && lowStock.length + lowSupplies.length > 0 ? 'destructive' : 'secondary'}>
                      {loading ? '—' : lowStock.length + lowSupplies.length}
                    </Badge>
                  </div>
                  <Link
                    to={criticalTab === 'produtos' ? '/dashboard/modules/gestor/produtos?aba=estoque' : '/dashboard/modules/gestor/config-suprimentos'}
                    className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline"
                  >
                    {criticalTab === 'produtos' ? 'Ajustar saldo' : 'Repor suprimentos'}
                  </Link>
                </div>

                <div className="mt-3 flex items-center gap-1 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-1">
                  <button
                    type="button"
                    onClick={() => setCriticalTab('produtos')}
                    className={
                      criticalTab === 'produtos'
                        ? 'flex-1 cursor-pointer rounded-lg bg-[color:var(--sll-b-brand)] px-2.5 py-1 text-[11px] font-bold text-white'
                        : 'flex-1 cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[color:var(--sll-text-muted)] hover:bg-slate-100 dark:hover:bg-slate-800'
                    }
                  >
                    Produtos ({loading ? '—' : lowStock.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCriticalTab('suprimentos')}
                    className={
                      criticalTab === 'suprimentos'
                        ? 'flex-1 cursor-pointer rounded-lg bg-[color:var(--sll-b-brand)] px-2.5 py-1 text-[11px] font-bold text-white'
                        : 'flex-1 cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[color:var(--sll-text-muted)] hover:bg-slate-100 dark:hover:bg-slate-800'
                    }
                  >
                    Suprimentos ({loading ? '—' : lowSupplies.length})
                  </button>
                </div>

                {loading ? (
                  <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>
                ) : criticalTab === 'produtos' ? (
                  lowStock.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-8 text-center">
                      <CheckCircle2 size={24} className="mb-1.5 text-emerald-500" />
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Nenhuma variação abaixo do mínimo.</p>
                    </div>
                  ) : (
                    <div className="mt-3 max-h-48 overflow-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-100 text-left text-[11px] text-slate-400 dark:border-slate-800">
                            <th className="py-2 font-semibold">Produto / SKU</th>
                            <th className="py-2 text-right font-semibold">Saldo</th>
                            <th className="py-2 text-right font-semibold">Mín.</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {lowStock.slice(0, 8).map((r) => (
                            <tr key={r.variant_id}>
                              <td className="py-2 pr-2">
                                <p className="truncate font-semibold text-slate-700 dark:text-slate-200">{r.product_name}</p>
                                <p className="text-[10px] text-slate-400">{r.sku}</p>
                              </td>
                              <td className={`py-2 text-right font-bold ${r.stock <= 0 ? 'text-rose-600' : 'text-amber-600'}`}>{r.stock}</td>
                              <td className="py-2 text-right text-slate-400">{r.min_stock}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : lowSupplies.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <CheckCircle2 size={24} className="mb-1.5 text-emerald-500" />
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Nenhum suprimento abaixo do mínimo.</p>
                  </div>
                ) : (
                  <div className="mt-3 max-h-48 overflow-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-left text-[11px] text-slate-400 dark:border-slate-800">
                          <th className="py-2 font-semibold">Insumo / Código</th>
                          <th className="py-2 text-right font-semibold">Saldo</th>
                          <th className="py-2 text-right font-semibold">Mín.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {lowSupplies.slice(0, 8).map((s) => (
                          <tr key={s.id}>
                            <td className="py-2 pr-2">
                              <p className="truncate font-semibold text-slate-700 dark:text-slate-200">{s.name}</p>
                              <p className="text-[10px] text-slate-400">{s.sku || 'Sem código'}</p>
                            </td>
                            <td className={`py-2 text-right font-bold ${s.current_stock <= 0 ? 'text-rose-600' : 'text-amber-600'}`}>
                              {fmtQty(s.current_stock, s.unit)}
                            </td>
                            <td className="py-2 text-right text-slate-400">{fmtQty(s.min_stock, s.unit)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-400 dark:border-slate-800">
                Variações de produtos e suprimentos zerados ou abaixo do estoque mínimo configurado.
              </p>
            </div>
          )}
        </div>
      </section>

      {storeId && (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2 items-stretch">
          <ShippingSavingsCard storeId={storeId} days={days} variant="home" />
          <div className="w-full [&>*]:!max-w-none">
            <VidlyticsAcademy variant="gestor" />
          </div>
        </section>
      )}
    </div>
  );
}



