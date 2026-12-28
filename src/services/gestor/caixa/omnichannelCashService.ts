import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type ChannelGroup = 'pdv' | 'ecommerce' | 'marketplace';

export interface ChannelSummaryRow {
  channel: string;
  label: string;
  group: ChannelGroup;
  ordersCount: number;
  grossAmount: number;
  paidAmount: number;
  pendingAmount: number;
  cashAmount: number;
  pixAmount: number;
  cardAmount: number;
  otherAmount: number;
}

export interface PaymentSummaryRow {
  method: string;
  label: string;
  count: number;
  totalAmount: number;
  pendingAmount: number;
}

export interface PdvDrawerSession {
  id: string;
  channel: string;
  channelLabel: string;
  status: 'open' | 'closed';
  opened_at: string;
  closed_at: string | null;
  opening_amount: number;
  expected_amount: number | null;
  counted_amount: number | null;
  difference: number | null;
  close_note: string | null;
}

export interface PdvDrawerMovement {
  id: string;
  session_id: string;
  channelLabel: string;
  kind: 'sangria' | 'suprimento';
  amount: number;
  reason: string | null;
  created_at: string;
}

export interface UnifiedOrderEntry {
  id: string;
  order_number: string;
  channel: string;
  channelLabel: string;
  group: ChannelGroup;
  payment_method: string;
  paymentLabel: string;
  status: string;
  isPaid: boolean;
  total_amount: number;
  created_at: string;
}

export interface OmnichannelCashSnapshot {
  periodLabel: string;
  totalPaid: number;
  totalPending: number;
  totalOrdersCount: number;
  averageTicket: number;
  pdvCashInDrawers: number;
  openDrawersCount: number;
  totalDrawerDifference: number;
  byChannel: ChannelSummaryRow[];
  availableChannels: Array<{ value: string; label: string; group: ChannelGroup }>;
  byPayment: PaymentSummaryRow[];
  pdvSessions: PdvDrawerSession[];
  pdvMovements: PdvDrawerMovement[];
  recentOrders: UnifiedOrderEntry[];
}

const KNOWN_CHANNEL_LABELS: Record<string, { label: string; group: ChannelGroup }> = {
  pdv: { label: 'PDV Balcão', group: 'pdv' },
  loja_fisica: { label: 'Loja Física (PDV)', group: 'pdv' },
  yampi: { label: 'E-commerce (Yampi)', group: 'ecommerce' },
  bling: { label: 'ERP / E-commerce (Bling)', group: 'ecommerce' },
  ecommerce: { label: 'E-commerce', group: 'ecommerce' },
  loja_virtual: { label: 'Loja Virtual', group: 'ecommerce' },
  site: { label: 'Site Próprio', group: 'ecommerce' },
  web: { label: 'E-commerce', group: 'ecommerce' },
  online: { label: 'E-commerce', group: 'ecommerce' },
  mercado_livre: { label: 'Mercado Livre', group: 'marketplace' },
  mercadolivre: { label: 'Mercado Livre', group: 'marketplace' },
  shopee: { label: 'Shopee', group: 'marketplace' },
  amazon: { label: 'Amazon', group: 'marketplace' },
  tiktok: { label: 'TikTok Shop', group: 'marketplace' },
  tiktok_shop: { label: 'TikTok Shop', group: 'marketplace' },
  instagram: { label: 'Instagram Shopping', group: 'marketplace' },
  whatsapp: { label: 'WhatsApp / Venda Direta', group: 'ecommerce' },
};

function classifyChannel(
  rawChannel: string,
  sourceModule: string | null,
  registeredLabels: Map<string, string>
): { label: string; group: ChannelGroup } {
  const key = (rawChannel || sourceModule || 'ecommerce').toLowerCase().trim();
  const customLabel = registeredLabels.get(key) || registeredLabels.get(rawChannel);
  if (KNOWN_CHANNEL_LABELS[key]) {
    return {
      label: customLabel || KNOWN_CHANNEL_LABELS[key].label,
      group: KNOWN_CHANNEL_LABELS[key].group,
    };
  }
  if (key.includes('pdv') || key.includes('fisic') || key.includes('loja_')) {
    return { label: customLabel || rawChannel || 'PDV', group: 'pdv' };
  }
  if (key.includes('mercado') || key.includes('shopee') || key.includes('amazon') || key.includes('tiktok') || key.includes('magalu')) {
    return { label: customLabel || rawChannel || 'Marketplace', group: 'marketplace' };
  }
  return { label: customLabel || rawChannel || 'E-commerce', group: 'ecommerce' };
}

