import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3, Download, Loader2, MapPin, Package, RefreshCw, TrendingUp, Users, Wallet,
} from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart,
  Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import * as XLSX from 'xlsx';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, SllFilterBar, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { listCommissionMembers, type CommissionMember } from '../services/pdvComissao';
import { EMPTY_REPORTS_360, getReports360, type Reports360Data } from '../services/relatorios';

type TabKey = 'geral' | 'anual' | 'clientes' | 'produtos' | 'vendedores';

const COLORS = ['#0284c7', '#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899', '#64748b'];
const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm';
const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (v: number) => `${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function RelatoriosPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const today = new Date();
  const [tab, setTab] = useState<TabKey>('geral');
  const [from, setFrom] = useState(iso(new Date(today.getFullYear(), 0, 1)));
  const [to, setTo] = useState(iso(today));
  const [channel, setChannel] = useState('');
  const [stateUf, setStateUf] = useState('');
  const [payment, setPayment] = useState('');
  const [seller, setSeller] = useState('');
  const [members, setMembers] = useState<CommissionMember[]>([]);
  const [data, setData] = useState<Reports360Data>(EMPTY_REPORTS_360);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const [rep, mem] = await Promise.all([
        getReports360(storeId, { from, to, channel, state: stateUf, payment, seller }),
        listCommissionMembers(storeId).catch(() => [] as CommissionMember[]),
      ]);
      setData(rep);
      setMembers(mem);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar relatórios.');
    } finally {
      setLoading(false);
    }
  }, [storeId, from, to, channel, stateUf, payment, seller]);

  useEffect(() => {
    if (!lojaLoading) void load();
  }, [lojaLoading, load]);

  const sellerNames = useMemo(() => {
    const m: Record<string, string> = { 'sem-vendedor': 'Sem vendedor' };
    members.forEach((x) => { if (x.user_id) m[x.user_id] = x.name; });
    return m;
  }, [members]);

  // Prepara série de evolução por vendedor para o LineChart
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

  // Agrupamento RFV por segmento
  const rfvSummary = useMemo(() => {
    const map = new Map<string, { segment: string; count: number; monetary: number }>();
    for (const r of data.rfv) {
      const cur = map.get(r.segment) ?? { segment: r.segment, count: 0, monetary: 0 };
      cur.count += 1;
      cur.monetary += Number(r.monetary || 0);
      map.set(r.segment, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.monetary - a.monetary);
  }, [data.rfv]);

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([data.kpis]), 'KPIs');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.annual_monthly), 'Anual_Mensal');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.abc_curve), 'Curva_ABC');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.rfv), 'RFV');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.by_state), 'Por_Estado');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.channels), 'Por_Canal');
    XLSX.writeFile(wb, `relatorios-360-${from}-a-${to}.xlsx`);
    showSuccess('Excel exportado com sucesso.');
  };

  const tabs: { key: TabKey; label: string; icon: any }[] = [
    { key: 'geral', label: 'Visão Geral', icon: BarChart3 },
    { key: 'anual', label: 'Anual & Fretes', icon: Wallet },
    { key: 'clientes', label: 'Clientes & RFV', icon: Users },
    { key: 'produtos', label: 'Produtos & Curva ABC', icon: Package },
    { key: 'vendedores', label: 'Vendedores & Estados', icon: MapPin },
  ];

  const k = data.kpis;

  return (
    <div className="space-y-5 pb-12">
      <SllPageHeader
        title="Relatórios 360°"
        subtitle="Análise completa de vendas, lucro, clientes (RFV), curva ABC, vendedores e regiões."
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
        <SllField label="De">
          <input type="date" className={sllFieldCls} value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </SllField>
        <SllField label="Até">
          <input type="date" className={sllFieldCls} value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </SllField>
        <SllField label="Canal">
          <select className={sllFieldCls} value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="">Todos</option>
            {data.facets.channels.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </SllField>
        <SllField label="Estado (UF)">
          <select className={sllFieldCls} value={stateUf} onChange={(e) => setStateUf(e.target.value)}>
            <option value="">Todos</option>
            {data.facets.states.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </SllField>
        <SllField label="Forma de pagamento">
          <select className={sllFieldCls} value={payment} onChange={(e) => setPayment(e.target.value)}>
            <option value="">Todas</option>
            {data.facets.payments.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </SllField>
        <SllField label="Vendedor">
          <select className={sllFieldCls} value={seller} onChange={(e) => setSeller(e.target.value)}>
            <option value="">Todos</option>
            {members.filter((m) => m.user_id).map((m) => (
              <option key={m.id} value={m.user_id as string}>{m.name}</option>
            ))}
          </select>
        </SllField>
      </SllFilterBar>

      {/* Navegação das 5 abas */}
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
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
                {[
                  { label: 'Vendas (Pedidos)', value: k.orders_count.toLocaleString('pt-BR') },
                  { label: 'Receita', value: brl(k.revenue) },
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

          {/* ========== ABA 2: ANUAL & FRETES ========== */}
          {tab === 'anual' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                {[
                  { label: 'Valor Total', value: brl(k.revenue) },
                  { label: 'Qtd. Pedidos', value: k.orders_count.toLocaleString('pt-BR') },
                  { label: 'Ticket Médio', value: brl(k.avg_ticket) },
                  { label: 'Lucro Bruto', value: brl(k.gross_profit) },
                  { label: 'Lucro Líquido', value: brl(k.net_profit) },
                ].map((c) => (
                  <div key={c.label} className={cardCls}>
                    <p className="text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">{c.label}</p>
                    <p className="mt-1.5 text-xl font-black tabular-nums">{c.value}</p>
                  </div>
                ))}
              </div>

              <div className={cardCls}>
                <h3 className="mb-3 text-sm font-extrabold">Estatísticas Mensais: Receita × Lucro Bruto × Lucro Líquido</h3>
                <div className="h-80">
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
                  <h3 className="mb-3 text-sm font-extrabold">Resumo de Fretes</h3>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                      <p className="text-[11px] text-slate-500">Total Fretes</p>
                      <p className="text-lg font-black">{brl(k.shipping_total)}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                      <p className="text-[11px] text-slate-500">Frete Médio</p>
                      <p className="text-lg font-black">{brl(k.avg_shipping)}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                      <p className="text-[11px] text-slate-500">Frete Grátis</p>
                      <p className="text-lg font-black">{k.free_shipping_count}</p>
                    </div>
                  </div>
                </div>

                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Fretes por Transportadora / Serviço</h3>
                  <div className="max-h-56 overflow-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                          <th className="py-2">Transportadora</th>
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
                  <h3 className="mb-3 text-sm font-extrabold">Clientes Novos × Recorrentes (Pedidos)</h3>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.new_rec_month}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="new_orders" name="Novos" stackId="a" fill="#0284c7" />
                        <Bar dataKey="recurring_orders" name="Recorrentes" stackId="a" fill="#10b981" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className={cardCls}>
                  <h3 className="mb-3 text-sm font-extrabold">Segmentação RFV (Receita por Grupo)</h3>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={rfvSummary} layout="vertical">
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis type="number" tick={{ fontSize: 11 }} />
                        <YAxis type="category" dataKey="segment" width={120} tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => brl(Number(v))} />
                        <Bar dataKey="monetary" name="Valor" fill="#8b5cf6" radius={[0, 8, 8, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className={cardCls}>
                <h3 className="mb-3 text-sm font-extrabold">Matriz RFV de Clientes ({data.rfv.length})</h3>
                <div className="max-h-96 overflow-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-700">
                        <th className="py-2">Cliente</th>
                        <th className="py-2">Segmento</th>
                        <th className="py-2 text-right">Recência (dias)</th>
                        <th className="py-2 text-right">Frequência</th>
                        <th className="py-2 text-right">Valor</th>
                        <th className="py-2 text-center">R / F / V</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.rfv.map((r) => (
                        <tr key={r.customer_id}>
                          <td className="py-2 font-semibold">{r.name}</td>
                          <td className="py-2">
                            <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-brand)]">
                              {r.segment}
                            </span>
                          </td>
                          <td className="py-2 text-right">{r.recency_days}d</td>
                          <td className="py-2 text-right">{r.frequency}</td>
                          <td className="py-2 text-right font-bold">{brl(r.monetary)}</td>
                          <td className="py-2 text-center font-mono">{r.r_score}{r.f_score}{r.m_score}</td>
                        </tr>
                      ))}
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
    </div>
  );
}