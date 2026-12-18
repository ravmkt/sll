import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, BarChart3, ChevronLeft, ChevronRight, CreditCard, Download, HelpCircle,
  Lightbulb, Loader2, MapPin, MessageCircle, Package, RefreshCw, TrendingUp, Truck, Users,
} from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart,
  Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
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
  EMPTY_REPORTS_360, getReports360, type GeoShippingRow, type Reports360Data, type RfvCustomer,
} from '../services/relatorios';

type TabKey = 'geral' | 'fretes' | 'pagamentos' | 'clientes' | 'produtos' | 'vendedores';
type GeoView = 'total' | 'regiao' | 'estado' | 'cidade';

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

const RFV_SEGMENTS = [
  {
    key: 'Campeões',
    badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
    desc: 'Compraram recentemente, compram com alta frequência e gastam acima da média.',
    action: 'Ofereça acesso antecipado a lançamentos, programa VIP ou peça indicações/avaliações.',
    waMsg: (f: string) => `Olá, ${f}! Você é um dos nossos clientes VIP. Temos novidades exclusivas para você!`,
  },
  {
    key: 'Fiéis',
    badge: 'bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300',
    desc: 'Compram com boa recorrência e têm ótima relação com a loja.',
    action: 'Sugira produtos complementares (upsell/cross-sell) para elevar o ticket médio.',
    waMsg: (f: string) => `Olá, ${f}! Separamos sugestões especiais que combinam com suas últimas compras.`,
  },
  {
    key: 'Novos / Potenciais',
    badge: 'bg-violet-100 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300',
    desc: 'Compraram recentemente, mas ainda poucas vezes (1 ou 2 pedidos).',
    action: 'Faça pós-venda próximo e envie cupom para incentivar a segunda compra.',
    waMsg: (f: string) => `Olá, ${f}! Esperamos que tenha gostado do seu pedido. Preparamos um mimo para a sua próxima compra!`,
  },
  {
    key: 'Em Risco',
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
    desc: 'Já foram clientes recorrentes, mas faz tempo que não compram.',
    action: 'Ação urgente de retenção: envie oferta personalizada ou lembrete de reposição.',
    waMsg: (f: string) => `Olá, ${f}! Sentimos sua falta por aqui. Preparamos uma condição especial para você voltar!`,
  },
  {
    key: 'Hibernando',
    badge: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    desc: 'Baixa frequência e muito tempo desde a última compra.',
    action: 'Teste campanhas de reativação de baixo custo antes de despriorizar da base.',
    waMsg: (f: string) => `Olá, ${f}! Faz um tempinho desde seu último pedido. Temos novidades com condições especiais!`,
  },
];

const rfvMeta = (seg: string) => RFV_SEGMENTS.find((s) => s.key === seg) ?? RFV_SEGMENTS[4];

const waUrl = (c: RfvCustomer): string | null => {
  const d = String(c.phone ?? '').replace(/\D/g, '');
  if (d.length < 10) return null;
  const full = d.startsWith('55') && d.length >= 12 ? d : `55${d}`;
  const first = (c.name || '').trim().split(' ')[0] || 'cliente';
  return `https://wa.me/${full}?text=${encodeURIComponent(rfvMeta(c.segment).waMsg(first))}`;
};

