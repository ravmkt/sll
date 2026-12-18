import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowUpDown, BarChart3, ChevronLeft, ChevronRight, CreditCard, Download, HelpCircle,
  Lightbulb, Loader2, MapPin, MessageCircle, Package, Percent, RefreshCw, Tag, TrendingUp, Truck, Users, Wallet,
} from 'lucide-react';
import {
  Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart,
  Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import * as XLSX from 'xlsx';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, SllFilterBar, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllPeriodFilter, PERIOD_ALL, periodRange, type PeriodValue } from '@/components/sll/SllPeriodFilter';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { listCommissionMembers, type CommissionMember } from '../services/pdvComissao';
import {
  EMPTY_REPORTS_360, getReports360, syncRfvTags, type GeoShippingRow, type Reports360Data, type RfvCustomer,
} from '../services/relatorios';

type TabKey = 'geral' | 'fretes' | 'pagamentos' | 'descontos' | 'financeiro' | 'clientes' | 'produtos' | 'vendedores';
type GeoView = 'total' | 'regiao' | 'estado' | 'cidade';
type ProdSub = 'abc' | 'encalhados' | 'ruptura' | 'negativos' | 'estoque_neg';
type SortDir = 'asc' | 'desc';

const COLORS = ['#0284c7', '#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899', '#64748b'];
const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm';
const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brlShort = (v: number) => {
  const n = Number(v || 0);
  if (Math.abs(n) >= 1_000_000) return `R$ ${(n / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (Math.abs(n) >= 1_000) return `R$ ${(n / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}k`;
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
  { key: 'Campeões', badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300', desc: 'Compraram recentemente, com alta frequência e alto valor.', action: 'Acesso antecipado, programa VIP e pedidos de indicação.', waMsg: (f: string) => `Olá, ${f}! Você é um dos nossos clientes VIP. Temos novidades exclusivas!` },
  { key: 'Fiéis', badge: 'bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300', desc: 'Compram com boa recorrência.', action: 'Sugira complementos (upsell/cross-sell).', waMsg: (f: string) => `Olá, ${f}! Separamos sugestões que combinam com suas últimas compras.` },
  { key: 'Novos / Potenciais', badge: 'bg-violet-100 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300', desc: 'Compraram recentemente, mas ainda poucas vezes.', action: 'Pós-venda próximo e cupom para a 2ª compra.', waMsg: (f: string) => `Olá, ${f}! Obrigado pela compra recente. Preparamos um mimo para a próxima!` },
  { key: 'Em Risco', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300', desc: 'Já foram recorrentes, mas estão sumidos.', action: 'Oferta personalizada de retenção.', waMsg: (f: string) => `Olá, ${f}! Sentimos sua falta. Liberamos uma condição especial para você voltar!` },
  { key: 'Hibernando', badge: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300', desc: 'Baixa frequência e muito tempo sem comprar.', action: 'Reativação de baixo custo.', waMsg: (f: string) => `Olá, ${f}! Faz tempo desde seu último pedido. Temos novidades especiais!` },
];

const rfvMeta = (seg: string) => RFV_SEGMENTS.find((s) => s.key === seg) ?? RFV_SEGMENTS[4];
const waUrl = (c: RfvCustomer): string | null => {
  const d = String(c.phone ?? '').replace(/\D/g, '');
  if (d.length < 10) return null;
  const full = d.startsWith('55') && d.length >= 12 ? d : `55${d}`;
  return `https://wa.me/${full}?text=${encodeURIComponent(rfvMeta(c.segment).waMsg((c.name || '').trim().split(' ')[0] || 'cliente'))}`;
};

const VALID_TABS: TabKey[] = ['geral', 'fretes', 'pagamentos', 'descontos', 'financeiro', 'clientes', 'produtos', 'vendedores'];

export default function RelatoriosPage() {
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
  const [rfvHelpOpen, setRfvHelpOpen] = useState(false);

  const [abcSearch, setAbcSearch] = useState('');
  const [abcPage, setAbcPage] = useState(1);
  const [abcSort, setAbcSort] = useState<{ key: 'revenue' | 'qty' | 'stock_qty' | 'margin_pct' | 'coverage_days'; dir: SortDir }>({ key: 'revenue', dir: 'desc' });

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

  const shippingInsights = useMemo(() => {
    const out: { title: string; body: string }[] = [];
    if (k.orders_with_shipping >= 10) {
      const sMin = Math.ceil((k.avg_ticket * 1.15) / 10) * 10;
      out.push({ title: `Frete grátis acima de ${brl(sMin)}`, body: `Frete médio de ${brl(k.avg_shipping)} (${pct(k.shipping_pct)} da receita) em ${k.orders_with_shipping} pedidos com frete. Oferecer grátis a partir de ${brl(sMin)} tende a puxar o ticket para cima.` });
    }
    const worstRegion = data.by_region.filter((r) => r.label !== 'Não informado' && r.orders >= 5).sort((a, b) => b.shipping_pct - a.shipping_pct)[0];
    if (worstRegion && worstRegion.shipping_pct >= 8) {
      out.push({ title: `Região ${worstRegion.label} pesa mais (${pct(worstRegion.shipping_pct)})`, body: `${brl(worstRegion.shipping_total)} de frete para ${brl(worstRegion.revenue)} em vendas. Considere tabela regional ou piso maior nessa região.` });
    }
    if (k.promo_shipping_count > 0 && k.promo_shipping_cost > 0) {
      const mult = k.promo_shipping_revenue / k.promo_shipping_cost;
      out.push({ title: `Cada R$ 1 em frete promo gerou ${brl(mult)}`, body: `${k.promo_shipping_count} pedido(s) promocionais: ${brl(k.promo_shipping_cost)} investidos vs ${brl(k.promo_shipping_revenue)} em vendas.` });
    }
    if (sub.labeled_orders >= 5 && sub.subsidy_total > 0) {
      out.push({ title: `Subsídio real de ${brl(sub.subsidy_total)}`, body: `Nas ${sub.labeled_orders} etiquetas compradas, o custo real (${brl(sub.real_label_cost)}) superou o frete cobrado (${brl(sub.charged_on_labeled)}).` });
    }
    if (out.length === 0) {
      out.push({ title: `Cobertura de frete em ${pct(k.shipping_coverage_pct)}`, body: 'Com mais pedidos com valor de frete e UF preenchidos, as sugestões automáticas serão exibidas aqui.' });
    }
    return out;
  }, [k, data.by_region, sub]);

  const paymentInsights = useMemo(() => {
    const out: { title: string; body: string }[] = [];
    const pix = data.payment_methods.find((p) => p.method === 'PIX');
    const card = data.payment_methods.find((p) => p.method === 'Cartão de Crédito');
    if (pix && k.revenue > 0) {
      const share = (pix.total / k.revenue) * 100;
      out.push({ title: `PIX representa ${pct(share)} da receita`, body: `Ticket médio no PIX: ${brl(pix.avg_ticket)} (${pix.orders} pedidos).${card ? ` No Cartão de Crédito: ${brl(card.avg_ticket)} (${card.orders} pedidos).` : ''}` });
    }
    if (k.fees_total > 0 && k.revenue > 0) {
      out.push({ title: `Taxas: ${brl(k.fees_total)} (${pct((k.fees_total / k.revenue) * 100)})`, body: 'Pequeno desconto no PIX costuma preservar margem líquida ao reduzir o custo do cartão parcelado.' });
    }
    if (bf.pending > 0 && bf.pending_amount > 0) {
      out.push({ title: `${bf.pending} boleto(s) em aberto (${brl(bf.pending_amount)})`, body: 'Enviar lembrete no WhatsApp antes do vencimento aumenta a taxa de conversão.' });
    }
    return out;
  }, [data.payment_methods, k, bf]);

  const topInsights = useMemo(() => {
    const out: { title: string; body: string; cta?: string; go?: TabKey }[] = [];
    if (shippingInsights[0]) out.push({ title: shippingInsights[0].title, body: shippingInsights[0].body, cta: 'Ver Fretes', go: 'fretes' });
    if (fin.overdue_receivable > 0) out.push({ title: `Inadimplência: ${brl(fin.overdue_receivable)}`, body: 'Contas a receber vencidas exigem cobrança ativa.', cta: 'Ver Financeiro', go: 'financeiro' });
    if (data.dead_stock.length > 0) {
      const val = data.dead_stock.reduce((a, b) => a + Number(b.stock_value || 0), 0);
      out.push({ title: `${data.dead_stock.length} SKUs encalhados (60d+)`, body: `${brl(val)} parados em estoque sem giro recente.`, cta: 'Ver Produtos', go: 'produtos' });
    }
    if (ss.negative_skus > 0) out.push({ title: `${ss.negative_skus} produto(s) c/ estoque negativo`, body: 'Revise entradas e ajustes para manter o saldo real.', cta: 'Corrigir', go: 'produtos' });
    return out.slice(0, 4);
  }, [shippingInsights, fin, data.dead_stock, ss.negative_skus]);

  const geoRows: GeoShippingRow[] = useMemo(() => {
    if (geoView === 'total') return [{ label: 'Total Geral', orders: k.orders_count, orders_with_shipping: k.orders_with_shipping, revenue: k.revenue, shipping_total: k.shipping_total, avg_shipping: k.avg_shipping, shipping_pct: k.shipping_pct, avg_ticket: k.avg_ticket }];
    if (geoView === 'regiao') return data.by_region.filter((r) => r.label !== 'Não informado');
    if (geoView === 'estado') return data.by_state.filter((r) => r.label !== 'NI');
    return data.by_city;
  }, [geoView, data.by_region, data.by_state, data.by_city, k]);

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

  const rfvSummary = useMemo(() => {
    const map = new Map<string, { segment: string; count: number; monetary: number }>();
    for (const s of RFV_SEGMENTS) map.set(s.key, { segment: s.key, count: 0, monetary: 0 });
    for (const r of data.rfv) {
      const cur = map.get(r.segment) ?? { segment: r.segment, count: 0, monetary: 0 };
      cur.count += 1; cur.monetary += Number(r.monetary || 0); map.set(r.segment, cur);
    }
    return Array.from(map.values());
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
    list.sort((a, b) => abcSort.dir === 'asc' ? Number(a[abcSort.key]) - Number(b[abcSort.key]) : Number(b[abcSort.key]) - Number(a[abcSort.key]));
    return list;
  }, [data.abc_curve, abcSearch, abcSort]);
  const abcTotalPages = Math.max(1, Math.ceil(filteredAbc.length / 25));
  const abcSlice = filteredAbc.slice((abcPage - 1) * 25, abcPage * 25);

  const toggleAbcSort = (key: 'revenue' | 'qty' | 'stock_qty' | 'margin_pct' | 'coverage_days') => {
    setAbcSort((prev) => prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' });
    setAbcPage(1);
  };

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([k]), 'KPIs');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.channels), 'Canais');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.payment_methods), 'Pagamentos');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.by_region), 'Fretes_Regiao');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.shipping_by_provider), 'Transportadoras');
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
    const rows = filteredRfv.map((r) => ({ Cliente: r.name, Segmento: r.segment, UF: r.uf, Origem: r.origin, Telefone: r.phone || '', Email: r.email || '', 'Recência (dias)': r.recency_days, Frequência: r.frequency, 'Valor Total (R$)': r.monetary, RFV: `${r.r_score}${r.f_score}${r.m_score}` }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Clientes_RFV');
    XLSX.writeFile(wb, `clientes-rfv-${(rfvFilter || 'todos').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.xlsx`);
    showSuccess(`${rows.length} cliente(s) exportado(s).`);
  };

  const tabs: { key: TabKey; label: string; icon: any }[] = [
    { key: 'geral', label: 'Visão Geral', icon: BarChart3 },
    { key: 'fretes', label: 'Fretes', icon: Truck },
    { key: 'pagamentos', label: 'Pagamentos', icon: CreditCard },
    { key: 'descontos', label: 'Descontos', icon: Percent },
    { key: 'financeiro', label: 'Financeiro', icon: Wallet },
    { key: 'clientes', label: 'Clientes & RFV', icon: Users },
    { key: 'produtos', label: 'Produtos & ABC', icon: Package },
    { key: 'vendedores', label: 'Vendedores & UF', icon: MapPin },
  ];

  const boletoConv = bf.issued > 0 ? (bf.paid / bf.issued) * 100 : 0;

  return (
    <div className="space-y-5 pb-12">
      <SllPageHeader
        title="Relatórios 360°"
        subtitle="Central de decisão com comparação de período, insights, DRE, fretes, pagamentos, LTV, RFV e estoque."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-xs font-bold text-slate-600 dark:border-slate-700 dark:text-slate-300">
              <input type="checkbox" checked={includeLegacy} onChange={(e) => setIncludeLegacy(e.target.checked)} className="h-3.5 w-3.5 cursor-pointer accent-[color:var(--sll-b-brand)]" />
              Incluir histórico migrado (Bling)
            </label>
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

      {!includeLegacy && k.legacy_in_range > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
          <span className="flex items-center gap-2 font-semibold">
            <AlertTriangle size={14} /> {k.legacy_in_range.toLocaleString('pt-BR')} pedido(s) do histórico migrado (Bling/Legado) estão ocultos.
          </span>
          <button type="button" onClick={() => setIncludeLegacy(true)} className="cursor-pointer font-bold underline">Incluir mesmo assim</button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-700">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button key={t.key} type="button" onClick={() => setTab(t.key)} className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition', active ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm' : 'border border-slate-200 bg-[color:var(--sll-b-bg-0)] text-slate-600 hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:text-slate-300')}>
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
              {topInsights.length > 0 && (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  {topInsights.map((ins) => (
                    <div key={ins.title} className="flex flex-col justify-between rounded-2xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-800/50 dark:bg-amber-950/25">
                      <div>
                        <p className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900 dark:text-amber-300"><Lightbulb size={14} /> {ins.title}</p>
                        <p className="mt-1 text-xs text-amber-900/80 dark:text-amber-200/80">{ins.body}</p>
                      </div>
                      {ins.go && <button type="button" onClick={() => setTab(ins.go!)} className="mt-2 w-fit cursor-pointer text-[11px] font-bold text-[color:var(--sll-b-brand)] hover:underline">{ins.cta} →</button>}
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Vendas</p><p className="mt-1 text-xl font-black tabular-nums">{k.orders_count.toLocaleString('pt-BR')}</p>{k.has_comparison && deltaBadge(k.orders_count, k.prev_orders_count)}</div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Receita</p><p className="mt-1 text-xl font-black tabular-nums">{brl(k.revenue)}</p>{k.has_comparison && deltaBadge(k.revenue, k.prev_revenue)}</div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Ticket Médio</p><p className="mt-1 text-xl font-black tabular-nums">{brl(k.avg_ticket)}</p>{k.has_comparison && deltaBadge(k.avg_ticket, k.prev_avg_ticket)}</div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Cancelamento</p><p className="mt-1 text-xl font-black tabular-nums">{pct(k.cancel_rate)}</p>{k.has_comparison && deltaBadge(k.cancel_rate, k.prev_cancel_rate, true)}</div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Lucro Bruto</p><p className="mt-1 text-xl font-black tabular-nums">{brl(k.gross_profit)}</p>{k.has_comparison && deltaBadge(k.gross_profit, k.prev_gross_profit)}</div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Lucro Líquido</p><p className="mt-1 text-xl font-black tabular-nums">{brl(k.net_profit)}</p>{k.has_comparison && deltaBadge(k.net_profit, k.prev_net_profit)}</div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Produtos Vendidos</p><p className="mt-1 text-xl font-black tabular-nums">{k.items_qty.toLocaleString('pt-BR')}</p>{k.has_comparison && deltaBadge(k.items_qty, k.prev_items_qty)}</div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Recorrentes</p><p className="mt-1 text-xl font-black tabular-nums">{pct(k.recurring_rate)}</p><p className="text-[10px] text-slate-400">{k.recurring_customers} de {k.customers_count}</p>{k.has_comparison && deltaBadge(k.recurring_rate, k.prev_recurring_rate)}</div>
              </div>

              <div className={cardCls}>
                <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold"><TrendingUp size={16} className="text-[color:var(--sll-b-brand)]" /> Evolução de Receita + Média Móvel (7d)</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data.daily_series}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                      <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => brl(Number(v))} />
                      <Legend />
                      <Area type="monotone" dataKey="revenue" name="Receita" stroke="#0284c7" fill="#0284c7" fillOpacity={0.18} strokeWidth={2} />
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
                      {data.channels.map((ch) => <tr key={ch.channel}><td className="py-2 font-semibold">{ch.channel}</td><td className="py-2 text-right">{ch.orders}</td><td className="py-2 text-right">{brl(ch.avg_ticket)}</td><td className="py-2 text-right font-bold">{brl(ch.total)}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'fretes' && (
            <div className="space-y-4">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {shippingInsights.map((ins) => (
                  <div key={ins.title} className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-800/50 dark:bg-amber-950/25">
                    <p className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900 dark:text-amber-300"><Lightbulb size={14} /> {ins.title}</p>
                    <p className="mt-1 text-xs text-amber-900/80 dark:text-amber-200/80">{ins.body}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Frete Cobrado</p><p className="mt-1 text-xl font-black">{brl(k.shipping_total)}</p><p className="text-[10px] text-slate-400">{k.orders_with_shipping} pedido(s) ({pct(k.shipping_coverage_pct)})</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Frete Médio</p><p className="mt-1 text-xl font-black">{brl(k.avg_shipping)}</p><p className="text-[10px] text-slate-400">Sobre {k.orders_with_shipping} pedidos c/ frete</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Etiquetas (Custo Real)</p><p className="mt-1 text-xl font-black">{brl(sub.real_label_cost)}</p><p className="text-[10px] text-slate-400">{sub.labeled_orders} etiqueta(s)</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Subsídio da Loja</p><p className={cn('mt-1 text-xl font-black', sub.subsidy_total > 0 ? 'text-rose-600' : 'text-emerald-600')}>{brl(sub.subsidy_total)}</p><p className="text-[10px] text-slate-400">Custo etiqueta − cobrado</p></div>
              </div>

              <div className={cardCls}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold">Custo Médio e Proporção Frete × Receita</h3>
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
                        <Bar dataKey="avg_shipping" name="Frete médio" fill="#0284c7" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="max-h-64 overflow-auto">
                    <table className="w-full text-xs">
                      <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Local</th><th className="py-2 text-right">Envios</th><th className="py-2 text-right">Frete</th><th className="py-2 text-right">Pedidos</th><th className="py-2 text-right">%</th></tr></thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {geoRows.map((g) => <tr key={g.label}><td className="py-2 font-semibold">{g.label}</td><td className="py-2 text-right">{g.orders}</td><td className="py-2 text-right">{brl(g.shipping_total)}</td><td className="py-2 text-right font-semibold">{brl(g.revenue)}</td><td className="py-2 text-right font-bold">{pct(g.shipping_pct)}</td></tr>)}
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
                            <td className="py-2 text-right">{sp.delay_pct > 0 ? pct(sp.delay_pct) : '—'}</td>
                            <td className="py-2 text-right">{sp.cost_per_kg > 0 ? brl(sp.cost_per_kg) : '—'}</td>
                            <td className="py-2 text-right font-bold">{pct(sp.shipping_pct)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Histograma de Ticket (ponto ideal p/ Frete Grátis)</h3>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.ticket_hist}><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="bucket" tick={{ fontSize: 10 }} /><YAxis tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="orders" name="Pedidos" fill="#8b5cf6" radius={[6, 6, 0, 0]} /></BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'pagamentos' && (
            <div className="space-y-4">
              {paymentInsights.length > 0 && (
                <div className="grid gap-3 md:grid-cols-3">
                  {paymentInsights.map((ins) => (
                    <div key={ins.title} className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4 dark:border-sky-800/50 dark:bg-sky-950/25">
                      <p className="flex items-center gap-1.5 text-xs font-extrabold text-sky-900 dark:text-sky-300"><Lightbulb size={14} /> {ins.title}</p>
                      <p className="mt-1 text-xs text-sky-900/80 dark:text-sky-200/80">{ins.body}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Boletos Emitidos</p><p className="mt-1 text-xl font-black">{bf.issued}</p><p className="text-[10px] text-slate-400">Conversão: {pct(boletoConv)}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Boletos Pagos</p><p className="mt-1 text-xl font-black text-emerald-600">{bf.paid}</p><p className="text-[10px] text-slate-400">Em aberto: {bf.pending} ({brl(bf.pending_amount)})</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Sem Juros</p><p className="mt-1 text-xl font-black">{brl(isp.no_interest_total)}</p><p className="text-[10px] text-slate-400">{isp.no_interest_count} pagamento(s)</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Com Juros</p><p className="mt-1 text-xl font-black">{brl(isp.with_interest_total)}</p><p className="text-[10px] text-slate-400">Juros: {brl(isp.total_interest)}</p></div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Formas de Pagamento</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={data.payment_methods} dataKey="total" nameKey="method" cx="50%" cy="50%" outerRadius={86} label={(e) => `${e.method} (${k.revenue > 0 ? Math.round((e.total / k.revenue) * 100) : 0}%)`}>
                          {data.payment_methods.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Pie>
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Resumo por Forma</h3>
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700"><th className="py-2">Forma</th><th className="py-2 text-right">Pedidos</th><th className="py-2 text-right">Ticket</th><th className="py-2 text-right">Receita</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.payment_methods.map((pm) => <tr key={pm.method}><td className="py-2 font-semibold">{pm.method}</td><td className="py-2 text-right">{pm.orders}</td><td className="py-2 text-right">{brl(pm.avg_ticket)}</td><td className="py-2 text-right font-bold">{brl(pm.total)}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className={cardCls}>
                <h3 className="mb-3 text-sm font-extrabold">Distribuição de Parcelas (1× a 12×)</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.installments_dist}><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="installments" tickFormatter={(v) => `${v}×`} tick={{ fontSize: 11 }} /><YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} /><Tooltip formatter={(v: any) => brl(Number(v))} /><Legend /><Bar dataKey="total" name="Valor" fill="#10b981" radius={[6, 6, 0, 0]} /><Bar dataKey="fees" name="Taxas" fill="#ef4444" radius={[6, 6, 0, 0]} /></BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {tab === 'descontos' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Total em Descontos</p><p className="mt-1 text-xl font-black">{brl(disc.total_discount)}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">% Médio de Desconto</p><p className="mt-1 text-xl font-black">{pct(disc.avg_discount_pct)}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Ticket c/ Desconto</p><p className="mt-1 text-xl font-black">{brl(disc.with_discount_ticket)}</p><p className="text-[10px] text-slate-400">{disc.with_discount_orders} pedido(s)</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Ticket s/ Desconto</p><p className="mt-1 text-xl font-black">{brl(disc.without_discount_ticket)}</p><p className="text-[10px] text-slate-400">{disc.without_discount_orders} pedido(s)</p></div>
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
                      <Bar dataKey="receita" name="Receita" fill="#0284c7" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {tab === 'financeiro' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">A Receber Vencido</p><p className="mt-1 text-xl font-black text-rose-600">{brl(fin.overdue_receivable)}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">A Pagar Vencido</p><p className="mt-1 text-xl font-black text-amber-600">{brl(fin.overdue_payable)}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Receber (Próx. 7d)</p><p className="mt-1 text-xl font-black text-emerald-600">{brl(fin.next7_receivable)}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Pagar (Próx. 7d)</p><p className="mt-1 text-xl font-black">{brl(fin.next7_payable)}</p></div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">DRE Simplificado (Período)</h3>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      <tr><td className="py-2">Receita de Vendas</td><td className="py-2 text-right font-bold">{brl(k.revenue)}</td></tr>
                      <tr><td className="py-2 text-slate-500">(−) Custo dos Produtos (CMV)</td><td className="py-2 text-right text-rose-600">− {brl(k.cost_total)}</td></tr>
                      <tr><td className="py-2 font-semibold">(=) Lucro Bruto</td><td className="py-2 text-right font-bold">{brl(k.gross_profit)}</td></tr>
                      <tr><td className="py-2 text-slate-500">(−) Fretes</td><td className="py-2 text-right text-rose-600">− {brl(k.shipping_total)}</td></tr>
                      <tr><td className="py-2 text-slate-500">(−) Taxas de Pagamento</td><td className="py-2 text-right text-rose-600">− {brl(k.fees_total)}</td></tr>
                      <tr><td className="py-2 text-sm font-black">(=) Resultado Líquido</td><td className="py-2 text-right text-sm font-black text-emerald-600">{brl(k.net_profit)}</td></tr>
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
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">LTV Médio</p><p className="mt-1 text-xl font-black">{brl(cm.ltv_avg)}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Intervalo Médio</p><p className="mt-1 text-xl font-black">{cm.avg_days_between}d</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Recompra 30d</p><p className="mt-1 text-xl font-black">{pct(cm.repurchase_30_pct)}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Recompra 60d</p><p className="mt-1 text-xl font-black">{pct(cm.repurchase_60_pct)}</p></div>
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Recompra 90d</p><p className="mt-1 text-xl font-black">{pct(cm.repurchase_90_pct)}</p></div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Novos × Recorrentes (Evolução)</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={data.new_rec_month}><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="month" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} /><Tooltip /><Legend /><Line type="monotone" dataKey="new_orders" name="Novos" stroke="#0284c7" strokeWidth={2.5} dot={{ r: 3 }} /><Line type="monotone" dataKey="recurring_orders" name="Recorrentes" stroke="#10b981" strokeWidth={2.5} dot={{ r: 3 }} /></LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Segmentação RFV</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={rfvSummary} layout="vertical"><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis type="number" tickFormatter={brlShort} tick={{ fontSize: 11 }} /><YAxis type="category" dataKey="segment" width={130} tick={{ fontSize: 11 }} /><Tooltip formatter={(v: any) => brl(Number(v))} /><Bar dataKey="monetary" name="Valor" fill="#8b5cf6" radius={[0, 8, 8, 0]} /></BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className={cardCls}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold">Matriz RFV ({filteredRfv.length})</h3>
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
                            <td className="py-2 font-semibold">{r.name}</td>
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
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                <div className={cardCls}><p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Valor em Estoque</p><p className="mt-1 text-xl font-black">{brl(ss.total_stock_value)}</p><p className="text-[10px] text-slate-400">{ss.positive_skus} SKUs positivos</p></div>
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
                          <th className="py-2 text-right"><button type="button" onClick={() => toggleAbcSort('coverage_days')} className="inline-flex cursor-pointer items-center gap-1 hover:text-[color:var(--sll-b-brand)]">Giro <ArrowUpDown size={11} /></button></th>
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
                            <td className="py-2">
                              <div className="flex items-center gap-2.5">
                                <ProdThumb url={item.image_url} name={item.name} />
                                <div>
                                  <p className="font-semibold">{item.name}</p>
                                  <p className="text-[10px] text-slate-400"><span className="font-mono">{item.sku}</span>{item.category ? ` · ${item.category}` : ''}</p>
                                </div>
                              </div>
                            </td>
                            <td className={cn('py-2 text-right font-semibold', item.stock_qty < 0 && 'text-rose-600')}>{item.stock_qty}</td>
                            <td className="py-2 text-right text-slate-500">{item.coverage_days > 0 ? `${item.coverage_days}d` : '—'}</td>
                            <td className="py-2 text-right">{item.qty}</td>
                            <td className="py-2 text-right font-bold">{brl(item.revenue)}</td>
                            <td className="py-2 text-right text-emerald-600">{pct(item.margin_pct)}</td>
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
                  <h3 className="mb-3 text-sm font-extrabold">Produtos com Margem Negativa</h3>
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
                      <BarChart data={data.by_state.filter((s) => s.label !== 'NI')}><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="label" tick={{ fontSize: 11 }} /><YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} /><Tooltip formatter={(v: any) => brl(Number(v))} /><Bar dataKey="revenue" name="Receita" fill="#10b981" radius={[6, 6, 0, 0]} /></BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Detalhamento por Estado</h3>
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