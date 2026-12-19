import { supabase } from '@/lib/supabase';
import { parseCsv, toNumber } from './migracaoImport';

const sb: any = supabase;

export type PedidoImportError = { ref: string; msg: string };
export interface PedidoImportResult {
  created: number;
  skipped: number;
  items_created: number;
  errors: PedidoImportError[];
}

export const CAMPOS_PEDIDOS: { key: string; label: string }[] = [
  { key: 'number', label: 'Número do Pedido *' },
  { key: 'customer_name', label: 'Nome do Cliente / Comprador *' },
  { key: 'customer_doc', label: 'CPF / CNPJ' },
  { key: 'customer_email', label: 'E-mail' },
  { key: 'customer_phone', label: 'Telefone / Celular' },
  { key: 'order_date', label: 'Data do Pedido' },
  { key: 'item_sku', label: 'SKU do Item' },
  { key: 'item_name', label: 'Nome do Produto' },
  { key: 'item_qty', label: 'Quantidade' },
  { key: 'item_price', label: 'Valor Unitário' },
  { key: 'item_total', label: 'Valor Total do Item' },
  { key: 'order_total', label: 'Total do Pedido' },
  { key: 'shipping', label: 'Frete' },
  { key: 'discount', label: 'Desconto' },
  { key: 'status', label: 'Situação / Status' },
  { key: 'payment_method', label: 'Forma de Pagamento' },
  { key: 'tracking', label: 'Rastreamento' },
  { key: 'city', label: 'Cidade' },
  { key: 'state', label: 'UF' },
  { key: 'zip', label: 'CEP' },
];

const norm = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const ALIASES: Record<string, string[]> = {
  number: ['numero pedido', 'numero do pedido', 'numero', 'pedido', 'n pedido', 'numero da venda', 'numero da nota'],
  order_date: ['data pedido', 'data do pedido', 'data', 'data venda', 'data da venda', 'data de venda', 'data de compra', 'data emissao'],
  customer_name: [
    'nome comprador', 'cliente', 'nome cliente', 'nome do cliente', 'contato', 'nome contato', 'nome do contato',
    'cliente fornecedor', 'destinatario', 'nome destinatario', 'nome entrega', 'comprador', 'razao social',
  ],
  customer_ext_id: ['id contato', 'id do contato', 'codigo contato', 'codigo do contato', 'id cliente'],
  customer_doc: [
    'cpf cnpj comprador', 'cpf cnpj', 'cpf/cnpj', 'cnpj cpf', 'cnpj', 'cpf', 'documento',
    'cpf cnpj cliente', 'cpf cnpj destinatario',
  ],
  customer_email: ['e mail comprador', 'email comprador', 'e mail', 'email', 'e mail cliente', 'email cliente'],
  customer_phone: ['celular comprador', 'telefone comprador', 'telefone', 'celular', 'fone', 'whatsapp'],
  item_sku: ['sku', 'codigo', 'codigo item', 'codigo produto', 'codigo do produto', 'sku item'],
  item_name: ['produto', 'descricao', 'descricao do produto', 'item', 'nome produto', 'produto item'],
  item_qty: ['quantidade', 'qtde', 'qtd', 'qtd item', 'quantidade item'],
  item_price: ['valor unit', 'valor unitario', 'preco unitario', 'preco item'],
  item_total: ['valor total item', 'total item', 'valor total'],
  order_total: ['total pedido', 'total do pedido', 'total venda', 'total da venda', 'total', 'valor total'],
  shipping: ['valor frete pedido', 'frete', 'valor frete', 'valor do frete'],
  discount: ['valor desconto pedido', 'desconto', 'valor desconto', 'valor do desconto'],
  status: ['situacao', 'situacao do pedido', 'situacao pedido', 'status', 'status pedido', 'status do pedido', 'status venda', 'status da venda', 'situacao venda', 'situacao da venda'],
  payment_method: ['forma pagamento', 'forma de pagamento', 'pagamento'],
  tracking: ['rastreamento', 'codigo rastreamento', 'codigo de rastreamento'],
  city: ['cidade entrega', 'cidade comprador', 'cidade', 'municipio'],
  state: ['uf entrega', 'uf comprador', 'uf', 'estado'],
  zip: ['cep entrega', 'cep comprador', 'cep'],
};

export function detectarMapeamentoPedidos(colunas: string[]): Record<string, string | null> {
  const mapa: Record<string, string | null> = {};
  for (const [field, names] of Object.entries(ALIASES)) {
    let found: string | null = null;
    for (const candidate of names) {
      const hit = colunas.find((c) => norm(c) === candidate);
      if (hit) {
        found = hit;
        break;
      }
    }
    mapa[field] = found;
  }
  return mapa;
}

