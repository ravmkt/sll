import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type LabelEntityType = 'product' | 'order' | 'invoice' | 'customer';
export type LabelElementKind = 'text' | 'barcode' | 'qrcode' | 'logo' | 'image' | 'divider';
export type LabelAlign = 'left' | 'center' | 'right';
export type LabelPaperType = 'thermal' | 'a4';

export interface LabelElement {
  id: string;
  field: string;
  label: string;
  kind: LabelElementKind;
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize: number;
  bold: boolean;
  align: LabelAlign;
  prefix: string;
  showText: boolean;
  imageUrl?: string;
}

export interface LabelPageConfig {
  paper: LabelPaperType;
  cols: number;
  gap_x_mm: number;
  gap_y_mm: number;
  margin_top_mm: number;
  margin_left_mm: number;
}

export interface LabelTemplate {
  id: string;
  store_id: string;
  name: string;
  entity_type: LabelEntityType;
  is_default: boolean;
  width_mm: number;
  height_mm: number;
  page_config: LabelPageConfig;
  elements: LabelElement[];
  updated_at?: string;
}

export const ENTITY_LABELS: Record<LabelEntityType, string> = {
  product: 'Modelo de Produto',
  order: 'Modelo de Pedido de Venda',
  invoice: 'Modelo de Nota Fiscal',
  customer: 'Modelo de Cliente / Contato',
};

export const ENTITY_SHORT: Record<LabelEntityType, string> = {
  product: 'Produto',
  order: 'Pedido de Venda',
  invoice: 'Nota Fiscal',
  customer: 'Cliente / Contato',
};

export interface FieldDef {
  key: string;
  label: string;
  defaultKind: LabelElementKind;
  sample: string;
  group: string;
}

