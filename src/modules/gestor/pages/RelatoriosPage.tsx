import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3, Download, HelpCircle, Loader2, MapPin, MessageCircle, Package, RefreshCw, TrendingUp, Truck, Users,
} from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart,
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
import { EMPTY_REPORTS_360, getReports360, type Reports360Data, type RfvCustomer } from '../services/relatorios';

type TabKey = 'geral' | 'fretes' | 'clientes' | 'produtos' | 'vendedores';

const COLORS = ['#0284c7', '#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899', '#64748b'];
const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm';
const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (v: number) => `${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

const RFV_SEGMENTS: { key: string; badge: string; desc: string; action: string; waMsg: (first: string) => string }[] = [
  {
    key: 'Campeões',
    badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
    desc: 'Compraram recentemente, compram com alta frequência e gastam acima da média.',
    action: 'Ofereça acesso antecipado a lançamentos, programa VIP, brindes ou peça indicações/avaliações.',
    waMsg: (f) => `Olá, ${f}! Você é um dos nossos clientes VIP e queremos agradecer pela confiança. Temos novidades exclusivas para você!`,
  },
  {
    key: 'Fiéis',
    badge: 'bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300',
    desc: 'Compram com boa recorrência e têm ótima relação com a loja.',
    action: 'Sugira produtos complementares (upsell/cross-sell) e crie condições especiais para aumentar o ticket médio.',
    waMsg: (f) => `Olá, ${f}! Tudo bem? Separamos sugestões especiais que combinam com suas últimas compras aqui na loja.`,
  },
  {
    key: 'Novos / Potenciais',
    badge: 'bg-violet-100 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300',
    desc: 'Compraram recentemente, mas ainda poucas vezes (1 ou 2 pedidos).',
    action: 'Faça pós-venda próximo, peça feedback e envie um cupom para incentivar a segunda/terceira compra.',
    waMsg: (f) => `Olá, ${f}! Esperamos que tenha gostado do seu pedido recente. Como agradecimento, preparamos um mimo para a sua próxima compra!`,
  },
  {
    key: 'Em Risco',
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
    desc: 'Já foram clientes recorrentes, mas faz tempo que não compram.',
    action: 'Ação urgente de retenção: envie oferta personalizada, lembrete de reposição ou pergunte se houve algum problema.',
    waMsg: (f) => `Olá, ${f}! Sentimos sua falta por aqui. Que tal aproveitar uma condição especial que liberamos para você voltar?`,
  },
  {
    key: 'Hibernando',
    badge: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    desc: 'Baixa frequência e muito tempo desde a última compra.',
    action: 'Teste campanhas de reativação de baixo custo (ex.: liquidação de estoque) antes de despriorizar da base ativa.',
    waMsg: (f) => `Olá, ${f}! Faz um tempinho desde seu último pedido. Temos novidades com condições imperdíveis se quiser dar uma olhada!`,
  },
];

const rfvMeta = (seg: string) => RFV_SEGMENTS.find((s) => s.key === seg) ?? RFV_SEGMENTS[4];

const waUrl = (c: RfvCustomer): string | null => {
  const d = String(c.phone ?? '').replace(/\D/g, '');
  if (d.length < 10) return null;
  const full = d.startsWith('55') && d.length >= 12 ? d : `55${d}`;
  const first = (c.name || '').trim().split(' ')[0] || 'cliente';
  const msg = rfvMeta(c.segment).waMsg(first);
  return `https://wa.me/${full}?text=${encodeURIComponent(msg)}`;
};

