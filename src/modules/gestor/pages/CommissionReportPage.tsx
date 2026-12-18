import { useEffect, useMemo, useState } from 'react';
import { Loader2, Printer } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, SllFilterBar, SllSearch, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError } from '@/utils/toast';
import { getSellerReport, listCommissionMembers, type CommissionMember, type SellerReport, type SellerReportRow } from '../services/pdvComissao';
import OrderDetailDialog from '../components/OrderDetailDialog';

const sb: any = supabase;

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const iso = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const esc = (v: unknown) =>
  String(v ?? '-')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const BASE_LABEL: Record<string, string> = {
  items: 'itens sem desconto',
  items_net: 'itens com desconto',
  order_total: 'total do pedido',
};

interface OrderExtra {
  total: number;
  subtotal: number;
  customer_name: string;
  customer_doc: string;
  items: { name: string; qty: number; unit_price: number; discount: number }[];
}

export default function CommissionReportPage({ storeId, embedded = false }: { storeId: string; embedded?: boolean }) {
  const today = new Date();
  const [from, setFrom] = useState(iso(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(iso(today));
  const [seller, setSeller] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'valid' | 'canceled'>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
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

  const sellerNameOf = (sellerId: string) => names[sellerId] ?? sellerId.slice(0, 8);

  const filteredRows = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase().replace(/^#/, '');
    return report.rows.filter((r) => {
      if (statusFilter === 'valid' && r.canceled) return false;
      if (statusFilter === 'canceled' && !r.canceled) return false;
      if (q) {
        const sName = (names[r.seller_id] ?? r.seller_id).toLowerCase();
        const orderNum = String(r.number);
        if (!orderNum.includes(q) && !sName.includes(q)) return false;
      }
      return true;
    });
  }, [report, search, statusFilter, names]);

  const visibleIds = useMemo(() => filteredRows.map((r) => r.order_id), [filteredRows]);
  const selectedRows = useMemo(
    () => filteredRows.filter((r) => selectedIds.includes(r.order_id)),
    [filteredRows, selectedIds]
  );
  const rowsToPrint = selectedRows.length > 0 ? selectedRows : filteredRows;
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

  const toggleSelectOne = (orderId: string) => {
    setSelectedIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  };

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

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

  const fetchOrderExtras = async (rows: SellerReportRow[]) => {
    const orderIds = Array.from(new Set(rows.map((r) => r.order_id)));
    const map = new Map<string, OrderExtra>();
    if (orderIds.length === 0) return map;

    const { data: ordersData, error: oErr } = await sb
      .from('orders')
      .select('id, customer_id, subtotal, total, shipping_address')
      .eq('store_id', storeId)
      .in('id', orderIds);
    if (oErr) throw new Error(oErr.message);

    const customerIds = Array.from(
      new Set((ordersData ?? []).map((o: any) => o.customer_id).filter(Boolean))
    ) as string[];

    const custMap = new Map<string, { name: string; doc: string }>();
    if (customerIds.length > 0) {
      const { data: custData } = await sb
        .from('customers')
        .select('id, name, document')
        .eq('store_id', storeId)
        .in('id', customerIds);
      for (const c of custData ?? []) {
        custMap.set(String(c.id), {
          name: String(c.name ?? ''),
          doc: String(c.document ?? ''),
        });
      }
    }

    const { data: itemsData } = await sb
      .from('order_items')
      .select('order_id, name, qty, unit_price, discount')
      .eq('store_id', storeId)
      .in('order_id', orderIds);

    const itemsByOrder = new Map<string, OrderExtra['items']>();
    for (const it of itemsData ?? []) {
      const oid = String(it.order_id);
      const list = itemsByOrder.get(oid) ?? [];
      list.push({
        name: String(it.name ?? 'Produto'),
        qty: Number(it.qty ?? 1),
        unit_price: Number(it.unit_price ?? 0),
        discount: Number(it.discount ?? 0),
      });
      itemsByOrder.set(oid, list);
    }

    for (const o of ordersData ?? []) {
      const oid = String(o.id);
      const c = o.customer_id ? custMap.get(String(o.customer_id)) : undefined;
      const addrName = o.shipping_address?.receiver ? String(o.shipping_address.receiver) : '';
      map.set(oid, {
        total: Number(o.total ?? 0),
        subtotal: Number(o.subtotal ?? 0),
        customer_name: c?.name || addrName || '-',
        customer_doc: c?.doc || '-',
        items: itemsByOrder.get(oid) ?? [],
      });
    }

    return map;
  };

  const imprimirListagem = async () => {
    if (rowsToPrint.length === 0) return;
    setPrinting(true);
    try {
      const extras = await fetchOrderExtras(rowsToPrint);
      const win = window.open('', '_blank', 'width=960,height=720');
      if (!win) {
        showError('Não foi possível abrir a janela de impressão. Verifique o bloqueador de pop-ups.');
        return;
      }

      const bySeller = new Map<string, SellerReportRow[]>();
      for (const r of rowsToPrint) {
        const key = r.seller_id || 'sem-vendedor';
        const list = bySeller.get(key) ?? [];
        list.push(r);
        bySeller.set(key, list);
      }

      const sectionsHtml = Array.from(bySeller.entries())
        .map(([sellerId, rows]) => {
          const sName = sellerNameOf(sellerId);
          let sumBase = 0;
          let sumTotal = 0;
          let sumCom = 0;

          const trs = rows
            .map((r) => {
              const ex = extras.get(r.order_id);
              const orderTotal = ex ? ex.total : r.base_value;
              sumBase += r.base_value;
              sumTotal += orderTotal;
              sumCom += r.commission;
              return `
      <tr>
        <td>#${esc(r.number)}${r.canceled ? ' <span class="canc">(Canc.)</span>' : ''}</td>
        <td>${esc(ex?.customer_name || '-')}</td>
        <td>${esc(new Date(r.created_at).toLocaleDateString('pt-BR'))}</td>
        <td class="num">${esc(brl(r.base_value))}</td>
        <td class="num">${esc(brl(orderTotal))}</td>
        <td class="num">${esc(r.pct.toLocaleString('pt-BR'))}%</td>
        <td class="num strong">${esc(brl(r.commission))}</td>
      </tr>`;
            })
            .join('');

          return `
    <section class="seller-block">
      <div class="seller-header">
        <strong>Vendedor: ${esc(sName)}</strong>
        <span>${rows.length} pedido(s) · Período: ${esc(from.split('-').reverse().join('/'))} a ${esc(to.split('-').reverse().join('/'))}</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>Pedido</th>
            <th>Nome</th>
            <th>Data</th>
            <th class="num">Valor base</th>
            <th class="num">Valor do pedido</th>
            <th class="num">%</th>
            <th class="num">Comissão</th>
          </tr>
        </thead>
        <tbody>
          ${trs}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="3"><strong>Total (${esc(sName)})</strong></td>
            <td class="num"><strong>${esc(brl(sumBase))}</strong></td>
            <td class="num"><strong>${esc(brl(sumTotal))}</strong></td>
            <td class="num">—</td>
            <td class="num"><strong>${esc(brl(sumCom))}</strong></td>
          </tr>
        </tfoot>
      </table>
    </section>`;
        })
        .join('');

      let grandBase = 0;
      let grandTotal = 0;
      let grandCom = 0;
      for (const r of rowsToPrint) {
        const ex = extras.get(r.order_id);
        grandBase += r.base_value;
        grandTotal += ex ? ex.total : r.base_value;
        grandCom += r.commission;
      }

      const grandFooter =
        bySeller.size > 1
          ? `<div class="grand-total"><strong>Total Geral (${rowsToPrint.length} pedidos)</strong><span>Base: ${esc(brl(grandBase))} · Pedidos: ${esc(brl(grandTotal))} · Comissão: ${esc(brl(grandCom))}</span></div>`
          : '';

      const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Listagem de Comissões (${rowsToPrint.length})</title>
  <style>
    body { font-family: Arial, sans-serif; color: #111827; padding: 24px; margin: 0; }
    .top { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #111827; padding-bottom: 8px; margin-bottom: 18px; }
    h1 { font-size: 18px; margin: 0; }
    .meta { font-size: 11px; color: #6b7280; }
    .seller-block { margin-bottom: 24px; break-inside: avoid; }
    .seller-header { display: flex; justify-content: space-between; align-items: center; background: #f3f4f6; padding: 8px 10px; border: 1px solid #d1d5db; border-bottom: none; font-size: 13px; }
    .seller-header span { font-size: 11px; color: #4b5563; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; }
    th { background: #f9fafb; font-size: 11px; text-transform: uppercase; color: #4b5563; }
    tfoot td { background: #f3f4f6; font-size: 12px; }
    .num { text-align: right; white-space: nowrap; }
    .strong { font-weight: 700; }
    .canc { color: #b91c1c; font-size: 10px; font-weight: 600; }
    .grand-total { display: flex; justify-content: space-between; align-items: center; border-top: 2px solid #111827; padding-top: 10px; margin-top: 10px; font-size: 13px; }
    @media print { body { padding: 12px; } }
  </style>
</head>
<body>
  <div class="top">
    <h1>Relatório de Comissões — Listagem</h1>
    <div class="meta">Impresso em ${new Date().toLocaleString('pt-BR')}</div>
  </div>
  ${sectionsHtml}
  ${grandFooter}
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`;

      win.document.open();
      win.document.write(html);
      win.document.close();
      setPrintModalOpen(false);
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao gerar listagem para impressão.');
    } finally {
      setPrinting(false);
    }
  };

  const imprimirResumosPedidos = async () => {
    if (rowsToPrint.length === 0) return;
    setPrinting(true);
    try {
      const extras = await fetchOrderExtras(rowsToPrint);
      const win = window.open('', '_blank', 'width=860,height=720');
      if (!win) {
        showError('Não foi possível abrir a janela de impressão. Verifique o bloqueador de pop-ups.');
        return;
      }

      const cardsHtml = rowsToPrint
        .map((r, idx) => {
          const ex = extras.get(r.order_id);
          const sName = sellerNameOf(r.seller_id);
          const orderTotal = ex ? ex.total : r.base_value;
          const itemsRows =
            ex && ex.items.length > 0
              ? ex.items
                  .map((it) => {
                    const lineTotal = it.qty * it.unit_price - it.discount;
                    return `<tr><td>${esc(it.name)}</td><td class="num">${it.qty}</td><td class="num">${esc(brl(it.unit_price))}</td><td class="num">${esc(brl(it.discount))}</td><td class="num">${esc(brl(lineTotal))}</td></tr>`;
                  })
                  .join('')
              : '<tr><td colspan="5" class="muted">Sem itens detalhados.</td></tr>';

          const quebra = '';
          return `
    <section class="order-card${quebra}">
      <div class="header">
        <div>
          <h1>Resumo do Pedido #${esc(r.number)}</h1>
          <div class="meta">Vendedor: <strong>${esc(sName)}</strong> · Data: ${esc(new Date(r.created_at).toLocaleDateString('pt-BR'))}</div>
        </div>
        <div class="badge ${r.canceled ? 'canc' : 'ok'}">${r.canceled ? 'Cancelado' : 'Válido'}</div>
      </div>

      <div class="info-grid">
        <div class="box"><div class="label">Cliente</div><div class="value">${esc(ex?.customer_name || '-')}</div></div>
        <div class="box"><div class="label">CPF / CNPJ</div><div class="value">${esc(ex?.customer_doc || '-')}</div></div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th class="num">Qtd</th>
            <th class="num">Unit.</th>
            <th class="num">Desc.</th>
            <th class="num">Subtotal</th>
          </tr>
        </thead>
        <tbody>${itemsRows}</tbody>
      </table>

      <div class="totals-grid">
        <div class="box"><div class="label">Valor do pedido</div><div class="value">${esc(brl(orderTotal))}</div></div>
        <div class="box"><div class="label">Valor base</div><div class="value">${esc(brl(r.base_value))}</div></div>
        <div class="box"><div class="label">Comissão (${esc(r.pct.toLocaleString('pt-BR'))}%)</div><div class="value">${esc(brl(r.commission))}</div></div>
      </div>
    </section>`;
        })
        .join('\n');

      const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Resumo de Pedidos (${rowsToPrint.length})</title>
  <style>
    body { font-family: Arial, sans-serif; color: #111827; padding: 24px; margin: 0; }
    .order-card { margin-bottom: 24px; padding-bottom: 20px; border-bottom: 1px dashed #cbd5e1; break-inside: avoid; page-break-inside: avoid; }
    .order-card:last-child { border-bottom: none; margin-bottom: 0; padding-bottom: 0; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #111827; padding-bottom: 10px; margin-bottom: 14px; }
    h1 { font-size: 18px; margin: 0 0 3px 0; }
    .meta { font-size: 12px; color: #4b5563; }
    .badge { font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 999px; border: 1px solid #d1d5db; }
    .badge.ok { color: #047857; border-color: #10b981; background: #ecfdf5; }
    .badge.canc { color: #b91c1c; border-color: #ef4444; background: #fef2f2; }
    .info-grid { display: grid; grid-template-columns: 2fr 1fr; gap: 10px; margin-bottom: 14px; }
    .totals-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 14px; }
    .box { border: 1px solid #d1d5db; border-radius: 8px; padding: 8px 10px; }
    .label { font-size: 10px; text-transform: uppercase; color: #6b7280; margin-bottom: 3px; }
    .value { font-size: 14px; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; }
    th { background: #f9fafb; font-size: 11px; text-transform: uppercase; color: #4b5563; }
    .num { text-align: right; white-space: nowrap; }
    .muted { text-align: center; color: #6b7280; }
    @media print { body { padding: 12px; } }
  </style>
</head>
<body>
  ${cardsHtml}
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`;

      win.document.open();
      win.document.write(html);
      win.document.close();
      setPrintModalOpen(false);
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao gerar resumo dos pedidos.');
    } finally {
      setPrinting(false);
    }
  };

  const subtitle = report
    ? `Base: ${BASE_LABEL[report.commission_base] ?? report.commission_base} · Cancelados: ${report.commission_on_cancel === 'keep' ? 'comissão mantida' : 'comissão estornada'}`
    : 'Acompanhe vendas válidas, cancelamentos e comissões por vendedor.';

  return (
    <div className="space-y-5">
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[color:var(--sll-text-muted)]">{subtitle}</p>
          <button
            type="button"
            disabled={rowsToPrint.length === 0}
            onClick={() => setPrintModalOpen(true)}
            className={sllBtnPrimary + ' disabled:opacity-50'}
          >
            <Printer size={15} />
            {selectedRows.length > 0 ? `Imprimir selecionados (${selectedRows.length})` : `Imprimir (${filteredRows.length})`}
          </button>
        </div>
      ) : (
        <SllPageHeader
          title="Comissões"
          subtitle={subtitle}
          actions={
            <button
              type="button"
              disabled={rowsToPrint.length === 0}
              onClick={() => setPrintModalOpen(true)}
              className={sllBtnPrimary + ' disabled:opacity-50'}
            >
              <Printer size={15} />
              {selectedRows.length > 0 ? `Imprimir selecionados (${selectedRows.length})` : `Imprimir (${filteredRows.length})`}
            </button>
          }
        />
      )}

      {error && <div className={cardCls + ' text-sm text-rose-600'}>{error}</div>}

      {report && !error && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {cards.map((c) => (
            <div key={c.label} className={cardCls}>
              <p className="text-xs text-[color:var(--sll-text-muted)]">{c.label}</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{c.value}</p>
            </div>
          ))}
        </div>
      )}

      <SllFilterBar>
        <SllSearch
          value={search}
          onChange={setSearch}
          placeholder="Nº do pedido ou vendedor..."
        />

        <SllField label="De">
          <input type="date" className={sllFieldCls} value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </SllField>

        <SllField label="Até">
          <input type="date" className={sllFieldCls} value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </SllField>

        <SllField label="Situação">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'valid' | 'canceled')}
            className={sllFieldCls}
          >
            <option value="all">Todas</option>
            <option value="valid">Válido</option>
            <option value="canceled">Cancelado</option>
          </select>
        </SllField>

        {report?.is_manager && (
          <SllField label="Vendedor">
            <select
              value={seller}
              onChange={(e) => setSeller(e.target.value)}
              className={sllFieldCls}
            >
              <option value="">Todos</option>
              {members.filter((m) => m.user_id).map((m) => (
                <option key={m.id} value={m.user_id as string}>{m.name}</option>
              ))}
            </select>
          </SllField>
        )}

        {hasExtraFilters && (
          <button
            type="button"
            onClick={() => { setSearch(''); setStatusFilter('all'); setSeller(''); }}
            className={sllBtnGhost + ' self-end'}
          >
            Limpar filtros
          </button>
        )}
      </SllFilterBar>

      {rowsToPrint.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color:var(--sll-b-brand)]/40 bg-[color:var(--sll-b-brand-soft)] px-4 py-3">
          <span className="text-sm font-semibold text-[color:var(--sll-text)]">
            {rowsToPrint.length} pedido(s) selecionado(s)
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setSelectedIds([])} className={sllBtnGhost}>
              Limpar seleção
            </button>
            <button type="button" onClick={() => setPrintModalOpen(true)} className={sllBtnPrimary}>
              <Printer size={15} />
              Imprimir ({rowsToPrint.length})
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] shadow-sm">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[color:var(--sll-b-card-bd)] text-xs uppercase tracking-wider text-[color:var(--sll-text-muted)]">
              <th className="w-10 px-4 py-3">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAll}
                  aria-label="Selecionar todos os pedidos visíveis"
                  className="h-4 w-4 cursor-pointer rounded border-[color:var(--sll-b-card-bd)] accent-[color:var(--sll-b-brand)]"
                />
              </th>
              <th className="px-4 py-3 font-bold">Pedido</th>
              <th className="px-4 py-3 font-bold">Data</th>
              {report?.is_manager && <th className="px-4 py-3 font-bold">Vendedor</th>}
              <th className="px-4 py-3 font-bold">Situação</th>
              <th className="px-4 py-3 text-right font-bold">Base</th>
              <th className="px-4 py-3 text-right font-bold">%</th>
              <th className="px-4 py-3 text-right font-bold">Comissão</th>
            </tr>
          </thead>
          <tbody>
            {loading && !error ? (
              <tr>
                <td colSpan={report?.is_manager ? 8 : 7} className="px-4 py-10 text-center text-sm text-[color:var(--sll-text-muted)]">
                  Carregando comissões...
                </td>
              </tr>
            ) : filteredRows.length === 0 ? (
              <tr>
                <td colSpan={report?.is_manager ? 8 : 7} className="px-4 py-10 text-center text-sm text-[color:var(--sll-text-muted)]">
                  Nenhuma venda encontrada para os filtros selecionados.
                </td>
              </tr>
            ) : (
              filteredRows.map((r) => (
                <tr
                  key={r.order_id}
                  onClick={() => setSelectedOrderId(r.order_id)}
                  title="Clique para ver o resumo do pedido"
                  className="cursor-pointer border-b border-[color:var(--sll-b-card-bd)] last:border-b-0 hover:bg-[color:var(--sll-b-brand-soft)]/30"
                >
                  <td
                    className="w-10 px-4 py-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(r.order_id)}
                      onChange={() => toggleSelectOne(r.order_id)}
                      aria-label={`Selecionar pedido #${r.number}`}
                      className="h-4 w-4 cursor-pointer rounded border-[color:var(--sll-b-card-bd)] accent-[color:var(--sll-b-brand)]"
                    />
                  </td>
                  <td className="px-4 py-3 font-semibold text-[color:var(--sll-b-brand)] whitespace-nowrap">#{r.number}</td>
                  <td className="px-4 py-3 whitespace-nowrap tabular-nums">{new Date(r.created_at).toLocaleDateString('pt-BR')}</td>
                  {report?.is_manager && <td className="px-4 py-3 font-medium">{sellerNameOf(r.seller_id)}</td>}
                  <td className="px-4 py-3 whitespace-nowrap">
                    {r.canceled
                      ? <span className="inline-flex rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-xs font-semibold text-rose-700">Cancelado</span>
                      : <span className="inline-flex rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">Válido</span>}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{brl(r.base_value)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{r.pct.toLocaleString('pt-BR')}%</td>
                  <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums">{brl(r.commission)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <SllModal
        open={printModalOpen}
        onOpenChange={(v) => { if (!printing) setPrintModalOpen(v); }}
        title="Como deseja imprimir?"
        size="sm"
        footer={
          <button type="button" disabled={printing} onClick={() => setPrintModalOpen(false)} className={sllBtnGhost}>
            Cancelar
          </button>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-[color:var(--sll-text-muted)]">
            {selectedRows.length > 0 ? <>Você selecionou <strong>{rowsToPrint.length} pedido(s)</strong>.</> : <>Serão impressos todos os <strong>{rowsToPrint.length} pedido(s)</strong> filtrados.</>} Escolha o formato de impressão:
          </p>
          <div className="grid gap-2.5">
            <button
              type="button"
              disabled={printing}
              onClick={() => void imprimirListagem()}
              className="flex cursor-pointer flex-col items-start rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3.5 text-left transition hover:border-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]/40 disabled:opacity-50"
            >
              <span className="flex items-center gap-2 text-sm font-bold text-[color:var(--sll-text)]">
                {printing && <Loader2 size={14} className="animate-spin" />}
                Listagem de comissões
              </span>
              <span className="mt-0.5 text-xs text-[color:var(--sll-text-muted)]">
                Vendedor no topo, tabela com pedido, nome, data, valor base, valor do pedido, %, comissão e total no final.
              </span>
            </button>

            <button
              type="button"
              disabled={printing}
              onClick={() => void imprimirResumosPedidos()}
              className="flex cursor-pointer flex-col items-start rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3.5 text-left transition hover:border-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]/40 disabled:opacity-50"
            >
              <span className="flex items-center gap-2 text-sm font-bold text-[color:var(--sll-text)]">
                {printing && <Loader2 size={14} className="animate-spin" />}
                Resumo do pedido (um embaixo do outro)
              </span>
              <span className="mt-0.5 text-xs text-[color:var(--sll-text-muted)]">
                Exibe cliente, itens, valores, percentual e comissão de cada pedido selecionado.
              </span>
            </button>
          </div>
        </div>
      </SllModal>

      <OrderDetailDialog
        storeId={storeId}
        orderId={selectedOrderId}
        onClose={() => setSelectedOrderId(null)}
        onChanged={() => { void load(); }}
      />
    </div>
  );
}