export const FIELDS_BY_ENTITY: Record<LabelEntityType, FieldDef[]> = {
  product: [
    { key: 'product_name', label: 'Nome do produto', defaultKind: 'text', sample: 'Scrub Feminino Confort - Vinho', group: 'Produto' },
    { key: 'variant_name', label: 'Variação (Cor / Tamanho)', defaultKind: 'text', sample: 'Vinho · Tam. M', group: 'Produto' },
    { key: 'sku', label: 'SKU / Código', defaultKind: 'barcode', sample: 'UA-SCR-VIN-M', group: 'Produto' },
    { key: 'ean', label: 'Código de barras (EAN)', defaultKind: 'barcode', sample: '7898901234567', group: 'Produto' },
    { key: 'price', label: 'Preço de venda', defaultKind: 'text', sample: 'R$ 299,90', group: 'Produto' },
    { key: 'promo_price', label: 'Preço promocional', defaultKind: 'text', sample: 'R$ 259,90', group: 'Produto' },
    { key: 'category', label: 'Categoria', defaultKind: 'text', sample: 'Scrubs Femininos', group: 'Produto' },
    { key: 'store_name', label: 'Nome da loja', defaultKind: 'text', sample: 'Minha Loja', group: 'Loja' },
    { key: 'store_logo', label: 'Logo da loja', defaultKind: 'logo', sample: '', group: 'Loja' },
    { key: 'custom_image', label: 'Imagem personalizada', defaultKind: 'image', sample: '', group: 'Extras' },
    { key: 'custom_text', label: 'Texto livre', defaultKind: 'text', sample: 'Texto personalizado', group: 'Extras' },
    { key: 'divider', label: 'Linha divisória', defaultKind: 'divider', sample: '', group: 'Extras' },
  ],
  order: [
    { key: 'order_number', label: 'Número do pedido', defaultKind: 'text', sample: '1048', group: 'Pedido' },
    { key: 'order_date', label: 'Data do pedido', defaultKind: 'text', sample: '09/12/2026', group: 'Pedido' },
    { key: 'order_total', label: 'Valor total', defaultKind: 'text', sample: 'R$ 349,80', group: 'Pedido' },
    { key: 'order_items', label: 'Resumo dos itens', defaultKind: 'text', sample: '1x Scrub Confort Vinho M, 1x Calça Confort Uva P', group: 'Pedido' },
    { key: 'shipping_service', label: 'Transportadora / Frete', defaultKind: 'text', sample: 'Correios SEDEX', group: 'Entrega' },
    { key: 'tracking_code', label: 'Código de rastreio', defaultKind: 'barcode', sample: 'AB123456789BR', group: 'Entrega' },
    { key: 'customer_name', label: 'Nome do destinatário', defaultKind: 'text', sample: 'Dra. Mariana Oliveira', group: 'Destinatário' },
    { key: 'customer_doc', label: 'CPF / CNPJ', defaultKind: 'text', sample: '123.456.789-00', group: 'Destinatário' },
    { key: 'customer_phone', label: 'Telefone / WhatsApp', defaultKind: 'text', sample: '(45) 99988-7766', group: 'Destinatário' },
    { key: 'customer_address', label: 'Endereço completo', defaultKind: 'text', sample: 'Av. Brasil, 1250 - Centro - Foz do Iguaçu/PR', group: 'Destinatário' },
    { key: 'customer_zip', label: 'CEP', defaultKind: 'barcode', sample: '85851-000', group: 'Destinatário' },
    { key: 'store_name', label: 'Remetente (Loja)', defaultKind: 'text', sample: 'Minha Loja', group: 'Remetente' },
    { key: 'store_address', label: 'Endereço da loja', defaultKind: 'text', sample: 'Endereço configurado em Empresa', group: 'Remetente' },
    { key: 'store_logo', label: 'Logo da loja', defaultKind: 'logo', sample: '', group: 'Remetente' },
    { key: 'custom_image', label: 'Imagem personalizada', defaultKind: 'image', sample: '', group: 'Extras' },
    { key: 'custom_text', label: 'Texto livre', defaultKind: 'text', sample: 'FRÁGIL / CUIDADO', group: 'Extras' },
    { key: 'divider', label: 'Linha divisória', defaultKind: 'divider', sample: '', group: 'Extras' },
  ],
  invoice: [
    { key: 'nf_number', label: 'Número da NF-e', defaultKind: 'text', sample: '000.412 - Série 1', group: 'Nota Fiscal' },
    { key: 'nf_total', label: 'Total da Nota', defaultKind: 'text', sample: 'R$ 349,80', group: 'Nota Fiscal' },
    { key: 'natureza', label: 'Natureza de operação', defaultKind: 'text', sample: 'Venda de mercadoria', group: 'Nota Fiscal' },
    { key: 'issued_at', label: 'Data de emissão', defaultKind: 'text', sample: '09/12/2026 15:42', group: 'Nota Fiscal' },
    { key: 'access_key', label: 'Chave de acesso', defaultKind: 'barcode', sample: '4126 1212 3456 7800 0199 5500 1000 0004 1210 9876 5432', group: 'Nota Fiscal' },
    { key: 'protocol', label: 'Protocolo de autorização', defaultKind: 'text', sample: '141260098765432 - 09/12/2026', group: 'Nota Fiscal' },
    { key: 'additional_info', label: 'Informações complementares', defaultKind: 'text', sample: 'Pedido #1048 · Documento emitido por ME/EPP optante pelo Simples Nacional.', group: 'Nota Fiscal' },
    { key: 'customer_name', label: 'Destinatário', defaultKind: 'text', sample: 'Dra. Mariana Oliveira', group: 'Destinatário' },
    { key: 'customer_doc', label: 'CNPJ / CPF Destinatário', defaultKind: 'text', sample: '123.456.789-00', group: 'Destinatário' },
    { key: 'customer_address', label: 'Endereço Destinatário', defaultKind: 'text', sample: 'Av. Brasil, 1250 - Centro - Foz do Iguaçu/PR - CEP 85851-000', group: 'Destinatário' },
    { key: 'store_name', label: 'Emitente (Loja)', defaultKind: 'text', sample: 'Minha Loja', group: 'Emitente' },
    { key: 'store_cnpj', label: 'CNPJ Emitente', defaultKind: 'text', sample: '00.000.000/0001-00', group: 'Emitente' },
    { key: 'store_address', label: 'Endereço Emitente', defaultKind: 'text', sample: 'Endereço configurado em Empresa', group: 'Emitente' },
    { key: 'store_logo', label: 'Logo da loja', defaultKind: 'logo', sample: '', group: 'Emitente' },
    { key: 'custom_image', label: 'Imagem personalizada', defaultKind: 'image', sample: '', group: 'Extras' },
    { key: 'custom_text', label: 'Texto livre', defaultKind: 'text', sample: 'DANFE SIMPLIFICADO - ETIQUETA', group: 'Extras' },
    { key: 'divider', label: 'Linha divisória', defaultKind: 'divider', sample: '', group: 'Extras' },
  ],
  customer: [
    { key: 'customer_name', label: 'Nome do cliente', defaultKind: 'text', sample: 'Dra. Mariana Oliveira', group: 'Contato' },
    { key: 'customer_doc', label: 'CPF / CNPJ', defaultKind: 'text', sample: '123.456.789-00', group: 'Contato' },
    { key: 'customer_phone', label: 'Telefone / WhatsApp', defaultKind: 'text', sample: '(45) 99988-7766', group: 'Contato' },
    { key: 'customer_email', label: 'E-mail', defaultKind: 'text', sample: 'mariana@clinica.com.br', group: 'Contato' },
    { key: 'customer_address', label: 'Endereço completo', defaultKind: 'text', sample: 'Av. Brasil, 1250 - Centro - Foz do Iguaçu/PR', group: 'Endereço' },
    { key: 'customer_zip', label: 'CEP', defaultKind: 'barcode', sample: '85851-000', group: 'Endereço' },
    { key: 'store_name', label: 'Remetente (Loja)', defaultKind: 'text', sample: 'Minha Loja', group: 'Remetente' },
    { key: 'store_address', label: 'Endereço da loja', defaultKind: 'text', sample: 'Endereço configurado em Empresa', group: 'Remetente' },
    { key: 'store_logo', label: 'Logo da loja', defaultKind: 'logo', sample: '', group: 'Remetente' },
    { key: 'custom_image', label: 'Imagem personalizada', defaultKind: 'image', sample: '', group: 'Extras' },
    { key: 'custom_text', label: 'Texto livre', defaultKind: 'text', sample: 'A/C Recepção', group: 'Extras' },
    { key: 'divider', label: 'Linha divisória', defaultKind: 'divider', sample: '', group: 'Extras' },
  ],
};