export default function RelatoriosPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [tab, setTab] = useState<TabKey>('geral');
  const [period, setPeriod] = useState<PeriodValue>(PERIOD_ALL);
  const [channel, setChannel] = useState('');
  const [stateUf, setStateUf] = useState('');
  const [payment, setPayment] = useState('');
  const [seller, setSeller] = useState('');
  const [rfvFilter, setRfvFilter] = useState('');
  const [rfvHelpOpen, setRfvHelpOpen] = useState(false);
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
  }, [storeId, range.from, range.to, channel, stateUf, payment, seller]);

  useEffect(() => {
    if (!lojaLoading) void load();
  }, [lojaLoading, load]);

  const sellerNames = useMemo(() => {
    const m: Record<string, string> = { 'sem-vendedor': 'Sem vendedor' };
    members.forEach((x) => { if (x.user_id) m[x.user_id] = x.name; });
    return m;
  }, [members]);

  const { sellerChartRows, sellerKeys } = useMemo(() => {
    const keys = new Set<string>();
    const byMonth = new Map<string, Record<string, any>>();
    for (const r of data.sellers_month) {
      const label = sellerNames[r.seller_key] ?? r.seller_key.slice(0, 8);
      keys.add(label);
      const cur = byMonth.get(r.month) ?? { month: r.month };
      cur[label] = Number(cur[label] ?? 0) + Number(r.revenue || 0);
      byMonth.set(r.month, cur);
    }
    return {
      sellerKeys: Array.from(keys),
      sellerChartRows: Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month)),
    };
  }, [data.sellers_month, sellerNames]);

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

  const filteredRfv = useMemo(
    () => (rfvFilter ? data.rfv.filter((r) => r.segment === rfvFilter) : data.rfv),
    [data.rfv, rfvFilter],
  );

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([data.kpis]), 'KPIs');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.annual_monthly), 'Mensal_Lucro');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.abc_curve), 'Curva_ABC');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.rfv), 'RFV');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.by_state), 'Por_Estado');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.channels), 'Por_Canal');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.shipping_by_provider), 'Fretes');
    XLSX.writeFile(wb, `relatorios-360-${period.preset}.xlsx`);
    showSuccess('Excel completo exportado.');
  };

  const exportRfvExcel = () => {
    if (filteredRfv.length === 0) {
      showError('Nenhum cliente neste filtro para exportar.');
      return;
    }
    const rows = filteredRfv.map((r) => ({
      Cliente: r.name,
      Segmento: r.segment,
      Telefone: r.phone || '',
      Email: r.email || '',
      'Recência (dias)': r.recency_days,
      Frequência: r.frequency,
      'Valor Total (R$)': r.monetary,
      RFV: `${r.r_score}${r.f_score}${r.m_score}`,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Clientes_RFV');
    const slug = (rfvFilter || 'todos').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    XLSX.writeFile(wb, `clientes-rfv-${slug}.xlsx`);
    showSuccess(`${rows.length} cliente(s) exportado(s) para campanha.`);
  };

  const tabs: { key: TabKey; label: string; icon: any }[] = [
    { key: 'geral', label: 'Visão Geral', icon: BarChart3 },
    { key: 'fretes', label: 'Fretes', icon: Truck },
    { key: 'clientes', label: 'Clientes & RFV', icon: Users },
    { key: 'produtos', label: 'Produtos & Curva ABC', icon: Package },
    { key: 'vendedores', label: 'Vendedores & Estados', icon: MapPin },
  ];

  const k = data.kpis;

  return (
    <div className="space-y-5 pb-12">
      <SllPageHeader
        title="Relatórios 360°"
        subtitle="Análise completa de vendas, lucro, fretes, clientes (RFV), curva ABC, vendedores e regiões."
        actions={
          <div className="flex items-center gap-2">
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
        <div className="flex justify-center py-20">
          <Loader2 className="h-7 w-7 animate-spin text-[color:var(--sll-b-brand)]" />
        </div>
      ) : (
        <>
          {/* ========== ABA 1: VISÃO GERAL ========== */}
          {tab === 'geral' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  { label: 'Vendas (Pedidos)', value: k.orders_count.toLocaleString('pt-BR') },
                  { label: 'Receita', value: brl(k.revenue) },
                  { label: 'Lucro Bruto', value: brl(k.gross_profit) },
                  { label: 'Lucro Líquido', value: brl(k.net_profit) },
                  { label: 'Produtos Vendidos', value: k.items_qty.toLocaleString('pt-BR') },
                  { label: 'Ticket Médio', value: brl(k.avg_ticket) },
                  { label: 'Taxa de Cancelamento', value: pct(k.cancel_rate) },
                  { label: 'Clientes Recorrentes', value: pct(k.recurring_rate) },
                ].map((c) => (
                  <div key={c.label} className={cardCls}>
                    <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">{c.label}</p>
                    <p className="mt-1.5 text-xl font-black tabular-nums text-[color:var(--sll-text)]">{c.value}</p>
                  </div>
                ))}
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
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => brl(Number(v))} />
                      <Area type="monotone" dataKey="revenue" name="Receita" stroke="#0284c7" fill="#0284c7" fillOpacity={0.2} strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className={cardCls}>
                <h3 className="mb-3 text-sm font-extrabold">Receita × Lucro Bruto × Lucro Líquido (por mês)</h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.annual_monthly}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => brl(Number(v))} />
                      <Legend />
                      <Bar dataKey="revenue" name="Receita" fill="#0284c7" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="gross_profit" name="Lucro Bruto" fill="#10b981" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="net_profit" name="Lucro Líquido" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Valor por Canal</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.channels}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="channel" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Bar dataKey="total" name="Receita" radius={[8, 8, 0, 0]}>
                          {data.channels.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Formas de Pagamento</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={data.payment_methods} dataKey="total" nameKey="method" cx="50%" cy="50%" outerRadius={90} label={(e) => e.method}>
                          {data.payment_methods.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Pie>
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========== ABA 2: FRETES ========== */}
          {tab === 'fretes' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  { label: 'Total de Fretes', value: brl(k.shipping_total) },
                  { label: 'Frete Médio', value: brl(k.avg_shipping) },
                  { label: 'Pedidos c/ Frete Grátis', value: k.free_shipping_count.toLocaleString('pt-BR') },
                  { label: 'Descontos Concedidos', value: brl(k.discount_total) },
                ].map((c) => (
                  <div key={c.label} className={cardCls}>
                    <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">{c.label}</p>
                    <p className="mt-1.5 text-xl font-black tabular-nums">{c.value}</p>
                  </div>
                ))}
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Valor de Frete por Transportadora / Serviço</h3>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.shipping_by_provider.slice(0, 10)}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="provider" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Bar dataKey="total" name="Frete Total" fill="#0284c7" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Detalhamento por Transportadora</h3>
                  <div className="max-h-72 overflow-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                          <th className="py-2">Transportadora / Serviço</th>
                          <th className="py-2 text-right">Pedidos</th>
                          <th className="py-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.shipping_by_provider.map((sp) => (
                          <tr key={sp.provider}>
                            <td className="py-2 font-semibold">{sp.provider}</td>
                            <td className="py-2 text-right">{sp.orders}</td>
                            <td className="py-2 text-right font-bold">{brl(sp.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========== ABA 3: CLIENTES & RFV ========== */}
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
                        <XAxis type="number" tick={{ fontSize: 11 }} />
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
                    <h3 className="text-sm font-extrabold">
                      Matriz RFV de Clientes ({filteredRfv.length})
                    </h3>
                    <p className="text-xs text-[color:var(--sll-text-muted)]">
                      Filtre uma categoria para exportar a lista ou enviar WhatsApp direto.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRfvHelpOpen(true)}
                      className={sllBtnGhost + ' !py-1.5 !text-xs'}
                    >
                      <HelpCircle size={14} /> Entender categorias RFV
                    </button>
                    <button
                      type="button"
                      onClick={exportRfvExcel}
                      className={sllBtnPrimary + ' !py-1.5 !text-xs'}
                    >
                      <Download size={14} /> Exportar lista ({filteredRfv.length})
                    </button>
                  </div>
                </div>

                <div className="mb-3 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRfvFilter('')}
                    className={cn(
                      'cursor-pointer rounded-full px-3 py-1 text-xs font-bold transition',
                      rfvFilter === ''
                        ? 'bg-[color:var(--sll-b-brand)] text-white'
                        : 'border border-slate-200 text-slate-600 hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:text-slate-300',
                    )}
                  >
                    Todos ({data.rfv.length})
                  </button>
                  {rfvSummary.map((s) => (
                    <button
                      key={s.segment}
                      type="button"
                      onClick={() => setRfvFilter(s.segment)}
                      className={cn(
                        'cursor-pointer rounded-full px-3 py-1 text-xs font-bold transition',
                        rfvFilter === s.segment
                          ? 'bg-[color:var(--sll-b-brand)] text-white'
                          : 'border border-slate-200 text-slate-600 hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:text-slate-300',
                      )}
                    >
                      {s.segment} ({s.count})
                    </button>
                  ))}
                </div>

                <div className="max-h-96 overflow-auto">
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
                      {filteredRfv.map((r) => {
                        const meta = rfvMeta(r.segment);
                        const link = waUrl(r);
                        return (
                          <tr key={r.customer_id}>
                            <td className="py-2 font-semibold">{r.name}</td>
                            <td className="py-2">
                              <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', meta.badge)}>
                                {r.segment}
                              </span>
                            </td>
                            <td className="py-2 text-right">{r.recency_days}d</td>
                            <td className="py-2 text-right">{r.frequency}</td>
                            <td className="py-2 text-right font-bold">{brl(r.monetary)}</td>
                            <td className="py-2 text-center font-mono">{r.r_score}{r.f_score}{r.m_score}</td>
                            <td className="py-2 text-center">
                              {link ? (
                                <a
                                  href={link}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`Enviar WhatsApp para ${r.name}`}
                                  className="inline-flex items-center justify-center rounded-lg bg-emerald-50 p-1.5 text-emerald-600 transition hover:bg-emerald-600 hover:text-white dark:bg-emerald-950/40 dark:text-emerald-400"
                                >
                                  <MessageCircle size={14} />
                                </a>
                              ) : (
                                <span className="text-[10px] text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ========== ABA 4: PRODUTOS & CURVA ABC ========== */}
          {tab === 'produtos' && (
            <div className="space-y-4">
              <div className={cardCls}>
                <h3 className="mb-3 text-sm font-extrabold">Top Produtos (Faturamento)</h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.top_products.slice(0, 10)}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="sku" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => brl(Number(v))} />
                      <Bar dataKey="revenue" name="Faturamento" fill="#0284c7" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className={cardCls}>
                <h3 className="mb-3 text-sm font-extrabold">Curva ABC ({data.abc_curve.length} itens)</h3>
                <div className="max-h-96 overflow-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                        <th className="py-2">Classe</th>
                        <th className="py-2">SKU</th>
                        <th className="py-2">Produto</th>
                        <th className="py-2 text-right">Qtd</th>
                        <th className="py-2 text-right">Receita</th>
                        <th className="py-2 text-right">Lucro</th>
                        <th className="py-2 text-right">% Part.</th>
                        <th className="py-2 text-right">% Acum.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.abc_curve.map((item) => (
                        <tr key={item.sku + item.name}>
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
                          <td className="py-2 text-right text-emerald-600">{brl(item.profit)}</td>
                          <td className="py-2 text-right">{pct(item.share_pct)}</td>
                          <td className="py-2 text-right">{pct(item.cumulative_pct)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ========== ABA 5: VENDEDORES & ESTADOS ========== */}
          {tab === 'vendedores' && (
            <div className="space-y-4">
              <div className={cardCls}>
                <h3 className="mb-3 text-sm font-extrabold">Vendas por Vendedor (Gráfico de Evolução)</h3>
                <div className="h-80">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={sellerChartRows}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => brl(Number(v))} />
                      <Legend />
                      {sellerKeys.map((key, i) => (
                        <Line key={key} type="monotone" dataKey={key} stroke={COLORS[i % COLORS.length]} strokeWidth={2.5} dot={{ r: 3 }} />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Vendas por Estado (UF)</h3>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.by_state}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="uf" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Bar dataKey="total" name="Receita" fill="#10b981" radius={[6, 6, 0, 0]} />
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
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.by_state.map((st) => (
                          <tr key={st.uf}>
                            <td className="py-2 font-bold">{st.uf}</td>
                            <td className="py-2 text-right">{st.orders}</td>
                            <td className="py-2 text-right font-bold">{brl(st.total)}</td>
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

      {/* Modal explicativo das categorias RFV */}
      <SllModal
        open={rfvHelpOpen}
        onOpenChange={setRfvHelpOpen}
        title="O que é RFV e que ação tomar em cada categoria"
        size="lg"
        footer={
          <button type="button" onClick={() => setRfvHelpOpen(false)} className={sllBtnPrimary}>
            Entendi
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <p className="text-[color:var(--sll-text-muted)]">
            O método <strong>RFV</strong> avalia cada cliente por <strong>Recência</strong> (há quantos dias comprou pela última vez), <strong>Frequência</strong> (quantos pedidos fez) e <strong>Valor</strong> (quanto já gastou). Cada nota vai de <strong>1 a 5</strong>.
          </p>
          <div className="space-y-2.5">
            {RFV_SEGMENTS.map((s) => (
              <div key={s.key} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40">
                <div className="mb-1 flex items-center gap-2">
                  <span className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-bold', s.badge)}>{s.key}</span>
                </div>
                <p className="text-slate-700 dark:text-slate-200">{s.desc}</p>
                <p className="mt-1 font-semibold text-[color:var(--sll-b-brand)]">Ação recomendada: {s.action}</p>
              </div>
            ))}
          </div>
        </div>
      </SllModal>
    </div>
  );
}