import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, ArrowUpRight, Calculator, CheckCircle2, Eye, EyeOff,
  FileSpreadsheet, FileText, Loader2, Package, Plus, Play, Radio, RefreshCw,
  ShieldCheck, ShoppingBag, ShoppingCart, Sparkles, Store, TrendingUp, Truck, Wallet, X,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { supabase } from '@/lib/supabase';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { Badge } from '@/components/ui/badge';
import { showError } from '@/utils/toast';
import { LowStockRow, listLowStock } from '../services/cadastros';
import { useGestorAccess } from '../hooks/useGestorAccess';

const sb: any = supabase;
const HIDE_VALUES_KEY = 'sll_gestor_hide_values';
const DISMISSED_PROMOS_KEY = 'sll_gestor_dismissed_promos';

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

export default function GestorHomePage() {
  const { can } = useGestorAccess();
  const { storeId, loading: lojaLoading } = useLoja();

  const [days, setDays] = useState(30 as PeriodDays);
  const [overview, setOverview] = useState(EMPTY_OVERVIEW as DashboardOverview);
  const [lowStock, setLowStock] = useState([] as LowStockRow[]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [hideValues, setHideValues] = useState(() => {
    try { return localStorage.getItem(HIDE_VALUES_KEY) === '1'; } catch { return false; }
  });

  const [dismissedPromos, setDismissedPromos] = useState(() => {
    try {
      const raw = localStorage.getItem(DISMISSED_PROMOS_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [] as string[];
    }
  });

  const toggleHideValues = () => {
    const next = !hideValues;
    setHideValues(next);
    try { localStorage.setItem(HIDE_VALUES_KEY, next ? '1' : '0'); } catch { /* ignora */ }
  };

  const dismissPromo = (id: string) => {
    const next = Array.from(new Set([...dismissedPromos, id]));
    setDismissedPromos(next);
    try { localStorage.setItem(DISMISSED_PROMOS_KEY, JSON.stringify(next)); } catch { /* ignora */ }
  };

  const money = (v: number) => (hideValues ? 'R$ •••••' : brl(v));

  const loadData = useCallback(async (isRefresh = false) => {
    if (!storeId) { setLoading(false); return; }
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [ovRes, stockRows] = await Promise.all([
        sb.rpc('gestor_dashboard_overview', { p_store: storeId, p_days: days }),
        can('estoque', 'ver') ? listLowStock(storeId).catch(() => [] as LowStockRow[]) : Promise.resolve([] as LowStockRow[]),
      ]);
      if (ovRes.error) throw new Error(ovRes.error.message);
      const d = (ovRes.data ?? {}) as Partial<DashboardOverview>;
      setOverview({
        orders_today: { ...EMPTY_OVERVIEW.orders_today, ...(d.orders_today ?? {}) },
        nf_today: { ...EMPTY_OVERVIEW.nf_today, ...(d.nf_today ?? {}) },
        fin_today: { ...EMPTY_OVERVIEW.fin_today, ...(d.fin_today ?? {}) },
        period_kpis: { ...EMPTY_OVERVIEW.period_kpis, ...(d.period_kpis ?? {}) },
        series: Array.isArray(d.series) ? d.series : [],
        top_skus: Array.isArray(d.top_skus) ? d.top_skus : [],
        cert_status: d.cert_status ?? 'missing',
        cert_valid_until: d.cert_valid_until ?? null,
      });
      setLowStock(stockRows);
    } catch (e) {
      console.error('[GestorHome]', e);
      showError('Erro ao carregar resumo operacional do Gestor.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [storeId, days, can]);

  useEffect(() => {
    if (!lojaLoading) void loadData();
  }, [lojaLoading, loadData]);

  // Atalhos rapidos de 1 clique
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
        key: 'venda-manual',
        label: 'Novo Pedido',
        desc: 'Lançar venda manual',
        to: '/dashboard/modules/gestor/venda-manual',
        icon: ShoppingBag,
        show: can('pedidos', 'criar'),
      },
      {
        key: 'produtos',
        label: 'Produtos',
        desc: 'Catálogo e preços',
        to: '/dashboard/modules/gestor/produtos',
        icon: Package,
        show: can('produtos', 'ver'),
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
      {
        key: 'receber',
        label: 'Contas a Receber',
        desc: 'Baixas e cobranças',
        to: '/dashboard/modules/gestor/contas-a-receber',
        icon: Wallet,
        show: can('financeiro', 'ver'),
      },
    ];
    return list.filter((item) => item.show);
  }, [can]);

  // Cards de oportunidade / conversao (Gestor + Ecossistema SLL)
  const promoCards = useMemo(() => {
    const items: {
      id: string;
      tag: string;
      title: string;
      desc: string;
      cta: string;
      to: string;
      icon: any;
      highlight?: boolean;
    }[] = [];

    if (overview.cert_status !== 'valid' && can('configuracoes', 'ver')) {
      items.push({
        id: 'cert-a1',
        tag: overview.cert_status === 'expired' ? 'Atenção fiscal' : 'NF-e em nuvem',
        title: overview.cert_status === 'expired' ? 'Certificado Digital vencido' : 'Certificado Digital e-CNPJ A1',
        desc: 'Emita NF-e e NFC-e direto da nuvem sem depender de máquina ligada. Validade de 12 meses.',
        cta: overview.cert_status === 'missing' ? 'Configurar ou comprar' : 'Renovar agora',
        to: '/dashboard/modules/gestor/config-certificado',
        icon: ShieldCheck,
        highlight: true,
      });
    }

    items.push(
      {
        id: 'precifica',
        tag: 'Margem & Lucro',
        title: 'Já conferiu sua margem real?',
        desc: 'Simule taxas de marketplaces, impostos e frete no Precifica para não vender no prejuízo.',
        cta: 'Abrir Precifica',
        to: '/dashboard/modules/precifica',
        icon: Calculator,
      },
      {
        id: 'vidlytics',
        tag: 'Conversão na loja',
        title: 'Vídeos interativos nos produtos',
        desc: 'Aumente a taxa de conversão exibindo vídeos curtos e stories clicáveis direto no catálogo.',
        cta: 'Conhecer Vidlytics',
        to: '/dashboard/modules/vidlytics',
        icon: Play,
      },
      {
        id: 'streamsell',
        tag: 'Live Commerce',
        title: 'Venda ao vivo com checkout integrado',
        desc: 'Transforme suas lives em vendas instantâneas com carrinho e estoque sincronizados.',
        cta: 'Abrir Stream Sell',
        to: '/dashboard/modules/stream-sell',
        icon: Radio,
      },
    );

    return items.filter((p) => !dismissedPromos.includes(p.id)).slice(0, 3);
  }, [overview.cert_status, can, dismissedPromos]);

  const maxRevenue = useMemo(
    () => Math.max(1, ...overview.series.map((s) => Number(s.revenue || 0))),
    [overview.series],
  );
  const maxOrders = useMemo(
    () => Math.max(1, ...overview.series.map((s) => Number(s.orders || 0))),
    [overview.series],
  );
  const maxSkuQty = useMemo(
    () => Math.max(1, ...overview.top_skus.map((s) => Number(s.qty || 0))),
    [overview.top_skus],
  );

  return (
    <div className="space-y-6 pb-12">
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

      {/* 1. CENTRAL DE ATALHOS RÁPIDOS (1 CLIQUE) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">Acesso rápido</h2>
          <span className="text-[11px] text-slate-400">Operações mais usadas no dia a dia</span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {quickActions.map((act) => {
            const Icon = act.icon;
            const cardCls = act.primary
              ? 'group flex flex-col justify-between rounded-2xl bg-[color:var(--sll-b-brand)] p-4 text-white shadow-md transition hover:bg-[color:var(--sll-b-brand-hover)]'
              : 'group flex flex-col justify-between rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 transition hover:border-[color:var(--sll-b-brand)] hover:shadow-sm';

            const inner = (
              <>
                <div className="flex items-center justify-between">
                  <span
                    className={
                      act.primary
                        ? 'flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-white'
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
                        : 'text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[color:var(--sll-b-brand)]'
                    }
                  />
                </div>
                <div className="mt-3">
                  <p className={act.primary ? 'text-sm font-bold text-white' : 'text-sm font-bold text-slate-800 dark:text-white'}>
                    {act.label}
                  </p>
                  <p className={act.primary ? 'mt-0.5 text-[11px] text-white/85' : 'mt-0.5 text-[11px] text-slate-400'}>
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

      {/* 2. VITRINE DE OPORTUNIDADES & CONVERSÃO SLL */}
      {promoCards.length > 0 && (
        <section className="grid gap-3 md:grid-cols-3">
          {promoCards.map((p) => {
            const Icon = p.icon;
            return (
              <div
                key={p.id}
                className={
                  p.highlight
                    ? 'relative flex flex-col justify-between rounded-2xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-4 transition'
                    : 'relative flex flex-col justify-between rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 transition'
                }
              >
                <button
                  type="button"
                  onClick={() => dismissPromo(p.id)}
                  title="Dispensar sugestão"
                  className="absolute right-3 top-3 cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-black/5 hover:text-slate-600 dark:hover:bg-white/10"
                >
                  <X size={14} />
                </button>

                <div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[color:var(--sll-b-brand)] text-white">
                      <Icon size={15} />
                    </span>
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-[color:var(--sll-b-brand)]">
                      {p.tag}
                    </span>
                  </div>
                  <h3 className="mt-2.5 text-sm font-bold text-slate-800 dark:text-white">{p.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{p.desc}</p>
                </div>

                <div className="mt-3 pt-1">
                  <Link
                    to={p.to}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[color:var(--sll-b-brand)] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-[color:var(--sll-b-brand-hover)]"
                  >
                    <span>{p.cta}</span>
                    <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* 3. RESUMO OPERACIONAL DO DIA */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-800 dark:text-white">Resumo diário</h2>
          <span className="text-xs text-slate-400">Movimentação de hoje</span>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {/* Card Pedidos de hoje */}
          <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Pedidos de venda</span>
              <Link to="/dashboard/modules/gestor/pedidos" className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline">
                Ver todos
              </Link>
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-800 dark:text-white">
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
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Financeiro (venc. hoje)</span>
              <Link to="/dashboard/modules/gestor/contas-a-receber" className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline">
                Abrir caixa
              </Link>
            </div>
            <p className="mt-2 text-2xl font-extrabold text-emerald-600">
              {loading ? '—' : money(overview.fin_today.receivable - overview.fin_today.payable)}
            </p>
            <ul className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <li className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-300">
                  A receber ({overview.fin_today.receivable_count})
                </span>
                <strong className="font-bold text-emerald-600">
                  {loading ? '—' : money(overview.fin_today.receivable)}
                </strong>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-300">
                  A pagar ({overview.fin_today.payable_count})
                </span>
                <strong className="font-bold text-rose-600">
                  {loading ? '—' : money(overview.fin_today.payable)}
                </strong>
              </li>
              <li className="pt-1">
                <Link
                  to="/dashboard/modules/gestor/controle-de-caixa"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[color:var(--sll-b-brand)] hover:underline"
                >
                  Ir para Controle de Caixa <ArrowRight size={12} />
                </Link>
              </li>
            </ul>
          </div>

          {/* Card Notas Fiscais & Certificado */}
          <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Notas Fiscais</span>
              <Link to="/dashboard/modules/gestor/notas-fiscais" className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline">
                Gerenciar
              </Link>
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-800 dark:text-white">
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
                    overview.cert_status === 'valid'
                      ? 'font-bold text-emerald-600 hover:underline'
                      : 'font-bold text-amber-600 hover:underline'
                  }
                >
                  {overview.cert_status === 'valid'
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

      {/* 4. GRÁFICOS DE DESEMPENHO E TOP 5 SKUS */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-800 dark:text-white">Desempenho e produtos mais vendidos</h2>
          <div className="flex items-center gap-1 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-1">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                type="button"
                onClick={() => setDays(opt.days)}
                className={
                  days === opt.days
                    ? 'cursor-pointer rounded-lg bg-[color:var(--sll-b-brand)] px-2.5 py-1 text-xs font-bold text-white'
                    : 'cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          {/* Valor Faturado */}
          <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Valor faturado ({days}d)</p>
                <p className="mt-1 text-2xl font-extrabold text-slate-800 dark:text-white">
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

            {overview.series.length === 0 ? (
              <div className="flex h-40 items-center justify-center text-xs text-slate-400">
                Sem vendas registradas neste período.
              </div>
            ) : (
              <div className="mt-4 flex h-40 items-end gap-1.5 pt-4">
                {overview.series.slice(-18).map((pt) => {
                  const pct = Math.max(8, Math.round((Number(pt.revenue || 0) / maxRevenue) * 100));
                  return (
                    <div key={pt.date} className="group flex flex-1 flex-col items-center gap-1.5">
                      <div className="relative flex h-32 w-full items-end justify-center">
                        <div
                          style={{ height: `${pct}%` }}
                          title={`${pt.date}: ${brl(pt.revenue)} (${pt.orders} pedidos)`}
                          className="w-full max-w-[22px] rounded-t-md bg-[color:var(--sll-b-brand)] opacity-85 transition-all group-hover:opacity-100"
                        />
                      </div>
                      <span className="text-[10px] text-slate-400">{pt.date}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Quantidade de Pedidos */}
          <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Quantidade de pedidos ({days}d)</p>
                <p className="mt-1 text-2xl font-extrabold text-slate-800 dark:text-white">
                  {loading ? '—' : `${overview.period_kpis.orders_count.toLocaleString('pt-BR')} pedidos`}
                </p>
              </div>
              <TrendingUp size={18} className="text-[color:var(--sll-b-brand)]" />
            </div>

            {overview.series.length === 0 ? (
              <div className="flex h-40 items-center justify-center text-xs text-slate-400">
                Sem pedidos registrados neste período.
              </div>
            ) : (
              <div className="mt-4 flex h-40 items-end gap-1.5 pt-4">
                {overview.series.slice(-18).map((pt) => {
                  const pct = Math.max(8, Math.round((Number(pt.orders || 0) / maxOrders) * 100));
                  return (
                    <div key={pt.date} className="group flex flex-1 flex-col items-center gap-1.5">
                      <div className="relative flex h-32 w-full items-end justify-center">
                        <div
                          style={{ height: `${pct}%` }}
                          title={`${pt.date}: ${pt.orders} pedido(s)`}
                          className="w-full max-w-[22px] rounded-t-md bg-[color:var(--sll-b-brand-soft)] border border-[color:var(--sll-b-brand-border)] transition-all group-hover:bg-[color:var(--sll-b-brand)]"
                        />
                      </div>
                      <span className="text-[10px] text-slate-400">{pt.date}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Top 5 SKUs mais vendidos */}
          <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Top 5 SKUs mais vendidos</p>
                <p className="mt-0.5 text-xs text-slate-500">Ranking por quantidade vendida nos últimos {days} dias</p>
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

          {/* Estoque Crítico */}
          {can('estoque', 'ver') && (
            <div className="flex flex-col justify-between rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs">
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-500" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Estoque crítico</h3>
                    <Badge variant={lowStock.length ? 'destructive' : 'secondary'}>{lowStock.length}</Badge>
                  </div>
                  <Link to="/dashboard/modules/gestor/produtos?aba=estoque" className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline">
                    Ajustar saldo
                  </Link>
                </div>

                {loading ? (
                  <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>
                ) : lowStock.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-10 text-center">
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
                )}
              </div>

              <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-400 dark:border-slate-800">
                Variações zeradas ou abaixo do estoque mínimo configurado.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