const STATUS_MAP: [string, string][] = [
  ['cancelad', 'cancelled'],
  ['devolv', 'cancelled'],
  ['aguardando pagamento', 'pending'],
  ['em aberto', 'pending'],
  ['aguardando', 'pending'],
  ['pendente', 'pending'],
  ['vendido', 'paid'],
  ['pago', 'paid'],
  ['aprovado', 'paid'],
  ['atendido', 'processing'],
  ['preparacao', 'processing'],
  ['em separacao', 'processing'],
  ['preparando envio', 'processing'],
  ['producao', 'processing'],
  ['enviado', 'shipped'],
  ['despachado', 'shipped'],
  ['entregue', 'delivered'],
  ['concluido', 'delivered'],
  ['concluida', 'delivered'],
  ['finalizad', 'delivered'],
];

function mapStatus(raw: string): string {
  const n = norm(raw);
  if (!n) return 'pending';
  for (const [needle, st] of STATUS_MAP) if (n.includes(needle)) return st;
  return 'pending';
}

/** Aceita dd/mm/aaaa hh:mm(:ss), aaaa-mm-dd hh:mm(:ss) e ISO. Devolve ISO UTC ou null. */
export function parseDateTime(v: string): string | null {
  if (!v) return null;
  const t = v.trim();
  let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    const y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
    const iso = new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[1]), Number(m[4] ?? 12), Number(m[5] ?? 0), Number(m[6] ?? 0)));
    return Number.isNaN(iso.getTime()) ? null : iso.toISOString();
  }
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    const iso = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 12), Number(m[5] ?? 0), Number(m[6] ?? 0)));
    return Number.isNaN(iso.getTime()) ? null : iso.toISOString();
  }
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export interface ParsedPedidoItem {
  sku: string;
  name: string;
  qty: number;
  unit_price: number | null;
  total: number | null;
}

export interface ParsedPedidoGroup {
  number: string;
  externalId: string;
  status: string;
  orderDate: string | null;
  customerName: string;
  customerExtId: string;
  customerDoc: string;
  customerEmail: string;
  customerPhone: string;
  items: ParsedPedidoItem[];
  orderTotal: number | null;
  shipping: number | null;
  discount: number | null;
  paymentMethod: string;
  tracking: string;
  city: string;
  state: string;
  zip: string;
}

type LinhaMigracao_ = { [coluna: string]: string };

export function buildPedidosGroups(
  linhas: LinhaMigracao_[],
  plataforma: 'bling' | 'tiny' | 'generica',
  cols: Record<string, string | null>,
): ParsedPedidoGroup[] {
  if (!cols.number) throw new Error('Mapeie a coluna "Número do Pedido" antes de continuar.');

  const s = (l: LinhaMigracao_, k: string) => {
    const col = cols[k];
    return col ? String(l[col] ?? '').trim() : '';
  };
  const groups = new Map<string, ParsedPedidoGroup>();

  linhas.forEach((l) => {
    const numRaw = s(l, 'number').replace(/\D/g, '');
    if (!numRaw) return;
    let g = groups.get(numRaw);
    if (!g) {
      const total = toNumber(s(l, 'order_total'));
      g = {
        number: numRaw,
        externalId: `${plataforma}-${numRaw}`,
        status: mapStatus(s(l, 'status')),
        orderDate: parseDateTime(s(l, 'order_date')),
        customerName: s(l, 'customer_name'),
        customerExtId: s(l, 'customer_ext_id'),
        customerDoc: s(l, 'customer_doc').replace(/\D/g, ''),
        customerEmail: s(l, 'customer_email').toLowerCase(),
        customerPhone: s(l, 'customer_phone'),
        items: [],
        orderTotal: total,
        shipping: cols.shipping ? toNumber(s(l, 'shipping')) : null,
        discount: cols.discount ? toNumber(s(l, 'discount')) : null,
        paymentMethod: s(l, 'payment_method'),
        tracking: s(l, 'tracking'),
        city: s(l, 'city'),
        state: s(l, 'state').toUpperCase().slice(0, 2),
        zip: s(l, 'zip').replace(/\D/g, ''),
      };
      groups.set(numRaw, g);
    } else {
      if (!g.customerName && s(l, 'customer_name')) g.customerName = s(l, 'customer_name');
      if (!g.customerExtId && s(l, 'customer_ext_id')) g.customerExtId = s(l, 'customer_ext_id');
      if (!g.customerDoc && s(l, 'customer_doc')) g.customerDoc = s(l, 'customer_doc').replace(/\D/g, '');
      if (!g.customerEmail && s(l, 'customer_email')) g.customerEmail = s(l, 'customer_email').toLowerCase();
      if (!g.customerPhone && s(l, 'customer_phone')) g.customerPhone = s(l, 'customer_phone');
    }

    const sku = s(l, 'item_sku');
    const name = s(l, 'item_name');
    const qty = toNumber(s(l, 'item_qty')) ?? 1;
    const itemTotal = toNumber(s(l, 'item_total'));
    let unit = toNumber(s(l, 'item_price'));
    if (unit == null && itemTotal != null && qty > 0) unit = itemTotal / qty;

    if (sku || name || unit != null || itemTotal != null) {
      g.items.push({
        sku,
        name: name || sku || `Item pedido #${numRaw}`,
        qty: Math.max(1, Math.round(qty)),
        unit_price: unit,
        total: itemTotal ?? (unit != null ? unit * Math.max(1, Math.round(qty)) : null),
      });
    } else if (g.items.length === 0 && !cols.item_sku && !cols.item_name) {
      g.items.push({ sku: '', name: `Pedido ${numRaw}`, qty: 1, unit_price: g.orderTotal, total: g.orderTotal });
    }
  });

  return Array.from(groups.values());
}