const VALID_TABS: TabKey[] = ['geral', 'fretes', 'pagamentos', 'clientes', 'produtos', 'vendedores'];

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

  const [period, setPeriod] = useState<PeriodValue>({ preset: '30d', from: '', to: '' } as PeriodValue);
  const [channel, setChannel] = useState('');
  const [stateUf, setStateUf] = useState('');
  const [payment, setPayment] = useState('');
  const [seller, setSeller] = useState('');
  const [includeLegacy, setIncludeLegacy] = useState(false);

  const [geoView, setGeoView] = useState<GeoView>('regiao');
  const [rfvFilter, setRfvFilter] = useState('');
  const [rfvSearch, setRfvSearch] = useState('');
  const [rfvPage, setRfvPage] = useState(1);
  const [rfvHelpOpen, setRfvHelpOpen] = useState(false);
  const [abcSearch, setAbcSearch] = useState('');
  const [abcPage, setAbcPage] = useState(1);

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
          from: range.from ?? null,
          to: range.to ?? null,
          channel,
          state: stateUf,
          payment,
          seller,
          includeLegacy,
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

  useEffect(() => {
    if (!lojaLoading) void load();
  }, [lojaLoading, load]);

  const k = data.kpis;

  // ========== INSIGHTS DETERMINÍSTICOS ==========
  const shippingInsights = useMemo(() => {
    const out: { title: string; body: string }[] = [];
    if (k.orders_with_shipping >= 10) {
      const suggestedMin = Math.ceil((k.avg_ticket * 1.15) / 10) * 10;
      out.push({
        title: `Frete grátis acima de ${brl(suggestedMin)}`,
        body: `Seu frete médio é ${brl(k.avg_shipping)} (${pct(k.shipping_pct)} da receita) sobre ${k.orders_with_shipping} pedidos com frete. Definir frete grátis a partir de ${brl(suggestedMin)} incentiva elevar o ticket médio (~15% acima do atual).`,
      });
    }
    const worstRegion = data.by_region.filter((r) => r.label !== 'Não informado' && r.orders >= 5).sort((a, b) => b.shipping_pct - a.shipping_pct)[0];
    if (worstRegion && worstRegion.shipping_pct >= 8) {
      out.push({
        title: `Região ${worstRegion.label} pesa mais no frete (${pct(worstRegion.shipping_pct)})`,
        body: `Foram ${brl(worstRegion.shipping_total)} de frete para ${brl(worstRegion.revenue)} em pedidos. Considere tabela regional ou valor mínimo maior para frete grátis nessa região.`,
      });
    }
    if (k.promo_shipping_count > 0) {
      const ratio = k.promo_shipping_cost > 0 ? k.promo_shipping_revenue / k.promo_shipping_cost : 0;
      out.push({
        title: `Frete Promocional: retorno de ${ratio.toFixed(1)}×`,
        body: `${k.promo_shipping_count} pedidos usaram frete promocional (gasto de ${brl(k.promo_shipping_cost)} para ${brl(k.promo_shipping_revenue)} em vendas).`,
      });
    }
    if (out.length === 0) {
      out.push({
        title: 'Cobertura de dados de frete ainda baixa',
        body: `Apenas ${pct(k.shipping_coverage_pct)} dos pedidos no filtro têm valor de frete registrado. Novos pedidos do Gestor alimentarão esses insights automaticamente.`,
      });
    }
    return out;
  }, [k, data.by_region]);

  const paymentInsights = useMemo(() => {
    const out: { title: string; body: string }[] = [];
    const pix = data.payment_methods.find((p) => p.method === 'PIX');
    const card = data.payment_methods.find((p) => p.method === 'Cartão de Crédito');
    if (pix && k.revenue > 0) {
      const share = (pix.total / k.revenue) * 100;
      out.push({
        title: `PIX representa ${pct(share)} da receita`,
        body: `Ticket médio no PIX: ${brl(pix.avg_ticket)} (${pix.orders} pedidos).${card ? ` Já no Cartão de Crédito o ticket é ${brl(card.avg_ticket)} (${card.orders} pedidos).` : ''}`,
      });
    }
    if (k.fees_total > 0 && k.revenue > 0) {
      out.push({
        title: `Taxas de pagamento: ${brl(k.fees_total)} (${pct((k.fees_total / k.revenue) * 100)})`,
        body: 'Incentivar PIX com pequeno desconto costuma melhorar a margem líquida ao migrar pedidos do cartão parcelado.',
      });
    }
    return out;
  }, [data.payment_methods, k]);

  // ========== GEO TABLE / CHART ==========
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
    if (geoView === 'regiao') return data.by_region.filter((r) => r.label !== 'Não informado');
    if (geoView === 'estado') return data.by_state.filter((r) => r.label !== 'NI');
    return data.by_city;
  }, [geoView, data.by_region, data.by_state, data.by_city, k]);

  // ========== SELLERS ==========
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
      s.orders += Number(r.orders || 0);
      s.revenue += Number(r.revenue || 0);
      sumMap.set(label, s);
    }
    return {
      sellerKeys: Array.from(keys),
      sellerChartRows: Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month)),
      sellerSummary: Array.from(sumMap.values()).sort((a, b) => b.revenue - a.revenue),
    };
  }, [data.sellers_month, sellerNames]);

  // ========== RFV PAGINADO ==========
  const rfvSummary = useMemo(() => {
    const map = new Map<string, { segment: string; count: number; monetary: number }>();
    for (const s of RFV_SEGMENTS) map.set(s.key, { segment: s.key, count: 0, monetary: 0 });
    for (const r of data.rfv) {
      const cur = map.get(r.segment) ?? { segment: r.segment, count: 0, monetary: 0 };
      cur.count += 1;
      cur.monetary += Number(r.monetary || 0);
      map.set(r.segment, cur);
    }
    return Array.from(map.values());
  }, [data.rfv]);

  const filteredRfv = useMemo(() => {
    const q = rfvSearch.trim().toLowerCase();
    return data.rfv.filter((r) => {
      if (rfvFilter && r.segment !== rfvFilter) return false;
      if (q && !r.name.toLowerCase().includes(q) && !r.email.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data.rfv, rfvFilter, rfvSearch]);

  const RFV_PER_PAGE = 25;
  const rfvTotalPages = Math.max(1, Math.ceil(filteredRfv.length / RFV_PER_PAGE));
  const rfvSlice = filteredRfv.slice((rfvPage - 1) * RFV_PER_PAGE, rfvPage * RFV_PER_PAGE);

  // ========== ABC PAGINADO ==========
  const filteredAbc = useMemo(() => {
    const q = abcSearch.trim().toLowerCase();
    return data.abc_curve.filter((item) => !q || item.sku.toLowerCase().includes(q) || item.name.toLowerCase().includes(q));
  }, [data.abc_curve, abcSearch]);

  const ABC_PER_PAGE = 25;
  const abcTotalPages = Math.max(1, Math.ceil(filteredAbc.length / ABC_PER_PAGE));
  const abcSlice = filteredAbc.slice((abcPage - 1) * ABC_PER_PAGE, abcPage * ABC_PER_PAGE);

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([data.kpis]), 'KPIs');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.channels), 'Canais');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.payment_methods), 'Pagamentos');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.by_region), 'Fretes_Regiao');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.by_state), 'Fretes_UF');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.shipping_by_provider), 'Transportadoras');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.abc_curve), 'Curva_ABC');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.rfv), 'RFV');
    XLSX.writeFile(wb, `relatorios-360-${period.preset}.xlsx`);
    showSuccess('Excel completo exportado.');
  };

  const exportRfvExcel = () => {
    if (filteredRfv.length === 0) { showError('Nenhum cliente neste filtro.'); return; }
    const rows = filteredRfv.map((r) => ({
      Cliente: r.name, Segmento: r.segment, Telefone: r.phone || '', Email: r.email || '',
      'Recência (dias)': r.recency_days, Frequência: r.frequency, 'Valor Total (R$)': r.monetary,
      RFV: `${r.r_score}${r.f_score}${r.m_score}`,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Clientes_RFV');
    XLSX.writeFile(wb, `clientes-rfv-${(rfvFilter || 'todos').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.xlsx`);
    showSuccess(`${rows.length} cliente(s) exportado(s).`);
  };

  const tabs: { key: TabKey; label: string; icon: any }[] = [
    { key: 'geral', label: 'Visão Geral', icon: BarChart3 },
    { key: 'fretes', label: 'Fretes', icon: Truck },
    { key: 'pagamentos', label: 'Pagamentos', icon: CreditCard },
    { key: 'clientes', label: 'Clientes & RFV', icon: Users },
    { key: 'produtos', label: 'Produtos & Curva ABC', icon: Package },
    { key: 'vendedores', label: 'Vendedores & Estados', icon: MapPin },
  ];

  return (
    <div className="space-y-5 pb-12">
      <SllPageHeader
        title="Relatórios 360°"
        subtitle="Central de decisão com comparação de período, cobertura de dados e insights acionáveis."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-xs font-bold text-slate-600 dark:border-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={includeLegacy}
                onChange={(e) => setIncludeLegacy(e.target.checked)}
                className="h-3.5 w-3.5 cursor-pointer accent-[color:var(--sll-b-brand)]"
              />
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
        <SllField label="Forma de pagamento" className="w-48">
          <select className={sllFieldCls} value={payment} onChange={(e) => setPayment(e.target.value)}>
            <option value="">Todas</option>
            {data.facets.payments.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </SllField>
        <SllField label="Vendedor" className="w-44">
          <select className={sllFieldCls} value={seller} onChange={(e) => setSeller(e.target.value)}>
            <option value="">Todos</option>
            {members.filter((m) => m.user_id).map((m) => (
              <option key={m.id} value={m.user_id as string}>{m.name}</option>
            ))}
          </select>
        </SllField>
      </SllFilterBar>

      {!includeLegacy && k.legacy_in_range > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
          <span className="flex items-center gap-2 font-semibold">
            <AlertTriangle size={14} />
            {k.legacy_in_range.toLocaleString('pt-BR')} pedido(s) do histórico migrado (Bling/Legado) estão ocultos para não distorcer as tendências e insights.
          </span>
          <button type="button" onClick={() => setIncludeLegacy(true)} className="cursor-pointer font-bold underline">
            Incluir mesmo assim
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-700">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition',
                active
                  ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm'
                  : 'border border-slate-200 bg-[color:var(--sll-b-bg-0)] text-slate-600 hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:text-slate-300',
              )}
            >
              <Icon size={15} /> {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="h-7 w-7 animate-spin text-[color:var(--sll-b-brand)]" /></div>
      ) : (
        <>
          {/* ========== ABA 1: VISÃO GERAL ========== */}
          {tab === 'geral' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}>
                  <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Vendas (Pedidos)</p>
                  <p className="mt-1.5 text-xl font-black tabular-nums">{k.orders_count.toLocaleString('pt-BR')}</p>
                  {k.has_comparison && deltaBadge(k.orders_count, k.prev_orders_count)}
                </div>
                <div className={cardCls}>
                  <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Receita</p>
                  <p className="mt-1.5 text-xl font-black tabular-nums">{brl(k.revenue)}</p>
                  {k.has_comparison && deltaBadge(k.revenue, k.prev_revenue)}
                </div>
                <div className={cardCls}>
                  <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Ticket Médio</p>
                  <p className="mt-1.5 text-xl font-black tabular-nums">{brl(k.avg_ticket)}</p>
                  {k.has_comparison && deltaBadge(k.avg_ticket, k.prev_avg_ticket)}
                </div>
                <div className={cardCls}>
                  <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Taxa de Cancelamento</p>
                  <p className="mt-1.5 text-xl font-black tabular-nums">{pct(k.cancel_rate)}</p>
                  {k.has_comparison && deltaBadge(k.cancel_rate, k.prev_cancel_rate, true)}
                </div>
                <div className={cardCls}>
                  <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Lucro Bruto</p>
                  <p className="mt-1.5 text-xl font-black tabular-nums">{brl(k.gross_profit)}</p>
                  <p className="mt-0.5 text-[10px] text-[color:var(--sll-text-muted)]">Receita − custo dos itens</p>
                </div>
                <div className={cardCls}>
                  <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Lucro Líquido</p>
                  <p className="mt-1.5 text-xl font-black tabular-nums">{brl(k.net_profit)}</p>
                  <p className="mt-0.5 text-[10px] text-[color:var(--sll-text-muted)]">− frete e taxas</p>
                </div>
                <div className={cardCls}>
                  <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Produtos Vendidos</p>
                  <p className="mt-1.5 text-xl font-black tabular-nums">{k.items_qty.toLocaleString('pt-BR')}</p>
                </div>
                <div className={cardCls}>
                  <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Clientes Recorrentes</p>
                  <p className="mt-1.5 text-xl font-black tabular-nums">{pct(k.recurring_rate)}</p>
                  <p className="mt-0.5 text-[10px] text-[color:var(--sll-text-muted)]">{k.recurring_customers} de {k.customers_count} clientes</p>
                </div>
              </div>

              <div className={cardCls}>
                <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold">
                  <TrendingUp size={16} className="text-[color:var(--sll-b-brand)]" /> Evolução de Receita no Período
                </h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.daily_series}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                      <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => brl(Number(v))} />
                      <Area type="monotone" dataKey="revenue" name="Receita" stroke="#0284c7" fill="#0284c7" fillOpacity={0.2} strokeWidth={2} />
                    </AreaChart>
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
                        <Bar dataKey="total" name="Receita" radius={[8, 8, 0, 0]}>
                          {data.channels.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Detalhamento por Canal</h3>
                  <div className="max-h-56 overflow-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                          <th className="py-2">Canal</th>
                          <th className="py-2 text-right">Pedidos</th>
                          <th className="py-2 text-right">Ticket</th>
                          <th className="py-2 text-right">Receita</th>
                          <th className="py-2 text-right">%</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.channels.map((ch) => (
                          <tr key={ch.channel}>
                            <td className="py-2 font-semibold">{ch.channel}</td>
                            <td className="py-2 text-right">{ch.orders}</td>
                            <td className="py-2 text-right">{brl(ch.avg_ticket)}</td>
                            <td className="py-2 text-right font-bold">{brl(ch.total)}</td>
                            <td className="py-2 text-right">{k.revenue > 0 ? pct((ch.total / k.revenue) * 100) : '0%'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========== ABA 2: FRETES ========== */}
          {tab === 'fretes' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className={cardCls}>
                  <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Gasto Total c/ Fretes</p>
                  <p className="mt-1.5 text-xl font-black tabular-nums">{brl(k.shipping_total)}</p>
                  <p className="mt-0.5 text-[10px] text-[color:var(--sll-text-muted)]">{k.orders_with_shipping} pedido(s) com frete ({pct(k.shipping_coverage_pct)})</p>
                </div>
                <div className={cardCls}>
                  <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Frete Médio</p>
                  <p className="mt-1.5 text-xl font-black tabular-nums">{brl(k.avg_shipping)}</p>
                  <p className="mt-0.5 text-[10px] text-[color:var(--sll-text-muted)]">Sobre {k.orders_with_shipping} pedido(s) c/ frete</p>
                </div>
                <div className={cardCls}>
                  <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Frete % da Receita</p>
                  <p className="mt-1.5 text-xl font-black tabular-nums">{pct(k.shipping_pct)}</p>
                  <p className="mt-0.5 text-[10px] text-[color:var(--sll-text-muted)]">Custo ÷ valor dos pedidos</p>
                </div>
                <div className={cardCls}>
                  <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">Frete Grátis / Promo</p>
                  <p className="mt-1.5 text-xl font-black tabular-nums">{k.free_shipping_count.toLocaleString('pt-BR')}</p>
                  <p className="mt-0.5 text-[10px] text-[color:var(--sll-text-muted)]">Promocional: {k.promo_shipping_count} ({brl(k.promo_shipping_cost)})</p>
                </div>
              </div>

              {/* Insights de Frete */}
              <div className="grid gap-3 md:grid-cols-3">
                {shippingInsights.map((ins) => (
                  <div key={ins.title} className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-800/50 dark:bg-amber-950/25">
                    <p className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900 dark:text-amber-300">
                      <Lightbulb size={15} /> {ins.title}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-amber-900/80 dark:text-amber-200/80">{ins.body}</p>
                  </div>
                ))}
              </div>

              {/* Gráfico dinâmico: Total / Região / Estado / Cidade */}
              <div className={cardCls}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold">Custo Médio e Proporção de Frete vs Receita</h3>
                    <p className="text-xs text-[color:var(--sll-text-muted)]">Cobertura de UF nos pedidos: <strong>{pct(k.uf_coverage_pct)}</strong></p>
                  </div>
                  <div className="flex items-center gap-1 rounded-xl border border-slate-200 p-1 dark:border-slate-700">
                    {([
                      { key: 'total', label: 'Total' },
                      { key: 'regiao', label: 'Região' },
                      { key: 'estado', label: 'Estado' },
                      { key: 'cidade', label: 'Cidade' },
                    ] as { key: GeoView; label: string }[]).map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setGeoView(opt.key)}
                        className={cn(
                          'cursor-pointer rounded-lg px-3 py-1 text-xs font-bold transition',
                          geoView === opt.key ? 'bg-[color:var(--sll-b-brand)] text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300',
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={geoRows.slice(0, 12)}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                        <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Legend />
                        <Bar dataKey="avg_shipping" name="Frete médio" fill="#0284c7" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="max-h-72 overflow-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                          <th className="py-2">Local</th>
                          <th className="py-2 text-right">Envios</th>
                          <th className="py-2 text-right">Frete</th>
                          <th className="py-2 text-right">Pedidos</th>
                          <th className="py-2 text-right">Médio</th>
                          <th className="py-2 text-right">%</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {geoRows.map((g) => (
                          <tr key={g.label}>
                            <td className="py-2 font-semibold">{g.label}</td>
                            <td className="py-2 text-right">{g.orders}</td>
                            <td className="py-2 text-right">{brl(g.shipping_total)}</td>
                            <td className="py-2 text-right font-semibold">{brl(g.revenue)}</td>
                            <td className="py-2 text-right">{brl(g.avg_shipping)}</td>
                            <td className="py-2 text-right font-bold">{pct(g.shipping_pct)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Proporção Frete × Receita por Modalidade</h3>
                  <div className="max-h-72 overflow-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                          <th className="py-2">Modalidade</th>
                          <th className="py-2 text-right">Envios</th>
                          <th className="py-2 text-right">Custo Frete</th>
                          <th className="py-2 text-right">Valor Pedidos</th>
                          <th className="py-2 text-right">%</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.shipping_by_provider.map((sp) => (
                          <tr key={sp.provider}>
                            <td className="py-2 font-semibold">{sp.provider}</td>
                            <td className="py-2 text-right">{sp.orders}</td>
                            <td className="py-2 text-right">{brl(sp.total)}</td>
                            <td className="py-2 text-right font-semibold">{brl(sp.revenue)}</td>
                            <td className="py-2 text-right font-bold">{pct(sp.shipping_pct)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className={cardCls}>
                  <h3 className="mb-1 text-sm font-extrabold">Histograma de Ticket (ponto ideal p/ Frete Grátis)</h3>
                  <p className="mb-3 text-xs text-[color:var(--sll-text-muted)]">Veja em qual faixa se concentra a maioria dos pedidos.</p>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.ticket_hist}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="bucket" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="orders" name="Pedidos" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========== ABA 3: PAGAMENTOS ========== */}
          {tab === 'pagamentos' && (
            <div className="space-y-4">
              {paymentInsights.length > 0 && (
                <div className="grid gap-3 md:grid-cols-2">
                  {paymentInsights.map((ins) => (
                    <div key={ins.title} className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4 dark:border-sky-800/50 dark:bg-sky-950/25">
                      <p className="flex items-center gap-1.5 text-xs font-extrabold text-sky-900 dark:text-sky-300">
                        <Lightbulb size={15} /> {ins.title}
                      </p>
                      <p className="mt-1.5 text-xs text-sky-900/80 dark:text-sky-200/80">{ins.body}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Formas de Pagamento</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={data.payment_methods}
                          dataKey="total"
                          nameKey="method"
                          cx="50%"
                          cy="50%"
                          outerRadius={88}
                          label={(e) => `${e.method} (${k.revenue > 0 ? Math.round((e.total / k.revenue) * 100) : 0}%)`}
                        >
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
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                        <th className="py-2">Forma</th>
                        <th className="py-2 text-right">Pedidos</th>
                        <th className="py-2 text-right">Ticket</th>
                        <th className="py-2 text-right">Receita</th>
                        <th className="py-2 text-right">%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.payment_methods.map((pm) => (
                        <tr key={pm.method}>
                          <td className="py-2 font-semibold">{pm.method}</td>
                          <td className="py-2 text-right">{pm.orders}</td>
                          <td className="py-2 text-right">{brl(pm.avg_ticket)}</td>
                          <td className="py-2 text-right font-bold">{brl(pm.total)}</td>
                          <td className="py-2 text-right">{k.revenue > 0 ? pct((pm.total / k.revenue) * 100) : '0%'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className={cardCls}>
                <h3 className="mb-3 text-sm font-extrabold">Distribuição de Parcelas (1× a 12×)</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.installments_dist}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="installments" tickFormatter={(v) => `${v}×`} tick={{ fontSize: 11 }} />
                      <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => brl(Number(v))} />
                      <Legend />
                      <Bar dataKey="total" name="Valor" fill="#10b981" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="fees" name="Taxas" fill="#ef4444" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {/* ========== ABA 4: CLIENTES & RFV ========== */}
          {tab === 'clientes' && (
            <div className="space-y-4">
              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Clientes Novos × Recorrentes (Evolução)</h3>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={data.new_rec_month}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend />
                        <Line type="monotone" dataKey="new_orders" name="Novos" stroke="#0284c7" strokeWidth={2.5} dot={{ r: 3 }} />
                        <Line type="monotone" dataKey="recurring_orders" name="Recorrentes" stroke="#10b981" strokeWidth={2.5} dot={{ r: 3 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Segmentação RFV (Receita por Categoria)</h3>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={rfvSummary} layout="vertical">
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis type="number" tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                        <YAxis type="category" dataKey="segment" width={130} tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Bar dataKey="monetary" name="Valor" fill="#8b5cf6" radius={[0, 8, 8, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className={cardCls}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-extrabold">Matriz RFV ({filteredRfv.length} clientes)</h3>
                    <p className="text-xs text-[color:var(--sll-text-muted)]">Filtre uma categoria, exporte para campanha ou chame no WhatsApp.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={rfvSearch}
                      onChange={(e) => { setRfvSearch(e.target.value); setRfvPage(1); }}
                      placeholder="Buscar cliente..."
                      className={sllFieldCls + ' !w-44 !py-1.5 !text-xs'}
                    />
                    <button type="button" onClick={() => setRfvHelpOpen(true)} className={sllBtnGhost + ' !py-1.5 !text-xs'}>
                      <HelpCircle size={14} /> Entender categorias
                    </button>
                    <button type="button" onClick={exportRfvExcel} className={sllBtnPrimary + ' !py-1.5 !text-xs'}>
                      <Download size={14} /> Exportar ({filteredRfv.length})
                    </button>
                  </div>
                </div>

                <div className="mb-3 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => { setRfvFilter(''); setRfvPage(1); }}
                    className={cn(
                      'cursor-pointer rounded-full px-3 py-1 text-xs font-bold transition',
                      rfvFilter === '' ? 'bg-[color:var(--sll-b-brand)] text-white' : 'border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300',
                    )}
                  >
                    Todos ({data.rfv.length})
                  </button>
                  {rfvSummary.map((s) => (
                    <button
                      key={s.segment}
                      type="button"
                      onClick={() => { setRfvFilter(s.segment); setRfvPage(1); }}
                      className={cn(
                        'cursor-pointer rounded-full px-3 py-1 text-xs font-bold transition',
                        rfvFilter === s.segment ? 'bg-[color:var(--sll-b-brand)] text-white' : 'border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300',
                      )}
                    >
                      {s.segment} ({s.count})
                    </button>
                  ))}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                        <th className="py-2">Cliente</th>
                        <th className="py-2">Categoria</th>
                        <th className="py-2 text-right">Recência</th>
                        <th className="py-2 text-right">Frequência</th>
                        <th className="py-2 text-right">Valor</th>
                        <th className="py-2 text-center">RFV</th>
                        <th className="py-2 text-center">WhatsApp</th>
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
                            <td className="py-2 text-right">{r.recency_days}d</td>
                            <td className="py-2 text-right">{r.frequency}</td>
                            <td className="py-2 text-right font-bold">{brl(r.monetary)}</td>
                            <td className="py-2 text-center font-mono">{r.r_score}{r.f_score}{r.m_score}</td>
                            <td className="py-2 text-center">
                              {link ? (
                                <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex rounded-lg bg-emerald-50 p-1.5 text-emerald-600 hover:bg-emerald-600 hover:text-white dark:bg-emerald-950/40 dark:text-emerald-400">
                                  <MessageCircle size={14} />
                                </a>
                              ) : <span className="text-[10px] text-slate-400">—</span>}
                            </td>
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

          {/* ========== ABA 5: PRODUTOS & CURVA ABC ========== */}
          {tab === 'produtos' && (
            <div className="space-y-4">
              <div className={cardCls}>
                <h3 className="mb-3 text-sm font-extrabold">Top 10 Produtos (Faturamento)</h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.top_products.slice(0, 10)}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="sku" tick={{ fontSize: 10 }} />
                      <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => brl(Number(v))} />
                      <Bar dataKey="revenue" name="Faturamento" fill="#0284c7" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className={cardCls}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold">Curva ABC ({filteredAbc.length} itens · fecha em 100%)</h3>
                  <input
                    value={abcSearch}
                    onChange={(e) => { setAbcSearch(e.target.value); setAbcPage(1); }}
                    placeholder="Buscar SKU ou produto..."
                    className={sllFieldCls + ' !w-52 !py-1.5 !text-xs'}
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                        <th className="py-2">Classe</th>
                        <th className="py-2">SKU</th>
                        <th className="py-2">Produto</th>
                        <th className="py-2 text-right">Qtd</th>
                        <th className="py-2 text-right">Receita</th>
                        <th className="py-2 text-right">Margem</th>
                        <th className="py-2 text-right">% Part.</th>
                        <th className="py-2 text-right">% Acum.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {abcSlice.map((item) => (
                        <tr key={item.sku}>
                          <td className="py-2">
                            <span className={cn(
                              'inline-flex h-5 w-5 items-center justify-center rounded-md text-[10px] font-black',
                              item.abc_class === 'A' ? 'bg-emerald-100 text-emerald-700' : item.abc_class === 'B' ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600',
                            )}>
                              {item.abc_class}
                            </span>
                          </td>
                          <td className="py-2 font-mono">{item.sku}</td>
                          <td className="py-2 font-semibold">{item.name}</td>
                          <td className="py-2 text-right">{item.qty}</td>
                          <td className="py-2 text-right font-bold">{brl(item.revenue)}</td>
                          <td className="py-2 text-right text-emerald-600">{pct(item.margin_pct)}</td>
                          <td className="py-2 text-right">{pct(item.share_pct)}</td>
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
            </div>
          )}

          {/* ========== ABA 6: VENDEDORES & ESTADOS ========== */}
          {tab === 'vendedores' && (
            <div className="space-y-4">
              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Evolução por Vendedor</h3>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={sellerChartRows}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Legend />
                        {sellerKeys.map((key, i) => (
                          <Line key={key} type="monotone" dataKey={key} stroke={COLORS[i % COLORS.length]} strokeWidth={2.5} dot={{ r: 3 }} />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Ranking de Vendedores</h3>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                        <th className="py-2">Vendedor</th>
                        <th className="py-2 text-right">Pedidos</th>
                        <th className="py-2 text-right">Ticket</th>
                        <th className="py-2 text-right">Receita</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {sellerSummary.map((s) => (
                        <tr key={s.name}>
                          <td className="py-2 font-semibold">{s.name}</td>
                          <td className="py-2 text-right">{s.orders}</td>
                          <td className="py-2 text-right">{brl(s.orders > 0 ? s.revenue / s.orders : 0)}</td>
                          <td className="py-2 text-right font-bold">{brl(s.revenue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-1 text-sm font-extrabold">Vendas por Estado (UF)</h3>
                  <p className="mb-3 text-xs text-[color:var(--sll-text-muted)]">Cobertura de UF conhecida: <strong>{pct(k.uf_coverage_pct)}</strong></p>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.by_state.filter((s) => s.label !== 'NI')}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis tickFormatter={brlShort} tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Bar dataKey="revenue" name="Receita" fill="#10b981" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Detalhamento por Estado</h3>
                  <div className="max-h-72 overflow-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                          <th className="py-2">UF</th>
                          <th className="py-2 text-right">Pedidos</th>
                          <th className="py-2 text-right">Receita</th>
                          <th className="py-2 text-right">%</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.by_state.map((st) => (
                          <tr key={st.label}>
                            <td className="py-2 font-bold">{st.label === 'NI' ? 'Não informado' : st.label}</td>
                            <td className="py-2 text-right">{st.orders}</td>
                            <td className="py-2 text-right font-bold">{brl(st.revenue)}</td>
                            <td className="py-2 text-right">{k.revenue > 0 ? pct((st.revenue / k.revenue) * 100) : '0%'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      <SllModal
        open={rfvHelpOpen}
        onOpenChange={setRfvHelpOpen}
        title="O que é RFV e que ação tomar em cada categoria"
        size="lg"
        footer={<button type="button" onClick={() => setRfvHelpOpen(false)} className={sllBtnPrimary}>Entendi</button>}
      >
        <div className="space-y-3 text-xs">
          <p className="text-[color:var(--sll-text-muted)]">
            O método <strong>RFV</strong> avalia cada cliente por <strong>Recência</strong> (dias desde a última compra), <strong>Frequência</strong> (número de pedidos) e <strong>Valor</strong> (total gasto). Cada nota vai de <strong>1 a 5</strong>.
          </p>
          <div className="space-y-2.5">
            {RFV_SEGMENTS.map((s) => (
              <div key={s.key} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40">
                <span className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-bold', s.badge)}>{s.key}</span>
                <p className="mt-1 text-slate-700 dark:text-slate-200">{s.desc}</p>
                <p className="mt-1 font-semibold text-[color:var(--sll-b-brand)]">Ação recomendada: {s.action}</p>
              </div>
            ))}
          </div>
        </div>
      </SllModal>
    </div>
  );
}