import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type ReverseStatus =
  | 'solicitada'
  | 'aguardando_postagem'
  | 'em_transito'
  | 'recebida'
  | 'concluida'
  | 'cancelada';

export type ReverseReasonType =
  | 'troca'
  | 'devolucao'
  | 'defeito'
  | 'avaria'
  | 'pedido_errado'
  | 'outro';

export type ReverseModality =
  | 'correios_reverso'
  | 'balcao_pdv'
  | 'coleta';

export interface ReverseAddress {
  name?: string;
  document?: string;
  email?: string;
  phone?: string;
  zip?: string;
  street?: string;
  number?: string;
  complement?: string;
  district?: string;
  city?: string;
  state?: string;
}

export interface ReverseItem {
  id: string;
  reverse_id: string;
  order_item_id: string | null;
  product_id: string | null;
  variant_id: string | null;
  sku: string | null;
  name: string;
  qty: number;
  unit_price: number;
  total_price: number;
  condition: 'bom_estado' | 'avariado' | 'defeito';
  restock: boolean;
}

export interface ReverseEvent {
  id: string;
  status: string;
  title: string;
  note: string | null;
  created_at: string;
}

export interface ReverseLogisticsRecord {
  id: string;
  store_id: string;
  order_id: string | null;
  order_number: string;
  rma_code: string;
  reason_type: ReverseReasonType;
  reason_notes: string | null;
  modality: ReverseModality;
  carrier: string;
  service: string;
  integration_provider: string | null;
  external_shipment_id: string | null;
  tracking_code: string | null;
  tracking_url: string | null;
  label_url: string | null;
  expires_at: string | null;
  pickup_date: string | null;
  pickup_window: string | null;
  courier_supplier_id: string | null;
  courier_name: string | null;
  courier_phone: string | null;
  returned_by_name: string | null;
  received_by_user_id: string | null;
  received_by_name: string | null;
  inspection_ok: boolean | null;
  declared_value: number;
  acknowledgment_receipt: boolean;
  status: ReverseStatus;
  customer_name: string;
  customer_document: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  sender_address: ReverseAddress;
  recipient_address: ReverseAddress;
  total_items: number;
  total_amount: number;
  restocked_at: string | null;
  created_at: string;
  items: ReverseItem[];
  events: ReverseEvent[];
}

export interface OrderCandidate {
  id: string;
  number: string;
  created_at: string;
  total: number;
  channel: string;
  customer_name: string;
  customer_document: string;
  customer_email: string;
  customer_phone: string;
  shipping_address: ReverseAddress;
  items: Array<{
    id: string | null;
    product_id: string | null;
    variant_id: string | null;
    sku: string;
    name: string;
    qty: number;
    unit_price: number;
  }>;
}

export interface ActiveLogisticsIntegration {
  connected: boolean;
  provider: string;
  label: string;
}

export interface CourierSupplierOption {
  id: string;
  name: string;
  phone: string;
  contact_name: string;
}

export interface StoreMemberOption {
  user_id: string;
  name: string;
  role: string;
}

export async function listCourierSuppliers(storeId: string): Promise<CourierSupplierOption[]> {
  const { data, error } = await sb.rpc('gestor_suppliers', { p_store: storeId });
  if (error) return [];
  return ((data || []) as any[])
    .filter((s) => s.active !== false)
    .map((s) => ({
      id: String(s.id),
      name: String(s.name),
      phone: String(s.phone ?? ''),
      contact_name: String(s.contact_name ?? ''),
    }));
}

export async function listStoreReceivers(storeId: string): Promise<StoreMemberOption[]> {
  const [membersRes, storeRes] = await Promise.all([
    sb.from('store_members').select('user_id,display_name,email,role,active').eq('store_id', storeId).eq('active', true),
    sb.from('stores').select('owner_user_id,name').eq('id', storeId).maybeSingle(),
  ]);
  const list: StoreMemberOption[] = ((membersRes.data || []) as any[]).map((m) => ({
    user_id: String(m.user_id),
    name: String(m.display_name || m.email || 'Colaborador'),
    role: String(m.role || 'vendedor'),
  }));
  if (storeRes.data?.owner_user_id && !list.some((x) => x.user_id === storeRes.data.owner_user_id)) {
    list.unshift({
      user_id: String(storeRes.data.owner_user_id),
      name: 'Proprietário / Administrador',
      role: 'owner',
    });
  }
  return list;
}