/** Le o CSV de pedidos do Bling/Tiny. Cada linha e um item; linhas com o mesmo numero de pedido sao agrupadas. */
export function readPedidosCsv(
  text: string,
  plataforma: 'bling' | 'tiny' | 'generica',
  customCols?: Record<string, string | null>,
): ParsedPedidoGroup[] {
  const { colunas, linhas } = parseCsv(text);
  if (colunas.length === 0 || linhas.length === 0) {
    throw new Error('Arquivo vazio ou em formato não reconhecido. Exporte um CSV do Bling ou Tiny.');
  }
  const cols = customCols ?? detectarMapeamentoPedidos(colunas);
  if (!cols.number) throw new Error('Não encontrei a coluna "Número do Pedido" no arquivo. Confira o cabeçalho do CSV.');
  const out = buildPedidosGroups(linhas, plataforma, cols);
  if (out.length === 0) throw new Error('Nenhuma linha com Número de Pedido válido foi encontrada.');
  return out;
}

/** Importa pedidos e itens. Nao duplica (external_id plataforma-numero), mas preenche cliente faltante em pedidos existentes. */
export interface PedidoImportOptions {
  /** Pedidos anteriores a essa data ISO (não cancelados) entram como 'delivered' (histórico). */
  cutoffBeforeIso?: string | null;
}