export const DEFAULT_PAGE_CONFIG: LabelPageConfig = {
  paper: 'thermal',
  cols: 1,
  gap_x_mm: 2,
  gap_y_mm: 2,
  margin_top_mm: 2,
  margin_left_mm: 2,
};

function normalizeTemplate(raw: any): LabelTemplate {
  return {
    id: String(raw.id),
    store_id: String(raw.store_id),
    name: String(raw.name ?? 'Etiqueta'),
    entity_type: (raw.entity_type ?? 'product') as LabelEntityType,
    is_default: !!raw.is_default,
    width_mm: Number(raw.width_mm ?? 50),
    height_mm: Number(raw.height_mm ?? 30),
    page_config: { ...DEFAULT_PAGE_CONFIG, ...(raw.page_config ?? {}) },
    elements: Array.isArray(raw.elements) ? raw.elements : [],
    updated_at: raw.updated_at,
  };
}

export async function listLabelTemplates(storeId: string): Promise<LabelTemplate[]> {
  try { await sb.rpc('gestor_label_templates_seed', { p_store: storeId }); } catch { /* ignora */ }
  const { data, error } = await sb
    .from('gestor_label_templates')
    .select('*')
    .eq('store_id', storeId)
    .order('is_default', { ascending: false })
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as any[]).map(normalizeTemplate);
}

export async function saveLabelTemplate(
  storeId: string,
  tpl: Omit<LabelTemplate, 'id' | 'store_id' | 'is_default'> & { id?: string | null },
): Promise<LabelTemplate> {
  const payload = {
    store_id: storeId,
    name: tpl.name.trim(),
    entity_type: tpl.entity_type,
    is_default: false,
    width_mm: Math.max(10, Math.min(300, Number(tpl.width_mm) || 50)),
    height_mm: Math.max(10, Math.min(300, Number(tpl.height_mm) || 30)),
    page_config: tpl.page_config,
    elements: tpl.elements,
    updated_at: new Date().toISOString(),
  };

  if (tpl.id) {
    const { data, error } = await sb
      .from('gestor_label_templates')
      .update(payload)
      .eq('id', tpl.id)
      .eq('store_id', storeId)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return normalizeTemplate(data);
  }

  const { data, error } = await sb
    .from('gestor_label_templates')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return normalizeTemplate(data);
}

export async function deleteLabelTemplate(storeId: string, id: string): Promise<void> {
  const { error } = await sb
    .from('gestor_label_templates')
    .delete()
    .eq('id', id)
    .eq('store_id', storeId)
    .eq('is_default', false);
  if (error) throw new Error(error.message);
}

export async function uploadLabelCustomImage(storeId: string, file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Use PNG, JPG ou WebP.');
  }
  if (file.size > 2 * 1024 * 1024) {
    throw new Error('A imagem precisa ter até 2 MB.');
  }
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${storeId}/labels/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from('store-assets').upload(path, file, {
    upsert: true,
    contentType: file.type,
  });
  if (!error) {
    const { data } = sb.storage.from('store-assets').getPublicUrl(path);
    if (data?.publicUrl) return data.publicUrl as string;
  }
  // Fallback seguro em Data URL caso o bucket não permita a pasta /labels
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler a imagem.'));
    reader.readAsDataURL(file);
  });
}