export async function getActiveLogisticsIntegration(storeId: string): Promise<ActiveLogisticsIntegration> {
  const { data } = await sb
    .from('melhorenvio_connections')
    .select('status, env')
    .eq('store_id', storeId)
    .maybeSingle();

  if (data && data.status === 'active') {
    return {
      connected: true,
      provider: 'melhorenvio',
      label: data.env === 'sandbox' ? 'Melhor Envio (Homologação)' : 'Melhor Envio (Correios / Transportadoras)',
    };
  }
  return {
    connected: false,
    provider: 'manual',
    label: 'Sem integração automática ativa (Conecte em Configurações → Logística)',
  };
}

export async function generateReverseLabelViaIntegration(payload: Record<string, unknown>): Promise<{
  generated: boolean;
  provider: string;
  external_shipment_id?: string;
  tracking_code?: string;
  label_url?: string | null;
  warning?: string;
}> {
  const { data, error } = await sb.functions.invoke('gestor-reverse-generate', { body: payload });
  if (error) {
    return { generated: false, provider: 'error', warning: error.message };
  }
  return (data || { generated: false, provider: 'manual' }) as {
    generated: boolean;
    provider: string;
    external_shipment_id?: string;
    tracking_code?: string;
    label_url?: string | null;
    warning?: string;
  };
}

export async function listReverseLogistics(params: {
  storeId: string;
  status?: string;
  search?: string;
  fromIso?: string | null;
  toIso?: string | null;
}): Promise<ReverseLogisticsRecord[]> {
  const { data, error } = await sb.rpc('gestor_reverse_list', {
    p_store: params.storeId,
    p_status: params.status || 'all',
    p_search: params.search || null,
    p_from: params.fromIso || null,
    p_to: params.toIso || null,
    p_limit: 150,
  });
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : []) as ReverseLogisticsRecord[];
}

