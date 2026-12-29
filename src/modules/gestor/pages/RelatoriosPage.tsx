import React from 'react';
import { useShowMigrated } from '../context/ShowMigratedContext';
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowUpDown, BarChart3, ChevronLeft, ChevronRight, Compass, CreditCard,
  Download, FileSpreadsheet, HelpCircle, Loader2, MapPin, MessageCircle, Package, Percent, Presentation, Printer, RefreshCw, Sparkles,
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
import { getTaxSettings, listCostBudgets } from '../services/custosMetas';
import { loadBudgetOverruns3m, type BudgetOverrun3m } from '../services/budgetVariance';
import CommissionReportPage from './CommissionReportPage';
import {
  EMPTY_REPORTS_360, getReports360, getGeoPaymentsBundle, normalizeCityKey, type GeoPaymentsBundle, type StatePaymentSummary, syncRfvTags, type GeoShippingRow, type Reports360Data, type RfvCustomer,
} from '../services/relatorios';
import { BaseBadge } from '../components/BaseBadge';
import { DicaDoNoahCard, type NoahTip, type NoahTipKind } from '../components/DicaDoNoahCard';
import { NoahCompactStrip } from '../components/NoahCompactStrip';
import { ShippingSavingsCard } from '../components/ShippingSavingsCard';
import { ShippingSavingsReport } from '../components/ShippingSavingsReport';
import { NoahTipModal } from '../components/NoahTipModal';
import { PresentationModal } from '../components/PresentationModal';
import { PdfExportPreviewModal } from '../components/PdfExportPreviewModal';
import { generateTabMirrorPdf, type PdfChartBlock, type PdfKpiItem, type PdfTableBlock } from '../services/tabMirrorPdf';
import { DreAnnualForecastCard } from '../components/DreAnnualForecastCard';
import { exportTableCsv, exportTableExcel, exportWorkbookWithScope, formatScopeLine, type ExportScopeMeta } from '../services/relatoriosExport';
import { buildNoahInsightsBundle, loadNoahRuleOverrides, saveNoahRuleOverrides, resolveNoahCatalog, type DismissEntry } from '../services/noahInsights';
import type { NoahRuleOverride } from '../services/noahRulesCatalog';
import { NOAH_RULE_PLAIN } from '../services/noahRuleLabels';

type TabKey =
  | 'geral'
  | 'fretes'
  | 'pagamentos'
  | 'descontos'
  | 'financeiro'
  | 'clientes'
  | 'produtos'
  | 'vendedores'
  | 'uf'
  | 'decisao'
  | 'dicas';
type GeoView = 'total' | 'regiao' | 'estado' | 'cidade';
type ProdSub = 'abc' | 'encalhados' | 'ruptura' | 'negativos' | 'estoque_neg';
type SortDir = 'asc' | 'desc';

