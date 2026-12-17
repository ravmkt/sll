import { useEffect, useMemo, useState } from 'react';
import { getSellerReport, listCommissionMembers, type CommissionMember, type SellerReport } from '../services/pdvComissao';
import OrderDetailDialog from '../components/OrderDetailDialog';

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const inputCls = 'h-9 rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-2.5 text-sm text-[color:var(--sll-b-input-text)] outline-none focus:border-[color:var(--sll-b-brand)]';
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const iso = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

const BASE_LABEL: Record<string, string> = {
  items: 'itens sem desconto',
  items_net: 'itens com desconto',
  order_total: 'total do pedido',
};

export default function CommissionReportPage({ storeId }: { storeId: string }) {
  const today = new Date();
  const [from, setFrom] = useState(iso(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(iso(today));
  const [seller, setSeller] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'valid' | 'canceled'>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [members, setMembers] = useState<CommissionMember[]>([]);
  const [report, setReport] = useState<SellerReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const r = await getSellerReport(storeId, from, to, seller || null);
      setReport(r);
      if (r.is_manager && members.length === 0) {
        setMembers(await listCommissionMembers(storeId).catch(() => []));
      }
    } catch (e) {
      setReport(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [storeId, from, to, seller]);

  const names = useMemo(() => {
    const map: Record<string, string> = {};
    members.forEach((m) => { if (m.user_id) map[m.user_id] = m.name; });
    return map;
  }, [members]);

  const filteredRows = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase().replace(/^#/, '');
    return report.rows.filter((r) => {
      if (statusFilter === 'valid' && r.canceled) return false;
      if (statusFilter === 'canceled' && !r.canceled) return false;
      if (q) {
        const sellerName = (names[r.seller_id] ?? r.seller_id).toLowerCase();
        const orderNum = String(r.number);
        if (!orderNum.includes(q) && !sellerName.includes(q)) return false;
      }
      return true;
    });
  }, [report, search, statusFilter, names]);

  const hasExtraFilters = search.trim() !== '' || statusFilter !== 'all' || seller !== '';

  const cards = useMemo(() => {
    if (!report) return [];
    if (!search.trim() && statusFilter === 'all') {
      const t = report.totals;
      return [
        { label: 'Pedidos válidos', value: String(t.orders) },
        { label: 'Vendas (base)', value: brl(t.sales) },
        { label: 'Comissão', value: brl(t.commission) },
        { label: 'Cancelados', value: String(t.canceled) },
      ];
    }
    let orders = 0;
    let sales = 0;
    let commission = 0;
    let canceled = 0;
    for (const r of filteredRows) {
      if (r.canceled) {
        canceled += 1;
        if (report.commission_on_cancel === 'keep') {
          commission += r.commission;
        }
      } else {
        orders += 1;
        sales += r.base_value;
        commission += r.commission;
      }
    }
    return [
      { label: 'Pedidos válidos', value: String(orders) },
      { label: 'Vendas (base)', value: brl(sales) },
      { label: 'Comissão', value: brl(commission) },
      { label: 'Cancelados', value: String(canceled) },
    ];
  }, [report, filteredRows, search, statusFilter]);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-[color:var(--sll-b-tx-900)]">Relatório de comissão</h2>
        {report && (
          <p className="text-xs text-[color:var(--sll-b-tx-500)]">
            Base: {BASE_LABEL[report.commission_base] ?? report.commission_base} · Cancelados: {report.commission_on_cancel === 'keep' ? 'comissão mantida' : 'comissão estornada'}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-600)]">Buscar</label>
          <input
            type="text"
            className={inputCls + ' w-48'}
            placeholder="Nº do pedido ou vendedor..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-600)]">De</label>
          <input type="date" className={inputCls} value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-600)]">Até</label>
          <input type="date" className={inputCls} value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-600)]">Situação</label>
          <select className={inputCls} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'all' | 'valid' | 'canceled')}>
            <option value="all">Todas</option>
            <option value="valid">Válido</option>
            <option value="canceled">Cancelado</option>
          </select>
        </div>
        {report?.is_manager && (
          <div>
            <label className="mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-600)]">Vendedor</label>
            <select className={inputCls} value={seller} onChange={(e) => setSeller(e.target.value)}>
              <option value="">Todos</option>
              {members.filter((m) => m.user_id).map((m) => (
                <option key={m.id} value={m.user_id as string}>{m.name}</option>
              ))}
            </select>
          </div>
        )}
        {hasExtraFilters && (
          <button
            type="button"
            onClick={() => { setSearch(''); setStatusFilter('all'); setSeller(''); }}
            className="h-9 cursor-pointer rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3 text-xs font-semibold text-[color:var(--sll-b-tx-600)] transition hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]"
          >
            Limpar filtros
          </button>
        )}
      </div>

      {error && <div className={cardCls + ' text-sm text-rose-600'}>{error}</div>}
      {loading && !error && <p className="text-sm text-[color:var(--sll-b-tx-500)]">Carregando...</p>}

      {report && !error && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {cards.map((c) => (
              <div key={c.label} className={cardCls}>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--sll-b-tx-500)]">{c.label}</p>
                <p className="mt-1 text-xl font-bold text-[color:var(--sll-b-tx-900)]">{c.value}</p>
              </div>
            ))}
          </div>

          <div className={cardCls + ' overflow-x-auto p-0'}>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-50)] text-xs text-[color:var(--sll-b-tx-500)]">
                  <th className="px-3 py-2 font-semibold">Pedido</th>
                  <th className="px-3 py-2 font-semibold">Data</th>
                  {report.is_manager && <th className="px-3 py-2 font-semibold">Vendedor</th>}
                  <th className="px-3 py-2 font-semibold">Situação</th>
                  <th className="px-3 py-2 text-right font-semibold">Base</th>
                  <th className="px-3 py-2 text-right font-semibold">%</th>
                  <th className="px-3 py-2 text-right font-semibold">Comissão</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 && (
                  <tr>
                    <td colSpan={report.is_manager ? 7 : 6} className="px-3 py-6 text-center text-[color:var(--sll-b-tx-500)]">
                      Nenhuma venda encontrada para os filtros selecionados.
                    </td>
                  </tr>
                )}
                {filteredRows.map((r) => (
                  <tr
                    key={r.order_id}
                    onClick={() => setSelectedOrderId(r.order_id)}
                    title="Clique para ver o resumo do pedido"
                    className="cursor-pointer border-b border-[color:var(--sll-b-bd-100)] text-[color:var(--sll-b-tx-800)] transition-colors hover:bg-[color:var(--sll-b-brand-soft)]/35"
                  >
                    <td className="px-3 py-2 font-semibold text-[color:var(--sll-b-brand)]">#{r.number}</td>
                    <td className="px-3 py-2">{new Date(r.created_at).toLocaleDateString('pt-BR')}</td>
                    {report.is_manager && <td className="px-3 py-2">{names[r.seller_id] ?? r.seller_id.slice(0, 8)}</td>}
                    <td className="px-3 py-2">
                      {r.canceled
                        ? <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-600">Cancelado</span>
                        : <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-600">Válido</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{brl(r.base_value)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.pct.toLocaleString('pt-BR')}%</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{brl(r.commission)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <OrderDetailDialog
        storeId={storeId}
        orderId={selectedOrderId}
        onClose={() => setSelectedOrderId(null)}
        onChanged={() => { void load(); }}
      />
    </div>
  );
}