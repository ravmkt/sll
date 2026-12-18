import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowUpDown, BarChart3, ChevronLeft, ChevronRight, Compass, CreditCard,
  Download, HelpCircle, Loader2, MapPin, MessageCircle, Package, Percent, RefreshCw,
  Tag, TrendingUp, Truck, Users, Wallet,
} from 'lucide-react';
import {
  Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Legend, Line,
  LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, Treemap, XAxis, YAxis,
} from 'recharts';
import * as XLSX from 'xlsx';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, SllFilterBar, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllPeriodFilter, periodRange, type PeriodValue } from '@/components/sll/SllPeriodFilter';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { listCommissionMembers, type CommissionMember } from '../services/pdvComissao';
import {
  EMPTY_REPORTS_360, getReports360, syncRfvTags, type GeoShippingRow, type Reports360Data, type RfvCustomer,
} from '../services/relatorios';
import { BaseBadge } from '../components/BaseBadge';
import { DicaDoNoahCard, type NoahTip } from '../components/DicaDoNoahCard';

type TabKey =
  | 'geral'
  | 'fretes'
  | 'pagamentos'
  | 'descontos'
  | 'financeiro'
  | 'clientes'
  | 'produtos'
  | 'vendedores'
  | 'decisao';
type GeoView = 'total' | 'regiao' | 'estado' | 'cidade';
type ProdSub = 'abc' | 'encalhados' | 'ruptura' | 'negativos' | 'estoque_neg';
type SortDir = 'asc' | 'desc';