export async function importPedidos(
  storeId: string,
  plataforma: 'bling' | 'tiny' | 'generica',
  groups: ParsedPedidoGroup[],
  onProgress: (done: number, total: number) => void,
  opts?: PedidoImportOptions,
): Promise<PedidoImportResult> {
  const res: PedidoImportResult = { created: 0, skipped: 0, items_created: 0, errors: [] };

  const existingByExt = new Map<string, { id: string; customer_id: string | null }>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from('orders')
      .select('id, external_id, customer_id')
      .eq('store_id', storeId)
      .not('external_id', 'is', null)
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data || []) {
      existingByExt.set(String(r.external_id), { id: String(r.id), customer_id: r.customer_id ?? null });
    }
    if (!data || data.length < 1000) break;
  }

  const variantBySku = new Map<string, { id: string; product_id: string | null }>();
  for (let from = 0; ; from += 1000) {
    const { data: variants } = await sb
      .from('product_variants')
      .select('id, product_id, sku')
      .eq('store_id', storeId)
      .range(from, from + 999);
    for (const v of variants || []) if (v.sku) variantBySku.set(String(v.sku), { id: v.id, product_id: v.product_id });
    if (!variants || variants.length < 1000) break;
  }

  const custByDoc = new Map<string, string>();
  const custByName = new Map<string, string>();
  const custByExt = new Map<string, string>();
  const custByEmail = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data: customers } = await sb
      .from('customers')
      .select('id, document, name, external_id, email')
      .eq('store_id', storeId)
      .range(from, from + 999);
    for (const c of customers || []) {
      const d = String(c.document || '').replace(/\D/g, '');
      if (d) custByDoc.set(d, c.id);
      if (c.name) custByName.set(norm(c.name), c.id);
      if (c.external_id) custByExt.set(String(c.external_id).trim(), c.id);
      if (c.email) custByEmail.set(String(c.email).trim().toLowerCase(), c.id);
    }
    if (!customers || customers.length < 1000) break;
  }

  const resolveCustomerId = async (g: ParsedPedidoGroup): Promise<string | null> => {
    if (g.customerDoc && custByDoc.has(g.customerDoc)) return custByDoc.get(g.customerDoc)!;
    if (g.customerExtId && custByExt.has(g.customerExtId)) return custByExt.get(g.customerExtId)!;
    if (g.customerName && custByName.has(norm(g.customerName))) return custByName.get(norm(g.customerName))!;
    if (g.customerEmail && custByEmail.has(g.customerEmail)) return custByEmail.get(g.customerEmail)!;
    if (g.customerName) {
      const emailToInsert = g.customerEmail && !custByEmail.has(g.customerEmail) ? g.customerEmail : null;
      const { data: nc, error: ncErr } = await sb
        .from('customers')
        .insert({
          store_id: storeId,
          name: g.customerName,
          document: g.customerDoc || null,
          email: emailToInsert,
          phone: g.customerPhone || null,
          external_id: g.customerExtId || null,
          source_platform: plataforma,
        })
        .select('id')
        .single();
      if (!ncErr && nc) {
        if (g.customerDoc) custByDoc.set(g.customerDoc, nc.id);
        if (g.customerExtId) custByExt.set(g.customerExtId, nc.id);
        if (emailToInsert) custByEmail.set(emailToInsert, nc.id);
        custByName.set(norm(g.customerName), nc.id);
        return nc.id;
      }
    }
    return null;
  };

  let done = 0;
  onProgress(0, groups.length);
  for (const g of groups) {
    try {
      const exOrder = existingByExt.get(g.externalId);
      if (exOrder) {
        if (!exOrder.customer_id) {
          const cid = await resolveCustomerId(g);
          if (cid) {
            await sb.from('orders').update({ customer_id: cid }).eq('id', exOrder.id).eq('store_id', storeId);
          }
        }
        res.skipped++;
        done++;
        onProgress(done, groups.length);
        continue;
      }

      const customerId = await resolveCustomerId(g);
      const itemsSum = g.items.reduce((acc, it) => acc + (it.total ?? (it.unit_price ?? 0) * it.qty), 0);
      const total = g.orderTotal ?? itemsSum;
      const shipping = g.shipping ?? 0;
      const discount = g.discount ?? 0;
      const subtotal = Math.max(0, total - shipping + discount);
      const isOldHistorical = Boolean(
        opts?.cutoffBeforeIso &&
        g.orderDate &&
        g.orderDate < opts.cutoffBeforeIso &&
        g.status !== 'cancelled',
      );
      const effectiveStatus = isOldHistorical ? 'delivered' : g.status;
      const paidLike = ['paid', 'processing', 'shipped', 'delivered'].includes(effectiveStatus);
      const fulfillmentStatus =
        effectiveStatus === 'delivered' ? 'delivered'
        : effectiveStatus === 'shipped' ? 'shipped'
        : effectiveStatus === 'processing' ? 'separating'
        : effectiveStatus === 'paid' ? 'paid'
        : effectiveStatus === 'cancelled' ? 'cancelled'
        : 'pending';

      const shippingAddress = g.city || g.state || g.zip
        ? { zip: g.zip || null, city: g.city || null, state: g.state || null, street: null, number: null }
        : null;

      const { data: ord, error: ordErr } = await sb
        .from('orders')
        .insert({
          store_id: storeId,
          number: Number(g.number),
          external_id: g.externalId,
          customer_id: customerId,
          channel: plataforma === 'generica' ? 'manual' : plataforma,
          status: effectiveStatus,
          fulfillment_status: fulfillmentStatus,
          payment_status: paidLike ? 'paid' : 'pending',
          payment_method: g.paymentMethod || null,
          subtotal,
          discount,
          shipping_cost: shipping,
          total,
          shipping_address: shippingAddress,
          tracking_url: g.tracking.startsWith('http') ? g.tracking : null,
          internal_note: g.tracking && !g.tracking.startsWith('http') ? `Rastreamento: ${g.tracking}` : null,
          source_module: 'migracao',
          created_at: g.orderDate || undefined,
          paid_at: paidLike ? g.orderDate : null,
          shipped_at: ['shipped', 'delivered'].includes(effectiveStatus) ? g.orderDate : null,
          delivered_at: effectiveStatus === 'delivered' ? g.orderDate : null,
          canceled_at: effectiveStatus === 'cancelled' ? g.orderDate : null,
        })
        .select('id')
        .single();
      if (ordErr) throw new Error(ordErr.message);

      for (const it of g.items) {
        const v = it.sku ? variantBySku.get(it.sku) : undefined;
        const { error: itErr } = await sb.from('order_items').insert({
          store_id: storeId,
          order_id: ord.id,
          product_id: v?.product_id ?? null,
          variant_id: v?.id ?? null,
          sku: it.sku || null,
          name: it.name || 'Item',
          qty: it.qty,
          unit_price: it.unit_price ?? 0,
          discount: 0,
          total: it.total ?? (it.unit_price ?? 0) * it.qty,
        });
        if (!itErr) res.items_created++;
      }
      res.created++;
    } catch (e) {
      res.errors.push({ ref: `Pedido ${g.number}`, msg: (e as Error).message || 'Erro ao gravar pedido.' });
    }
    done++;
    onProgress(done, groups.length);
  }
  return res;
}