export async function searchOrdersForReverse(storeId: string, query: string): Promise<OrderCandidate[]> {
  const q = query.trim();
  const cleanQ = q.replace(/^#/, '').replace(/[%,()]/g, ' ').trim();
  const digits = q.replace(/\D/g, '');
  let rows: any[] = [];

  if (!cleanQ) {
    const { data: orders, error } = await sb
      .from('orders')
      .select('*')
      .eq('store_id', storeId)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) throw new Error(error.message);
    rows = orders || [];
  } else {
    const byId = new Map<string, any>();
    const addRows = (list: any[] | null | undefined) => {
      for (const o of list || []) {
        if (o?.id && !byId.has(String(o.id))) byId.set(String(o.id), o);
      }
    };

    // 1) Busca clientes por nome ou CPF/CNPJ (com ou sem máscara)
    const custFilters: string[] = [`name.ilike.%${cleanQ}%`];
    if (digits.length >= 3) {
      custFilters.push(`document.ilike.%${digits}%`);
    }
    const { data: matchedCusts } = await sb
      .from('customers')
      .select('id')
      .eq('store_id', storeId)
      .or(custFilters.join(','))
      .limit(50);

    const matchedCustIds = (matchedCusts || []).map((c: any) => String(c.id));

    const queries: Promise<any>[] = [];

    // 2) Busca pedidos por número / external_id
    if (/^\d+$/.test(digits) && digits === cleanQ) {
      queries.push(
        sb
          .from('orders')
          .select('*')
          .eq('store_id', storeId)
          .or(`number.eq.${digits},external_id.ilike.%${cleanQ}%`)
          .order('created_at', { ascending: false })
          .limit(30),
      );
    } else {
      queries.push(
        sb
          .from('orders')
          .select('*')
          .eq('store_id', storeId)
          .ilike('external_id', `%${cleanQ}%`)
          .order('created_at', { ascending: false })
          .limit(30),
      );
    }

    // 3) Busca pedidos dos clientes encontrados
    if (matchedCustIds.length > 0) {
      queries.push(
        sb
          .from('orders')
          .select('*')
          .eq('store_id', storeId)
          .in('customer_id', matchedCustIds)
          .order('created_at', { ascending: false })
          .limit(30),
      );
    }

    const results = await Promise.all(queries);
    for (const r of results) {
      if (!r?.error) addRows(r?.data);
    }

    rows = Array.from(byId.values())
      .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
      .slice(0, 30);
  }

  if (rows.length === 0) return [];

  const orderIds = rows.map((o) => o.id);
  const customerIds = Array.from(new Set(rows.map((o) => o.customer_id).filter(Boolean)));

  const [itemsRes, custRes] = await Promise.all([
    sb.from('order_items').select('*').in('order_id', orderIds),
    customerIds.length > 0
      ? sb.from('customers').select('*').in('id', customerIds)
      : Promise.resolve({ data: [] }),
  ]);

  const custMap = new Map<string, any>();
  for (const c of custRes.data || []) custMap.set(c.id, c);

  const itemsByOrder = new Map<string, OrderCandidate['items']>();
  for (const it of itemsRes.data || []) {
    const arr = itemsByOrder.get(it.order_id) || [];
    const title = [it.name ?? it.title ?? it.product_name, it.variant_title ?? it.option_value]
      .filter(Boolean)
      .join(' - ');
    arr.push({
      id: it.id ? String(it.id) : null,
      product_id: it.product_id ?? null,
      variant_id: it.variant_id ?? null,
      sku: String(it.sku ?? ''),
      name: title || 'Produto',
      qty: Math.max(1, Number(it.qty ?? it.quantity ?? 1)),
      unit_price: Number(it.unit_price ?? it.price ?? 0),
    });
    itemsByOrder.set(it.order_id, arr);
  }

  return rows.map((o) => {
    const cust = o.customer_id ? custMap.get(o.customer_id) : null;
    const parseJsonObj = (v: any): any => {
      if (!v) return {};
      if (typeof v === 'string') {
        try { return JSON.parse(v) || {}; } catch { return {}; }
      }
      return typeof v === 'object' ? v : {};
    };
    const shipAddr = parseJsonObj(o.shipping_address);
    const ordAddr = parseJsonObj(o.address);
    const custAddr = parseJsonObj(cust?.address);
    const custShipAddr = parseJsonObj(cust?.shipping_address);
    const pickField = (...vals: any[]) => {
      for (const v of vals) {
        const s = String(v ?? '').trim();
        if (s && s !== 'null' && s !== 'undefined') return s;
      }
      return '';
    };
    const addr = {
      name: pickField(shipAddr.name, shipAddr.recipient_name, ordAddr.name, cust?.name),
      document: pickField(shipAddr.document, shipAddr.cpf, cust?.document, cust?.cpf),
      email: pickField(shipAddr.email, cust?.email),
      phone: pickField(shipAddr.phone, cust?.phone, cust?.whatsapp),
      zip: pickField(
        shipAddr.zip, shipAddr.cep, shipAddr.postal_code, shipAddr.zipcode,
        ordAddr.zip, ordAddr.cep, ordAddr.postal_code,
        custAddr.zip, custAddr.cep, custAddr.postal_code, custAddr.zipcode,
        custShipAddr.zip, custShipAddr.cep,
        cust?.zip, cust?.cep, cust?.zipcode, cust?.postal_code
      ),
      street: pickField(
        shipAddr.street, shipAddr.address, shipAddr.logradouro, shipAddr.rua,
        ordAddr.street, ordAddr.address, ordAddr.logradouro,
        custAddr.street, custAddr.address, custAddr.logradouro,
        custShipAddr.street, custShipAddr.address,
        cust?.street, cust?.address_street, cust?.logradouro,
        typeof cust?.address === 'string' ? cust.address : ''
      ),
      number: pickField(
        shipAddr.number, shipAddr.numero,
        ordAddr.number, ordAddr.numero,
        custAddr.number, custAddr.numero,
        custShipAddr.number, custShipAddr.numero,
        cust?.number, cust?.numero, cust?.address_number
      ),
      complement: pickField(
        shipAddr.complement, shipAddr.complemento,
        ordAddr.complement, ordAddr.complemento,
        custAddr.complement, custAddr.complemento,
        custShipAddr.complement, custShipAddr.complemento,
        cust?.complement, cust?.complemento
      ),
      district: pickField(
        shipAddr.district, shipAddr.neighborhood, shipAddr.bairro,
        ordAddr.district, ordAddr.neighborhood, ordAddr.bairro,
        custAddr.district, custAddr.neighborhood, custAddr.bairro,
        custShipAddr.district, custShipAddr.neighborhood, custShipAddr.bairro,
        cust?.district, cust?.neighborhood, cust?.bairro
      ),
      city: pickField(
        shipAddr.city, shipAddr.cidade,
        ordAddr.city, ordAddr.cidade,
        custAddr.city, custAddr.cidade,
        custShipAddr.city, custShipAddr.cidade,
        cust?.city, cust?.cidade
      ),
      state: pickField(
        shipAddr.state, shipAddr.uf,
        ordAddr.state, ordAddr.uf,
        custAddr.state, custAddr.uf,
        custShipAddr.state, custShipAddr.uf,
        cust?.state, cust?.uf
      ),
    };

    let orderItems = itemsByOrder.get(o.id) || [];
    // Fallback se os itens vierem em JSON dentro de orders.items ou orders.line_items
    if (orderItems.length === 0 && Array.isArray(o.items)) {
      orderItems = o.items.map((it: any) => ({
        id: it.id ? String(it.id) : null,
        product_id: it.product_id ?? null,
        variant_id: it.variant_id ?? null,
        sku: String(it.sku ?? ''),
        name: String(it.name ?? it.title ?? 'Produto'),
        qty: Math.max(1, Number(it.qty ?? it.quantity ?? 1)),
        unit_price: Number(it.unit_price ?? it.price ?? 0),
      }));
    }

    return {
      id: String(o.id),
      number: String(o.number ?? o.external_id ?? String(o.id).slice(0, 8)),
      created_at: String(o.created_at),
      total: Number(o.total ?? 0),
      channel: String(o.channel ?? 'ecommerce'),
      customer_name: String(cust?.name ?? addr?.name ?? addr?.recipient_name ?? o.customer_name ?? 'Cliente'),
      customer_document: String(cust?.document ?? cust?.cpf ?? addr?.document ?? addr?.cpf ?? ''),
      customer_email: String(cust?.email ?? addr?.email ?? ''),
      customer_phone: String(cust?.phone ?? cust?.whatsapp ?? addr?.phone ?? ''),
      shipping_address: {
        zip: String(addr?.zip ?? addr?.cep ?? addr?.postal_code ?? ''),
        street: String(addr?.street ?? addr?.address ?? addr?.logradouro ?? ''),
        number: String(addr?.number ?? addr?.numero ?? ''),
        complement: String(addr?.complement ?? addr?.complemento ?? ''),
        district: String(addr?.district ?? addr?.neighborhood ?? addr?.bairro ?? ''),
        city: String(addr?.city ?? addr?.cidade ?? ''),
        state: String(addr?.state ?? addr?.uf ?? ''),
      },
      items: orderItems,
    };
  });
}