const COLORS = ['#0ea5e9', '#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899', '#64748b'];
const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm';
const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brlShort = (v: number) => {
  const n = Number(v || 0);
  if (Math.abs(n) >= 1_000_000) return `R$ ${(n / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (Math.abs(n) >= 1_000) return `R$ ${(n / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}k`;
  return `R$ ${n.toFixed(0)}`;
};
const pct = (v: number) => `${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

const deltaBadge = (cur: number, prev: number, invert = false) => {
  if (prev <= 0) return null;
  const d = ((cur - prev) / prev) * 100;
  const good = invert ? d <= 0 : d >= 0;
  return (
    <span className={cn(
      'mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold',
      good ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
        : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
    )}>
      {d >= 0 ? '▲' : '▼'} {Math.abs(d).toFixed(1)}% vs ant.
    </span>
  );
};

const ProdThumb = ({ url, name }: { url?: string; name: string }) =>
  url ? (
    <img src={url} alt={name} className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-slate-700" />
  ) : (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800">
      <Package size={15} />
    </div>
  );

const RFV_SEGMENTS = [
  { key: 'Campeões', color: '#10b981', badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300', desc: 'Compraram recentemente, com alta frequência e alto valor.', action: 'Acesso antecipado, programa VIP e pedidos de indicação.', waMsg: (f: string) => `Olá, ${f}! Você é um dos nossos clientes VIP. Temos novidades exclusivas!` },
  { key: 'Fiéis', color: '#0ea5e9', badge: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300', desc: 'Compram com boa recorrência.', action: 'Sugira complementos (upsell/cross-sell).', waMsg: (f: string) => `Olá, ${f}! Separamos sugestões que combinam com suas últimas compras.` },
  { key: 'Novos / Potenciais', color: '#8b5cf6', badge: 'bg-violet-100 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300', desc: 'Compraram recentemente, mas ainda poucas vezes.', action: 'Pós-venda próximo e cupom para a 2ª compra.', waMsg: (f: string) => `Olá, ${f}! Obrigado pela compra recente. Preparamos um mimo para a próxima!` },
  { key: 'Em Risco', color: '#f59e0b', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300', desc: 'Já foram recorrentes, mas estão sumidos.', action: 'Oferta personalizada de retenção.', waMsg: (f: string) => `Olá, ${f}! Sentimos sua falta. Liberamos uma condição especial para você voltar!` },
  { key: 'Hibernando', color: '#64748b', badge: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300', desc: 'Baixa frequência e muito tempo sem comprar.', action: 'Reativação de baixo custo.', waMsg: (f: string) => `Olá, ${f}! Faz tempo desde seu último pedido. Temos novidades especiais!` },
];

const rfvMeta = (seg: string) => RFV_SEGMENTS.find((s) => s.key === seg) ?? RFV_SEGMENTS[4];
const waUrl = (c: RfvCustomer): string | null => {
  const d = String(c.phone ?? '').replace(/\D/g, '');
  if (d.length < 10) return null;
  const full = d.startsWith('55') && d.length >= 12 ? d : `55${d}`;
  return `https://wa.me/${full}?text=${encodeURIComponent(rfvMeta(c.segment).waMsg((c.name || '').trim().split(' ')[0] || 'cliente'))}`;
};

const VALID_TABS: TabKey[] = [
  'geral', 'fretes', 'pagamentos', 'descontos', 'financeiro', 'clientes', 'produtos', 'vendedores', 'decisao',
];

function RfvTreemapContent(props: any) {
  const { x, y, width, height, name, count, pctRev, fill, activeSeg, onPick } = props;
  if (!name || width <= 0 || height <= 0) return null;
  const isSelected = activeSeg === name;
  return (
    <g onClick={() => onPick?.(name)} style={{ cursor: 'pointer' }}>
      <rect
        x={x + 1}
        y={y + 1}
        width={Math.max(0, width - 2)}
        height={Math.max(0, height - 2)}
        rx={8}
        fill={fill || '#64748b'}
        fillOpacity={activeSeg && !isSelected ? 0.35 : 0.9}
        stroke={isSelected ? '#0f172a' : '#ffffff'}
        strokeWidth={isSelected ? 2.5 : 1.5}
      />
      {width > 72 && height > 38 && (
        <>
          <text x={x + 10} y={y + 20} fill="#ffffff" fontSize={12} fontWeight={800}>{name}</text>
          <text x={x + 10} y={y + 36} fill="#ffffff" fillOpacity={0.92} fontSize={10} fontWeight={600}>
            {count} cli · {pct(pctRev)} rec.
          </text>
        </>
      )}
    </g>
  );
}

export default function RelatoriosPage() {
  const navigate = useNavigate();
  const { storeId, loading: lojaLoading } = useLoja();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = (searchParams.get('aba') || 'geral') as TabKey;
  const tab: TabKey = VALID_TABS.includes(rawTab) ? rawTab : 'geral';
  const setTab = (t: TabKey) => {
    const next = new URLSearchParams(searchParams);
    next.set('aba', t);
    setSearchParams(next, { replace: true });
  };

  const [period, setPeriod] = useState<PeriodValue>({ preset: '30', from: '', to: '' });
  const [channel, setChannel] = useState('');
  const [stateUf, setStateUf] = useState('');
  const [payment, setPayment] = useState('');
  const [seller, setSeller] = useState('');
  const [includeLegacy, setIncludeLegacy] = useState(false);

  const [geoView, setGeoView] = useState<GeoView>('regiao');
  const [prodSub, setProdSub] = useState<ProdSub>('abc');

  const [rfvFilter, setRfvFilter] = useState('');
  const [rfvSearch, setRfvSearch] = useState('');
  const [rfvPage, setRfvPage] = useState(1);
  const [syncingTags, setSyncingTags] = useState(false);
  const [rfvSort, setRfvSort] = useState<{ key: 'name' | 'segment' | 'uf' | 'recency_days' | 'frequency' | 'monetary' | 'rfv_code' | 'score'; dir: SortDir }>({ key: 'monetary', dir: 'desc' });
  const [rfvHelpOpen, setRfvHelpOpen] = useState(false);

  const [abcSearch, setAbcSearch] = useState('');
  const [abcPage, setAbcPage] = useState(1);
  const [abcSort, setAbcSort] = useState<{ key: 'revenue' | 'qty' | 'stock_qty' | 'margin_pct' | 'coverage_days'; dir: SortDir }>({ key: 'revenue', dir: 'desc' });

  // Parâmetros locais da aba Decisão (transparentes e editáveis)
  const [fixedCostMonth, setFixedCostMonth] = useState(15000);
  const [taxRatePct, setTaxRatePct] = useState(6);
  const [budgetMonth, setBudgetMonth] = useState(50000);
  const [leadTimeDays, setLeadTimeDays] = useState(15);
  const [targetCoverDays, setTargetCoverDays] = useState(30);

  // Dicas do Noah dispensadas por loja
  const dismissKey = `sll_noah_dismissed_${storeId || 'default'}`;
  const [dismissedTips, setDismissedTips] = useState<Record<string, 'done' | 'later'>>({});
  useEffect(() => {
    try {
      const raw = localStorage.getItem(dismissKey);
      setDismissedTips(raw ? JSON.parse(raw) : {});
    } catch {
      setDismissedTips({});
    }
  }, [dismissKey]);

  const dismissTip = (id: string, reason: 'done' | 'later') => {
    const next = { ...dismissedTips, [id]: reason };
    setDismissedTips(next);
    try { localStorage.setItem(dismissKey, JSON.stringify(next)); } catch { /* ignora */ }
    showSuccess(reason === 'done' ? 'Boa! Dica marcada como feita.' : 'Dica ocultada por enquanto.');
  };

  const resetDismissed = () => {
    setDismissedTips({});
    try { localStorage.removeItem(dismissKey); } catch { /* ignora */ }
    showSuccess('Todas as dicas do Noah voltaram a aparecer.');
  };

  const [members, setMembers] = useState<CommissionMember[]>([]);
  const [data, setData] = useState<Reports360Data>(EMPTY_REPORTS_360);
  const [loading, setLoading] = useState(true);

  const range = useMemo(() => periodRange(period), [period]);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const [rep, mem] = await Promise.all([
        getReports360(storeId, {
          from: range.from ?? null, to: range.to ?? null,
          channel, state: stateUf, payment, seller, includeLegacy,
        }),
        listCommissionMembers(storeId).catch(() => [] as CommissionMember[]),
      ]);
      setData(rep);
      setMembers(mem);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar relatórios.');
    } finally {
      setLoading(false);
    }
  }, [storeId, range.from, range.to, channel, stateUf, payment, seller, includeLegacy]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const k = data.kpis;
  const sub = data.shipping_subsidy;
  const bf = data.boleto_funnel;
  const isp = data.interest_split;
  const disc = data.discounts_summary;
  const ss = data.stock_summary;
  const fin = data.finance.summary;
  const cm = data.customers_metrics;

  const periodBase = `Período ${k.period_days || 30}d`;
  const hasPlaceholderStock = ss.total_stock_value >= 300000 && k.revenue < 50000;

  const rfvScore = (r: RfvCustomer) => Math.round(((Number(r.r_score) + Number(r.f_score) + Number(r.m_score)) / 15) * 100);
  const rfvCodeNum = (r: RfvCustomer) => Number(r.r_score) * 100 + Number(r.f_score) * 10 + Number(r.m_score);

  const handleSyncTags = async () => {
    if (!storeId) return;
    setSyncingTags(true);
    try {
      const res = await syncRfvTags(storeId, includeLegacy);
      showSuccess(`Tags RFV sincronizadas em ${res.updated_customers} cliente(s).`);
    } catch (e) {
      showError((e as Error).message || 'Erro ao sincronizar tags RFV.');
    } finally {
      setSyncingTags(false);
    }
  };

  // Pagamentos: pizza fechando 100% sobre a soma das fatias
  const paymentTotal = useMemo(
    () => data.payment_methods.reduce((acc, p) => acc + Number(p.total || 0), 0),
    [data.payment_methods],
  );
  const paymentPieData = useMemo(() => {
    if (paymentTotal <= 0) return [];
    const rows = data.payment_methods.map((pm) => ({
      ...pm,
      exactPct: (Number(pm.total || 0) / paymentTotal) * 100,
    }));
    const rounded = rows.map((r) => Math.floor(r.exactPct * 10) / 10);
    const diff = Number((100 - rounded.reduce((a, b) => a + b, 0)).toFixed(1));
    if (rounded.length > 0 && Math.abs(diff) > 0) {
      rounded[0] = Number((rounded[0] + diff).toFixed(1));
    }
    return rows.map((r, i) => ({ ...r, pct: rounded[i] }));
  }, [data.payment_methods, paymentTotal]);

  // Boleto fechando
  const boletoConv = bf.issued > 0 ? (bf.paid / bf.issued) * 100 : 0;
  const boletoClosedCount = bf.paid + bf.expired + bf.canceled + bf.pending;

  // Frete por região/UF/cidade FECHANDO com o total (inclui Não informado / NI)
  const geoRows: GeoShippingRow[] = useMemo(() => {
    if (geoView === 'total') {
      return [{
        label: 'Total Geral',
        orders: k.orders_count,
        orders_with_shipping: k.orders_with_shipping,
        revenue: k.revenue,
        shipping_total: k.shipping_total,
        avg_shipping: k.avg_shipping,
        shipping_pct: k.shipping_pct,
        avg_ticket: k.avg_ticket,
      }];
    }
    if (geoView === 'regiao') return data.by_region;
    if (geoView === 'estado') {
      return data.by_state.map((s) => ({ ...s, label: s.label === 'NI' ? 'Não informado' : s.label }));
    }
    return data.by_city;
  }, [geoView, data.by_region, data.by_state, data.by_city, k]);

  const geoTotals = useMemo(() => {
    const orders = geoRows.reduce((a, r) => a + Number(r.orders || 0), 0);
    const revenue = geoRows.reduce((a, r) => a + Number(r.revenue || 0), 0);
    const shipping_total = geoRows.reduce((a, r) => a + Number(r.shipping_total || 0), 0);
    const orders_with_shipping = geoRows.reduce((a, r) => a + Number(r.orders_with_shipping || 0), 0);
    return {
      orders,
      revenue,
      shipping_total,
      orders_with_shipping,
      avg_ticket: orders > 0 ? revenue / orders : 0,
      avg_shipping: orders_with_shipping > 0 ? shipping_total / orders_with_shipping : null,
      shipping_pct: revenue > 0 ? (shipping_total / revenue) * 100 : 0,
    };
  }, [geoRows]);

  const sellerNames = useMemo(() => {
    const m: Record<string, string> = { 'sem-vendedor': 'Sem vendedor' };
    members.forEach((x) => { if (x.user_id) m[x.user_id] = x.name; });
    return m;
  }, [members]);

  const { sellerChartRows, sellerKeys, sellerSummary } = useMemo(() => {
    const keys = new Set<string>();
    const byMonth = new Map<string, Record<string, any>>();
    const sumMap = new Map<string, { name: string; orders: number; revenue: number }>();
    for (const r of data.sellers_month) {
      const label = sellerNames[r.seller_key] ?? r.seller_key.slice(0, 8);
      keys.add(label);
      const cur = byMonth.get(r.month) ?? { month: r.month };
      cur[label] = Number(cur[label] ?? 0) + Number(r.revenue || 0);
      byMonth.set(r.month, cur);
      const s = sumMap.get(label) ?? { name: label, orders: 0, revenue: 0 };
      s.orders += Number(r.orders || 0); s.revenue += Number(r.revenue || 0);
      sumMap.set(label, s);
    }
    return {
      sellerKeys: Array.from(keys),
      sellerChartRows: Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month)),
      sellerSummary: Array.from(sumMap.values()).sort((a, b) => b.revenue - a.revenue),
    };
  }, [data.sellers_month, sellerNames]);

  // RFV summary, treemap & histogramas R/F/V
  const rfvTotalCustomers = data.rfv.length;
  const rfvTotalMonetary = useMemo(() => data.rfv.reduce((a, r) => a + Number(r.monetary || 0), 0), [data.rfv]);
  const rfvHasLegacy = useMemo(() => data.rfv.some((r) => r.has_legacy_order), [data.rfv]);

  const rfvSummary = useMemo(() => {
    const map = new Map<string, { segment: string; count: number; monetary: number; color: string }>();
    for (const s of RFV_SEGMENTS) map.set(s.key, { segment: s.key, count: 0, monetary: 0, color: s.color });
    for (const r of data.rfv) {
      const meta = rfvMeta(r.segment);
      const cur = map.get(r.segment) ?? { segment: r.segment, count: 0, monetary: 0, color: meta.color };
      cur.count += 1; cur.monetary += Number(r.monetary || 0);
      map.set(r.segment, cur);
    }
    return Array.from(map.values()).map((s) => ({
      ...s,
      pctCli: rfvTotalCustomers > 0 ? (s.count / rfvTotalCustomers) * 100 : 0,
      pctRev: rfvTotalMonetary > 0 ? (s.monetary / rfvTotalMonetary) * 100 : 0,
      ltv: s.count > 0 ? s.monetary / s.count : 0,
    }));
  }, [data.rfv, rfvTotalCustomers, rfvTotalMonetary]);

  const rfvTreemapData = useMemo(
    () => rfvSummary.filter((s) => s.count > 0).map((s) => ({
      name: s.segment,
      size: Math.max(1, s.monetary),
      count: s.count,
      pctRev: s.pctRev,
      fill: s.color,
    })),
    [rfvSummary],
  );

  const rfvHistograms = useMemo(() => {
    const r = [1, 2, 3, 4, 5].map((score) => ({ score: `R${score}`, count: 0 }));
    const f = [1, 2, 3, 4, 5].map((score) => ({ score: `F${score}`, count: 0 }));
    const v = [1, 2, 3, 4, 5].map((score) => ({ score: `V${score}`, count: 0 }));
    for (const row of data.rfv) {
      const ri = Math.min(5, Math.max(1, Number(row.r_score) || 1)) - 1;
      const fi = Math.min(5, Math.max(1, Number(row.f_score) || 1)) - 1;
      const mi = Math.min(5, Math.max(1, Number(row.m_score) || 1)) - 1;
      r[ri].count += 1;
      f[fi].count += 1;
      v[mi].count += 1;
    }
    return { r, f, v };
  }, [data.rfv]);

  const filteredRfv = useMemo(() => {
    const q = rfvSearch.trim().toLowerCase();
    const list = data.rfv.filter((r) => (!rfvFilter || r.segment === rfvFilter) && (!q || r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q) || r.uf.toLowerCase().includes(q)));
    list.sort((a, b) => {
      if (rfvSort.key === 'score') return rfvSort.dir === 'asc' ? rfvScore(a) - rfvScore(b) : rfvScore(b) - rfvScore(a);
      if (rfvSort.key === 'rfv_code') return rfvSort.dir === 'asc' ? rfvCodeNum(a) - rfvCodeNum(b) : rfvCodeNum(b) - rfvCodeNum(a);
      const av = a[rfvSort.key]; const bv = b[rfvSort.key];
      if (typeof av === 'string' && typeof bv === 'string') return rfvSort.dir === 'asc' ? av.localeCompare(bv, 'pt-BR') : bv.localeCompare(av, 'pt-BR');
      return rfvSort.dir === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
    });
    return list;
  }, [data.rfv, rfvFilter, rfvSearch, rfvSort]);
  const rfvTotalPages = Math.max(1, Math.ceil(filteredRfv.length / 25));
  const rfvSlice = filteredRfv.slice((rfvPage - 1) * 25, rfvPage * 25);

  const toggleRfvSort = (key: 'name' | 'segment' | 'uf' | 'recency_days' | 'frequency' | 'monetary' | 'rfv_code' | 'score') => {
    setRfvSort((prev) => prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' });
    setRfvPage(1);
  };

  const filteredAbc = useMemo(() => {
    const q = abcSearch.trim().toLowerCase();
    const list = data.abc_curve.filter((item) => !q || item.sku.toLowerCase().includes(q) || item.name.toLowerCase().includes(q) || (item.category || '').toLowerCase().includes(q));
    list.sort((a, b) => {
      const av = a[abcSort.key] ?? -999999;
      const bv = b[abcSort.key] ?? -999999;
      return abcSort.dir === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
    });
    return list;
  }, [data.abc_curve, abcSearch, abcSort]);
  const abcTotalPages = Math.max(1, Math.ceil(filteredAbc.length / 25));
  const abcSlice = filteredAbc.slice((abcPage - 1) * 25, abcPage * 25);

  const toggleAbcSort = (key: 'revenue' | 'qty' | 'stock_qty' | 'margin_pct' | 'coverage_days') => {
    setAbcSort((prev) => prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' });
    setAbcPage(1);
  };

  // DRE completo + Ponto de Equilíbrio + Fluxo Projetado + Sugestão de Compra (aba Decisão)
  const dre = useMemo(() => {
    const grossRevenue = k.revenue + k.discount_total;
    const discounts = k.discount_total;
    const netRevenue = k.revenue;
    const taxes = Number(((netRevenue * taxRatePct) / 100).toFixed(2));
    const cmv = k.cost_total;
    const grossProfit = netRevenue - cmv;
    const shipping = k.shipping_total;
    const fees = k.fees_total;
    const contributionMargin = grossProfit - shipping - fees - taxes;
    const contributionPct = netRevenue > 0 ? contributionMargin / netRevenue : 0;
    const opExpenses = Number(((fixedCostMonth / 30) * Math.max(1, k.period_days || 30)).toFixed(2));
    const ebit = contributionMargin - opExpenses;
    const breakeven = contributionPct > 0.01 ? fixedCostMonth / contributionPct : null;
    const monthRunRate = k.period_days > 0 ? (netRevenue / k.period_days) * 30 : netRevenue;
    const breakevenPct = breakeven && breakeven > 0 ? Math.min(100, (monthRunRate / breakeven) * 100) : 0;
    return {
      grossRevenue, discounts, netRevenue, taxes, cmv, grossProfit,
      shipping, fees, contributionMargin, contributionPct, opExpenses, ebit,
      breakeven, monthRunRate, breakevenPct,
    };
  }, [k, taxRatePct, fixedCostMonth]);

  const cashProjection = useMemo(() => {
    const dailyIn = k.period_days > 0 ? k.revenue / k.period_days : 0;
    const dailyOut = k.period_days > 0 ? (k.cost_total + k.shipping_total + k.fees_total + dre.taxes + dre.opExpenses) / k.period_days : 0;
    let cum = fin.next7_receivable - fin.next7_payable;
    const rows = [30, 60, 90].map((d) => {
      const inflow = Math.round(dailyIn * d);
      const outflow = Math.round(dailyOut * d);
      cum = inflow - outflow;
      return { horizon: `${d} dias`, inflows: inflow, outflows: outflow, net: cum };
    });
    const hasNeg = rows.some((r) => r.net < 0);
    return { rows, hasNeg };
  }, [k, dre, fin]);

  const purchaseSuggestions = useMemo(() => {
    const days = Math.max(1, k.period_days || 30);
    return data.abc_curve
      .map((item) => {
        const avgDaily = item.qty / days;
        const needed = Math.ceil(avgDaily * (leadTimeDays + targetCoverDays) - Math.max(0, item.stock_qty));
        const unitCost = item.qty > 0 && item.cost > 0 ? item.cost / item.qty : 0;
        const estCost = needed > 0 && unitCost > 0 ? needed * unitCost : null;
        return {
          ...item,
          avgDaily,
          suggestedQty: Math.max(0, needed),
          estCost,
          status: item.coverage_days == null ? 'sem-giro' : item.coverage_days <= 7 ? 'critico' : item.coverage_days <= 21 ? 'atencao' : 'ok',
        };
      })
      .filter((x) => x.suggestedQty > 0)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 12);
  }, [data.abc_curve, k.period_days, leadTimeDays, targetCoverDays]);

  const forecastSeries = useMemo(() => {
    const base = data.daily_series.slice(-14);
    const avg = base.length > 0 ? base.reduce((a, b) => a + Number(b.revenue || 0), 0) / base.length : 0;
    return [7, 14, 21, 30].map((d) => ({
      horizon: `+${d}d`,
      pessimista: Math.round(avg * d * 0.85),
      base: Math.round(avg * d),
      otimista: Math.round(avg * d * 1.15),
    }));
  }, [data.daily_series]);

  // === DICAS DO NOAH EM TODAS AS ABAS ===
  const tipsByTab = useMemo(() => {
    const fretes: NoahTip[] = [];
    if (k.orders_with_shipping >= 10 && k.avg_shipping != null) {
      const sMin = Math.ceil((k.avg_ticket * 1.15) / 10) * 10;
      fretes.push({
        id: 'frete-piso',
        kind: 'oportunidade',
        title: `Frete grátis acima de ${brl(sMin)}`,
        summary: `Frete médio de ${brl(k.avg_shipping)} (${pct(k.shipping_pct)} da receita). Definir piso em ${brl(sMin)} incentiva aumento de ticket.`,
        metrics: [`Ticket ${brl(k.avg_ticket)}`, `Frete ${brl(k.avg_shipping)}`],
        formula: 'piso sugerido = arredondar_10(ticket_médio × 1,15)',
        baseLabel: periodBase,
        n: k.orders_with_shipping,
        coveragePct: k.shipping_coverage_pct,
        includeLegacy,
        impactScore: 85,
        ctaLabel: 'Ver Fretes',
        onAction: () => setTab('fretes'),
      });
    }
    const worstRegion = data.by_region.filter((r) => r.label !== 'Não informado' && r.orders >= 5).sort((a, b) => b.shipping_pct - a.shipping_pct)[0];
    if (worstRegion && worstRegion.shipping_pct >= 8) {
      fretes.push({
        id: `frete-reg-${worstRegion.label}`,
        kind: 'atencao',
        title: `Região ${worstRegion.label} pesa ${pct(worstRegion.shipping_pct)} da receita`,
        summary: `${brl(worstRegion.shipping_total)} de frete em ${brl(worstRegion.revenue)} de vendas. Revise tabela regional ou piso.`,
        metrics: [`${worstRegion.orders} ped.`, `${brl(worstRegion.avg_shipping ?? 0)} médio`],
        formula: 'peso_frete = frete_total_região / receita_região',
        baseLabel: periodBase,
        n: worstRegion.orders,
        coveragePct: k.uf_coverage_pct,
        includeLegacy,
        impactScore: 78,
      });
    }
    if (sub.labeled_orders === 0) {
      fretes.push({
        id: 'frete-sem-etiqueta',
        kind: 'atencao',
        title: 'Subsídio real ainda indisponível',
        summary: 'Nenhuma etiqueta de envio gerada no período. Subsídio só é calculado quando há custo real de etiqueta.',
        formula: 'subsídio = soma(custo_real_etiqueta − frete_cobrado)',
        baseLabel: 'Etiquetas geradas',
        n: 0,
        coveragePct: 0,
        includeLegacy,
        impactScore: 40,
      });
    } else if (sub.subsidy_total != null && sub.subsidy_total > 0) {
      fretes.push({
        id: 'frete-subsidio',
        kind: 'problema',
        title: `Subsídio real de ${brl(sub.subsidy_total)}`,
        summary: `Custo das etiquetas (${brl(sub.real_label_cost ?? 0)}) superou o frete cobrado (${brl(sub.charged_on_labeled ?? 0)}).`,
        metrics: [`${sub.labeled_orders} etiq.`],
        formula: 'subsídio = custo_real_etiqueta − frete_cobrado',
        baseLabel: 'Etiquetas geradas',
        n: sub.labeled_orders,
        coveragePct: k.orders_count > 0 ? (sub.labeled_orders / k.orders_count) * 100 : 0,
        includeLegacy,
        impactScore: 88,
      });
    }

    const pagamentos: NoahTip[] = [];
    const pix = paymentPieData.find((p) => p.method === 'PIX');
    if (pix && pix.total > 0) {
      pagamentos.push({
        id: 'pag-pix',
        kind: 'oportunidade',
        title: `PIX representa ${pct(pix.pct)} da receita`,
        summary: `Ticket médio no PIX de ${brl(pix.avg_ticket)} em ${pix.orders} pedido(s). Incentivar PIX preserva margem de taxas.`,
        metrics: [`${pix.orders} ped.`, brl(pix.total)],
        formula: '% PIX = receita_PIX / soma_formas_pagamento',
        baseLabel: periodBase,
        n: k.orders_count,
        coveragePct: 100,
        includeLegacy,
        impactScore: 70,
      });
    }
    if (bf.pending > 0) {
      pagamentos.push({
        id: 'pag-boleto-aberto',
        kind: 'atencao',
        title: `${bf.pending} boleto(s) em aberto (${brl(bf.pending_amount)})`,
        summary: 'Enviar lembrete antes do vencimento aumenta a conversão de boleto pago.',
        formula: 'emitido = pago + vencido + cancelado + em_aberto',
        baseLabel: periodBase,
        n: bf.issued,
        includeLegacy,
        impactScore: 72,
      });
    }

    const descontos: NoahTip[] = [{
      id: 'desc-comparacao',
      kind: disc.with_discount_ticket > disc.without_discount_ticket ? 'conquista' : 'atencao',
      title: disc.with_discount_orders > 0
        ? `Desconto médio de ${pct(disc.avg_discount_pct)} (${brl(disc.total_discount)})`
        : 'Nenhum desconto aplicado no período',
      summary: disc.with_discount_orders > 0
        ? `Ticket c/ desconto (${brl(disc.with_discount_ticket)}) vs s/ desconto (${brl(disc.without_discount_ticket)}).`
        : 'Todas as vendas saíram no preço cheio — boa saúde de margem.',
      metrics: disc.with_discount_orders > 0 ? [`${disc.with_discount_orders} c/ desc.`, `${disc.without_discount_orders} s/ desc.`] : undefined,
      formula: '% médio = soma(desconto) / soma(total + desconto) nos pedidos com desconto',
      baseLabel: periodBase,
      n: k.orders_count,
      includeLegacy,
      impactScore: 60,
    }];

    const financeiro: NoahTip[] = [];
    if (fin.overdue_receivable > 0) {
      financeiro.push({
        id: 'fin-inadimplencia',
        kind: 'problema',
        title: `Inadimplência de ${brl(fin.overdue_receivable)}`,
        summary: `${fin.overdue_receivable_count} título(s) vencido(s) a receber. Priorize a faixa de maior atraso no aging.`,
        formula: 'soma(valor_documento − valor_pago) com vencimento < hoje e aberto',
        baseLabel: 'Contas a receber (cadastro)',
        n: fin.overdue_receivable_count,
        impactScore: 95,
        ctaLabel: 'Ver Financeiro',
        onAction: () => setTab('financeiro'),
      });
    } else {
      financeiro.push({
        id: 'fin-em-dia',
        kind: 'conquista',
        title: 'Contas a receber sem atraso',
        summary: 'Nenhum título em aberto vencido na base financeira atual.',
        formula: 'contagem de títulos receber com vencimento < hoje e em aberto = 0',
        baseLabel: 'Contas a receber (cadastro)',
        n: 0,
        impactScore: 30,
      });
    }

    const clientes: NoahTip[] = [{
      id: 'cli-rfv-risco',
      kind: (rfvSummary.find((s) => s.segment === 'Em Risco')?.count ?? 0) > 0 ? 'atencao' : 'oportunidade',
      title: `Base RFV: ${rfvTotalCustomers} cliente(s) · LTV ${brl(cm.ltv_avg)}`,
      summary: rfvHasLegacy
        ? 'Atenção: há clientes com pedidos do histórico migrado compondo a recência.'
        : 'Clique em qualquer bloco do treemap para filtrar o segmento e acionar no WhatsApp.',
      metrics: [`Rec. 30d: ${cm.repurchase_30_count}/${cm.repurchase_base}`, `Rec. 90d: ${cm.repurchase_90_count}/${cm.repurchase_base}`],
      formula: 'recompra_Xd = clientes com 2º pedido em ≤ X dias / total da base analisada',
      baseLabel: 'Histórico 12m+',
      n: rfvTotalCustomers,
      includeLegacy,
      impactScore: 76,
    }];

    const produtos: NoahTip[] = [];
    if (k.no_cost_lines > 0) {
      produtos.push({
        id: 'prod-sem-custo',
        kind: 'atencao',
        title: `${k.no_cost_lines} item(ns) vendido(s) sem custo cadastrado`,
        summary: 'Esses itens aparecem como "sem custo cadastrado" na Curva ABC para não inflar a margem para 100%.',
        formula: 'custo_efetivo = coalesce(item.cost_price, var.cost_price, prod.cost_price)',
        baseLabel: periodBase,
        n: k.no_cost_lines,
        includeLegacy,
        impactScore: 84,
      });
    }
    if (data.dead_stock.length > 0) {
      const val = data.dead_stock.reduce((a, b) => a + Number(b.stock_value || 0), 0);
      produtos.push({
        id: 'prod-encalhado',
        kind: hasPlaceholderStock ? 'atencao' : 'problema',
        title: `${data.dead_stock.length} SKU(s) encalhado(s) (60d+)`,
        summary: hasPlaceholderStock
          ? `${brl(val)} parados — verifique se há saldo-placeholder de cadastro/teste.`
          : `${brl(val)} parados em estoque sem venda há mais de 60 dias.`,
        formula: 'produtos com estoque > 0 e última venda nula ou > 60 dias',
        baseLabel: 'Cadastro de estoque',
        n: data.dead_stock.length,
        impactScore: 82,
        ctaLabel: 'Ver Produtos',
        onAction: () => { setTab('produtos'); setProdSub('encalhados'); },
      });
    }

    const vendedores: NoahTip[] = [{
      id: 'vend-top',
      kind: sellerSummary.length > 0 ? 'conquista' : 'atencao',
      title: sellerSummary[0] ? `Líder do período: ${sellerSummary[0].name}` : 'Sem vendedor atribuído no período',
      summary: sellerSummary[0]
        ? `${sellerSummary[0].orders} pedido(s) e ${brl(sellerSummary[0].revenue)} em vendas. UF coberta em ${pct(k.uf_coverage_pct)}.`
        : 'Atribua vendedores nos pedidos do PDV/ERP para acompanhar ranking.',
      formula: 'soma(total) agrupado por seller_id nos pedidos válidos',
      baseLabel: periodBase,
      n: k.orders_count,
      coveragePct: k.uf_coverage_pct,
      includeLegacy,
      impactScore: 55,
    }];

    const decisao: NoahTip[] = [{
      id: 'dec-breakeven',
      kind: dre.ebit >= 0 ? 'conquista' : 'problema',
      title: dre.breakeven ? `Ponto de equilíbrio: ${brl(dre.breakeven)}/mês` : 'Margem insuficiente para ponto de equilíbrio',
      summary: dre.breakeven
        ? `Projeção mensal de ${brl(dre.monthRunRate)} (${pct(dre.breakevenPct)} da meta de equilíbrio).`
        : 'Revise custos fixos, impostos ou preço médio dos produtos.',
      formula: 'PE = custo_fixo_mensal / %_margem_contribuição',
      baseLabel: `${periodBase} + premissas`,
      n: k.orders_count,
      includeLegacy,
      impactScore: 90,
    }];

    const geral = [...financeiro, ...produtos, ...fretes, ...decisao, ...pagamentos]
      .sort((a, b) => (b.impactScore ?? 0) - (a.impactScore ?? 0))
      .slice(0, 5);

    return { geral, fretes, pagamentos, descontos, financeiro, clientes, produtos, vendedores, decisao };
  }, [k, data, sub, bf, disc, fin, cm, rfvSummary, rfvTotalCustomers, rfvHasLegacy, paymentPieData, sellerSummary, dre, periodBase, includeLegacy, hasPlaceholderStock]);

  const visibleTips = (list: NoahTip[]) => list.filter((t) => !dismissedTips[t.id]);

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([k]), 'KPIs');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.channels), 'Canais');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(paymentPieData), 'Pagamentos');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.by_region), 'Fretes_Regiao');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.shipping_by_provider), 'Transportadoras');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.finance.aging), 'Aging_Financeiro');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.abc_curve), 'Curva_ABC');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.dead_stock), 'Encalhados');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.negative_stock), 'Estoque_Negativo');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.rfv), 'RFV');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.finance.monthly), 'Financeiro');
    XLSX.writeFile(wb, `relatorios-360-${period.preset}.xlsx`);
    showSuccess('Excel completo exportado.');
  };

  const exportRfvExcel = () => {
    if (!filteredRfv.length) { showError('Nenhum cliente neste filtro.'); return; }
    const rows = filteredRfv.map((r) => ({
      Cliente: r.name, Segmento: r.segment, UF: r.uf, Origem: r.origin,
      Telefone: r.phone || '', Email: r.email || '',
      'Recência (dias)': r.recency_days, Frequência: r.frequency,
      'Valor Total (R$)': r.monetary, RFV: `${r.r_score}${r.f_score}${r.m_score}`,
      Migrado: r.has_legacy_order ? 'Sim' : 'Não',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Clientes_RFV');
    XLSX.writeFile(wb, `clientes-rfv-${(rfvFilter || 'todos').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.xlsx`);
    showSuccess(`${rows.length} cliente(s) exportado(s).`);
  };

  const tabs: { key: TabKey; label: string; icon: any }[] = [
    { key: 'geral', label: 'Visão Geral', icon: BarChart3 },
    { key: 'decisao', label: 'Decisão', icon: Compass },
    { key: 'fretes', label: 'Fretes', icon: Truck },
    { key: 'pagamentos', label: 'Pagamentos', icon: CreditCard },
    { key: 'descontos', label: 'Descontos', icon: Percent },
    { key: 'financeiro', label: 'Financeiro', icon: Wallet },
    { key: 'clientes', label: 'Clientes & RFV', icon: Users },
    { key: 'produtos', label: 'Produtos & ABC', icon: Package },
    { key: 'vendedores', label: 'Vendedores & UF', icon: MapPin },
  ];

  const renderTipsStrip = (list: NoahTip[], cols = 'md:grid-cols-2 xl:grid-cols-3') => {
    const shown = visibleTips(list);
    if (!shown.length) return null;
    return (
      <div className={cn('grid gap-3', cols)}>
        {shown.map((t) => <DicaDoNoahCard key={t.id} tip={t} onDismiss={dismissTip} />)}
      </div>
    );
  };

  return (
    <div className="space-y-5 pb-16">
      <SllPageHeader
        title="Relatórios 360°"
        subtitle="Central de decisão com selo de base em todo card, Dica do Noah, RFV, DRE completo e reconciliação com a Visão Geral."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-xs font-bold text-[color:var(--sll-text)]">
              <input type="checkbox" checked={includeLegacy} onChange={(e) => setIncludeLegacy(e.target.checked)} className="h-3.5 w-3.5 cursor-pointer accent-[color:var(--sll-b-brand)]" />
              Incluir histórico migrado (Bling)
            </label>
            {Object.keys(dismissedTips).length > 0 && (
              <button type="button" onClick={resetDismissed} className={sllBtnGhost}>
                Mostrar dicas ({Object.keys(dismissedTips).length})
              </button>
            )}
            <button type="button" onClick={() => void load()} disabled={loading} className={sllBtnGhost}>
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Atualizar
            </button>
            <button type="button" onClick={exportExcel} disabled={loading} className={sllBtnPrimary}>
              <Download size={15} /> Exportar Excel
            </button>
          </div>
        }
      />

      <SllFilterBar>
        <SllPeriodFilter value={period} onChange={setPeriod} />
        <SllField label="Canal" className="w-44">
          <select className={sllFieldCls} value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="">Todos</option>
            {data.facets.channels.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </SllField>
        <SllField label="Estado (UF)" className="w-32">
          <select className={sllFieldCls} value={stateUf} onChange={(e) => setStateUf(e.target.value)}>
            <option value="">Todos</option>
            {data.facets.states.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </SllField>
        <SllField label="Pagamento" className="w-44">
          <select className={sllFieldCls} value={payment} onChange={(e) => setPayment(e.target.value)}>
            <option value="">Todas</option>
            {data.facets.payments.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </SllField>
        <SllField label="Vendedor" className="w-44">
          <select className={sllFieldCls} value={seller} onChange={(e) => setSeller(e.target.value)}>
            <option value="">Todos</option>
            {members.filter((m) => m.user_id).map((m) => <option key={m.id} value={m.user_id as string}>{m.name}</option>)}
          </select>
        </SllField>
      </SllFilterBar>

      {k.legacy_in_range > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
          <span className="flex items-center gap-2 font-semibold">
            <AlertTriangle size={14} />
            {includeLegacy
              ? `Histórico migrado INCLUÍDO: ${k.legacy_in_range.toLocaleString('pt-BR')} pedido(s) (${brl(k.legacy_revenue_in_range)}).`
              : `${k.legacy_in_range.toLocaleString('pt-BR')} pedido(s) migrado(s) (${brl(k.legacy_revenue_in_range)}) ocultos — mesma regra da Visão Geral.`}
          </span>
          <button type="button" onClick={() => setIncludeLegacy((v) => !v)} className="cursor-pointer font-bold underline">
            {includeLegacy ? 'Ocultar migrado' : 'Incluir mesmo assim'}
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-[color:var(--sll-b-card-bd)] pb-3">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button key={t.key} type="button" onClick={() => setTab(t.key)} className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition', active ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm' : 'border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] text-[color:var(--sll-text)] hover:border-[color:var(--sll-b-brand)]')}>
              <Icon size={14} /> {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="h-7 w-7 animate-spin text-[color:var(--sll-b-brand)]" /></div>
      ) : (
        <>
          {tab === 'geral' && (
            <div className="space-y-4">
              {renderTipsStrip(tipsByTab.geral, 'md:grid-cols-2 xl:grid-cols-3')}

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Vendas</p><p className="mt-1 text-xl font-black tabular-nums">{k.orders_count.toLocaleString('pt-BR')}</p>{k.has_comparison && deltaBadge(k.orders_count, k.prev_orders_count)}<div className="mt-2"><BaseBadge source={periodBase} n={k.orders_count} includeLegacy={includeLegacy} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Receita</p><p className="mt-1 text-xl font-black tabular-nums">{brl(k.revenue)}</p>{k.has_comparison && deltaBadge(k.revenue, k.prev_revenue)}<div className="mt-2"><BaseBadge source={periodBase} n={k.orders_count} includeLegacy={includeLegacy} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Ticket Médio</p><p className="mt-1 text-xl font-black tabular-nums">{k.orders_count > 0 ? brl(k.avg_ticket) : '—'}</p>{k.has_comparison && deltaBadge(k.avg_ticket, k.prev_avg_ticket)}<div className="mt-2"><BaseBadge source={periodBase} n={k.orders_count} includeLegacy={includeLegacy} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Cancelamento</p><p className="mt-1 text-xl font-black tabular-nums">{pct(k.cancel_rate)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{k.canceled_count} cancelado(s)</p>{k.has_comparison && deltaBadge(k.cancel_rate, k.prev_cancel_rate, true)}</div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Lucro Bruto</p><p className="mt-1 text-xl font-black tabular-nums">{k.no_cost_lines > 0 && k.cost_total <= 0 ? 'Sem custo' : brl(k.gross_profit)}</p>{k.has_comparison && deltaBadge(k.gross_profit, k.prev_gross_profit)}<div className="mt-2"><BaseBadge source="Receita − CMV" tone={k.no_cost_lines > 0 ? 'warn' : 'neutral'} includeLegacy={includeLegacy} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Lucro Líquido</p><p className="mt-1 text-xl font-black tabular-nums">{brl(k.net_profit)}</p>{k.has_comparison && deltaBadge(k.net_profit, k.prev_net_profit)}<div className="mt-2"><BaseBadge source="Após frete e taxas" includeLegacy={includeLegacy} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Produtos Vendidos</p><p className="mt-1 text-xl font-black tabular-nums">{k.items_qty.toLocaleString('pt-BR')}</p>{k.has_comparison && deltaBadge(k.items_qty, k.prev_items_qty)}</div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Recorrentes</p><p className="mt-1 text-xl font-black tabular-nums">{pct(k.recurring_rate)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{k.recurring_customers} de {k.customers_count} clientes</p>{k.has_comparison && deltaBadge(k.recurring_rate, k.prev_recurring_rate)}</div>
              </div>

              <div className={cardCls}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-extrabold"><TrendingUp size={16} className="text-[color:var(--sll-b-brand)]" /> Evolução de Receita + Média Móvel (7d)</h3>
                  <BaseBadge source={periodBase} n={k.orders_count} includeLegacy={includeLegacy} />
                </div>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data.daily_series}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                      <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} allowDecimals={false} />
                      <Tooltip formatter={(v: any) => brl(Number(v))} />
                      <Legend />
                      <Area type="monotone" dataKey="revenue" name="Receita" stroke="#0ea5e9" fill="#0ea5e9" fillOpacity={0.18} strokeWidth={2} />
                      <Line type="monotone" dataKey="moving_avg_7d" name="Média móvel 7d" stroke="#f59e0b" strokeWidth={2.5} dot={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Valor por Canal</h3>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.channels}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="channel" tick={{ fontSize: 11 }} />
                        <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Bar dataKey="total" name="Receita" radius={[8, 8, 0, 0]}>{data.channels.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Detalhamento por Canal</h3>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Canal</th><th className="py-2 text-right">Pedidos</th><th className="py-2 text-right">Ticket</th><th className="py-2 text-right">Receita</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.channels.map((ch) => <tr key={ch.channel}><td className="py-2 font-semibold">{ch.channel} {ch.is_legacy && <span className="ml-1 rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800">Legado</span>}</td><td className="py-2 text-right">{ch.orders}</td><td className="py-2 text-right">{brl(ch.avg_ticket)}</td><td className="py-2 text-right font-bold">{brl(ch.total)}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'decisao' && (
            <div className="space-y-4">
              {renderTipsStrip(tipsByTab.decisao, 'grid-cols-1')}

              <div className={cardCls}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold">1. DRE Completo + Ponto de Equilíbrio</h3>
                    <p className="text-[11px] text-[color:var(--sll-text-muted)]">Pergunta: quanto sobra de verdade depois de impostos, CMV, frete, taxas e custo fixo?</p>
                  </div>
                  <BaseBadge source={`${periodBase} + premissas`} n={k.orders_count} includeLegacy={includeLegacy} />
                </div>
                <div className="mb-4 flex flex-wrap gap-3">
                  <SllField label="Custo fixo mensal (R$)" className="w-44"><input type="number" className={sllFieldCls} value={fixedCostMonth} onChange={(e) => setFixedCostMonth(Math.max(0, Number(e.target.value) || 0))} /></SllField>
                  <SllField label="Alíquota de imposto (%)" className="w-40"><input type="number" step="0.5" className={sllFieldCls} value={taxRatePct} onChange={(e) => setTaxRatePct(Math.max(0, Number(e.target.value) || 0))} /></SllField>
                  <SllField label="Meta / Orçamento mensal (R$)" className="w-48"><input type="number" className={sllFieldCls} value={budgetMonth} onChange={(e) => setBudgetMonth(Math.max(1, Number(e.target.value) || 1))} /></SllField>
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      <tr><td className="py-1.5">Receita Bruta (c/ descontos)</td><td className="py-1.5 text-right font-bold">{brl(dre.grossRevenue)}</td><td className="py-1.5 text-right text-slate-400">100%</td></tr>
                      <tr><td className="py-1.5 text-slate-500">(−) Descontos concedidos</td><td className="py-1.5 text-right text-rose-600">− {brl(dre.discounts)}</td><td className="py-1.5 text-right text-slate-400">{dre.grossRevenue > 0 ? pct((dre.discounts / dre.grossRevenue) * 100) : '—'}</td></tr>
                      <tr><td className="py-1.5 font-semibold">(=) Receita Líquida</td><td className="py-1.5 text-right font-bold">{brl(dre.netRevenue)}</td><td className="py-1.5 text-right text-slate-400">100%</td></tr>
                      <tr><td className="py-1.5 text-slate-500">(−) Impostos ({pct(taxRatePct)})</td><td className="py-1.5 text-right text-rose-600">− {brl(dre.taxes)}</td><td className="py-1.5 text-right text-slate-400">{pct(taxRatePct)}</td></tr>
                      <tr><td className="py-1.5 text-slate-500">(−) CMV (custo dos produtos)</td><td className="py-1.5 text-right text-rose-600">− {brl(dre.cmv)}</td><td className="py-1.5 text-right text-slate-400">{dre.netRevenue > 0 ? pct((dre.cmv / dre.netRevenue) * 100) : '—'}</td></tr>
                      <tr><td className="py-1.5 text-slate-500">(−) Fretes + Taxas de pagamento</td><td className="py-1.5 text-right text-rose-600">− {brl(dre.shipping + dre.fees)}</td><td className="py-1.5 text-right text-slate-400">{dre.netRevenue > 0 ? pct(((dre.shipping + dre.fees) / dre.netRevenue) * 100) : '—'}</td></tr>
                      <tr><td className="py-1.5 font-semibold">(=) Margem de Contribuição</td><td className="py-1.5 text-right font-bold">{brl(dre.contributionMargin)}</td><td className="py-1.5 text-right font-bold">{pct(dre.contributionPct * 100)}</td></tr>
                      <tr><td className="py-1.5 text-slate-500">(−) Despesas fixas (rateio {k.period_days}d)</td><td className="py-1.5 text-right text-rose-600">− {brl(dre.opExpenses)}</td><td className="py-1.5 text-right text-slate-400">—</td></tr>
                      <tr><td className="py-2 text-sm font-black">(=) Resultado Operacional</td><td className={cn('py-2 text-right text-sm font-black', dre.ebit >= 0 ? 'text-emerald-600' : 'text-rose-600')}>{brl(dre.ebit)}</td><td className="py-2 text-right font-bold">{dre.netRevenue > 0 ? pct((dre.ebit / dre.netRevenue) * 100) : '—'}</td></tr>
                    </tbody>
                  </table>
                  <div className="space-y-4">
                    <div className="h-48">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={[
                          { name: 'Rec. Líq.', val: dre.netRevenue },
                          { name: 'CMV', val: -dre.cmv },
                          { name: 'Frete/Tax.', val: -(dre.shipping + dre.fees) },
                          { name: 'Impostos', val: -dre.taxes },
                          { name: 'Fixas', val: -dre.opExpenses },
                          { name: 'Resultado', val: dre.ebit },
                        ]}>
                          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                          <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                          <YAxis tickFormatter={brlShort} tick={{ fontSize: 10 }} />
                          <ReferenceLine y={0} stroke="#64748b" />
                          <Tooltip formatter={(v: any) => brl(Number(v))} />
                          <Bar dataKey="val" radius={[6, 6, 0, 0]}>
                            {[dre.netRevenue, -dre.cmv, -(dre.shipping + dre.fees), -dre.taxes, -dre.opExpenses, dre.ebit].map((v, i) => (
                              <Cell key={i} fill={v >= 0 ? '#10b981' : '#ef4444'} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] p-3">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span>Ponto de Equilíbrio Mensal</span>
                        <span>{dre.breakeven ? brl(dre.breakeven) : 'Indisponível'}</span>
                      </div>
                      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div className={cn('h-full rounded-full', dre.breakevenPct >= 100 ? 'bg-emerald-500' : 'bg-amber-500')} style={{ width: `${dre.breakevenPct}%` }} />
                      </div>
                      <p className="mt-1.5 text-[11px] text-[color:var(--sll-text-muted)]">
                        Projeção no ritmo atual: <strong>{brl(dre.monthRunRate)}/mês</strong> ({pct((dre.monthRunRate / budgetMonth) * 100)} do orçamento de {brl(budgetMonth)}).
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-extrabold">2. Fluxo de Caixa Projetado (30 / 60 / 90d)</h3>
                    <BaseBadge source="Ritmo atual + premissas" includeLegacy={includeLegacy} />
                  </div>
                  {cashProjection.hasNeg && (
                    <p className="mb-2 rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                      Alerta: projeção negativa detectada. Revise prazo de recebimento e custos fixos.
                    </p>
                  )}
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={cashProjection.rows}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="horizon" tick={{ fontSize: 11 }} />
                        <YAxis tickFormatter={brlShort} tick={{ fontSize: 10 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Legend />
                        <Bar dataKey="inflows" name="Entradas est." fill="#10b981" radius={[6, 6, 0, 0]} />
                        <Bar dataKey="outflows" name="Saídas est." fill="#ef4444" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className={cardCls}>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-extrabold">3. Previsão de Vendas (Faixa ±15%)</h3>
                    <BaseBadge source="Média últimos 14 dias" n={Math.min(14, data.daily_series.length)} includeLegacy={includeLegacy} />
                  </div>
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={forecastSeries}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="horizon" tick={{ fontSize: 11 }} />
                        <YAxis tickFormatter={brlShort} tick={{ fontSize: 10 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Legend />
                        <Line type="monotone" dataKey="otimista" name="Otimista (+15%)" stroke="#10b981" strokeDasharray="4 4" />
                        <Line type="monotone" dataKey="base" name="Base" stroke="#0ea5e9" strokeWidth={2.5} />
                        <Line type="monotone" dataKey="pessimista" name="Pessimista (−15%)" stroke="#f59e0b" strokeDasharray="4 4" />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className={cardCls}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold">4. Sugestão de Compra (Estoque p/ Decidir)</h3>
                    <p className="text-[11px] text-[color:var(--sll-text-muted)]">Fórmula: demanda média × (prazo fornecedor + cobertura desejada) − estoque atual.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <SllField label="Prazo forn. (d)" className="w-28"><input type="number" className={sllFieldCls + ' !py-1 !text-xs'} value={leadTimeDays} onChange={(e) => setLeadTimeDays(Math.max(1, Number(e.target.value) || 1))} /></SllField>
                    <SllField label="Cobertura alvo (d)" className="w-32"><input type="number" className={sllFieldCls + ' !py-1 !text-xs'} value={targetCoverDays} onChange={(e) => setTargetCoverDays(Math.max(1, Number(e.target.value) || 1))} /></SllField>
                    <button type="button" onClick={() => navigate('/dashboard/modules/gestor/compras')} className={sllBtnPrimary + ' self-end !py-1.5 !text-xs'}>Gerar pedido de compra →</button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">SKU / Produto</th><th className="py-2 text-right">Estoque</th><th className="py-2 text-right">Cobertura</th><th className="py-2 text-right">Demanda/dia</th><th className="py-2 text-right">Sugestão Compra</th><th className="py-2 text-right">Custo Est.</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {purchaseSuggestions.length === 0 ? (
                        <tr><td colSpan={6} className="py-4 text-center text-slate-400">Nenhuma reposição urgente para os parâmetros atuais.</td></tr>
                      ) : purchaseSuggestions.map((ps) => (
                        <tr key={ps.sku}>
                          <td className="py-2 font-semibold">{ps.name} <span className="ml-1 font-mono text-[10px] text-slate-400">{ps.sku}</span></td>
                          <td className={cn('py-2 text-right font-bold', ps.stock_qty <= 3 && 'text-rose-600')}>{ps.stock_qty}</td>
                          <td className="py-2 text-right">{ps.coverage_days != null ? `${ps.coverage_days}d` : '—'}</td>
                          <td className="py-2 text-right">{ps.avgDaily.toFixed(2)}</td>
                          <td className="py-2 text-right font-black text-[color:var(--sll-b-brand)]">{ps.suggestedQty} un</td>
                          <td className="py-2 text-right">{ps.estCost != null ? brl(ps.estCost) : 'sem custo'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'fretes' && (
            <div className="space-y-4">
              {renderTipsStrip(tipsByTab.fretes)}

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Frete Cobrado</p><p className="mt-1 text-xl font-black">{brl(k.shipping_total)}</p><div className="mt-2"><BaseBadge source={periodBase} n={k.orders_with_shipping} coveragePct={k.shipping_coverage_pct} includeLegacy={includeLegacy} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Frete Médio</p><p className="mt-1 text-xl font-black">{k.avg_shipping != null ? brl(k.avg_shipping) : '—'}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">Sobre {k.orders_with_shipping} pedido(s) c/ frete</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Etiquetas (Custo Real)</p><p className="mt-1 text-xl font-black">{sub.real_label_cost != null ? brl(sub.real_label_cost) : 'Sem custo real'}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{sub.labeled_orders} etiqueta(s) · {sub.unlabeled_orders} sem etiqueta</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Subsídio da Loja</p><p className={cn('mt-1 text-xl font-black', sub.subsidy_total == null ? 'text-slate-500' : sub.subsidy_total > 0 ? 'text-rose-600' : 'text-emerald-600')}>{sub.subsidy_total != null ? brl(sub.subsidy_total) : 'Sem custo real ainda'}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">Custo etiqueta − cobrado</p></div>
              </div>

              <div className={cardCls}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold">Frete por Região / UF / Cidade (fechando com o total)</h3>
                    <BaseBadge source={periodBase} n={k.orders_count} coveragePct={k.uf_coverage_pct} includeLegacy={includeLegacy} className="mt-1" />
                  </div>
                  <div className="flex gap-1 rounded-xl border border-slate-200 p-1 dark:border-slate-700">
                    {(['total', 'regiao', 'estado', 'cidade'] as GeoView[]).map((g) => (
                      <button key={g} type="button" onClick={() => setGeoView(g)} className={cn('cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold capitalize', geoView === g ? 'bg-[color:var(--sll-b-brand)] text-white' : 'text-slate-600 dark:text-slate-300')}>{g === 'regiao' ? 'Região' : g}</button>
                    ))}
                  </div>
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={geoRows.slice(0, 12)}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                        <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Bar dataKey="avg_shipping" name="Frete médio" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="max-h-72 overflow-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                          <th className="py-2">Local</th>
                          <th className="py-2 text-right">Pedidos</th>
                          <th className="py-2 text-right">Receita</th>
                          <th className="py-2 text-right">Ticket</th>
                          <th className="py-2 text-right">Frete Méd.</th>
                          <th className="py-2 text-right">% Rec.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {geoRows.map((g) => (
                          <tr key={g.label}>
                            <td className="py-2 font-semibold">{g.label}</td>
                            <td className="py-2 text-right">{g.orders}</td>
                            <td className="py-2 text-right font-semibold">{brl(g.revenue)}</td>
                            <td className="py-2 text-right">{brl(g.avg_ticket)}</td>
                            <td className="py-2 text-right">{g.avg_shipping != null ? brl(g.avg_shipping) : '—'}</td>
                            <td className="py-2 text-right font-bold">{pct(g.shipping_pct)}</td>
                          </tr>
                        ))}
                        {geoView !== 'total' && (
                          <tr className="border-t-2 border-slate-300 bg-slate-50 font-black dark:border-slate-600 dark:bg-slate-800/40">
                            <td className="py-2">Total ({geoView === 'cidade' ? 'Top 30 c/ UF' : 'fecha c/ KPIs'})</td>
                            <td className="py-2 text-right">{geoTotals.orders}</td>
                            <td className="py-2 text-right">{brl(geoTotals.revenue)}</td>
                            <td className="py-2 text-right">{brl(geoTotals.avg_ticket)}</td>
                            <td className="py-2 text-right">{geoTotals.avg_shipping != null ? brl(geoTotals.avg_shipping) : '—'}</td>
                            <td className="py-2 text-right">{pct(geoTotals.shipping_pct)}</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Modalidades (Prazo, Atraso e Custo/kg)</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Modalidade</th><th className="py-2 text-right">Envios</th><th className="py-2 text-right">Prazo</th><th className="py-2 text-right">Atraso</th><th className="py-2 text-right">R$/kg</th><th className="py-2 text-right">%</th></tr></thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.shipping_by_provider.map((sp) => (
                          <tr key={sp.provider}>
                            <td className="py-2 font-semibold">{sp.provider}</td>
                            <td className="py-2 text-right">{sp.orders}</td>
                            <td className="py-2 text-right">{sp.avg_delivery_days != null ? `${sp.avg_delivery_days}d` : '—'}</td>
                            <td className="py-2 text-right">{sp.delay_pct != null ? pct(sp.delay_pct) : '—'}</td>
                            <td className="py-2 text-right">{sp.cost_per_kg != null ? brl(sp.cost_per_kg) : '—'}</td>
                            <td className="py-2 text-right font-bold">{pct(sp.shipping_pct)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Histograma de Ticket (inclui &lt; R$ 100 e contagem)</h3>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.ticket_hist}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="bucket" tick={{ fontSize: 10 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="orders" name="Pedidos" fill="#8b5cf6" radius={[6, 6, 0, 0]}>
                          <LabelList dataKey="orders" position="top" fontSize={10} />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'pagamentos' && (
            <div className="space-y-4">
              {renderTipsStrip(tipsByTab.pagamentos)}

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Boletos Emitidos</p><p className="mt-1 text-xl font-black">{bf.issued}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">Soma status: {boletoClosedCount} · Conv.: {pct(boletoConv)}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Pagos / Venc. / Canc.</p><p className="mt-1 text-lg font-black"><span className="text-emerald-600">{bf.paid}</span> / <span className="text-amber-600">{bf.expired}</span> / <span className="text-rose-600">{bf.canceled}</span></p><p className="text-[10px] text-[color:var(--sll-text-muted)]">Em aberto: {bf.pending} ({brl(bf.pending_amount)})</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Sem Juros</p><p className="mt-1 text-xl font-black">{brl(isp.no_interest_total)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{isp.no_interest_count} pagamento(s)</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Com Juros</p><p className="mt-1 text-xl font-black">{brl(isp.with_interest_total)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">Juros: {brl(isp.total_interest)}</p></div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-extrabold">Formas de Pagamento (fecha 100%)</h3>
                    <BaseBadge source={periodBase} n={k.orders_count} includeLegacy={includeLegacy} />
                  </div>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={paymentPieData} dataKey="total" nameKey="method" cx="50%" cy="50%" outerRadius={86} label={(e: any) => `${e.method} (${pct(e.pct)})`}>
                          {paymentPieData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Pie>
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Resumo por Forma</h3>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Forma</th><th className="py-2 text-right">Pedidos</th><th className="py-2 text-right">Ticket</th><th className="py-2 text-right">%</th><th className="py-2 text-right">Receita</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {paymentPieData.map((pm) => <tr key={pm.method}><td className="py-2 font-semibold">{pm.method}</td><td className="py-2 text-right">{pm.orders}</td><td className="py-2 text-right">{brl(pm.avg_ticket)}</td><td className="py-2 text-right">{pct(pm.pct)}</td><td className="py-2 text-right font-bold">{brl(pm.total)}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className={cardCls}>
                <h3 className="mb-3 text-sm font-extrabold">Parcelas — Somente Cartão de Crédito (1× a 12×)</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.installments_dist}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="installments" tickFormatter={(v) => `${v}×`} tick={{ fontSize: 11 }} />
                      <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any, name: any, item: any) => name === 'Valor' ? `${brl(Number(v))} (${item?.payload?.orders ?? 0} ped.)` : brl(Number(v))} />
                      <Legend />
                      <Bar dataKey="total" name="Valor" fill="#10b981" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="fees" name="Taxas" fill="#ef4444" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {tab === 'descontos' && (
            <div className="space-y-4">
              {renderTipsStrip(tipsByTab.descontos, 'grid-cols-1')}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Total em Descontos</p><p className="mt-1 text-xl font-black">{brl(disc.total_discount)}</p><div className="mt-2"><BaseBadge source={periodBase} n={k.orders_count} includeLegacy={includeLegacy} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">% Médio de Desconto</p><p className="mt-1 text-xl font-black">{disc.with_discount_orders > 0 ? pct(disc.avg_discount_pct) : '—'}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Ticket c/ Desconto</p><p className="mt-1 text-xl font-black">{disc.with_discount_orders > 0 ? brl(disc.with_discount_ticket) : '—'}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{disc.with_discount_orders} pedido(s)</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Ticket s/ Desconto</p><p className="mt-1 text-xl font-black">{disc.without_discount_orders > 0 ? brl(disc.without_discount_ticket) : '—'}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{disc.without_discount_orders} pedido(s)</p></div>
              </div>
              <div className={cardCls}>
                <h3 className="mb-3 text-sm font-extrabold">Receita: Com Desconto × Sem Desconto</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={[{ name: 'Com Desconto', receita: disc.with_discount_revenue }, { name: 'Sem Desconto', receita: disc.without_discount_revenue }]}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                      <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => brl(Number(v))} />
                      <Bar dataKey="receita" name="Receita" fill="#0ea5e9" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {tab === 'financeiro' && (
            <div className="space-y-4">
              {renderTipsStrip(tipsByTab.financeiro, 'grid-cols-1')}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">A Receber Vencido</p><p className="mt-1 text-xl font-black text-rose-600">{brl(fin.overdue_receivable)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{fin.overdue_receivable_count} título(s)</p><div className="mt-2"><BaseBadge source="Cadastro financeiro" /></div></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">A Pagar Vencido</p><p className="mt-1 text-xl font-black text-amber-600">{brl(fin.overdue_payable)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{fin.overdue_payable_count} título(s)</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Receber (Próx. 7d)</p><p className="mt-1 text-xl font-black text-emerald-600">{brl(fin.next7_receivable)}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Pagar (Próx. 7d)</p><p className="mt-1 text-xl font-black">{brl(fin.next7_payable)}</p></div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Aging de Títulos Vencidos (Faixas de Atraso)</h3>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Faixa</th><th className="py-2 text-right">Receber (Qtd)</th><th className="py-2 text-right">Receber (R$)</th><th className="py-2 text-right">Pagar (Qtd)</th><th className="py-2 text-right">Pagar (R$)</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.finance.aging.length === 0 ? (
                        <tr><td colSpan={5} className="py-4 text-center text-slate-400">Nenhum título vencido em aberto.</td></tr>
                      ) : data.finance.aging.map((ag) => (
                        <tr key={ag.bucket}>
                          <td className="py-2 font-bold">{ag.bucket}</td>
                          <td className="py-2 text-right">{ag.rec_count}</td>
                          <td className="py-2 text-right font-semibold text-rose-600">{brl(ag.rec_amount)}</td>
                          <td className="py-2 text-right">{ag.pay_count}</td>
                          <td className="py-2 text-right text-amber-600">{brl(ag.pay_amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Fluxo de Caixa Mensal</h3>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.finance.monthly}><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="month" tick={{ fontSize: 11 }} /><YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} /><Tooltip formatter={(v: any) => brl(Number(v))} /><Legend /><Bar dataKey="inflows" name="Entradas" fill="#10b981" radius={[6, 6, 0, 0]} /><Bar dataKey="outflows" name="Saídas" fill="#ef4444" radius={[6, 6, 0, 0]} /></BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'clientes' && (
            <div className="space-y-4">
              {renderTipsStrip(tipsByTab.clientes, 'grid-cols-1')}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">LTV Médio</p><p className="mt-1 text-xl font-black">{brl(cm.ltv_avg)}</p><div className="mt-1"><BaseBadge source="Histórico 12m+" n={rfvTotalCustomers} includeLegacy={includeLegacy} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Intervalo Médio</p><p className="mt-1 text-xl font-black">{cm.avg_days_between != null ? `${cm.avg_days_between}d` : '—'}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">Entre pedidos</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Recompra 30d</p><p className="mt-1 text-xl font-black">{pct(cm.repurchase_30_pct)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{cm.repurchase_30_count} de {cm.repurchase_base}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Recompra 60d</p><p className="mt-1 text-xl font-black">{pct(cm.repurchase_60_pct)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{cm.repurchase_60_count} de {cm.repurchase_base}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Recompra 90d</p><p className="mt-1 text-xl font-black">{pct(cm.repurchase_90_pct)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{cm.repurchase_90_count} de {cm.repurchase_base}</p></div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-2 text-sm font-extrabold">Mapa de Blocos RFV (clique p/ filtrar)</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <Treemap
                        data={rfvTreemapData}
                        dataKey="size"
                        stroke="#fff"
                        content={<RfvTreemapContent activeSeg={rfvFilter} onPick={(seg: string) => { setRfvFilter((cur) => cur === seg ? '' : seg); setRfvPage(1); }} />}
                      />
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className={cardCls}>
                  <h3 className="mb-2 text-sm font-extrabold">Resumo por Segmento</h3>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Segmento</th><th className="py-2 text-right">Cli. (%)</th><th className="py-2 text-right">Receita (%)</th><th className="py-2 text-right">LTV</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {rfvSummary.map((s) => (
                        <tr key={s.segment} onClick={() => { setRfvFilter((cur) => cur === s.segment ? '' : s.segment); setRfvPage(1); }} className={cn('cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40', rfvFilter === s.segment && 'bg-[color:var(--sll-b-brand-soft)]/50')}>
                          <td className="py-2 font-bold">{s.segment}</td>
                          <td className="py-2 text-right">{s.count} ({pct(s.pctCli)})</td>
                          <td className="py-2 text-right">{brl(s.monetary)} ({pct(s.pctRev)})</td>
                          <td className="py-2 text-right font-semibold">{brl(s.ltv)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                {[
                  { title: 'Histograma R (Recência)', rows: rfvHistograms.r, color: '#0ea5e9' },
                  { title: 'Histograma F (Frequência)', rows: rfvHistograms.f, color: '#10b981' },
                  { title: 'Histograma V (Valor)', rows: rfvHistograms.v, color: '#8b5cf6' },
                ].map((h) => (
                  <div key={h.title} className={cardCls}>
                    <h4 className="mb-2 text-xs font-extrabold">{h.title}</h4>
                    <div className="h-36">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={h.rows}><XAxis dataKey="score" tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} tick={{ fontSize: 10 }} /><Tooltip /><Bar dataKey="count" fill={h.color} radius={[4, 4, 0, 0]} /></BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                ))}
              </div>

              <div className={cardCls}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-extrabold">Matriz RFV ({filteredRfv.length})</h3>
                    <BaseBadge source="Histórico 12m" n={rfvTotalCustomers} includeLegacy={includeLegacy} tone={rfvHasLegacy ? 'warn' : 'neutral'} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input value={rfvSearch} onChange={(e) => { setRfvSearch(e.target.value); setRfvPage(1); }} placeholder="Buscar nome ou UF..." className={sllFieldCls + ' !w-44 !py-1.5 !text-xs'} />
                    <button type="button" onClick={() => void handleSyncTags()} disabled={syncingTags || loading} className={sllBtnGhost + ' !py-1.5 !text-xs'}><Tag size={14} /> {syncingTags ? 'Sincronizando...' : 'Sincronizar tags RFV'}</button>
                    <button type="button" onClick={() => setRfvHelpOpen(true)} className={sllBtnGhost + ' !py-1.5 !text-xs'}><HelpCircle size={14} /> Categorias</button>
                    <button type="button" onClick={exportRfvExcel} className={sllBtnPrimary + ' !py-1.5 !text-xs'}><Download size={14} /> Exportar</button>
                  </div>
                </div>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => { setRfvFilter(''); setRfvPage(1); }} className={cn('cursor-pointer rounded-full px-3 py-1 text-xs font-bold', rfvFilter === '' ? 'bg-[color:var(--sll-b-brand)] text-white' : 'border border-slate-200 dark:border-slate-700')}>Todos ({data.rfv.length})</button>
                  {rfvSummary.map((s) => <button key={s.segment} type="button" onClick={() => { setRfvFilter(s.segment); setRfvPage(1); }} className={cn('cursor-pointer rounded-full px-3 py-1 text-xs font-bold', rfvFilter === s.segment ? 'bg-[color:var(--sll-b-brand)] text-white' : 'border border-slate-200 dark:border-slate-700')}>{s.segment} ({s.count})</button>)}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                        <th className="py-2"><button type="button" onClick={() => toggleRfvSort('name')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">Cliente <ArrowUpDown size={11} /></button></th>
                        <th className="py-2"><button type="button" onClick={() => toggleRfvSort('segment')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">Categoria <ArrowUpDown size={11} /></button></th>
                        <th className="py-2"><button type="button" onClick={() => toggleRfvSort('uf')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">UF / Origem <ArrowUpDown size={11} /></button></th>
                        <th className="py-2 text-right"><button type="button" onClick={() => toggleRfvSort('recency_days')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">Recência <ArrowUpDown size={11} /></button></th>
                        <th className="py-2 text-right"><button type="button" onClick={() => toggleRfvSort('frequency')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">Freq. <ArrowUpDown size={11} /></button></th>
                        <th className="py-2 text-right"><button type="button" onClick={() => toggleRfvSort('monetary')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">Valor <ArrowUpDown size={11} /></button></th>
                        <th className="py-2 text-center"><button type="button" onClick={() => toggleRfvSort('rfv_code')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">RFV <ArrowUpDown size={11} /></button></th>
                        <th className="py-2 text-center"><button type="button" onClick={() => toggleRfvSort('score')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">Score <ArrowUpDown size={11} /></button></th>
                        <th className="py-2 text-center">WA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {rfvSlice.map((r) => {
                        const meta = rfvMeta(r.segment);
                        const link = waUrl(r);
                        return (
                          <tr key={r.customer_id}>
                            <td className="py-2 font-semibold">{r.name} {r.has_legacy_order && <span className="ml-1 rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800">Migr.</span>}</td>
                            <td className="py-2"><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', meta.badge)}>{r.segment}</span></td>
                            <td className="py-2 text-slate-500">{r.uf === 'NI' ? '—' : r.uf} · {r.origin}</td>
                            <td className="py-2 text-right">{r.recency_days}d</td>
                            <td className="py-2 text-right">{r.frequency}</td>
                            <td className="py-2 text-right font-bold">{brl(r.monetary)}</td>
                            <td className="py-2 text-center font-mono">{r.r_score}{r.f_score}{r.m_score}</td>
                            <td className="py-2 text-center"><span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-black text-slate-700 dark:bg-slate-800 dark:text-slate-200">{rfvScore(r)}</span></td>
                            <td className="py-2 text-center">{link ? <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex rounded-lg bg-emerald-50 p-1 text-emerald-600 hover:bg-emerald-600 hover:text-white"><MessageCircle size={13} /></a> : '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {rfvTotalPages > 1 && (
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                    <span>Página {rfvPage} de {rfvTotalPages}</span>
                    <div className="flex gap-1">
                      <button type="button" disabled={rfvPage <= 1} onClick={() => setRfvPage((p) => p - 1)} className={sllBtnGhost + ' !p-1.5'}><ChevronLeft size={14} /></button>
                      <button type="button" disabled={rfvPage >= rfvTotalPages} onClick={() => setRfvPage((p) => p + 1)} className={sllBtnGhost + ' !p-1.5'}><ChevronRight size={14} /></button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'produtos' && (
            <div className="space-y-4">
              {renderTipsStrip(tipsByTab.produtos)}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Valor em Estoque</p><p className="mt-1 text-xl font-black">{brl(ss.total_stock_value)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{ss.positive_skus} SKUs positivos</p><div className="mt-2"><BaseBadge source="Cadastro de estoque" tone={hasPlaceholderStock ? 'warn' : 'neutral'} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Encalhados (60d+)</p><p className="mt-1 text-xl font-black text-amber-600">{data.dead_stock.length}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Estoques Negativos</p><p className="mt-1 text-xl font-black text-rose-600">{ss.negative_skus}</p></div>
              </div>

              <div className="flex flex-wrap gap-2">
                {([
                  { key: 'abc', label: `Curva ABC (${data.abc_curve.length})` },
                  { key: 'encalhados', label: `Encalhados 60d+ (${data.dead_stock.length})` },
                  { key: 'ruptura', label: `Risco de Ruptura (${data.rupture_risk.length})` },
                  { key: 'negativos', label: `Margem Negativa (${data.negative_margin.length})` },
                  { key: 'estoque_neg', label: `Estoque Negativo (${data.negative_stock.length})` },
                ] as { key: ProdSub; label: string }[]).map((s) => (
                  <button key={s.key} type="button" onClick={() => setProdSub(s.key)} className={cn('cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold', prodSub === s.key ? 'bg-[color:var(--sll-b-brand)] text-white' : 'border border-slate-200 bg-[color:var(--sll-b-bg-0)] dark:border-slate-700')}>{s.label}</button>
                ))}
              </div>

              {prodSub === 'abc' && (
                <div className={cardCls}>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold">Curva ABC (fecha em 100%)</h3>
                    <input value={abcSearch} onChange={(e) => { setAbcSearch(e.target.value); setAbcPage(1); }} placeholder="Buscar SKU, produto ou categoria..." className={sllFieldCls + ' !w-56 !py-1.5 !text-xs'} />
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                          <th className="py-2">Cl.</th>
                          <th className="py-2">Produto / Categoria</th>
                          <th className="py-2 text-right"><button type="button" onClick={() => toggleAbcSort('stock_qty')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">Estoque <ArrowUpDown size={11} /></button></th>
                          <th className="py-2 text-right"><button type="button" onClick={() => toggleAbcSort('coverage_days')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">Cobert. <ArrowUpDown size={11} /></button></th>
                          <th className="py-2 text-right"><button type="button" onClick={() => toggleAbcSort('qty')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">Qtd <ArrowUpDown size={11} /></button></th>
                          <th className="py-2 text-right"><button type="button" onClick={() => toggleAbcSort('revenue')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">Receita <ArrowUpDown size={11} /></button></th>
                          <th className="py-2 text-right"><button type="button" onClick={() => toggleAbcSort('margin_pct')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">Margem <ArrowUpDown size={11} /></button></th>
                          <th className="py-2 text-right">% Acum.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {abcSlice.map((item) => (
                          <tr key={item.sku}>
                            <td className="py-2"><span className={cn('inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-black', item.abc_class === 'A' ? 'bg-emerald-100 text-emerald-700' : item.abc_class === 'B' ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600')}>{item.abc_class}</span></td>
                            <td className="py-2"><div className="flex items-center gap-2.5"><ProdThumb url={item.image_url} name={item.name} /><div><p className="font-semibold">{item.name}</p><p className="text-[10px] text-slate-400"><span className="font-mono">{item.sku}</span>{item.category ? ` · ${item.category}` : ''}</p></div></div></td>
                            <td className={cn('py-2 text-right font-semibold', item.stock_qty < 0 && 'text-rose-600')}>{item.stock_qty}</td>
                            <td className="py-2 text-right text-slate-500">{item.coverage_days != null ? `${item.coverage_days}d` : '—'}</td>
                            <td className="py-2 text-right">{item.qty}</td>
                            <td className="py-2 text-right font-bold">{brl(item.revenue)}</td>
                            <td className={cn('py-2 text-right', item.margin_pct == null ? 'text-amber-600 text-[10px]' : item.margin_pct < 0 ? 'text-rose-600 font-bold' : 'text-emerald-600')}>
                              {item.margin_pct != null ? pct(item.margin_pct) : 'sem custo'}
                            </td>
                            <td className="py-2 text-right">{pct(item.cumulative_pct)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {abcTotalPages > 1 && (
                    <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                      <span>Página {abcPage} de {abcTotalPages}</span>
                      <div className="flex gap-1">
                        <button type="button" disabled={abcPage <= 1} onClick={() => setAbcPage((p) => p - 1)} className={sllBtnGhost + ' !p-1.5'}><ChevronLeft size={14} /></button>
                        <button type="button" disabled={abcPage >= abcTotalPages} onClick={() => setAbcPage((p) => p + 1)} className={sllBtnGhost + ' !p-1.5'}><ChevronRight size={14} /></button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {prodSub === 'encalhados' && (
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Produtos Encalhados (60+ dias sem venda)</h3>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Produto</th><th className="py-2 text-right">Estoque</th><th className="py-2 text-right">Custo Parado</th><th className="py-2 text-right">Dias s/ Venda</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.dead_stock.map((d) => <tr key={d.sku}><td className="py-2"><div className="flex items-center gap-2.5"><ProdThumb url={d.image_url} name={d.name} /><div><p className="font-semibold">{d.name}</p><p className="text-[10px] text-slate-400"><span className="font-mono">{d.sku}</span>{d.category ? ` · ${d.category}` : ''}</p></div></div></td><td className="py-2 text-right">{d.stock_qty}</td><td className="py-2 text-right font-bold">{brl(d.stock_value)}</td><td className="py-2 text-right">{d.days_without_sale ?? 'Nunca'}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              )}

              {prodSub === 'ruptura' && (
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Risco de Ruptura (estoque ≤ 3 e com venda no período)</h3>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Produto</th><th className="py-2 text-right">Estoque</th><th className="py-2 text-right">Vendidos</th><th className="py-2 text-right">Receita</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.rupture_risk.map((r) => <tr key={r.sku}><td className="py-2"><div className="flex items-center gap-2.5"><ProdThumb url={r.image_url} name={r.name} /><div><p className="font-semibold">{r.name}</p><p className="text-[10px] text-slate-400"><span className="font-mono">{r.sku}</span>{r.category ? ` · ${r.category}` : ''}</p></div></div></td><td className="py-2 text-right font-bold text-rose-600">{r.stock_qty}</td><td className="py-2 text-right">{r.qty}</td><td className="py-2 text-right">{brl(r.revenue)}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              )}

              {prodSub === 'negativos' && (
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Produtos com Margem Negativa (apenas c/ custo cadastrado)</h3>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Produto</th><th className="py-2 text-right">Receita</th><th className="py-2 text-right">Custo</th><th className="py-2 text-right">Prejuízo</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.negative_margin.map((n) => <tr key={n.sku}><td className="py-2"><div className="flex items-center gap-2.5"><ProdThumb url={n.image_url} name={n.name} /><div><p className="font-semibold">{n.name}</p><p className="text-[10px] text-slate-400"><span className="font-mono">{n.sku}</span>{n.category ? ` · ${n.category}` : ''}</p></div></div></td><td className="py-2 text-right">{brl(n.revenue)}</td><td className="py-2 text-right">{brl(n.cost)}</td><td className="py-2 text-right font-bold text-rose-600">{brl(n.profit)}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              )}

              {prodSub === 'estoque_neg' && (
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Produtos com Estoque Negativo</h3>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Produto</th><th className="py-2 text-right">Saldo</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.negative_stock.map((n) => <tr key={n.sku}><td className="py-2"><div className="flex items-center gap-2.5"><ProdThumb url={n.image_url} name={n.name} /><div><p className="font-semibold">{n.name}</p><p className="text-[10px] text-slate-400"><span className="font-mono">{n.sku}</span>{n.category ? ` · ${n.category}` : ''}</p></div></div></td><td className="py-2 text-right font-bold text-rose-600">{n.stock_qty}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'vendedores' && (
            <div className="space-y-4">
              {renderTipsStrip(tipsByTab.vendedores, 'grid-cols-1')}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Evolução por Vendedor</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={sellerChartRows}><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="month" tick={{ fontSize: 11 }} /><YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} /><Tooltip formatter={(v: any) => brl(Number(v))} /><Legend />{sellerKeys.map((key, i) => <Line key={key} type="monotone" dataKey={key} stroke={COLORS[i % COLORS.length]} strokeWidth={2.5} dot={{ r: 3 }} />)}</LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Ranking de Vendedores</h3>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Vendedor</th><th className="py-2 text-right">Pedidos</th><th className="py-2 text-right">Ticket</th><th className="py-2 text-right">Receita</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {sellerSummary.map((s) => <tr key={s.name}><td className="py-2 font-semibold">{s.name}</td><td className="py-2 text-right">{s.orders}</td><td className="py-2 text-right">{brl(s.orders > 0 ? s.revenue / s.orders : 0)}</td><td className="py-2 text-right font-bold">{brl(s.revenue)}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Vendas por Estado (UF)</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.by_state.map((s) => ({ ...s, label: s.label === 'NI' ? 'N/I' : s.label }))}><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="label" tick={{ fontSize: 11 }} /><YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} /><Tooltip formatter={(v: any) => brl(Number(v))} /><Bar dataKey="revenue" name="Receita" fill="#10b981" radius={[6, 6, 0, 0]} /></BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Detalhamento por Estado (inclui Não informado)</h3>
                  <div className="max-h-64 overflow-auto">
                    <table className="w-full text-xs">
                      <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">UF</th><th className="py-2 text-right">Pedidos</th><th className="py-2 text-right">Receita</th></tr></thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.by_state.map((st) => <tr key={st.label}><td className="py-2 font-bold">{st.label === 'NI' ? 'Não informado' : st.label}</td><td className="py-2 text-right">{st.orders}</td><td className="py-2 text-right font-bold">{brl(st.revenue)}</td></tr>)}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      <SllModal open={rfvHelpOpen} onOpenChange={setRfvHelpOpen} title="O que é RFV e que ação tomar em cada categoria" size="lg" footer={<button type="button" onClick={() => setRfvHelpOpen(false)} className={sllBtnPrimary}>Entendi</button>}>
        <div className="space-y-2.5 text-xs">
          {RFV_SEGMENTS.map((s) => (
            <div key={s.key} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40">
              <span className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-bold', s.badge)}>{s.key}</span>
              <p className="mt-1">{s.desc}</p>
              <p className="mt-1 font-semibold text-[color:var(--sll-b-brand)]">Ação: {s.action}</p>
            </div>
          ))}
        </div>
      </SllModal>
    </div>
  );
}