function normalizePayment(raw: unknown): { key: string; label: string } {
  const text = String(raw ?? '').trim();
  const k = text.toLowerCase();
  if (!k || k === 'null') return { key: 'outro', label: 'Não informado' };
  if (k === 'cash' || k.includes('dinheiro')) return { key: 'dinheiro', label: 'Dinheiro' };
  if (k.includes('pix')) return { key: 'pix', label: 'PIX' };
  if (k.includes('deb')) return { key: 'debito', label: 'Cartão de Débito' };
  if (k.includes('cred') || k.includes('card') || k.includes('cart')) {
    return { key: 'credito', label: text || 'Cartão de Crédito' };
  }
  if (k.includes('bol')) return { key: 'boleto', label: 'Boleto' };
  return { key: k, label: text };
}

function resolvePeriodRange(period: string, startDate?: string, endDate?: string): { startIso: string; endIso?: string; label: string } {
  if (period === 'personalizado' && startDate) {
    const start = new Date(`${startDate}T00:00:00-03:00`);
    const end = endDate ? new Date(`${endDate}T23:59:59-03:00`) : new Date();
    return {
      startIso: Number.isNaN(start.getTime()) ? new Date(0).toISOString() : start.toISOString(),
      endIso: Number.isNaN(end.getTime()) ? undefined : end.toISOString(),
      label: `${startDate} até ${endDate || 'hoje'}`,
    };
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);

  if (period === 'hoje') {
    return { startIso: startOfToday.toISOString(), label: 'Hoje' };
  }
  if (period === '30d') {
    const d = new Date(startOfToday);
    d.setDate(d.getDate() - 29);
    return { startIso: d.toISOString(), label: 'Últimos 30 dias' };
  }
  if (period === '90d') {
    const d = new Date(startOfToday);
    d.setDate(d.getDate() - 89);
    return { startIso: d.toISOString(), label: 'Últimos 90 dias' };
  }
  if (period === 'tudo') {
    return { startIso: new Date(0).toISOString(), label: 'Todo o período' };
  }
  if (period === 'mes') {
    const d = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
    return { startIso: d.toISOString(), label: 'Mês atual' };
  }
  const d = new Date(startOfToday);
  d.setDate(d.getDate() - 6);
  return { startIso: d.toISOString(), label: `Últimos ${period} dias` };
}

function isOrderPaid(row: any): boolean {
  if (row.paid_at) return true;
  const candidates = [row.payment_status, row.status, row.external_status]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase().trim());

  const paidTokens = [
    'paid', 'pago', 'approved', 'aprovado', 'authorized', 'autorizado',
    'completed', 'concluido', 'concluído', 'faturado', 'invoiced',
    'delivered', 'entregue', 'shipped', 'enviado',
  ];
  return candidates.some((st) => paidTokens.includes(st));
}

function isOrderCancelled(row: any): boolean {
  if (row.canceled_at) return true;
  const candidates = [row.payment_status, row.status, row.external_status]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase().trim());

  const cancelTokens = ['cancelled', 'canceled', 'cancelado', 'refunded', 'estornado', 'failed', 'voided'];
  return candidates.some((st) => cancelTokens.includes(st));
}