const COLORS = ['var(--sll-b-brand)', 'var(--sll-success, rgb(16 185 129))', 'rgb(139 92 246)', 'var(--sll-warning, rgb(245 158 11))', 'var(--sll-danger, rgb(239 68 68))', 'rgb(6 182 212)', 'rgb(236 72 153)', 'var(--sll-text-muted)'];
const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm';
const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brlShort = (v: number) => {
  const n = Number(v || 0);
  if (Math.abs(n) >= 1_000_000) return `R$ ${(n / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (Math.abs(n) >= 1_000) return `R$ ${(n / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}k`;
  return `R$ ${n.toFixed(0)}`;
};
const pct = (v: number) => `${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

const deltaBadge = (cur: number, prev: number, invert = false, curN?: number, prevN?: number) => {
  if (prev <= 0) return null;
  if ((typeof curN === 'number' && curN < 5) || (typeof prevN === 'number' && prevN < 5)) {
    return (
      <span className="mt-1 inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
        base pequena (n={curN ?? 0}/{prevN ?? 0})
      </span>
    );
  }
  const d = ((cur - prev) / prev) * 100;
  if (!Number.isFinite(d) || Math.abs(d) > 999) {
    return (
      <span className="mt-1 inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
        base instável
      </span>
    );
  }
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

function KpiHint({ text }: { text: string }) {
  return (
    <span className="group relative inline-flex shrink-0 cursor-help items-center align-middle">
      <HelpCircle size={14} className="text-[color:var(--sll-text-muted)] opacity-80 transition-colors group-hover:text-[color:var(--sll-b-brand)] group-hover:opacity-100" />
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full right-0 z-50 mb-2 hidden w-72 rounded-xl bg-[color:var(--sll-b-brand)] px-3.5 py-2.5 text-[13px] font-medium normal-case leading-snug tracking-normal text-white shadow-lg group-hover:block"
      >
        {text}
        <span className="absolute -bottom-1 right-1.5 h-2.5 w-2.5 rotate-45 bg-[color:var(--sll-b-brand)]" />
      </span>
    </span>
  );
}
const ProdThumb = ({ url, name }: { url?: string; name: string }) =>
  url ? (
    <img src={url} alt={name} className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-slate-700" />
  ) : (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800">
      <Package size={15} />
    </div>
  );

const RFV_SEGMENTS = [
  { key: 'Campeões', color: 'var(--sll-success, rgb(16 185 129))', badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300', desc: 'Compraram recentemente, com alta frequência e alto valor.', action: 'Acesso antecipado, programa VIP e pedidos de indicação.', waMsg: (f: string) => `Olá, ${f}! Você é um dos nossos clientes VIP. Temos novidades exclusivas!` },
  { key: 'Fiéis', color: 'var(--sll-b-brand)', badge: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300', desc: 'Compram com boa recorrência.', action: 'Sugira complementos (upsell/cross-sell).', waMsg: (f: string) => `Olá, ${f}! Separamos sugestões que combinam com suas últimas compras.` },
  { key: 'Novos / Potenciais', color: 'rgb(139 92 246)', badge: 'bg-violet-100 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300', desc: 'Compraram recentemente, mas ainda poucas vezes.', action: 'Pós-venda próximo e cupom para a 2ª compra.', waMsg: (f: string) => `Olá, ${f}! Obrigado pela compra recente. Preparamos um mimo para a próxima!` },
  { key: 'Em Risco', color: 'var(--sll-warning, rgb(245 158 11))', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300', desc: 'Já foram recorrentes, mas estão sumidos.', action: 'Oferta personalizada de retenção.', waMsg: (f: string) => `Olá, ${f}! Sentimos sua falta. Liberamos uma condição especial para você voltar!` },
  { key: 'Hibernando', color: 'var(--sll-text-muted)', badge: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300', desc: 'Baixa frequência e muito tempo sem comprar.', action: 'Reativação de baixo custo.', waMsg: (f: string) => `Olá, ${f}! Faz tempo desde seu último pedido. Temos novidades especiais!` },
];

const rfvMeta = (seg: string) => RFV_SEGMENTS.find((s) => s.key === seg) ?? RFV_SEGMENTS[4];
const waUrl = (c: RfvCustomer): string | null => {
  const d = String(c.phone ?? '').replace(/\D/g, '');
  if (d.length < 10) return null;
  const full = d.startsWith('55') && d.length >= 12 ? d : `55${d}`;
  return `https://wa.me/${full}?text=${encodeURIComponent(rfvMeta(c.segment).waMsg((c.name || '').trim().split(' ')[0] || 'cliente'))}`;
};

const VALID_TABS: TabKey[] = [
  'geral', 'fretes', 'pagamentos', 'descontos', 'financeiro', 'clientes', 'produtos', 'vendedores', 'uf', 'decisao', 'dicas',
];

function classifyRfvAbsolute(recencyDays: number, frequency: number): string {
  if (recencyDays <= 30 && frequency >= 4) return 'Campeões';
  if (recencyDays <= 60 && frequency >= 2) return 'Fiéis';
  if (recencyDays <= 45 && frequency === 1) return 'Novos / Potenciais';
  if (recencyDays > 60 && frequency >= 2) return 'Em Risco';
  return 'Hibernando';
}
function RfvTreemapContent(props: any) {
  const { x, y, width, height, name, count, pctRev, fill, activeSeg, onPick } = props;
  if (!name || width <= 0 || height <= 0) return null;
  const isSelected = activeSeg === name;
  const isWide = width >= 170;
  const titleSize = isWide ? 15 : 13;
  const subSize = isWide ? 13 : 11.5;
  return (
    <g onClick={() => onPick?.(name)} style={{ cursor: 'pointer' }}>
      <rect
        x={x + 1}
        y={y + 1}
        width={Math.max(0, width - 2)}
        height={Math.max(0, height - 2)}
        rx={8}
        fill={fill || 'var(--sll-text-muted)'}
        fillOpacity={activeSeg && !isSelected ? 0.35 : 0.92}
        stroke={isSelected ? 'var(--sll-text)' : '#ffffff'}
        strokeWidth={isSelected ? 2.5 : 1.5}
      />
      {width > 64 && height > 38 && (
        <>
          <text
            x={x + 12}
            y={y + 25}
            fill="#ffffff"
            stroke="none"
            fontFamily="inherit"
            fontSize={titleSize}
            fontWeight={700}
          >
            {name}
          </text>
          <text
            x={x + 12}
            y={y + 44}
            fill="#ffffff"
            fillOpacity={0.92}
            stroke="none"
            fontFamily="inherit"
            fontSize={subSize}
            fontWeight={500}
          >
            {count} cli · {pct(pctRev)} rec.
          </text>
        </>
      )}
    </g>
  );
}

type ReportsCacheEntry = {
  rep: any;
  mem: CommissionMember[];
  costsList: any[];
  taxCfg: any;
  overruns3m: BudgetOverrun3m[];
  stPay: GeoPaymentsBundle;
  updatedAt: number;
};
const REPORTS_CACHE = new Map<string, ReportsCacheEntry>();
/* bloco-b-dre-guard */
function RelatoriosPageCore() {
  // fallback defensivo para evitar ReferenceError caso o estado ainda nao tenha montado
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
  const { showMigrated: showMigrated, setShowMigrated: setIncludeLegacy } = useShowMigrated();

  const [geoView, setGeoView] = useState<GeoView>('regiao');
  const [prodSub, setProdSub] = useState<ProdSub>('abc');

  const [rfvFilter, setRfvFilter] = useState('');
  const [rfvSearch, setRfvSearch] = useState('');
  const [rfvPage, setRfvPage] = useState(1);
  const [syncingTags, setSyncingTags] = useState(false);
  const [rfvSort, setRfvSort] = useState<{ key: 'name' | 'segment' | 'uf' | 'recency_days' | 'frequency' | 'monetary' | 'rfv_code' | 'score'; dir: SortDir }>({ key: 'monetary', dir: 'desc' });
  const [rfvHelpOpen, setRfvHelpOpen] = useState(false);
  const [noahCfgOpen, setNoahCfgOpen] = useState(false);
  const [presOpen, setPresOpen] = useState(false);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const [generatingTabPdf, setGeneratingTabPdf] = useState(false);
  const [selectedTip, setSelectedTip] = useState<NoahTip | null>(null);
  const [dicasArea, setDicasArea] = useState<string>('');
  const [dicasKind, setDicasKind] = useState<string>('');
  const [dicasStatus, setDicasStatus] = useState<'ativas' | 'dispensadas'>('ativas');
  const [ruleOverrides, setRuleOverrides] = useState<Record<string, NoahRuleOverride>>({});
  useEffect(() => { setRuleOverrides(loadNoahRuleOverrides(storeId)); }, [storeId]);
  const resolvedRules = useMemo(() => resolveNoahCatalog(ruleOverrides), [ruleOverrides]);

  const [abcSearch, setAbcSearch] = useState('');
  const [abcPage, setAbcPage] = useState(1);
  const [abcSort, setAbcSort] = useState<{ key: 'revenue' | 'qty' | 'stock_qty' | 'margin_pct' | 'coverage_days'; dir: SortDir }>({ key: 'revenue', dir: 'desc' });

  // Parâmetros locais da aba Decisão (transparentes e editáveis)
  const [fixedCostMonth, setFixedCostMonth] = useState<number | null>(null);
  const [hasSavedPremises, setHasSavedPremises] = useState(false);
  const [taxRatePct, setTaxRatePct] = useState(6);
  const [budgetMonth, setBudgetMonth] = useState(50000);
  const [leadTimeDays, setLeadTimeDays] = useState(15);
  const [targetCoverDays, setTargetCoverDays] = useState(30);

  // Dicas do Noah dispensadas por loja
  const dismissKey = `sll_noah_dismissed_${storeId || 'default'}`;
  const [dismissedTips, setDismissedTips] = useState<Record<string, DismissEntry>>({});
  useEffect(() => {
    try {
      const raw = localStorage.getItem(dismissKey);
      setDismissedTips(raw ? JSON.parse(raw) : {});
    } catch {
      setDismissedTips({});
    }
  }, [dismissKey]);

  const dismissTip = (tip: NoahTip, reason: 'done' | 'later') => {
    const next: Record<string, DismissEntry> = {
      ...dismissedTips,
      [tip.id]: { reason, dismissedAt: Date.now(), valueSnapshot: tip.valueSnapshot },
    };
    setDismissedTips(next);
    try { localStorage.setItem(dismissKey, JSON.stringify(next)); } catch { /* ignora */ }
    showSuccess(reason === 'done' ? 'Boa! Dica marcada como feita (silenciada por 30d).' : 'Dica ocultada por 30d (volta se mudar > 20%).');
  };

  const resetDismissed = () => {
    setDismissedTips({});
    try { localStorage.removeItem(dismissKey); } catch { /* ignora */ }
    showSuccess('Todas as dicas do Noah voltaram a aparecer.');
  };

  const [members, setMembers] = useState<CommissionMember[]>([]);
  const [data, setData] = useState<Reports360Data>(EMPTY_REPORTS_360);
  const [budgetOverruns3m, setBudgetOverruns3m] = useState<BudgetOverrun3m[]>([]);
  const [geoPayments, setGeoPayments] = useState<GeoPaymentsBundle>({ geral: null, by_region: {}, by_state: {}, by_city: {} });
  const [ufTabView, setUfTabView] = useState<'geral' | 'regiao' | 'estado' | 'cidade'>('estado');
  const [ufSearch, setUfSearch] = useState('');
  const [ufChartModal, setUfChartModal] = useState<'revenue' | 'avg_shipping' | null>(null);
  const [generatingGeoPdf, setGeneratingGeoPdf] = useState(false);
  const [loading, setLoading] = useState(true);
  const relReqRef = useRef(0);
  const prevStoreIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (prevStoreIdRef.current !== storeId) {
      prevStoreIdRef.current = storeId ?? null;
      relReqRef.current += 1;
      setLoading(true);
    }
  }, [storeId]);

  const range = useMemo(() => periodRange(period), [period]);

  const load = useCallback(async () => {
    if (lojaLoading) return;
    if (!storeId) { setLoading(false); return; }
    const reqId = ++relReqRef.current;
    const cacheKey = JSON.stringify([
      storeId, range.from ?? null, range.to ?? null,
      channel, stateUf, payment, seller, showMigrated,
    ]);
    const cached = REPORTS_CACHE.get(cacheKey);
    if (cached) {
      setData(cached.rep);
      setMembers(cached.mem);
      setGeoPayments(cached.stPay);
      setBudgetOverruns3m(cached.overruns3m);
      const cachedCosts = cached.costsList.filter((c: any) => c.ativo).reduce((a: number, b: any) => a + b.valor_previsto, 0);
      if (cachedCosts > 0 || (cached.taxCfg && cached.taxCfg.aliquota_imposto_pct > 0)) {
        if (cachedCosts > 0) setFixedCostMonth(cachedCosts);
        if (cached.taxCfg && cached.taxCfg.aliquota_imposto_pct > 0) setTaxRatePct(cached.taxCfg.aliquota_imposto_pct);
        setHasSavedPremises(true);
      }
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const [rep, mem, costsList, taxCfg, overruns3m, stPay] = await Promise.all([
        getReports360(storeId, {
          from: range.from ?? null, to: range.to ?? null,
          channel, state: stateUf, payment, seller, showMigrated,
        }),
        listCommissionMembers(storeId).catch(() => [] as CommissionMember[]),
        listCostBudgets(storeId).catch(() => []),
        getTaxSettings(storeId).catch(() => null),
        loadBudgetOverruns3m(storeId).catch(() => [] as BudgetOverrun3m[]),
        getGeoPaymentsBundle(storeId, {
          from: range.from ?? null, to: range.to ?? null,
          channel, state: stateUf, payment, seller, showMigrated,
        }).catch(() => ({ geral: null, by_region: {}, by_state: {}, by_city: {} } as GeoPaymentsBundle)),
      ]);
      REPORTS_CACHE.set(cacheKey, { rep, mem, costsList, taxCfg, overruns3m, stPay, updatedAt: Date.now() });
      if (reqId !== relReqRef.current) return;
      setData(rep);
      setMembers(mem);
      setGeoPayments(stPay);
      setBudgetOverruns3m(overruns3m);
      const activeCosts = costsList.filter((c) => c.ativo).reduce((a, b) => a + b.valor_previsto, 0);
      if (activeCosts > 0) setFixedCostMonth(activeCosts);
      if (taxCfg && taxCfg.aliquota_imposto_pct > 0) setTaxRatePct(taxCfg.aliquota_imposto_pct);
      setHasSavedPremises(activeCosts > 0);
    } catch (e) {
      if (reqId === relReqRef.current) showError((e as Error).message || 'Erro ao carregar relatórios.');
    } finally {
      if (reqId === relReqRef.current) setLoading(false);
    }
  }, [storeId, lojaLoading, range.from, range.to, channel, stateUf, payment, seller, showMigrated]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const k = data.kpis;
  const sub = data.shipping_subsidy;
  const bf = data.boleto_funnel;
  const isp = data.interest_split;
  const disc = data.discounts_summary;
  const ss = data.stock_summary;
  const fin = data.finance.summary;
  const cm = data.customers_metrics;

  const periodBase = showMigrated ? 'Histórico acumulado (incl. migrado)' : (period.preset === '30' && (k.period_days === 31 || k.period_days === 30) ? `Últimos 30d (${k.period_days}d incl. hoje)` : `Período ${k.period_days || 30}d`);
  const hasPlaceholderStock = ss.total_stock_value >= 300000 && k.revenue < 50000;

  const rfvScore = (r: RfvCustomer) => Math.round(((Number(r.r_score) + Number(r.f_score) + Number(r.m_score)) / 15) * 100);
  const rfvCodeNum = (r: RfvCustomer) => Number(r.r_score) * 100 + Number(r.f_score) * 10 + Number(r.m_score);

  const handleSyncTags = async () => {
    if (!storeId) return;
    setSyncingTags(true);
    try {
      const res = await syncRfvTags(storeId, showMigrated);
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

  const rfvNormalized = useMemo(
    () =>
      data.rfv.map((r) => ({
        ...r,
        segment: classifyRfvAbsolute(Number(r.recency_days || 0), Number(r.frequency || 0)),
      })),
    [data.rfv],
  );

  const rfvSummary = useMemo(() => {
    const map = new Map<string, { segment: string; count: number; orders: number; monetary: number; color: string }>();
    for (const s of RFV_SEGMENTS) map.set(s.key, { segment: s.key, count: 0, orders: 0, monetary: 0, color: s.color });
    for (const r of rfvNormalized) {
      const meta = rfvMeta(r.segment);
      const cur = map.get(r.segment) ?? { segment: r.segment, count: 0, orders: 0, monetary: 0, color: meta.color };
      cur.count += 1;
      cur.orders += Math.max(1, Number(r.frequency || 0));
      cur.monetary += Number(r.monetary || 0);
      map.set(r.segment, cur);
    }
    return Array.from(map.values()).map((s) => ({
      ...s,
      pctCli: rfvTotalCustomers > 0 ? (s.count / rfvTotalCustomers) * 100 : 0,
      pctRev: rfvTotalMonetary > 0 ? (s.monetary / rfvTotalMonetary) * 100 : 0,
      ticket: s.orders > 0 ? s.monetary / s.orders : 0,
      ltv: s.count > 0 ? s.monetary / s.count : 0,
    }));
  }, [rfvNormalized, rfvTotalCustomers, rfvTotalMonetary]);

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
    const r = [
      { score: '0–30d', count: 0 }, { score: '31–60d', count: 0 },
      { score: '61–90d', count: 0 }, { score: '91–180d', count: 0 }, { score: '180d+', count: 0 },
    ];
    const f = [
      { score: '1×', count: 0 }, { score: '2×', count: 0 },
      { score: '3–4×', count: 0 }, { score: '5–9×', count: 0 }, { score: '10×+', count: 0 },
    ];
    const v = [
      { score: '<200', count: 0 }, { score: '200–499', count: 0 },
      { score: '500–999', count: 0 }, { score: '1k–2,5k', count: 0 }, { score: '2,5k+', count: 0 },
    ];
    for (const row of rfvNormalized) {
      const rec = Number(row.recency_days || 0);
      r[rec <= 30 ? 0 : rec <= 60 ? 1 : rec <= 90 ? 2 : rec <= 180 ? 3 : 4].count += 1;
      const fr = Number(row.frequency || 0);
      f[fr <= 1 ? 0 : fr === 2 ? 1 : fr <= 4 ? 2 : fr <= 9 ? 3 : 4].count += 1;
      const mon = Number(row.monetary || 0);
      v[mon < 200 ? 0 : mon < 500 ? 1 : mon < 1000 ? 2 : mon < 2500 ? 3 : 4].count += 1;
    }
    return { r, f, v };
  }, [rfvNormalized]);

  const filteredRfv = useMemo(() => {
    const q = rfvSearch.trim().toLowerCase();
    const list = rfvNormalized.filter((r) => (!rfvFilter || r.segment === rfvFilter) && (!q || r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q) || r.uf.toLowerCase().includes(q)));
    list.sort((a, b) => {
      if (rfvSort.key === 'score') return rfvSort.dir === 'asc' ? rfvScore(a) - rfvScore(b) : rfvScore(b) - rfvScore(a);
      if (rfvSort.key === 'rfv_code') return rfvSort.dir === 'asc' ? rfvCodeNum(a) - rfvCodeNum(b) : rfvCodeNum(b) - rfvCodeNum(a);
      const av = a[rfvSort.key]; const bv = b[rfvSort.key];
      if (typeof av === 'string' && typeof bv === 'string') return rfvSort.dir === 'asc' ? av.localeCompare(bv, 'pt-BR') : bv.localeCompare(av, 'pt-BR');
      return rfvSort.dir === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
    });
    return list;
  }, [rfvNormalized, rfvFilter, rfvSearch, rfvSort]);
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
  /* SLL_DRE_SAFE_GUARD */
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
    const hasFixedCost = typeof fixedCostMonth === 'number' && fixedCostMonth > 0;
  const effectiveFixedCostMonth = (typeof fixedCostMonth === "number" && fixedCostMonth > 0) ? (fixedCostMonth ?? 0) : 0;
  const opExpenses = Number(((effectiveFixedCostMonth / 30) * Math.max(1, k.period_days || 30)).toFixed(2));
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
    if (showMigrated) return [];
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
  }, [data.abc_curve, k.period_days, leadTimeDays, targetCoverDays, showMigrated]);

  const forecastSeries = useMemo(() => {
    if (showMigrated) return [];
    const base = data.daily_series.slice(-14);
    const avg = base.length > 0 ? base.reduce((a, b) => a + Number(b.revenue || 0), 0) / base.length : 0;
    return [7, 14, 21, 30].map((d) => ({
      horizon: `+${d}d`,
      pessimista: Math.round(avg * d * 0.85),
      base: Math.round(avg * d),
      otimista: Math.round(avg * d * 1.15),
    }));
  }, [data.daily_series, showMigrated]);

  // === DICAS DO NOAH (CATÁLOGO DE 33 REGRAS) ===
  const noahBundle = useMemo(
    () =>
      buildNoahInsightsBundle({
        data,
        showMigrated,
        periodDays: k.period_days || 30,
        taxRatePct,
        fixedCostMonth,
        leadTimeDays,
        paymentPieData,
        sellerSummary,
        rfvSummary,
        hasPlaceholderStock,
        budgetOverruns3m,
        overrides: ruleOverrides,
        dismissed: dismissedTips,
        goTab: setTab,
        goProdSub: setProdSub,
        goCompras: () => navigate('/dashboard/modules/gestor/compras'),
      }),
    [data, showMigrated, k.period_days, taxRatePct, fixedCostMonth, leadTimeDays, paymentPieData, sellerSummary, rfvSummary, hasPlaceholderStock, budgetOverruns3m, ruleOverrides, dismissedTips, navigate],
  );

  const tipsByTab = noahBundle.byTab;

  // Tabela completa de parcelas 1x a 12x (somente cartão)
  const installmentsFull = useMemo(() => {
    const map = new Map<number, { orders: number; total: number; fees: number; interest: number }>();
    for (const row of data.installments_dist) {
      map.set(Number(row.installments), {
        orders: Number(row.orders || 0),
        total: Number(row.total || 0),
        fees: Number(row.fees || 0),
        interest: Number(row.interest || 0),
      });
    }
    const totalOrders = Array.from(map.values()).reduce((a, b) => a + b.orders, 0);
    const rows = Array.from({ length: 12 }, (_, idx) => {
      const n = idx + 1;
      const cur = map.get(n) ?? { orders: 0, total: 0, fees: 0, interest: 0 };
      return {
        installments: n,
        orders: cur.orders,
        pctOrders: totalOrders > 0 ? (cur.orders / totalOrders) * 100 : 0,
        total: cur.total,
        avgTicket: cur.orders > 0 ? cur.total / cur.orders : 0,
        fees: cur.fees,
        interest: cur.interest,
        netRevenue: cur.total - cur.fees - cur.interest,
      };
    });
    const totals = rows.reduce(
      (a, r) => ({
        orders: a.orders + r.orders,
        total: a.total + r.total,
        fees: a.fees + r.fees,
        interest: a.interest + r.interest,
        netRevenue: a.netRevenue + r.netRevenue,
      }),
      { orders: 0, total: 0, fees: 0, interest: 0, netRevenue: 0 },
    );
    const cardMethod = paymentPieData.find((p) => /cr[eé]dito/i.test(p.method));
    const missingOrders = cardMethod ? Math.max(0, cardMethod.orders - totals.orders) : 0;
    const missingTotal = cardMethod ? Math.max(0, Number((cardMethod.total - totals.total).toFixed(2))) : 0;
    const missingRow =
      missingOrders > 0 || missingTotal > 0.01
        ? {
            label: 'Sem parcela informada',
            orders: missingOrders,
            pctOrders: cardMethod && cardMethod.orders > 0 ? (missingOrders / cardMethod.orders) * 100 : 0,
            total: missingTotal,
            avgTicket: missingOrders > 0 ? missingTotal / missingOrders : 0,
            fees: 0,
            interest: 0,
            netRevenue: missingTotal,
          }
        : null;
    const grandTotals = {
      orders: totals.orders + (missingRow?.orders ?? 0),
      total: totals.total + (missingRow?.total ?? 0),
      fees: totals.fees,
      interest: totals.interest,
      netRevenue: totals.netRevenue + (missingRow?.netRevenue ?? 0),
    };
    return { rows, totals, missingRow, grandTotals, cardMethodOrders: cardMethod?.orders ?? 0, cardMethodTotal: cardMethod?.total ?? 0 };
  }, [data.installments_dist, paymentPieData]);

  const activeFiltersList = useMemo(() => {
    const f: string[] = [];
    if (channel) f.push(`Canal: ${channel}`);
    if (stateUf) f.push(`UF: ${stateUf}`);
    if (payment) f.push(`Pagamento: ${payment}`);
    if (seller) f.push(`Vendedor: ${sellerNames[seller] || seller}`);
    return f;
  }, [channel, stateUf, payment, seller, sellerNames]);

  const fmtBrDate = (iso: string) => {
    const m = String(iso || '').match(/(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
  };
  const periodLabel = range.from && range.to ? `${fmtBrDate(range.from)} a ${fmtBrDate(range.to)}` : `Últimos ${k.period_days || 30}d`;

  const scopeBase: Omit<ExportScopeMeta, 'tabela' | 'totalRegistros'> = useMemo(
    () => ({
      aba: tab,
      periodo: periodLabel,
      filtros: activeFiltersList,
      showMigrated,
    }),
    [tab, periodLabel, activeFiltersList, showMigrated],
  );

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
    { key: 'vendedores', label: 'Vendedores', icon: Users },
    { key: 'uf', label: 'UF', icon: MapPin },
    { key: 'dicas', label: 'Dicas do Noah (' + (noahBundle.allActive.length || (noahBundle.all?.length ?? 0)) + ')', icon: Sparkles },
  ];

  const buildActiveTabSnapshot = (): {
    tabLabel: string;
    kpis: PdfKpiItem[];
    charts: PdfChartBlock[];
    tables: PdfTableBlock[];
    tips: NoahTip[];
  } => {
    const tabLabel = tabs.find((t) => t.key === tab)?.label || tab;
    const tips = tab === 'dicas' ? noahBundle.allActive : (tipsByTab as any)[tab] ?? tipsByTab.geral;
    const dPct = (cur: number, prev: number) =>
      k.has_comparison && prev > 0 ? `${cur >= prev ? '+' : ''}${(((cur - prev) / prev) * 100).toFixed(1)}% vs ant.` : undefined;

    if (tab === 'pagamentos') {
      return {
        tabLabel,
        tips,
        kpis: [
          { label: 'Boletos Emitidos', value: String(bf.issued), sub: `Conv.: ${pct(boletoConv)}` },
          { label: 'Pagos / Venc. / Canc.', value: `${bf.paid} / ${bf.expired} / ${bf.canceled}`, sub: `Em aberto: ${bf.pending} (${brl(bf.pending_amount)})` },
          { label: 'Sem Juros', value: brl(isp.no_interest_total), sub: `${isp.no_interest_count} pag.` },
          { label: 'Com Juros', value: brl(isp.with_interest_total), sub: `Juros: ${brl(isp.total_interest)}` },
        ],
        charts: [
          {
            title: 'Formas de Pagamento (Receita)',
            items: paymentPieData.map((p) => ({ label: p.method, value: Number(p.total || 0), color: '#0284c7' })),
            formatValue: brl,
          },
          {
            title: 'Parcelamento Cartão (1× a 12×)',
            items: installmentsFull.rows.map((r) => ({ label: `${r.installments}×`, value: r.total, color: '#f97316' })),
            formatValue: brl,
          },
        ],
        tables: [
          {
            title: 'Formas de Pagamento',
            columns: [
              { key: 'Forma', label: 'Forma' },
              { key: 'Pedidos', label: 'Pedidos', align: 'right' },
              { key: 'Ticket', label: 'Ticket Médio', align: 'right' },
              { key: 'Pct', label: '% Receita', align: 'right' },
              { key: 'Receita', label: 'Receita', align: 'right' },
            ],
            rows: paymentPieData.map((p) => ({
              Forma: p.method,
              Pedidos: p.orders,
              Ticket: brl(p.avg_ticket),
              Pct: pct(p.pct),
              Receita: brl(p.total),
            })),
          },
          {
            title: 'Sem Juros × Com Juros',
            columns: [
              { key: 'Modalidade', label: 'Modalidade' },
              { key: 'Pagamentos', label: 'Pagamentos', align: 'right' },
              { key: 'Total', label: 'Total', align: 'right' },
              { key: 'Juros', label: 'Juros', align: 'right' },
            ],
            rows: [
              { Modalidade: 'Sem Juros', Pagamentos: isp.no_interest_count, Total: brl(isp.no_interest_total), Juros: brl(0) },
              { Modalidade: 'Com Juros', Pagamentos: isp.with_interest_count, Total: brl(isp.with_interest_total), Juros: brl(isp.total_interest) },
            ],
          },
          {
            title: 'Parcelas 1× a 12× (Cartão)',
            columns: [
              { key: 'Parcela', label: 'Parcela' },
              { key: 'Pedidos', label: 'Pedidos', align: 'right' },
              { key: 'Pct', label: '% Ped.', align: 'right' },
              { key: 'Bruto', label: 'Valor Bruto', align: 'right' },
              { key: 'Ticket', label: 'Ticket', align: 'right' },
              { key: 'Taxas', label: 'Juros/Taxas', align: 'right' },
              { key: 'Liquido', label: 'Receita Líq.', align: 'right' },
            ],
            rows: installmentsFull.rows.map((r) => ({
              Parcela: `${r.installments}×`,
              Pedidos: r.orders,
              Pct: pct(r.pctOrders),
              Bruto: brl(r.total),
              Ticket: r.orders > 0 ? brl(r.avgTicket) : '—',
              Taxas: brl(r.fees + r.interest),
              Liquido: brl(r.netRevenue),
            })),
          },
          {
            title: 'Funil de Boletos',
            columns: [
              { key: 'Status', label: 'Status' },
              { key: 'Quantidade', label: 'Qtd.', align: 'right' },
              { key: 'Observacao', label: 'Observação' },
            ],
            rows: [
              { Status: 'Emitidos', Quantidade: bf.issued, Observacao: `Conversão: ${pct(boletoConv)}` },
              { Status: 'Pagos', Quantidade: bf.paid, Observacao: 'Liquidados' },
              { Status: 'Vencidos', Quantidade: bf.expired, Observacao: 'Expirados' },
              { Status: 'Cancelados', Quantidade: bf.canceled, Observacao: 'Cancelados' },
              { Status: 'Em aberto', Quantidade: bf.pending, Observacao: brl(bf.pending_amount) },
            ],
          },
        ],
      };
    }

    if (tab === 'uf') {
      const totRev = data.by_state.reduce((a, b) => a + Number(b.revenue || 0), 0);
      const mapGeo = (list: GeoShippingRow[]) =>
        list.map((g) => ({
          Local: g.label === 'NI' ? 'Não informado' : g.label,
          Pedidos: g.orders,
          Pct: totRev > 0 ? pct((Number(g.revenue || 0) / totRev) * 100) : '0%',
          Receita: brl(g.revenue),
          Ticket: brl(g.avg_ticket),
          FreteMed: g.avg_shipping != null ? brl(g.avg_shipping) : '—',
        }));
      const cols = [
        { key: 'Local', label: 'Local' },
        { key: 'Pedidos', label: 'Pedidos', align: 'right' as const },
        { key: 'Pct', label: '% Rec.', align: 'right' as const },
        { key: 'Receita', label: 'Receita', align: 'right' as const },
        { key: 'Ticket', label: 'Ticket Médio', align: 'right' as const },
        { key: 'FreteMed', label: 'Frete Médio', align: 'right' as const },
      ];
      return {
        tabLabel,
        tips,
        kpis: [
          { label: 'Pedidos Válidos', value: String(k.orders_count), sub: `Cobertura UF: ${pct(k.uf_coverage_pct)}` },
          { label: 'Receita Total', value: brl(totRev) },
          { label: 'Ticket Médio', value: brl(k.avg_ticket) },
          { label: 'Frete Médio', value: k.avg_shipping != null ? brl(k.avg_shipping) : '—', sub: `Total: ${brl(k.shipping_total)}` },
        ],
        charts: [
          { title: 'Receita por Região', items: data.by_region.map((r) => ({ label: r.label, value: Number(r.revenue || 0), color: '#0284c7' })), formatValue: brl },
          { title: 'Receita por UF', items: data.by_state.slice(0, 12).map((s) => ({ label: s.label === 'NI' ? 'Não inf.' : s.label, value: Number(s.revenue || 0), color: '#10b981' })), formatValue: brl },
        ],
        tables: [
          { title: 'Regiões', columns: cols, rows: mapGeo(data.by_region) },
          { title: 'Estados (UF)', columns: cols, rows: mapGeo(data.by_state) },
          { title: 'Cidades', columns: cols, rows: mapGeo(data.by_city) },
        ],
      };
    }

    if (tab === 'produtos') {
      return {
        tabLabel,
        tips,
        kpis: [
          { label: 'Valor em Estoque', value: brl(ss.total_stock_value), sub: `${ss.positive_skus} itens positivos` },
          { label: 'Encalhados (60d+)', value: String(data.dead_stock.length) },
          { label: 'Estoque Negativo', value: String(ss.negative_skus) },
          { label: 'itens na Curva ABC', value: String(data.abc_curve.length) },
        ],
        charts: [
          { title: 'Top 10 Produtos por Receita', items: data.abc_curve.slice(0, 10).map((i) => ({ label: i.name, value: i.revenue, color: '#0284c7' })), formatValue: brl },
        ],
        tables: [
          {
            title: 'Curva ABC Completa',
            columns: [
              { key: 'Classe', label: 'Cl.' }, { key: 'SKU', label: 'SKU' }, { key: 'Produto', label: 'Produto' },
              { key: 'Estoque', label: 'Est.', align: 'right' }, { key: 'Qtd', label: 'Qtd.', align: 'right' },
              { key: 'Receita', label: 'Receita', align: 'right' }, { key: 'Margem', label: 'Margem', align: 'right' },
            ],
            rows: data.abc_curve.map((i) => ({
              Classe: i.abc_class, SKU: i.sku, Produto: i.name, Estoque: i.stock_qty, Qtd: i.qty,
              Receita: brl(i.revenue), Margem: i.margin_pct != null ? pct(i.margin_pct) : 'sem custo',
            })),
          },
          {
            title: 'Encalhados (60d+)',
            columns: [
              { key: 'SKU', label: 'SKU' }, { key: 'Produto', label: 'Produto' },
              { key: 'Estoque', label: 'Est.', align: 'right' }, { key: 'Valor', label: 'Custo Parado', align: 'right' },
            ],
            rows: data.dead_stock.map((d) => ({ SKU: d.sku, Produto: d.name, Estoque: d.stock_qty, Valor: brl(d.stock_value) })),
          },
        ],
      };
    }

    if (tab === 'decisao') {
      const dreRows = [
        { Linha: 'Receita Bruta', Valor: brl(dre.grossRevenue) },
        { Linha: '(-) Descontos', Valor: brl(-dre.discounts) },
        { Linha: '(=) Receita Líquida', Valor: brl(dre.netRevenue) },
        { Linha: `(-) Impostos (${pct(taxRatePct)})`, Valor: brl(-dre.taxes) },
        { Linha: '(-) CMV', Valor: brl(-dre.cmv) },
        { Linha: '(-) Fretes', Valor: brl(-dre.shipping) },
        { Linha: '(-) Taxas', Valor: brl(-dre.fees) },
        { Linha: '(=) Margem de Contribuição', Valor: `${brl(dre.contributionMargin)} (${pct(dre.contributionPct * 100)})` },
        { Linha: `(-) Despesas Fixas (${k.period_days}d)`, Valor: brl(-dre.opExpenses) },
        { Linha: '(=) Resultado Operacional', Valor: brl(dre.ebit) },
        { Linha: 'Ponto de Equilíbrio Mensal', Valor: dre.breakeven ? brl(dre.breakeven) : '—' },
      ];
      return {
        tabLabel,
        tips,
        kpis: [
          { label: 'Receita Líquida', value: brl(dre.netRevenue) },
          { label: 'Margem de Contribuição', value: pct(dre.contributionPct * 100), sub: brl(dre.contributionMargin) },
          { label: 'Resultado Operacional', value: brl(dre.ebit) },
          { label: 'Ponto de Equilíbrio', value: dre.breakeven ? brl(dre.breakeven) : 'Indisponível' },
        ],
        charts: [
          { title: 'Projeção de Fluxo (30/60/90d — Líquido)', items: cashProjection.rows.map((r) => ({ label: r.horizon, value: r.net, color: r.net >= 0 ? '#10b981' : '#ef4444' })), formatValue: brl },
        ],
        tables: [
          { title: 'DRE Gerencial do Período', columns: [{ key: 'Linha', label: 'Linha' }, { key: 'Valor', label: 'Valor', align: 'right' }], rows: dreRows },
          {
            title: 'Sugestão de Compra',
            columns: [
              { key: 'Produto', label: 'Produto' }, { key: 'Estoque', label: 'Est.', align: 'right' },
              { key: 'Sugestao', label: 'Sugestão', align: 'right' }, { key: 'CustoEst', label: 'Custo Est.', align: 'right' },
            ],
            rows: purchaseSuggestions.map((p) => ({
              Produto: p.name, Estoque: p.stock_qty, Sugestao: `${p.suggestedQty} un`, CustoEst: p.estCost != null ? brl(p.estCost) : 'sem custo',
            })),
          },
        ],
      };
    }

    // Demais abas (Visão Geral, Fretes, Descontos, Financeiro, Clientes, Vendedores, Dicas)
    return {
      tabLabel,
      tips,
      kpis: [
        { label: 'Pedidos Válidos', value: k.orders_count.toLocaleString('pt-BR'), delta: dPct(k.orders_count, k.prev_orders_count) },
        { label: 'Receita', value: brl(k.revenue), delta: dPct(k.revenue, k.prev_revenue) },
        { label: 'Ticket Médio', value: brl(k.avg_ticket), delta: dPct(k.avg_ticket, k.prev_avg_ticket) },
        { label: 'Lucro Líquido', value: brl(k.net_profit), delta: dPct(k.net_profit, k.prev_net_profit) },
      ],
      charts: [
        { title: 'Receita por Canal', items: data.channels.map((c) => ({ label: c.channel, value: Number(c.total || 0), color: '#0284c7' })), formatValue: brl },
      ],
      tables: [
        {
          title: 'Canais de Venda',
          columns: [
            { key: 'Canal', label: 'Canal' }, { key: 'Pedidos', label: 'Pedidos', align: 'right' },
            { key: 'Ticket', label: 'Ticket', align: 'right' }, { key: 'Receita', label: 'Receita', align: 'right' },
          ],
          rows: data.channels.map((c) => ({ Canal: c.channel, Pedidos: c.orders, Ticket: brl(c.avg_ticket), Receita: brl(c.total) })),
        },
        ...(tab === 'fretes'
          ? [{
              title: 'Modalidades / Transportadoras',
              columns: [{ key: 'Modalidade', label: 'Modalidade' }, { key: 'Envios', label: 'Envios', align: 'right' as const }, { key: 'Pct', label: '% Frete', align: 'right' as const }],
              rows: data.shipping_by_provider.map((sp) => ({ Modalidade: sp.provider, Envios: sp.orders, Pct: pct(sp.shipping_pct) })),
            }]
          : []),
        ...(tab === 'financeiro'
          ? [{
              title: 'Aging Financeiro',
              columns: [{ key: 'Faixa', label: 'Faixa' }, { key: 'RecQtd', label: 'Rec. Qtd', align: 'right' as const }, { key: 'RecVal', label: 'Rec. R$', align: 'right' as const }, { key: 'PagVal', label: 'Pag. R$', align: 'right' as const }],
              rows: data.finance.aging.map((a) => ({ Faixa: a.bucket, RecQtd: a.rec_count, RecVal: brl(a.rec_amount), PagVal: brl(a.pay_amount) })),
            }]
          : []),
        ...(tab === 'clientes'
          ? [{
              title: 'Segmentos RFV',
              columns: [{ key: 'Segmento', label: 'Segmento' }, { key: 'Clientes', label: 'Cli.', align: 'right' as const }, { key: 'Receita', label: 'Receita', align: 'right' as const }, { key: 'LTV', label: 'LTV', align: 'right' as const }],
              rows: rfvSummary.map((s) => ({ Segmento: s.segment, Clientes: s.count, Receita: brl(s.monetary), LTV: brl(s.ltv) })),
            }]
          : []),
        ...(tab === 'vendedores'
          ? [{
              title: 'Ranking de Vendedores',
              columns: [{ key: 'Vendedor', label: 'Vendedor' }, { key: 'Pedidos', label: 'Pedidos', align: 'right' as const }, { key: 'Receita', label: 'Receita', align: 'right' as const }],
              rows: sellerSummary.map((s) => ({ Vendedor: s.name, Pedidos: s.orders, Receita: brl(s.revenue) })),
            }]
          : []),
      ],
    };
  };

  const tabNoahContext: Record<TabKey, string> = {
    geral: 'Resumo da operação',
    decisao: 'Lucro, DRE e equilíbrio',
    fretes: 'Frete e entregas',
    pagamentos: 'Taxas, parcelas e Pix',
    descontos: 'Descontos e ticket',
    financeiro: 'Caixa e inadimplência',
    clientes: 'Retenção e clientes RFV',
    produtos: 'Curva ABC e estoque',
    vendedores: 'Ranking e comissões',
    uf: 'Vendas por região e UF',
    dicas: 'Todas as recomendações',
  };

  const renderTipsStrip = (list: NoahTip[], _cols?: string) => (
    <div className="space-y-3">
      {storeId && <ShippingSavingsCard storeId={storeId} days={30} />}
      <NoahCompactStrip
        tips={list}
        totalCount={noahBundle.allActive.length}
        onSelectTip={(t) => setSelectedTip(t)}
        contextLabel={tabNoahContext[tab]}
        onViewAll={() => setTab('dicas')}
      />
    </div>
  );

  return (
    <div className="space-y-5 pb-24">
            <div className="space-y-3">
        <SllPageHeader
          className="mb-0"
          title="Relatórios 360°"
          subtitle=""
        />
        <div className="flex flex-wrap items-center gap-2 print:hidden">
                    <button type="button" onClick={() => setNoahCfgOpen(true)} className={sllBtnGhost}><HelpCircle size={15} /> Regras do Noah ({resolvedRules.filter((r) => r.enabled).length}/34)</button>
          {Object.keys(dismissedTips).length > 0 && (
            <button type="button" onClick={resetDismissed} className={sllBtnGhost}>
              Mostrar dicas ({Object.keys(dismissedTips).length})
            </button>
          )}
          <button type="button" onClick={() => void load()} disabled={loading} className={sllBtnGhost}>
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
          <button type="button" onClick={() => setPresOpen(true)} disabled={loading} className={sllBtnGhost}><Presentation size={15} /> Gerar apresentação</button>
          <button type="button" onClick={() => setPdfPreviewOpen(true)} disabled={loading} className={sllBtnGhost}>
            <Printer size={15} /> PDF da aba
          </button>
          <button type="button" onClick={() => {
            exportWorkbookWithScope(
              `relatorios-360-${tab}-${period.preset}`,
              [
                { name: 'KPIs', rows: [k as any] },
                { name: 'Canais', rows: data.channels as any[] },
                { name: 'Pagamentos', rows: paymentPieData as any[] },
                { name: 'Parcelas_1a12', rows: installmentsFull.rows as any[] },
                { name: 'Fretes_Regiao', rows: data.by_region as any[] },
                { name: 'Aging', rows: data.finance.aging as any[] },
                { name: 'Curva_ABC', rows: data.abc_curve as any[] },
                { name: 'RFV', rows: data.rfv as any[] },
                { name: 'DRE_Periodo', rows: [{ Receita_Bruta: dre.grossRevenue, Descontos: dre.discounts, Receita_Liquida: dre.netRevenue, Impostos: dre.taxes, CMV: dre.cmv, Fretes: dre.shipping, Taxas: dre.fees, Margem_Contribuicao: dre.contributionMargin, Despesas_Fixas: dre.opExpenses, Resultado_Operacional: dre.ebit, Ponto_Equilibrio_Mensal: dre.breakeven ?? 0 }] },
                { name: 'Fluxo_Projetado', rows: cashProjection.rows as any[] },
                { name: 'Previsao_Vendas', rows: forecastSeries as any[] },
                { name: 'Sugestao_Compra', rows: purchaseSuggestions as any[] },
              ],
              { ...scopeBase, totalRegistros: k.orders_count },
            );
            showSuccess('Excel completo exportado com aba Escopo.');
          }} disabled={loading} className={sllBtnPrimary}>
            <Download size={15} /> Exportar Excel
          </button>
        </div>
      </div>

      <SllFilterBar>
        {showMigrated ? (
          <div
            className="flex flex-wrap items-center gap-2"
            title="Filtro de período desabilitado enquanto o histórico migrado (acumulado) estiver ativo"
          >
            <div className="pointer-events-none select-none opacity-45 grayscale">
              <SllPeriodFilter value={period} onChange={setPeriod} />
            </div>
            <span className="rounded-lg border border-amber-300/70 bg-amber-50/70 px-2.5 py-1 text-[11px] font-semibold text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-300">
              Histórico acumulado (filtro suspenso)
            </span>
          </div>
        ) : (
          <SllPeriodFilter value={period} onChange={setPeriod} />
        )}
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

      

      <div className="flex flex-wrap gap-2 border-b border-[color:var(--sll-b-card-bd)] pb-3">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button key={t.key} type="button" onClick={() => setTab(t.key)} className={cn('inline-flex cursor-pointer items-center gap-1.5 shrink-0 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition', active ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm' : 'border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] text-[color:var(--sll-text)] hover:border-[color:var(--sll-b-brand)]')}>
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
                <div className={cardCls}><p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]"><span>Quantas vendas — pedidos</span><KpiHint text="Total de pedidos válidos (sem cancelados) no período e filtros selecionados." /></p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight tabular-nums">{k.orders_count.toLocaleString('pt-BR')}</p>{k.has_comparison && deltaBadge(k.orders_count, k.prev_orders_count, false, k.orders_count, k.prev_orders_count)}<div className="mt-2"><BaseBadge source={periodBase} n={k.orders_count} showMigrated={showMigrated} /></div></div>
                <div className={cardCls}><p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]"><span>Quanto entrou — receita</span><KpiHint text="Soma do valor dos pedidos válidos no período selecionado." /></p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight tabular-nums">{brl(k.revenue)}</p>{k.has_comparison && deltaBadge(k.revenue, k.prev_revenue, false, k.orders_count, k.prev_orders_count)}<div className="mt-2"><BaseBadge source={periodBase} n={k.orders_count} showMigrated={showMigrated} /></div></div>
                <div className={cardCls}><p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]"><span>Média por venda — ticket médio</span><KpiHint text="Receita dividida pela quantidade de pedidos válidos no período." /></p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight tabular-nums">{k.orders_count > 0 ? brl(k.avg_ticket) : '—'}</p>{k.has_comparison && deltaBadge(k.avg_ticket, k.prev_avg_ticket, false, k.orders_count, k.prev_orders_count)}<div className="mt-2"><BaseBadge source={periodBase} n={k.orders_count} showMigrated={showMigrated} /></div></div>
                <div className={cardCls}><p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]"><span>Pedidos cancelados — taxa</span><KpiHint text="Percentual de pedidos cancelados sobre o total de pedidos gerados no período." /></p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight tabular-nums">{pct(k.cancel_rate)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{k.canceled_count} cancelado(s)</p>{k.has_comparison && deltaBadge(k.cancel_rate, k.prev_cancel_rate, true, k.orders_count + k.canceled_count, k.prev_orders_count)}</div>
                <div className={cardCls}><p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]"><span>Lucro bruto (parcial — antes de fixos/imposto)</span><KpiHint text="Receita menos o custo dos produtos vendidos (CMV). Itens sem custo cadastrado não entram no desconto." /></p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight tabular-nums">{k.no_cost_lines > 0 && k.cost_total <= 0 ? 'Sem custo' : brl(k.gross_profit)}</p>{k.has_comparison && deltaBadge(k.gross_profit, k.prev_gross_profit, false, k.orders_count, k.prev_orders_count)}<div className="mt-2"><BaseBadge source="Receita − CMV" tone={k.no_cost_lines > 0 ? 'warn' : 'neutral'} showMigrated={showMigrated} /></div></div>
                <div className={cardCls}><p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]"><span>Lucro operacional parcial (após frete e taxas)</span><KpiHint text="Lucro bruto menos fretes e taxas de pagamento do período." /></p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight tabular-nums">{brl(k.net_profit)}</p>{k.has_comparison && deltaBadge(k.net_profit, k.prev_net_profit, false, k.orders_count, k.prev_orders_count)}<div className="mt-2"><BaseBadge source="Após frete e taxas" showMigrated={showMigrated} /></div></div>
                <div className={cardCls}><p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]"><span>Peças vendidas — unidades</span><KpiHint text="Soma da quantidade de unidades vendidas em pedidos válidos." /></p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight tabular-nums">{k.items_qty.toLocaleString('pt-BR')}</p>{k.has_comparison && deltaBadge(k.items_qty, k.prev_items_qty, false, k.orders_count, k.prev_orders_count)}</div>
                <div className={cardCls}><p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]"><span>Voltaram a comprar — recorrência</span><KpiHint text="Percentual de clientes do período que fizeram 2 ou mais pedidos." /></p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight tabular-nums">{pct(k.recurring_rate)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{k.recurring_customers} de {k.customers_count} clientes</p>{k.has_comparison && deltaBadge(k.recurring_rate, k.prev_recurring_rate, false, k.customers_count, k.prev_orders_count)}</div>
              </div>

              <div className={cardCls}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div><h3 className="flex items-center gap-2 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]"><TrendingUp size={16} className="text-[color:var(--sll-b-brand)]" /> Ritmo de Vendas Diário — Média Móvel (7d) <KpiHint text="Linha azul: quanto entrou em cada dia. Linha laranja (média móvel de 7 dias): é a média das vendas dos PERÍODO SELECIONADO, recalculada a cada dia. Ela suaviza dias muito fracos ou picos isolados para mostrar se o ritmo real da loja está subindo ou caindo." /></h3><p className="mt-0.5 text-[11px] text-[color:var(--sll-text-muted)]">Linha azul: vendas do dia. Linha laranja: média dos PERÍODO SELECIONADO (mostra se o ritmo da loja está subindo ou caindo, sem distorção de um dia atípico).</p></div>
                  <BaseBadge source={periodBase} n={k.orders_count} showMigrated={showMigrated} />
                </div>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data.daily_series}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                      <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} allowDecimals={false} />
                      <Tooltip formatter={(v: any) => brl(Number(v))} />
                      <Legend />
                      <Area type="monotone" dataKey="revenue" name="Receita" stroke="var(--sll-b-brand)" fill="var(--sll-b-brand)" fillOpacity={0.18} strokeWidth={2} />
                      <Line type="monotone" dataKey="moving_avg_7d" name="Média móvel 7d" stroke="var(--sll-warning, rgb(245 158 11))" strokeWidth={2.5} dot={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <div className="mb-3 flex items-center justify-between gap-2"><h3 className="mb-3 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Valor por Canal</h3><KpiHint text="Compara o faturamento total gerado em cada canal de venda (loja física/PDV, e-commerce, marketplaces ou lançamento manual) no período." /></div>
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
                  <div className="mb-3 flex items-center justify-between gap-2"><h3 className="mb-3 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Detalhamento por Canal</h3><KpiHint text="Mostra quantidade de pedidos válidos, ticket médio e receita acumulada por canal de venda no recorte selecionado." /></div>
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

              <div id="card-decisao-dre" className={cardCls}>
<div data-testid="bloco-b-estimativa-aviso" className="mb-3 rounded-xl border border-amber-300/70 bg-amber-50/70 px-3.5 py-2 text-[11px] font-medium text-amber-950">Estimativa de custos fixos: confira o DRE ao lado de Relatórios e cadastre custos reais em Financeiro para reconciliar lucro e prejuízo.</div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">1. DRE Completo + Ponto de Equilíbrio</h3>
                    <p className="text-[11px] text-[color:var(--sll-text-muted)]">Pergunta: quanto sobra de verdade depois de impostos, CMV, frete, taxas e custo fixo?</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 print:hidden">
                    <BaseBadge source={`${periodBase} + premissas`} n={k.orders_count} showMigrated={showMigrated} />
                    <button
                      type="button"
                      onClick={() => {
                        const dreRows = [
                          { Linha: 'Receita Bruta (c/ descontos)', Valor: dre.grossRevenue, Percentual: '100%' },
                          { Linha: '(-) Descontos concedidos', Valor: -dre.discounts, Percentual: dre.grossRevenue > 0 ? pct((dre.discounts / dre.grossRevenue) * 100) : '—' },
                          { Linha: '(=) Receita Líquida', Valor: dre.netRevenue, Percentual: '100%' },
                          { Linha: `(-) Impostos (${pct(taxRatePct)})`, Valor: -dre.taxes, Percentual: pct(taxRatePct) },
                          { Linha: '(-) CMV (custo dos produtos)', Valor: -dre.cmv, Percentual: dre.netRevenue > 0 ? pct((dre.cmv / dre.netRevenue) * 100) : '—' },
                          { Linha: '(-) Fretes cobrados/envio', Valor: -dre.shipping, Percentual: dre.netRevenue > 0 ? pct((dre.shipping / dre.netRevenue) * 100) : '—' },
                          { Linha: '(-) Taxas de pagamento', Valor: -dre.fees, Percentual: dre.netRevenue > 0 ? pct((dre.fees / dre.netRevenue) * 100) : '—' },
                          { Linha: '(=) Margem de Contribuição', Valor: dre.contributionMargin, Percentual: pct(dre.contributionPct * 100) },
                          { Linha: `(-) Despesas fixas (rateio ${k.period_days}d)`, Valor: -dre.opExpenses, Percentual: '—' },
                          { Linha: '(=) Resultado Operacional', Valor: dre.ebit, Percentual: dre.netRevenue > 0 ? pct((dre.ebit / dre.netRevenue) * 100) : '—' },
                          { Linha: 'Ponto de Equilíbrio Mensal', Valor: dre.breakeven ?? 0, Percentual: pct(dre.breakevenPct) },
                        ];
                        exportWorkbookWithScope(
                          `dre-decisao-${period.preset}`,
                          [{ name: 'DRE_Completo', rows: dreRows }],
                          { ...scopeBase, aba: 'Decisão', tabela: 'DRE Completo + Ponto de Equilíbrio', totalRegistros: dreRows.length },
                        );
                        showSuccess('DRE exportado em Excel com aba Escopo.');
                      }}
                      className={sllBtnGhost + ' !px-2.5 !py-1 !text-[11px]'}
                    >
                      <FileSpreadsheet size={13} /> Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => printElementPdf('card-decisao-dre', 'DRE Completo + Ponto de Equilíbrio', formatScopeLine({ ...scopeBase, aba: 'Decisão', tabela: 'DRE Completo', totalRegistros: k.orders_count }))}
                      className={sllBtnGhost + ' !px-2.5 !py-1 !text-[11px]'}
                    >
                      <Printer size={13} /> PDF
                    </button>
                  </div>
                </div>
                <div className="mb-4 flex flex-wrap gap-3">
                  <SllField label="Custo fixo mensal (R$)*" className="w-44"><input type="number" className={sllFieldCls} value={fixedCostMonth ?? ''} placeholder="0 (sem custo)" onChange={(e) => { const v = e.target.value; setFixedCostMonth(v === '' ? null : Math.max(0, Number(v) || 0)); }} /></SllField>{!(typeof (typeof fixedCostMonth === "number" && fixedCostMonth > 0) !== 'undefined' && (typeof fixedCostMonth === "number" && fixedCostMonth > 0)) && <span className="self-end rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-[10px] font-bold text-amber-900">Estimativa sem custo fixo (R$ 0) — cadastre em Custos e orçamento</span>}
                  <SllField label="Alíquota de imposto (%)" className="w-40"><input type="number" step="0.5" className={sllFieldCls} value={taxRatePct} onChange={(e) => setTaxRatePct(Math.max(0, Number(e.target.value) || 0))} /></SllField>
                  <SllField label="Meta / Orçamento mensal (R$)*" className="w-48"><input type="number" className={sllFieldCls} value={budgetMonth} onChange={(e) => setBudgetMonth(Math.max(1, Number(e.target.value) || 1))} /></SllField>
                  <span className="self-end rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] font-semibold text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">{hasSavedPremises ? "Premissas carregadas de Financeiro > Custos e orçamento (confira valores padrão antes de decidir)." : "Premissa não confirmada — 0 custos cadastrados (usando padrão). Cadastre em Financeiro > Custos e orçamento."}</span>
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      <tr><td className="py-1.5">Receita Bruta (c/ descontos)</td><td className="py-1.5 text-right font-bold">{brl(dre.grossRevenue)}</td><td className="py-1.5 text-right text-slate-400">100%</td></tr>
                      <tr><td className="py-1.5 text-slate-500">(−) Descontos concedidos</td><td className="py-1.5 text-right text-rose-600">− {brl(dre.discounts)}</td><td className="py-1.5 text-right text-slate-400">{dre.grossRevenue > 0 ? pct((dre.discounts / dre.grossRevenue) * 100) : '—'}</td></tr>
                      <tr><td className="py-1.5 font-semibold">(=) Receita Líquida</td><td className="py-1.5 text-right font-bold">{brl(dre.netRevenue)}</td><td className="py-1.5 text-right text-slate-400">100%</td></tr>
                      <tr><td className="py-1.5 text-slate-500">(−) Impostos ({pct(taxRatePct)})</td><td className="py-1.5 text-right text-rose-600">− {brl(dre.taxes)}</td><td className="py-1.5 text-right text-slate-400">{pct(taxRatePct)}</td></tr>
                      <tr><td className="py-1.5 text-slate-500">(−) CMV (custo dos produtos){k.no_cost_lines > 0 && <span className="ml-1 rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800">parcial</span>}</td><td className="py-1.5 text-right text-rose-600">− {brl(dre.cmv)}</td><td className="py-1.5 text-right text-slate-400">{dre.netRevenue > 0 ? pct((dre.cmv / dre.netRevenue) * 100) : '—'}</td></tr>
                      <tr><td className="py-1.5 text-slate-500">(−) Devoluções</td><td className="py-1.5 text-right text-slate-400">— (s/ dado)</td><td className="py-1.5 text-right text-slate-400">—</td></tr>
                      <tr><td className="py-1.5 text-slate-500">(−) Fretes cobrados/envio</td><td className="py-1.5 text-right text-rose-600">− {brl(dre.shipping)}</td><td className="py-1.5 text-right text-slate-400">{dre.netRevenue > 0 ? pct((dre.shipping / dre.netRevenue) * 100) : '—'}</td></tr>
                      <tr><td className="py-1.5 text-slate-500">(−) Taxas de pagamento</td><td className="py-1.5 text-right text-rose-600">− {brl(dre.fees)}</td><td className="py-1.5 text-right text-slate-400">{dre.netRevenue > 0 ? pct((dre.fees / dre.netRevenue) * 100) : '—'}</td></tr>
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
                          { name: 'Fretes', val: -dre.shipping }, { name: 'Taxas', val: -dre.fees },
                          { name: 'Impostos', val: -dre.taxes },
                          { name: 'Fixas', val: -dre.opExpenses },
                          { name: 'Resultado', val: dre.ebit },
                        ]}>
                          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                          <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                          <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                          <ReferenceLine y={0} stroke="var(--sll-text-muted)" />
                          <Tooltip formatter={(v: any) => brl(Number(v))} />
                          <Bar dataKey="val" radius={[6, 6, 0, 0]}>
                            {[dre.netRevenue, -dre.cmv, -dre.shipping, -dre.fees, -dre.taxes, -dre.opExpenses, dre.ebit].map((v, i) => (
                              <Cell key={i} fill={v >= 0 ? 'var(--sll-success, rgb(16 185 129))' : 'var(--sll-danger, rgb(239 68 68))'} />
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
                      {showMigrated ? (
                        <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
                          Projeção mensal indisponível com histórico migrado ativo. Desligue &quot;Histórico migrado&quot; para comparar o ritmo real com o ponto de equilíbrio.
                        </p>
                      ) : (
                        <>
                          <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                            <div className={cn('h-full rounded-full', dre.breakevenPct >= 100 ? 'bg-emerald-500' : 'bg-amber-500')} style={{ width: `${dre.breakevenPct}%` }} />
                          </div>
                          <p className="mt-1.5 text-[11px] text-[color:var(--sll-text-muted)]">
                            Projeção no ritmo atual: <strong>{brl(dre.monthRunRate)}/mês</strong> ({pct((dre.monthRunRate / budgetMonth) * 100)} do orçamento de {brl(budgetMonth)}).
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div id="card-decisao-fluxo" className={cardCls}>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-1.5">
                    <h3 className="text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">2. Fluxo de Caixa Projetado (30 / 60 / 90d)</h3>
                    <div className="flex items-center gap-1.5 print:hidden">
                      <BaseBadge source={showMigrated ? 'Histórico acumulado (projeção suspensa)' : 'Ritmo atual + premissas'} showMigrated={showMigrated} />
                      <button
                        type="button"
                        onClick={() => {
                          exportTableExcel(
                            `fluxo-projetado-${period.preset}`,
                            'Fluxo_30_60_90d',
                            cashProjection.rows as any[],
                            { ...scopeBase, aba: 'Decisão', tabela: 'Fluxo de Caixa Projetado', totalRegistros: cashProjection.rows.length },
                          );
                          showSuccess('Fluxo projetado exportado em Excel.');
                        }}
                        className={sllBtnGhost + ' !px-2 !py-1 !text-[11px]'}
                      >
                        <FileSpreadsheet size={12} /> Excel
                      </button>
                      <button
                        type="button"
                        onClick={() => printElementPdf('card-decisao-fluxo', 'Fluxo de Caixa Projetado (30 / 60 / 90d)', formatScopeLine({ ...scopeBase, aba: 'Decisão', tabela: 'Fluxo Projetado', totalRegistros: cashProjection.rows.length }))}
                        className={sllBtnGhost + ' !px-2 !py-1 !text-[11px]'}
                      >
                        <Printer size={12} /> PDF
                      </button>
                    </div>
                  </div>
                  {showMigrated ? (
                    <div className="flex h-52 items-center justify-center rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-center text-xs font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
                      Fluxo projetado (30 / 60 / 90d) desabilitado com histórico migrado ativo para não projetar receita acumulada como ritmo mensal real.
                    </div>
                  ) : (
                    <>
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
                            <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                            <Tooltip formatter={(v: any) => brl(Number(v))} />
                            <Legend />
                            <Bar dataKey="inflows" name="Entradas est." fill="var(--sll-success, rgb(16 185 129))" radius={[6, 6, 0, 0]} />
                            <Bar dataKey="outflows" name="Saídas est." fill="var(--sll-danger, rgb(239 68 68))" radius={[6, 6, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </>
                  )}
                </div>

                <div id="card-decisao-previsao" className={cardCls}>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-1.5">
                    <h3 className="text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">3. Previsão de Vendas (Faixa ±15%)</h3>
                    <div className="flex items-center gap-1.5 print:hidden">
                      <BaseBadge source={showMigrated ? 'Histórico acumulado (previsão suspensa)' : 'Média últimos 14 dias'} n={Math.min(14, data.daily_series.length)} showMigrated={showMigrated} />
                      <button
                        type="button"
                        onClick={() => {
                          exportTableExcel(
                            `previsao-vendas-${period.preset}`,
                            'Previsao_Vendas',
                            forecastSeries as any[],
                            { ...scopeBase, aba: 'Decisão', tabela: 'Previsão de Vendas (±15%)', totalRegistros: forecastSeries.length },
                          );
                          showSuccess('Previsão de vendas exportada em Excel.');
                        }}
                        className={sllBtnGhost + ' !px-2 !py-1 !text-[11px]'}
                      >
                        <FileSpreadsheet size={12} /> Excel
                      </button>
                      <button
                        type="button"
                        onClick={() => printElementPdf('card-decisao-previsao', 'Previsão de Vendas (Faixa ±15%)', formatScopeLine({ ...scopeBase, aba: 'Decisão', tabela: 'Previsão de Vendas', totalRegistros: forecastSeries.length }))}
                        className={sllBtnGhost + ' !px-2 !py-1 !text-[11px]'}
                      >
                        <Printer size={12} /> PDF
                      </button>
                    </div>
                  </div>
                  {showMigrated && (
                    <p className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
                      Previsão de vendas (±15%) suspensa com histórico migrado ativo. Desligue &quot;Histórico migrado&quot; para projetar pela média real recente.
                    </p>
                  )}
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={forecastSeries}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="horizon" tick={{ fontSize: 11 }} />
                        <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Legend />
                        <Line type="monotone" dataKey="otimista" name="Otimista (+15%)" stroke="var(--sll-success, rgb(16 185 129))" strokeDasharray="4 4" />
                        <Line type="monotone" dataKey="base" name="Base" stroke="var(--sll-b-brand)" strokeWidth={2.5} />
                        <Line type="monotone" dataKey="pessimista" name="Pessimista (−15%)" stroke="var(--sll-warning, rgb(245 158 11))" strokeDasharray="4 4" />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div id="card-decisao-compra" className={cardCls}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">4. Sugestão de Compra (Estoque p/ Decidir)</h3>
                    <p className="text-[11px] text-[color:var(--sll-text-muted)]">Fórmula: demanda média × (prazo fornecedor + cobertura desejada) − estoque atual.</p>
                  </div>
                  <div className="flex flex-wrap items-end gap-2 print:hidden">
                    <SllField label="Prazo forn. (d)" className="w-28"><input type="number" className={sllFieldCls + ' !py-1 !text-xs'} value={leadTimeDays} onChange={(e) => setLeadTimeDays(Math.max(1, Number(e.target.value) || 1))} /></SllField>
                    <SllField label="Cobertura alvo (d)" className="w-32"><input type="number" className={sllFieldCls + ' !py-1 !text-xs'} value={targetCoverDays} onChange={(e) => setTargetCoverDays(Math.max(1, Number(e.target.value) || 1))} /></SllField>
                    <button
                      type="button"
                      onClick={() => {
                        exportTableExcel(
                          `sugestao-compra-${period.preset}`,
                          'Sugestao_Compra',
                          purchaseSuggestions as any[],
                          { ...scopeBase, aba: 'Decisão', tabela: 'Sugestão de Compra', totalRegistros: purchaseSuggestions.length },
                        );
                        showSuccess('Sugestão de compra exportada em Excel.');
                      }}
                      className={sllBtnGhost + ' !py-1.5 !text-xs'}
                    >
                      <FileSpreadsheet size={13} /> Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => printElementPdf('card-decisao-compra', 'Sugestão de Compra (Estoque p/ Decidir)', formatScopeLine({ ...scopeBase, aba: 'Decisão', tabela: 'Sugestão de Compra', totalRegistros: purchaseSuggestions.length }))}
                      className={sllBtnGhost + ' !py-1.5 !text-xs'}
                    >
                      <Printer size={13} /> PDF
                    </button>
                    <button type="button" onClick={() => navigate('/dashboard/modules/gestor/compras')} className={sllBtnPrimary + ' !py-1.5 !text-xs'}>Gerar pedido de compra →</button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Código / Produto</th><th className="py-2 text-right">Estoque</th><th className="py-2 text-right">Cobertura</th><th className="py-2 text-right">Demanda/dia</th><th className="py-2 text-right">Sugestão Compra</th><th className="py-2 text-right">Custo Est.</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {loading ? (
                        <tr><td colSpan={6} className="py-4 text-center text-slate-400">Carregando...</td></tr>
                      ) : purchaseSuggestions.length === 0 ? (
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

              {storeId && (
                <DreAnnualForecastCard
                  storeId={storeId}
                  showMigrated={showMigrated}
                  scopeBase={scopeBase}
                  cardCls={cardCls}
                  defaults={{
                    receitaBase: dre.monthRunRate > 0 ? dre.monthRunRate : budgetMonth,
                    impostosPct: taxRatePct,
                    cmvPct: dre.netRevenue > 0 ? (dre.cmv / dre.netRevenue) * 100 : 35,
                    freteTaxasPct: dre.netRevenue > 0 ? ((dre.shipping + dre.fees) / dre.netRevenue) * 100 : 8,
                    despesasFixas: fixedCostMonth,
                  }}
                />
              )}
            </div>
          )}

          {tab === 'fretes' && (
            <div className="space-y-4">
              {renderTipsStrip(tipsByTab.fretes)}
              {storeId && <ShippingSavingsReport storeId={storeId} />}

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Pago pelo cliente — frete cobrado</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{brl(k.shipping_total)}</p><div className="mt-2"><BaseBadge source={periodBase} n={k.orders_with_shipping} coveragePct={k.shipping_coverage_pct} showMigrated={showMigrated} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Média por envio — frete médio</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{k.avg_shipping != null ? brl(k.avg_shipping) : '—'}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">Sobre {k.orders_with_shipping} pedido(s) c/ frete</p></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Etiquetas (Custo Real)</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{sub.real_label_cost != null ? brl(sub.real_label_cost) : 'Sem custo real'}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{sub.labeled_orders} etiqueta(s) · {sub.unlabeled_orders} sem etiqueta</p></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Diferença paga pela loja — subsídio</p><p className={cn('mt-1.5 text-2xl font-bold tabular-nums tracking-tight', sub.subsidy_total == null ? 'text-slate-500' : sub.subsidy_total > 0 ? 'text-rose-600' : 'text-emerald-600')}>{sub.subsidy_total != null ? brl(sub.subsidy_total) : 'Sem custo real ainda'}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">Custo etiqueta − cobrado</p></div>
              </div>

              <div className={cardCls}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Frete por Região / UF / Cidade (fechando com o total)</h3>
                    <BaseBadge source={periodBase} n={k.orders_count} coveragePct={k.uf_coverage_pct} showMigrated={showMigrated} className="mt-1" />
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
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Bar dataKey="avg_shipping" name="Frete médio" fill="var(--sll-b-brand)" radius={[6, 6, 0, 0]} />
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
                  <h3 className="mb-3 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Modalidades (Prazo, Atraso e Custo/kg)</h3>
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
                  <h3 className="mb-3 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Distribuição por faixa de valor de pedido</h3>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.ticket_hist}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="bucket" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="orders" name="Pedidos" fill="rgb(139 92 246)" radius={[6, 6, 0, 0]}>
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
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Boletos Emitidos</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{bf.issued}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">Soma status: {boletoClosedCount} · Conv.: {pct(boletoConv)}</p></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Pagos / Venc. / Canc.</p><p className="mt-1 text-lg font-black"><span className="text-emerald-600">{bf.paid}</span> / <span className="text-amber-600">{bf.expired}</span> / <span className="text-rose-600">{bf.canceled}</span></p><p className="text-[10px] text-[color:var(--sll-text-muted)]">Em aberto: {bf.pending} ({brl(bf.pending_amount)})</p></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Sem Juros</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{brl(isp.no_interest_total)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{isp.no_interest_count} pagamento(s)</p></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Com Juros</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{brl(isp.with_interest_total)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">Juros: {brl(isp.total_interest)}</p></div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Formas de Pagamento (fecha 100%)</h3>
                    <BaseBadge source={periodBase} n={k.orders_count} showMigrated={showMigrated} />
                  </div>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={paymentPieData.filter((p) => Number(p.total || 0) > 0)} dataKey="total" nameKey="method" cx="50%" cy="50%" innerRadius={50} outerRadius={86} paddingAngle={2} minAngle={4} label={(e: any) => `${e.method} (${pct(e.pct)})`}>
                          {paymentPieData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Pie>
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className={cardCls}>
                  <h3 className="mb-3 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Resumo por Forma</h3>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Forma</th><th className="py-2 text-right">Pedidos</th><th className="py-2 text-right">Ticket</th><th className="py-2 text-right">%</th><th className="py-2 text-right">Receita</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {paymentPieData.map((pm) => <tr key={pm.method}><td className="py-2 font-semibold">{pm.method}</td><td className="py-2 text-right">{pm.orders}</td><td className="py-2 text-right">{brl(pm.avg_ticket)}</td><td className="py-2 text-right">{pct(pm.pct)}</td><td className="py-2 text-right font-bold">{brl(pm.total)}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className={cardCls}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Parcelamento</h3>
                    <BaseBadge source="Somente Cartão de Crédito" n={installmentsFull.totals.orders} showMigrated={showMigrated} className="mt-1" />
                  </div>
                  <div className="flex gap-1.5 print:hidden">
                    <button type="button" onClick={() => exportTableCsv('parcelas-cartao-1a12', installmentsFull.rows.map((r) => ({ Parcela: `${r.installments}x`, Pedidos: r.orders, '% Pedidos': Number(r.pctOrders.toFixed(1)), 'Valor Bruto': r.total, Ticket: Number(r.avgTicket.toFixed(2)), Taxas: r.fees, Juros: r.interest, 'Receita Liquida': r.netRevenue })), { ...scopeBase, tabela: 'Parcelas 1x-12x', totalRegistros: 12 })} className={sllBtnGhost + ' !px-2.5 !py-1 !text-[11px]'}><Download size={12} /> CSV</button>
                    <button type="button" onClick={() => exportTableExcel('parcelas-cartao-1a12', 'Parcelas_1a12', installmentsFull.rows.map((r) => ({ Parcela: `${r.installments}x`, Pedidos: r.orders, '% Pedidos': Number(r.pctOrders.toFixed(1)), 'Valor Bruto': r.total, Ticket: Number(r.avgTicket.toFixed(2)), Taxas: r.fees, Juros: r.interest, 'Receita Liquida': r.netRevenue })), { ...scopeBase, tabela: 'Parcelas 1x-12x', totalRegistros: 12 })} className={sllBtnGhost + ' !px-2.5 !py-1 !text-[11px]'}><Download size={12} /> Excel</button>
                  </div>
                </div>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={installmentsFull.rows}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis
                        dataKey="installments"
                        tickFormatter={(v) => `${v}×`}
                        tick={{ fontSize: 11 }}
                        interval={0}
                      />
                      <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                      <Tooltip
                        cursor={{ fill: 'var(--sll-b-brand-soft)', opacity: 0.35 }}
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const row = payload[0]?.payload;
                          if (!row) return null;
                          const ordersCount = Number(row.orders ?? 0);
                          const totalVal = Number(row.total ?? 0);
                          const avgTicketVal = ordersCount > 0 ? Number(row.avgTicket ?? 0) : 0;
                          return (
                            <div className="rounded-xl bg-[color:var(--sll-b-brand)] px-3.5 py-2.5 text-[13px] font-medium leading-snug text-white shadow-lg">
                              <div className="flex items-center justify-between gap-4">
                                <span className="opacity-90">Pedidos:</span>
                                <span className="font-bold tabular-nums">{ordersCount}</span>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <span className="opacity-90">Valor total:</span>
                                <span className="font-bold tabular-nums">{brl(totalVal)}</span>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <span className="opacity-90">Ticket médio:</span>
                                <span className="font-bold tabular-nums">{ordersCount > 0 ? brl(avgTicketVal) : '—'}</span>
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Bar dataKey="total" name="Valor" fill="var(--sll-accent)" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                        <th className="py-2">Parcela</th>
                        <th className="py-2 text-right">Pedidos</th>
                        <th className="py-2 text-right">% Ped.</th>
                        <th className="py-2 text-right">Valor Bruto</th>
                        <th className="py-2 text-right">Ticket</th>
                        <th className="py-2 text-right">Juros/Taxa</th>
                        <th className="py-2 text-right">Receita Líquida</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {installmentsFull.rows.map((r) => (
                        <tr key={r.installments} className={r.orders === 0 ? 'opacity-55' : ''}>
                          <td className="py-1.5 font-bold">{r.installments}×</td>
                          <td className="py-1.5 text-right">{r.orders}</td>
                          <td className="py-1.5 text-right">{pct(r.pctOrders)}</td>
                          <td className="py-1.5 text-right font-semibold">{brl(r.total)}</td>
                          <td className="py-1.5 text-right">{r.orders > 0 ? brl(r.avgTicket) : '—'}</td>
                          <td className="py-1.5 text-right text-rose-600">{brl(r.fees + r.interest)}</td>
                          <td className="py-1.5 text-right font-bold text-emerald-600">{brl(r.netRevenue)}</td>
                        </tr>
                      ))}
                      {installmentsFull.missingRow && (
                        <tr className="bg-amber-50/70 dark:bg-amber-950/20">
                          <td className="py-1.5 font-semibold text-amber-800 dark:text-amber-300">{installmentsFull.missingRow.label}</td>
                          <td className="py-1.5 text-right">{installmentsFull.missingRow.orders}</td>
                          <td className="py-1.5 text-right">{pct(installmentsFull.missingRow.pctOrders)}</td>
                          <td className="py-1.5 text-right font-semibold">{brl(installmentsFull.missingRow.total)}</td>
                          <td className="py-1.5 text-right">{installmentsFull.missingRow.orders > 0 ? brl(installmentsFull.missingRow.avgTicket) : '—'}</td>
                          <td className="py-1.5 text-right text-slate-400">—</td>
                          <td className="py-1.5 text-right font-semibold">{brl(installmentsFull.missingRow.netRevenue)}</td>
                        </tr>
                      )}
                      <tr className="border-t-2 border-slate-300 bg-slate-50 font-black dark:border-slate-600 dark:bg-slate-800/40">
                        <td className="py-2">Total Cartão</td>
                        <td className="py-2 text-right">{installmentsFull.grandTotals.orders}</td>
                        <td className="py-2 text-right">100%</td>
                        <td className="py-2 text-right">{brl(installmentsFull.grandTotals.total)}</td>
                        <td className="py-2 text-right">{installmentsFull.grandTotals.orders > 0 ? brl(installmentsFull.grandTotals.total / installmentsFull.grandTotals.orders) : '—'}</td>
                        <td className="py-2 text-right text-rose-600">{brl(installmentsFull.grandTotals.fees + installmentsFull.grandTotals.interest)}</td>
                        <td className="py-2 text-right text-emerald-600">{brl(installmentsFull.grandTotals.netRevenue)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'descontos' && (
            <div className="space-y-4">
              {renderTipsStrip(tipsByTab.descontos, 'grid-cols-1')}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Total em Descontos</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{brl(disc.total_discount)}</p><div className="mt-2"><BaseBadge source={periodBase} n={k.orders_count} showMigrated={showMigrated} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">% Médio de Desconto</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{disc.with_discount_orders > 0 ? pct(disc.avg_discount_pct) : '—'}</p><div className="mt-2"><BaseBadge source={periodBase} n={disc.with_discount_orders} showMigrated={showMigrated} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Ticket c/ Desconto</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{disc.with_discount_orders > 0 ? brl(disc.with_discount_ticket) : '—'}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{disc.with_discount_orders} pedido(s)</p></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Ticket s/ Desconto</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{disc.without_discount_orders > 0 ? brl(disc.without_discount_ticket) : '—'}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{disc.without_discount_orders} pedido(s)</p></div>
              </div>
              <div className={cardCls}>
                <h3 className="mb-3 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Receita: Com Desconto × Sem Desconto</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={[{ name: 'Com Desconto', receita: disc.with_discount_revenue }, { name: 'Sem Desconto', receita: disc.without_discount_revenue }]}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                      <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => brl(Number(v))} />
                      <Bar dataKey="receita" name="Receita" fill="var(--sll-b-brand)" radius={[8, 8, 0, 0]} />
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
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Atrasado p/ receber — inadimplência</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight text-rose-600">{brl(fin.overdue_receivable)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{fin.overdue_receivable_count} título(s)</p><div className="mt-2"><BaseBadge source="Cadastro financeiro" /></div></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Atrasado p/ pagar — vencidos</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight text-amber-600">{brl(fin.overdue_payable)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{fin.overdue_payable_count} título(s)</p></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Receber (Próx. 7d)</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight text-emerald-600">{loading ? '—' : brl(fin.next7_receivable)}</p></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Pagar (Próx. 7d)</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{loading ? '—' : brl(fin.next7_payable)}</p></div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Contas atrasadas por faixa de dias</h3>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Faixa</th><th className="py-2 text-right">Receber (Qtd)</th><th className="py-2 text-right">Receber (R$)</th><th className="py-2 text-right">Pagar (Qtd)</th><th className="py-2 text-right">Pagar (R$)</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {loading ? (
                        <tr><td colSpan={5} className="py-4 text-center text-slate-400">Carregando...</td></tr>
                      ) : data.finance.aging.length === 0 ? (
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
                  <h3 className="mb-3 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Fluxo de Caixa Mensal</h3>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.finance.monthly}><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="month" tick={{ fontSize: 11 }} /><YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} /><Tooltip formatter={(v: any) => brl(Number(v))} /><Legend /><Bar dataKey="inflows" name="Entradas" fill="var(--sll-success, rgb(16 185 129))" radius={[6, 6, 0, 0]} /><Bar dataKey="outflows" name="Saídas" fill="var(--sll-danger, rgb(239 68 68))" radius={[6, 6, 0, 0]} /></BarChart>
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
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Valor por cliente (LTV)</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{brl(cm.ltv_avg)}</p><div className="mt-1"><BaseBadge source="Histórico 12m+" n={rfvTotalCustomers} showMigrated={showMigrated} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Intervalo Médio</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{cm.avg_days_between != null ? `${cm.avg_days_between}d` : '—'}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">Entre pedidos</p></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Recompra 30d</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{pct(cm.repurchase_30_pct)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{cm.repurchase_30_count} de {cm.repurchase_base}</p></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Recompra 60d</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{pct(cm.repurchase_60_pct)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{cm.repurchase_60_count} de {cm.repurchase_base}</p></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Recompra 90d</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{pct(cm.repurchase_90_pct)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{cm.repurchase_90_count} de {cm.repurchase_base}</p></div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-2 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Receita por Segmento RFV (clique p/ filtrar)</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={rfvSummary.filter((s) => s.count > 0)} layout="vertical" margin={{ left: 10, right: 24 }}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.25} horizontal={false} />
                        <XAxis type="number" tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                        <YAxis type="category" dataKey="segment" width={118} tick={{ fontSize: 11, fontWeight: 600 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Bar
                          dataKey="monetary"
                          name="Receita"
                          radius={[0, 6, 6, 0]}
                          cursor="pointer"
                          onClick={(entry: any) => {
                            const seg = String(entry?.segment || '');
                            if (!seg) return;
                            setRfvFilter((cur) => (cur === seg ? '' : seg));
                            setRfvPage(1);
                          }}
                        >
                          {rfvSummary.filter((s) => s.count > 0).map((s) => (
                            <Cell
                              key={s.segment}
                              fill={s.color}
                              fillOpacity={rfvFilter && rfvFilter !== s.segment ? 0.3 : 0.95}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className={cardCls}>
                  <h3 className="mb-2 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Resumo por Segmento</h3>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Segmento</th><th className="py-2 text-right">Cli. (%)</th><th className="py-2 text-right">Receita (%)</th><th className="py-2 text-right">Ticket</th><th className="py-2 text-right">LTV</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {rfvSummary.map((s) => (
                        <tr key={s.segment} onClick={() => { setRfvFilter((cur) => cur === s.segment ? '' : s.segment); setRfvPage(1); }} className={cn('cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40', rfvFilter === s.segment && 'bg-[color:var(--sll-b-brand-soft)]/50')}>
                          <td className="py-2 font-bold">{s.segment}</td>
                          <td className="py-2 text-right">{s.count} ({pct(s.pctCli)})</td>
                          <td className="py-2 text-right">{brl(s.monetary)} ({pct(s.pctRev)})</td>
                          <td className="py-2 text-right">{brl(s.ticket)}</td><td className="py-2 text-right font-semibold">{brl(s.ltv)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                {[
                  { title: 'Histograma R (Recência)', rows: rfvHistograms.r, color: 'var(--sll-b-brand)' },
                  { title: 'Histograma F (Frequência)', rows: rfvHistograms.f, color: 'var(--sll-success, rgb(16 185 129))' },
                  { title: 'Histograma V (Valor)', rows: rfvHistograms.v, color: 'rgb(139 92 246)' },
                ].map((h) => (
                  <div key={h.title} className={cardCls}>
                    <h3 className="mb-3 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">{h.title}</h3>
                    <div className="h-36">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={h.rows}><XAxis dataKey="score" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="count" fill={h.color} radius={[4, 4, 0, 0]} /></BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                ))}
              </div>

              <div className={cardCls}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Matriz RFV ({filteredRfv.length})</h3>
                    <BaseBadge source={rfvFilter ? `Histórico 12m · ${rfvFilter} (limiar absoluto)` : 'Histórico 12m (limiar absoluto)'} n={filteredRfv.length} showMigrated={showMigrated} tone={rfvHasLegacy ? 'warn' : 'neutral'} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input value={rfvSearch} onChange={(e) => { setRfvSearch(e.target.value); setRfvPage(1); }} placeholder="Buscar nome ou UF..." className={sllFieldCls + ' !w-44 !py-1.5 !text-xs'} />
                    <button type="button" onClick={() => void handleSyncTags()} disabled={syncingTags || loading} className={sllBtnGhost + ' !py-1.5 !text-xs'}><Tag size={14} /> {syncingTags ? 'Sincronizando...' : 'Sincronizar tags RFV'}</button>
                    <button type="button" onClick={() => setRfvHelpOpen(true)} className={sllBtnGhost + ' !py-1.5 !text-xs'}><HelpCircle size={14} /> Categorias</button>
                    <button type="button" onClick={exportRfvExcel} className={sllBtnPrimary + ' !py-1.5 !text-xs'}><Download size={14} /> Exportar</button>
                  </div>
                </div>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => { setRfvFilter(''); setRfvPage(1); }} className={cn('cursor-pointer rounded-full px-3 py-1 text-xs font-bold', rfvFilter === '' ? 'bg-[color:var(--sll-b-brand)] text-white' : 'border border-slate-200 dark:border-slate-700')}>Todos ({loading ? '—' : data.rfv.length})</button>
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
                  <div className="mt-3 flex items-center justify-between pr-12 text-xs text-slate-500">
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
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Dinheiro em mercadoria — estoque</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{brl(ss.total_stock_value)}</p><p className="text-[10px] text-[color:var(--sll-text-muted)]">{ss.positive_skus} itens positivos</p><div className="mt-2"><BaseBadge source="Cadastro de estoque" tone={hasPlaceholderStock ? 'warn' : 'neutral'} /></div></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Encalhados (60d+)</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight text-amber-600">{data.dead_stock.length}</p></div>
                <div className={cardCls}><p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">Estoques Negativos</p><p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight text-rose-600">{ss.negative_skus}</p></div>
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
                    <h3 className="text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Curva ABC (fecha em 100%)</h3>
                    <input value={abcSearch} onChange={(e) => { setAbcSearch(e.target.value); setAbcPage(1); }} placeholder="Buscar código, produto ou categoria..." className={sllFieldCls + ' !w-56 !py-1.5 !text-xs'} />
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
                    <div className="mt-3 flex items-center justify-between pr-12 text-xs text-slate-500">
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
                  <h3 className="mb-3 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Produtos Encalhados (60+ dias sem venda)</h3>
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
                  <h3 className="mb-3 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Risco de Ruptura (estoque ≤ 3 e com venda no período)</h3>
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
                  <h3 className="mb-3 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Produtos com Margem Negativa (apenas c/ custo cadastrado)</h3>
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
                  <h3 className="mb-3 text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Produtos com Estoque Negativo</h3>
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
                  <h3 className="mb-3 font-bold text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Evolução por Vendedor (linha)</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={sellerChartRows}><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="month" tick={{ fontSize: 11 }} /><YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} /><Tooltip formatter={(v: any) => brl(Number(v))} /><Legend />{sellerKeys.map((key, i) => <Line key={key} type="monotone" dataKey={key} stroke={COLORS[i % COLORS.length]} strokeWidth={2.5} dot={{ r: 3 }} />)}</LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className={cardCls}>
                  <div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-bold text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Ranking de Vendedores</h3><BaseBadge source={periodBase} n={k.orders_count} showMigrated={showMigrated} /></div>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Vendedor</th><th className="py-2 text-right">Pedidos</th><th className="py-2 text-right">Ticket</th><th className="py-2 text-right">Receita</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {sellerSummary.map((s) => <tr key={s.name}><td className="py-2 font-semibold">{s.name}</td><td className="py-2 text-right">{s.orders}</td><td className="py-2 text-right">{brl(s.orders > 0 ? s.revenue / s.orders : 0)}</td><td className="py-2 text-right font-bold">{brl(s.revenue)}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              </div>
              {storeId && (
                <div className={cardCls}>
                  <h3 className="mb-3 font-bold text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">Comissões dos Vendedores</h3>
                  <CommissionReportPage storeId={storeId} embedded />
                </div>
              )}
            </div>
          )}

          {tab === 'uf' && (() => {
            const ufNames: Record<string, string> = {
              AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia',
              CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás',
              MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais',
              PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí',
              RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul',
              RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo',
              SE: 'Sergipe', TO: 'Tocantins',
            };
            const FIVE_REGIONS = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'];

            const totalAllRev = data.by_state.reduce((a, b) => a + Number(b.revenue || 0), 0);
            const totalAllOrders = data.by_state.reduce((a, b) => a + Number(b.orders || 0), 0);
            const totalAllShip = data.by_state.reduce((a, b) => a + Number(b.shipping_total || 0), 0);
            const totalOrdersWithShip = data.by_state.reduce((a, b) => a + Number(b.orders_with_shipping || 0), 0);

            const geralConsolidatedRow = {
              key: 'GERAL',
              displayName: 'Geral — Todos os locais (Tudo junto)',
              shortLabel: 'Geral',
              orders: totalAllOrders,
              orders_with_shipping: totalOrdersWithShip,
              revenue: totalAllRev,
              shipping_total: totalAllShip,
              avg_shipping: totalOrdersWithShip > 0 ? totalAllShip / totalOrdersWithShip : k.avg_shipping,
              shipping_pct: totalAllRev > 0 ? (totalAllShip / totalAllRev) * 100 : 0,
              avg_ticket: totalAllOrders > 0 ? totalAllRev / totalAllOrders : 0,
              payment: geoPayments.geral,
              isUnknown: false,
            };

            const regionMap = new Map(data.by_region.map((r) => [r.label, r]));
            const allFiveRegionsSource = [
              ...FIVE_REGIONS.map((name) =>
                regionMap.get(name) ?? {
                  label: name,
                  orders: 0,
                  orders_with_shipping: 0,
                  revenue: 0,
                  shipping_total: 0,
                  avg_shipping: 0,
                  shipping_pct: 0,
                  avg_ticket: 0,
                },
              ),
              ...data.by_region.filter((r) => !FIVE_REGIONS.includes(r.label)),
            ];

            const rawSource =
              ufTabView === 'regiao'
                ? allFiveRegionsSource
                : ufTabView === 'cidade'
                  ? data.by_city
                  : data.by_state;

            const mappedRows =
              ufTabView === 'geral'
                ? [geralConsolidatedRow]
                : rawSource.map((item) => {
                    const isNI = !item.label || item.label === 'NI' || item.label.toLowerCase() === 'não informado';
                    let displayName = item.label;
                    let payment: StatePaymentSummary | null = null;

                    if (ufTabView === 'estado') {
                      displayName = isNI ? 'Não informado' : `${item.label} — ${ufNames[item.label] || item.label}`;
                      payment = geoPayments.by_state[item.label] ?? null;
                    } else if (ufTabView === 'regiao') {
                      displayName = isNI ? 'Não informado' : item.label;
                      payment = geoPayments.by_region[isNI ? 'Não informado' : item.label] ?? null;
                    } else {
                      displayName = isNI ? 'Não informado' : item.label;
                      const cKey = isNI ? 'nao informado' : normalizeCityKey(item.label);
                      payment = geoPayments.by_city[cKey] ?? null;
                    }

                    return {
                      key: `${ufTabView}-${item.label}`,
                      displayName,
                      shortLabel: isNI ? 'N/I' : item.label.length > 14 ? `${item.label.slice(0, 13)}…` : item.label,
                      orders: Number(item.orders || 0),
                      orders_with_shipping: Number(item.orders_with_shipping || 0),
                      revenue: Number(item.revenue || 0),
                      shipping_total: Number(item.shipping_total || 0),
                      avg_shipping: item.avg_shipping != null ? Number(item.avg_shipping) : null,
                      shipping_pct: Number(item.shipping_pct || 0),
                      avg_ticket: Number(item.avg_ticket || 0),
                      payment,
                      isUnknown: isNI,
                    };
                  });

            const qNorm = ufSearch.trim().toLowerCase();
            const tableRows = qNorm
              ? mappedRows.filter((r) => r.displayName.toLowerCase().includes(qNorm))
              : mappedRows;

            const knownList = tableRows.filter((r) => !r.isUnknown);
            const leader = knownList.length > 0 ? [...knownList].sort((a, b) => b.revenue - a.revenue)[0] : undefined;

            const viewLabels: Record<'geral' | 'regiao' | 'estado' | 'cidade', { title: string; unit: string; plural: string }> = {
              geral: { title: 'Geral (Tudo junto)', unit: 'Consolidado', plural: 'Visão consolidada' },
              regiao: { title: 'Região', unit: 'Região', plural: 'Regiões atendidas' },
              estado: { title: 'Estado (UF)', unit: 'Estado (UF)', plural: 'Estados atendidos' },
              cidade: { title: 'Cidade', unit: 'Cidade', plural: 'Cidades atendidas' },
            };
            const curMeta = viewLabels[ufTabView];

            // Dados dos gráficos por modo:
            // - Geral: 1 única barra consolidada ("Geral")
            // - Região: as 5 regiões do Brasil
            // - Estado: os 4 primeiros estados
            // - Cidade: as 4 primeiras cidades
            const baseChartPool =
              ufTabView === 'geral'
                ? [{
                    shortLabel: 'Geral',
                    revenue: geralConsolidatedRow.revenue,
                    avgShipNum: Number(geralConsolidatedRow.avg_shipping ?? 0),
                  }]
                : ufTabView === 'regiao'
                  ? mappedRows
                      .filter((r) => FIVE_REGIONS.includes(r.displayName))
                      .map((r) => ({
                        shortLabel: r.displayName,
                        revenue: r.revenue,
                        avgShipNum: Number(r.avg_shipping ?? 0),
                      }))
                  : tableRows.map((r) => ({
                      shortLabel: r.shortLabel,
                      revenue: r.revenue,
                      avgShipNum: Number(r.avg_shipping ?? 0),
                    }));

            const revenueChartRows =
              ufTabView === 'geral'
                ? baseChartPool
                : [...baseChartPool]
                    .sort((a, b) => b.revenue - a.revenue)
                    .slice(0, ufTabView === 'regiao' ? 5 : 4);

            const shippingChartRows =
              ufTabView === 'geral'
                ? baseChartPool
                : [...baseChartPool]
                    .sort((a, b) => b.avgShipNum - a.avgShipNum)
                    .slice(0, ufTabView === 'regiao' ? 5 : 4);

            const canOpenModal = ufTabView === 'estado' || ufTabView === 'cidade';
            const modalRows = ufTabView === 'cidade' ? tableRows.slice(0, 30) : tableRows;
            const modalSortedRows = [...modalRows].sort((a, b) =>
              ufChartModal === 'avg_shipping'
                ? Number(b.avg_shipping ?? 0) - Number(a.avg_shipping ?? 0)
                : b.revenue - a.revenue,
            );

            const ufExportRows = tableRows.map((r) => {
              const share = totalAllRev > 0 ? (r.revenue / totalAllRev) * 100 : 0;
              return {
                Agrupamento: curMeta.title,
                Local: r.displayName,
                Pedidos: r.orders,
                Participacao_Receita_Pct: Number(share.toFixed(1)),
                Receita_Total: r.revenue,
                Ticket_Medio: r.avg_ticket,
                Frete_Total: r.shipping_total,
                Frete_Medio: r.avg_shipping ?? 0,
                Frete_Sobre_Receita_Pct: r.shipping_pct,
                Pagamento_Principal: r.payment?.top_method || '—',
                Distribuicao_Pagamentos: r.payment?.breakdown || '—',
              };
            });

            return (
              <div className="space-y-4">
                {renderTipsStrip(tipsByTab.vendedores, 'grid-cols-1')}

                {/* Barra de filtro de agrupamento geográfico */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-xs font-bold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
                      Agrupar por:
                    </span>
                    {(
                      [
                        { id: 'geral', label: 'Geral (Tudo junto)' },
                        { id: 'regiao', label: 'Região' },
                        { id: 'estado', label: 'Estado (UF)' },
                        { id: 'cidade', label: 'Cidade' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setUfTabView(opt.id);
                          setUfSearch('');
                          setUfChartModal(null);
                        }}
                        className={cn(
                          'cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold transition',
                          ufTabView === opt.id
                            ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm'
                            : 'border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] text-[color:var(--sll-text)] hover:border-[color:var(--sll-b-brand)]',
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 print:hidden">
                    {ufTabView !== 'geral' && (
                      <input
                        type="text"
                        value={ufSearch}
                        onChange={(e) => setUfSearch(e.target.value)}
                        placeholder={`Buscar ${curMeta.unit.toLowerCase()}...`}
                        className={sllFieldCls + ' !w-56 !py-1.5 !text-xs'}
                      />
                    )}
                    <button
                      type="button"
                      disabled={generatingGeoPdf || !storeId}
                      onClick={async () => {
                        if (!storeId) return;
                        setGeneratingGeoPdf(true);
                        try {
                          await generateFullGeoReportPdf({
                            storeId,
                            scopeLine: formatScopeLine({
                              ...scopeBase,
                              aba: 'Geográfico Completo (Região, Estado e Cidade)',
                              tabela: 'Relatório completo com gráficos e pagamentos',
                              totalRegistros: k.orders_count,
                            }),
                            periodLabel: periodBase,
                            byRegion: data.by_region,
                            byState: data.by_state,
                            byCity: data.by_city,
                            geoPayments,
                            avgShippingFallback: k.avg_shipping,
                          });
                        } catch (e) {
                          showError(e instanceof Error ? e.message : 'Erro ao gerar PDF completo.');
                        } finally {
                          setGeneratingGeoPdf(false);
                        }
                      }}
                      className={sllBtnPrimary + ' !py-1.5 !text-xs disabled:opacity-50'}
                    >
                      <Printer size={13} />
                      {generatingGeoPdf ? 'Gerando PDF...' : 'Gerar PDF completo'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className={cardCls}>
                    <p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
                      <span>{ufTabView === 'geral' ? 'Visão — consolidado' : `${curMeta.plural}`}</span>
                      <KpiHint text="Quantidade de localidades distintas com pedidos válidos neste agrupamento e a localidade líder em receita." />
                    </p>
                    <p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">
                      {ufTabView === 'geral' ? '100%' : knownList.filter((x) => x.orders > 0).length}
                    </p>
                    <p className="mt-1 text-[11px] text-[color:var(--sll-text-muted)]">
                      {ufTabView === 'geral'
                        ? `${data.by_region.filter((r) => r.label !== 'Não informado' && r.label !== 'NI').length} regiões · ${data.by_state.filter((s) => s.label !== 'NI').length} UFs · ${data.by_city.filter((c) => c.label !== 'Não informado' && c.label !== 'NI').length} cidades`
                        : leader && leader.revenue > 0 && totalAllRev > 0
                          ? `Líder: ${leader.displayName} (${pct((leader.revenue / totalAllRev) * 100)})`
                          : 'Sem localidade identificada'}
                    </p>
                  </div>

                  <div className={cardCls}>
                    <p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
                      <span>Pedidos — total</span>
                      <KpiHint text="Total de pedidos válidos no recorte e cobertura de endereço identificado." />
                    </p>
                    <p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{totalAllOrders}</p>
                    <div className="mt-1.5">
                      <BaseBadge source={periodBase} n={k.orders_count} coveragePct={k.uf_coverage_pct} showMigrated={showMigrated} />
                    </div>
                  </div>

                  <div className={cardCls}>
                    <p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
                      <span>Média por venda — ticket</span>
                      <KpiHint text="Receita total dividida pela quantidade de pedidos válidos no período." />
                    </p>
                    <p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">
                      {brl(totalAllOrders > 0 ? totalAllRev / totalAllOrders : 0)}
                    </p>
                    <p className="mt-1 text-[11px] text-[color:var(--sll-text-muted)]">Receita: {brl(totalAllRev)}</p>
                  </div>

                  <div className={cardCls}>
                    <p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
                      <span>Frete cobrado — envio</span>
                      <KpiHint text="Soma do frete cobrado nos pedidos e peso médio sobre a receita total." />
                    </p>
                    <p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{brl(totalAllShip)}</p>
                    <p className="mt-1 text-[11px] text-[color:var(--sll-text-muted)]">
                      Médio: {k.avg_shipping != null ? brl(k.avg_shipping) : '—'} · {totalAllRev > 0 ? pct((totalAllShip / totalAllRev) * 100) : '0%'} da rec.
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <div
                    role={canOpenModal ? 'button' : undefined}
                    tabIndex={canOpenModal ? 0 : undefined}
                    onClick={() => canOpenModal && setUfChartModal('revenue')}
                    onKeyDown={(e) => {
                      if (canOpenModal && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        setUfChartModal('revenue');
                      }
                    }}
                    className={cn(
                      cardCls,
                      canOpenModal && 'cursor-pointer transition hover:border-[color:var(--sll-b-brand)]',
                    )}
                  >
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">
                          {ufTabView === 'geral'
                            ? 'Receita Geral'
                            : ufTabView === 'regiao'
                              ? 'Receita por Região'
                              : `Receita por ${curMeta.unit}`}
                        </h3>
                        {canOpenModal && (
                          <p className="text-[11px] text-[color:var(--sll-text-muted)]">
                            {ufTabView === 'estado'
                              ? 'Exibindo os 4 primeiros · Clique para ver todos os estados'
                              : 'Exibindo as 4 primeiras · Clique para ver até 30 cidades'}
                          </p>
                        )}
                      </div>
                      <KpiHint text="Compara o faturamento total gerado neste agrupamento no período selecionado." />
                    </div>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={revenueChartRows}>
                          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                          <XAxis dataKey="shortLabel" tick={{ fontSize: 11 }} />
                          <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                          <Tooltip formatter={(v: any) => brl(Number(v))} />
                          <Bar dataKey="revenue" name="Receita" fill="var(--sll-b-brand)" radius={[6, 6, 0, 0]} maxBarSize={96} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div
                    role={canOpenModal ? 'button' : undefined}
                    tabIndex={canOpenModal ? 0 : undefined}
                    onClick={() => canOpenModal && setUfChartModal('avg_shipping')}
                    onKeyDown={(e) => {
                      if (canOpenModal && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        setUfChartModal('avg_shipping');
                      }
                    }}
                    className={cn(
                      cardCls,
                      canOpenModal && 'cursor-pointer transition hover:border-[color:var(--sll-b-brand)]',
                    )}
                  >
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">
                          {ufTabView === 'geral'
                            ? 'Frete Médio Geral'
                            : ufTabView === 'regiao'
                              ? 'Frete Médio por Região'
                              : `Frete Médio por ${curMeta.unit}`}
                        </h3>
                        {canOpenModal && (
                          <p className="text-[11px] text-[color:var(--sll-text-muted)]">
                            {ufTabView === 'estado'
                              ? 'Exibindo os 4 primeiros · Clique para ver todos os estados'
                              : 'Exibindo as 4 primeiras · Clique para ver até 30 cidades'}
                          </p>
                        )}
                      </div>
                      <KpiHint text="Mostra o valor médio de frete pago pelo cliente neste agrupamento." />
                    </div>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={shippingChartRows}>
                          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                          <XAxis dataKey="shortLabel" tick={{ fontSize: 11 }} />
                          <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                          <Tooltip formatter={(v: any) => brl(Number(v))} />
                          <Bar dataKey="avgShipNum" name="Frete médio" fill="var(--sll-success, rgb(16 185 129))" radius={[6, 6, 0, 0]} maxBarSize={96} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>

                <SllModal
                  open={ufChartModal !== null}
                  onOpenChange={(v) => { if (!v) setUfChartModal(null); }}
                  title={
                    ufTabView === 'estado'
                      ? `${ufChartModal === 'avg_shipping' ? 'Frete Médio' : 'Receita'} — Todos os Estados (${modalSortedRows.length})`
                      : `${ufChartModal === 'avg_shipping' ? 'Frete Médio' : 'Receita'} — Top ${modalSortedRows.length} Cidades`
                  }
                  size="lg"
                  footer={
                    <button type="button" onClick={() => setUfChartModal(null)} className={sllBtnGhost}>
                      Fechar
                    </button>
                  }
                >
                  <div className="max-h-[65vh] overflow-auto">
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 bg-[color:var(--sll-b-bg-0)]">
                        <tr className="border-b border-[color:var(--sll-b-card-bd)] text-left text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">
                          <th className="py-2 pr-3">#</th>
                          <th className="py-2 pr-3">{curMeta.unit}</th>
                          <th className="py-2 text-right">Pedidos</th>
                          <th className="py-2 text-right">Receita Total</th>
                          <th className="py-2 text-right">Ticket Médio</th>
                          <th className="py-2 text-right">Frete Médio</th>
                          <th className="py-2 pl-3">Pagamento Principal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[color:var(--sll-b-card-bd)]/60">
                        {modalSortedRows.map((row, idx) => (
                          <tr key={row.key} className="hover:bg-[color:var(--sll-b-brand-soft)]/25">
                            <td className="py-2 pr-3 text-[color:var(--sll-text-muted)] tabular-nums">{idx + 1}</td>
                            <td className="py-2 pr-3 font-bold text-[color:var(--sll-text)]">{row.displayName}</td>
                            <td className="py-2 text-right tabular-nums">{row.orders}</td>
                            <td className="py-2 text-right font-bold tabular-nums">{brl(row.revenue)}</td>
                            <td className="py-2 text-right tabular-nums">{brl(row.avg_ticket)}</td>
                            <td className="py-2 text-right tabular-nums">
                              {row.avg_shipping != null ? brl(row.avg_shipping) : '—'}
                            </td>
                            <td className="py-2 pl-3">{row.payment?.top_method || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </SllModal>

                <div id="card-uf-detalhamento" className={cardCls}>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">
                        Detalhamento Completo — {curMeta.title}
                      </h3>
                      <p className="text-[11px] text-[color:var(--sll-text-muted)]">
                        Pedidos, receita, ticket médio, frete e forma de pagamento mais usada neste recorte.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 print:hidden">
                      <BaseBadge source={periodBase} n={k.orders_count} coveragePct={k.uf_coverage_pct} showMigrated={showMigrated} />
                      <button
                        type="button"
                        onClick={() => {
                          exportTableExcel(
                            `vendas-${ufTabView}-${period.preset}`,
                            `Vendas_${ufTabView}`,
                            ufExportRows,
                            { ...scopeBase, aba: `UF — ${curMeta.title}`, tabela: `Detalhamento por ${curMeta.unit}`, totalRegistros: ufExportRows.length },
                          );
                          showSuccess(`Relatório (${curMeta.title}) exportado em Excel.`);
                        }}
                        className={sllBtnGhost + ' !px-2.5 !py-1 !text-[11px]'}
                      >
                        <FileSpreadsheet size={13} /> Excel
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          printElementPdf(
                            'card-uf-detalhamento',
                            `Detalhamento Geográfico — ${curMeta.title}`,
                            formatScopeLine({ ...scopeBase, aba: `UF — ${curMeta.title}`, tabela: `Vendas e Frete por ${curMeta.unit}`, totalRegistros: ufExportRows.length }),
                          )
                        }
                        className={sllBtnGhost + ' !px-2.5 !py-1 !text-[11px]'}
                      >
                        <Printer size={13} /> PDF
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[860px] text-xs">
                      <thead>
                        <tr className="border-b border-[color:var(--sll-b-card-bd)] text-left text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">
                          <th className="py-2 pr-3">{curMeta.unit}</th>
                          <th className="py-2 text-right">Pedidos</th>
                          <th className="py-2 text-right">% Rec.</th>
                          <th className="py-2 text-right">Receita Total</th>
                          <th className="py-2 text-right">Ticket Médio</th>
                          <th className="py-2 text-right">Frete Total</th>
                          <th className="py-2 text-right">Frete Médio</th>
                          <th className="py-2 text-right">% Frete</th>
                          <th className="py-2 pl-4">Forma de Pagamento</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[color:var(--sll-b-card-bd)]/60">
                        {loading ? (
                          <tr>
                            <td colSpan={9} className="py-6 text-center text-[color:var(--sll-text-muted)]">
                              Carregando...
                            </td>
                          </tr>
                        ) : tableRows.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="py-6 text-center text-[color:var(--sll-text-muted)]">
                              Nenhum registro encontrado para este filtro.
                            </td>
                          </tr>
                        ) : (
                          tableRows.map((row) => {
                            const share = totalAllRev > 0 ? (row.revenue / totalAllRev) * 100 : 0;
                            return (
                              <tr key={row.key} className="hover:bg-[color:var(--sll-b-brand-soft)]/25">
                                <td className="py-2.5 pr-3">
                                  <span className="font-bold text-[color:var(--sll-text)]">{row.displayName}</span>
                                </td>
                                <td className="py-2.5 text-right tabular-nums">{row.orders}</td>
                                <td className="py-2.5 text-right tabular-nums text-[color:var(--sll-text-muted)]">{pct(share)}</td>
                                <td className="py-2.5 text-right font-bold tabular-nums">{brl(row.revenue)}</td>
                                <td className="py-2.5 text-right tabular-nums">{brl(row.avg_ticket)}</td>
                                <td className="py-2.5 text-right tabular-nums">{brl(row.shipping_total)}</td>
                                <td className="py-2.5 text-right tabular-nums">
                                  {row.avg_shipping != null ? brl(row.avg_shipping) : '—'}
                                </td>
                                <td className="py-2.5 text-right font-semibold tabular-nums">{pct(row.shipping_pct)}</td>
                                <td className="py-2.5 pl-4">
                                  {row.payment ? (
                                    <div>
                                      <span className="font-semibold text-[color:var(--sll-text)]">{row.payment.top_method}</span>
                                      {row.payment.breakdown !== row.payment.top_method && (
                                        <p className="text-[10px] text-[color:var(--sll-text-muted)]">{row.payment.breakdown}</p>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-[color:var(--sll-text-muted)]">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
          })()}

          {tab === 'dicas' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <select className={sllFieldCls + ' !w-40 !py-1.5 !text-xs'} value={dicasStatus} onChange={(e) => setDicasStatus(e.target.value as 'ativas' | 'dispensadas')}>
                    <option value="ativas">Ativas ({noahBundle.allActive.length})</option>
                    <option value="dispensadas">Dispensadas ({noahBundle.allDismissed.length})</option>
                  </select>
                  <select className={sllFieldCls + ' !w-40 !py-1.5 !text-xs'} value={dicasArea} onChange={(e) => setDicasArea(e.target.value)}>
                    <option value="">Todas as áreas</option>
                    <option value="geral">Geral / Qualidade</option>
                    <option value="fretes">Fretes</option>
                    <option value="pagamentos">Pagamentos</option>
                    <option value="descontos">Descontos</option>
                    <option value="financeiro">Financeiro</option>
                    <option value="clientes">Clientes & RFV</option>
                    <option value="produtos">Produtos & ABC</option>
                    <option value="vendedores">Vendedores & UF</option>
                    <option value="decisao">Decisão</option>
                  </select>
                  <select className={sllFieldCls + ' !w-40 !py-1.5 !text-xs'} value={dicasKind} onChange={(e) => setDicasKind(e.target.value)}>
                    <option value="">Todos os tipos</option>
                    <option value="problema">Problema</option>
                    <option value="atencao">Atenção</option>
                    <option value="oportunidade">Oportunidade</option>
                    <option value="conquista">Conquista</option>
                  </select>
                </div>
                <span className="text-[11px] text-[color:var(--sll-text-muted)]">Ordenadas por impacto estimado (R$/mês)</span>
              </div>

              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {(dicasStatus === 'ativas' ? noahBundle.allActive : noahBundle.allDismissed)
                  .filter((t) => (!dicasArea || t.tab === dicasArea) && (!dicasKind || t.kind === dicasKind))
                  .map((t) => (
                    <div key={t.id} onClick={() => setSelectedTip(t)} className="cursor-pointer">
                      <DicaDoNoahCard tip={t} onDismiss={dicasStatus === 'ativas' ? dismissTip : undefined} compact />
                    </div>
                  ))}
              </div>
            </div>
          )}
        </>
      )}

      <SllModal
        open={noahCfgOpen}
        onOpenChange={setNoahCfgOpen}
        title="Catálogo configurável — Dica do Noah (34 regras)"
        size="xl"
        footer={
          <div className="flex w-full items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setRuleOverrides({});
                saveNoahRuleOverrides(storeId, {});
                showSuccess('Regras restauradas para o padrão.');
              }}
              className={sllBtnGhost}
            >
              Restaurar padrão
            </button>
            <button type="button" onClick={() => setNoahCfgOpen(false)} className={sllBtnPrimary}>
              Concluir
            </button>
          </div>
        }
      >
        <div className="max-h-[62vh] space-y-2 overflow-y-auto pr-1 text-xs">
          {resolvedRules.map((r) => {
            const plain = NOAH_RULE_PLAIN[r.ruleNumber];
            const recMin = plain?.recommendedMin ?? r.minSample;
            const lowSample = r.minSample < recMin;
            return (
              <div key={r.key} className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-1)]/50 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[color:var(--sll-text)]">
                      {plain?.title || r.domain}{' '}
                      <span className="ml-1 rounded-full bg-[color:var(--sll-b-brand-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--sll-b-brand)]">
                        {r.domain}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-[color:var(--sll-text-muted)]">
                      {plain?.description || 'Regra automática de monitoramento do Gestor.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1 text-[11px] text-[color:var(--sll-text-muted)]">
                      Mínimo ({r.minSampleUnit}):
                      <input
                        type="number"
                        min={1}
                        value={r.minSample}
                        onChange={(e) => {
                          const val = Math.max(1, Number(e.target.value) || 1);
                          const next = { ...ruleOverrides, [r.key]: { ...ruleOverrides[r.key], minSample: val } };
                          setRuleOverrides(next);
                          saveNoahRuleOverrides(storeId, next);
                        }}
                        className={sllFieldCls + ' !w-16 !py-1 !text-xs'}
                      />
                    </label>
                    <input
                      type="checkbox"
                      checked={r.enabled}
                      onChange={(e) => {
                        const next = { ...ruleOverrides, [r.key]: { ...ruleOverrides[r.key], enabled: e.target.checked } };
                        setRuleOverrides(next);
                        saveNoahRuleOverrides(storeId, next);
                      }}
                      className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                    />
                  </div>
                </div>
                {lowSample && (
                  <p className="mt-1.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                    Aviso: com menos de {recMin} {r.minSampleUnit}, esta dica pode disparar com pouca base.
                  </p>
                )}
                <details className="mt-1.5 text-[10px] text-[color:var(--sll-text-muted)]">
                  <summary className="cursor-pointer font-semibold hover:text-[color:var(--sll-b-brand)]">
                    Ver detalhes técnicos
                  </summary>
                  <p className="mt-1 rounded-md bg-[color:var(--sll-b-bg-0)] px-2 py-1 font-mono">
                    Regra #{r.ruleNumber} ({r.key}): {r.formula}
                  </p>
                </details>
              </div>
            );
          })}
        </div>
      </SllModal>

            <PresentationModal
        open={presOpen}
        onOpenChange={setPresOpen}
        storeId={storeId}
        hasPlaceholderStock={hasPlaceholderStock}
        data={data}
        tips={noahBundle.allActive}
        periodLabel={periodLabel}
        showMigrated={showMigrated}
        fixedCostMonth={fixedCostMonth}
        taxRatePct={taxRatePct}
        budgetMonth={budgetMonth}
      />

      <PdfExportPreviewModal
        open={pdfPreviewOpen}
        onOpenChange={setPdfPreviewOpen}
        storeName="Loja atual"
        tabLabel={buildActiveTabSnapshot().tabLabel}
        periodLabel={periodLabel}
        filters={activeFiltersList}
        showMigrated={showMigrated}
        ordersCount={k.orders_count}
        tipsCount={buildActiveTabSnapshot().tips.length}
        hasSuspectData={buildActiveTabSnapshot().tips.some((t) => t.suspectData)}
        sections={[
          { label: 'KPIs', detail: `${buildActiveTabSnapshot().kpis.length} indicador(es) com variação` },
          { label: 'Gráficos', detail: `${buildActiveTabSnapshot().charts.length} gráfico(s) vetorial(is)` },
          ...buildActiveTabSnapshot().tables.map((t) => ({ label: t.title, detail: `${t.rows.length} linha(s)` })),
        ]}
        generating={generatingTabPdf}
        onConfirm={async (opts) => {
          if (!storeId) return;
          setGeneratingTabPdf(true);
          try {
            const snap = buildActiveTabSnapshot();
            await generateTabMirrorPdf({
              storeId,
              tabLabel: snap.tabLabel,
              periodLabel,
              filters: activeFiltersList,
              showMigrated,
              ordersCount: k.orders_count,
              tips: snap.tips,
              kpis: snap.kpis,
              charts: snap.charts,
              tables: snap.tables,
              options: opts,
            });
            setPdfPreviewOpen(false);
          } catch (e) {
            showError(e instanceof Error ? e.message : 'Erro ao gerar PDF da aba.');
          } finally {
            setGeneratingTabPdf(false);
          }
        }}
      />

      <NoahTipModal
        tip={selectedTip}
        open={!!selectedTip}
        onOpenChange={(v) => { if (!v) setSelectedTip(null); }}
        onDismiss={dismissTip}
        scopeBase={scopeBase}
      />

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
































class RelatoriosDreBoundary extends React.Component<{ children: React.ReactNode }, { err: string | null }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { err: null };
  }
  static getDerivedStateFromError(e: any) {
    return { err: String(e?.message || 'Não foi possível calcular o DRE/Decisão agora.') };
  }
  render() {
    if (this.state.err) {
      return (
        <div className="mx-auto max-w-2xl p-6">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950 space-y-2">
            <p className="font-bold">DRE / Decisão indisponível no momento</p>
            <p>{this.state.err}</p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function RelatoriosPage() {
  return (
    <RelatoriosDreBoundary>
      <RelatoriosPageCore />
    </RelatoriosDreBoundary>
  );
}