export async function loadStoreCompanyAddress(storeId: string): Promise<ReverseAddress> {
  const { data } = await sb.rpc('gestor_company_get', { p_store: storeId });
  const c: any = data?.company || data || {};
  return {
    name: String(c.legal_name ?? c.trade_name ?? c.name ?? ''),
    document: String(c.cnpj ?? c.document ?? ''),
    email: String(c.email ?? ''),
    phone: String(c.phone ?? ''),
    zip: String(c.zip ?? c.cep ?? ''),
    street: String(c.street ?? c.address ?? ''),
    number: String(c.number ?? ''),
    complement: String(c.complement ?? ''),
    district: String(c.district ?? c.neighborhood ?? ''),
    city: String(c.city ?? ''),
    state: String(c.state ?? c.uf ?? ''),
  };
}

export async function createReverseLogistics(
  storeId: string,
  payload: Record<string, unknown>
): Promise<{ id: string; rma_code: string; status: ReverseStatus }> {
  const { data, error } = await sb.rpc('gestor_reverse_create', {
    p_store: storeId,
    p_payload: payload,
  });
  if (error) throw new Error(error.message);
  return data as { id: string; rma_code: string; status: ReverseStatus };
}

export async function advanceReverseLogistics(
  storeId: string,
  id: string,
  status: ReverseStatus,
  trackingCode?: string,
  note?: string
): Promise<void> {
  const { error } = await sb.rpc('gestor_reverse_advance', {
    p_store: storeId,
    p_id: id,
    p_status: status,
    p_tracking_code: trackingCode || null,
    p_note: note || null,
  });
  if (error) throw new Error(error.message);
}

export async function receiveAndRestockReverse(
  storeId: string,
  id: string,
  items: Array<{ id: string; condition: 'bom_estado' | 'avariado' | 'defeito'; restock: boolean }>,
  note?: string
): Promise<number> {
  const { data, error } = await sb.rpc('gestor_reverse_receive_and_restock', {
    p_store: storeId,
    p_id: id,
    p_warehouse: null,
    p_items: items,
    p_note: note || null,
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}