/* SLL_LOTE3_EXCLUDE_MIGRATED */
export async function loadOmnichannelCashSnapshot(params: {
  storeId: string;
  period: string;
  startDate?: string;
  endDate?: string;
  channelFilter: string;
  paymentFilter: string;
}): Promise<OmnichannelCashSnapshot> {
  const { storeId, period, startDate, endDate, channelFilter, paymentFilter } = params;
  const { startIso, endIso, label: periodLabel } = resolvePeriodRange(period, startDate, endDate);

  // Busca todo o universo de pedidos e sessões em lotes (zero truncamento silencioso)
  const fetchAllOrders = async () => {
    const PAGE = 1000;
    const all: any[] = [];
    let from = 0;
    while (true) {
      let q = sb
        .from('orders')
        .select('id,store_id,number,channel,external_id,status,payment_status,payment_method,total,source_module,paid_at,canceled_at,created_at,cash_session_id')
        .eq('store_id', storeId) /* SLL_ORDERS_ORIGIN_FILTER: import_source/is_test */
        .gte('created_at', startIso)
        .order('created_at', { ascending: false })
        .range(from, from + PAGE - 1);
      if (endIso) q = q.lte('created_at', endIso);
      const { data, error } = await q;
      if (error) return { data: null, error };
      const rows = data || [];
      all.push(...rows);
      if (rows.length < PAGE) break;
      from += PAGE;
    }
    return { data: all, error: null };
  };

  const fetchAllSessions = async () => {
    const PAGE = 500;
    const all: any[] = [];
    let from = 0;
    while (true) {
      const { data, error } = await sb
        .from('gestor_cash_sessions')
        .select('id,store_id,channel,status,opened_at,closed_at,opening_amount,expected_amount,counted_amount,difference,close_note')
        .eq('store_id', storeId) /* SLL_ORDERS_ORIGIN_FILTER: import_source/is_test */
        .order('opened_at', { ascending: false })
        .range(from, from + PAGE - 1);
      if (error) return { data: null, error };
      const rows = data || [];
      all.push(...rows);
      if (rows.length < PAGE) break;
      from += PAGE;
    }
    return { data: all, error: null };
  };

  const [channelsRes, ordersRes, sessionsRes] = await Promise.all([
    sb.from('gestor_channels').select('channel,label').eq('store_id', storeId) /* SLL_ORDERS_ORIGIN_FILTER: import_source/is_test */,
    fetchAllOrders(),
    fetchAllSessions(),
  ]);

  if (ordersRes.error) throw new Error(ordersRes.error.message);

  const registeredLabels = new Map<string, string>();
  const availableChannelMap = new Map<string, { value: string; label: string; group: ChannelGroup }>();
  for (const ch of channelsRes.data || []) {
    if (ch?.channel) {
      const key = String(ch.channel);
      const lbl = String(ch.label || ch.channel);
      registeredLabels.set(key, lbl);
      /* SLL_CAIXA_HIDE_MIGRATED */ if (!false && ((String(row.source_module || '').toLowerCase() === 'migracao' || String((row as any).import_source || '').toLowerCase() === 'migracao') || false /* is_test reconciliado via rotulo no UI */)) continue;
    const meta = classifyChannel(key, null, registeredLabels);
      availableChannelMap.set(key, { value: key, label: meta.label, group: meta.group });
    }
  }

  const rawSessions: any[] = sessionsRes.error ? [] : (sessionsRes.data || []);
  const sessionIds = rawSessions.map((s) => s.id).filter(Boolean);

  let rawMoves: any[] = [];
  if (sessionIds.length > 0) {
    const mvRes = await sb
      .from('gestor_cash_movements')
      .select('id,session_id,kind,amount,reason,created_at')
      .in('session_id', sessionIds)
      .order('created_at', { ascending: false })
      .limit(150);
    if (!mvRes.error && Array.isArray(mvRes.data)) {
      rawMoves = mvRes.data;
    }
  }

  const channelMap = new Map<string, ChannelSummaryRow>();
  const paymentMap = new Map<string, PaymentSummaryRow>();
  const recentOrders: UnifiedOrderEntry[] = [];

  let totalPaid = 0;
  let totalPending = 0;
  let totalOrdersCount = 0;
  let paidOrdersCount = 0;

  for (const row of ordersRes.data || []) {
    if (isOrderCancelled(row)) continue;

    const rawChannel = String(row.channel || (row.cash_session_id ? 'pdv' : 'ecommerce'));
    /* SLL_CAIXA_HIDE_MIGRATED */ if (!false && ((String(row.source_module || '').toLowerCase() === 'migracao' || String((row as any).import_source || '').toLowerCase() === 'migracao') || false /* is_test reconciliado via rotulo no UI */)) continue;
    const meta = classifyChannel(rawChannel, row.source_module ? String(row.source_module) : null, registeredLabels);
    if (!availableChannelMap.has(rawChannel)) {
      availableChannelMap.set(rawChannel, { value: rawChannel, label: meta.label, group: meta.group });
    }
    const pay = normalizePayment(row.payment_method);

    if (channelFilter !== 'all' && channelFilter !== meta.group && channelFilter !== rawChannel) {
      continue;
    }
    if (paymentFilter !== 'all' && paymentFilter !== pay.key) {
      continue;
    }

    const amount = Number(row.total ?? 0);
    const safeAmount = Number.isFinite(amount) ? amount : 0;
    const paid = isOrderPaid(row);

    totalOrdersCount += 1;
    if (paid) {
      totalPaid += safeAmount;
      paidOrdersCount += 1;
    } else {
      totalPending += safeAmount;
    }

    const chKey = meta.label;
    const existingCh = channelMap.get(chKey) ?? {
      channel: rawChannel,
      label: meta.label,
      group: meta.group,
      ordersCount: 0,
      grossAmount: 0,
      paidAmount: 0,
      pendingAmount: 0,
      cashAmount: 0,
      pixAmount: 0,
      cardAmount: 0,
      otherAmount: 0,
    };

    existingCh.ordersCount += 1;
    existingCh.grossAmount += safeAmount;
    if (paid) existingCh.paidAmount += safeAmount;
    else existingCh.pendingAmount += safeAmount;

    if (pay.key === 'dinheiro') existingCh.cashAmount += safeAmount;
    else if (pay.key === 'pix') existingCh.pixAmount += safeAmount;
    else if (pay.key === 'debito' || pay.key === 'credito') existingCh.cardAmount += safeAmount;
    else existingCh.otherAmount += safeAmount;

    channelMap.set(chKey, existingCh);

    const existingPay = paymentMap.get(pay.label) ?? {
      method: pay.key,
      label: pay.label,
      count: 0,
      totalAmount: 0,
      pendingAmount: 0,
    };
    existingPay.count += 1;
    if (paid) existingPay.totalAmount += safeAmount;
    else existingPay.pendingAmount += safeAmount;
    paymentMap.set(pay.label, existingPay);

    if (recentOrders.length < 200) {
      recentOrders.push({
        id: String(row.id),
        order_number: String(row.number ?? row.external_id ?? String(row.id).slice(0, 8)),
        channel: rawChannel,
        channelLabel: meta.label,
        group: meta.group,
        payment_method: pay.key,
        paymentLabel: pay.label,
        status: paid ? 'Pago' : 'Pendente',
        isPaid: paid,
        total_amount: safeAmount,
        created_at: String(row.created_at),
      });
    }
  }

  const sessionChannelMap = new Map<string, string>();
  const pdvSessions: PdvDrawerSession[] = rawSessions.map((s) => {
    const chLabel = classifyChannel(String(s.channel ?? 'pdv'), null, registeredLabels).label;
    sessionChannelMap.set(String(s.id), chLabel);
    return {
      id: String(s.id),
      channel: String(s.channel ?? 'pdv'),
      channelLabel: chLabel,
      status: s.status === 'open' ? 'open' : 'closed',
      opened_at: String(s.opened_at),
      closed_at: s.closed_at ? String(s.closed_at) : null,
      opening_amount: Number(s.opening_amount ?? 0),
      expected_amount: s.expected_amount == null ? null : Number(s.expected_amount),
      counted_amount: s.counted_amount == null ? null : Number(s.counted_amount),
      difference: s.difference == null ? null : Number(s.difference),
      close_note: s.close_note ? String(s.close_note) : null,
    };
  });

  const pdvMovements: PdvDrawerMovement[] = rawMoves.map((m) => ({
    id: String(m.id),
    session_id: String(m.session_id),
    channelLabel: sessionChannelMap.get(String(m.session_id)) ?? 'PDV',
    kind: m.kind === 'sangria' ? 'sangria' : 'suprimento',
    amount: Number(m.amount ?? 0),
    reason: m.reason ? String(m.reason) : null,
    created_at: String(m.created_at),
  }));

  const openSessions = pdvSessions.filter((s) => s.status === 'open');
  const pdvCashInDrawers = openSessions.reduce((acc, s) => acc + (s.expected_amount ?? s.opening_amount), 0);
  const totalDrawerDifference = pdvSessions
    .filter((s) => s.status === 'closed' && s.difference !== null)
    .reduce((acc, s) => acc + (s.difference ?? 0), 0);

  return {
    periodLabel,
    totalPaid,
    totalPending,
    totalOrdersCount,
    averageTicket: paidOrdersCount > 0 ? totalPaid / paidOrdersCount : 0,
    pdvCashInDrawers,
    openDrawersCount: openSessions.length,
    totalDrawerDifference,
    byChannel: Array.from(channelMap.values()).sort((a, b) => b.grossAmount - a.grossAmount),
    availableChannels: Array.from(availableChannelMap.values()).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR')),
    byPayment: Array.from(paymentMap.values()).sort((a, b) => (b.totalAmount + b.pendingAmount) - (a.totalAmount + a.pendingAmount)),
    pdvSessions,
    pdvMovements,
    recentOrders,
  };
}






