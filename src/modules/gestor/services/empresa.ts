import { supabase } from '@/lib/supabase';
import { isValidCnpj } from './fornecedoresLookup';

const sb: any = supabase;

export type IeIndicator = '' | '1' | '2' | '9';

export interface Company {
  legal_name: string; trade_name: string; cnpj: string; ie: string; ie_indicator: IeIndicator; ie_exempt: boolean; im: string; cnae: string;
  tax_regime: string; email: string; phone: string; website: string; logo_url: string;
  zip: string; street: string; number: string; complement: string; district: string; city: string; state: string; ibge_code: string;
}

export const EMPTY_COMPANY: Company = {
  legal_name: '', trade_name: '', cnpj: '', ie: '', ie_indicator: '', ie_exempt: false, im: '', cnae: '', tax_regime: '', email: '', phone: '', website: '', logo_url: '',
  zip: '', street: '', number: '', complement: '', district: '', city: '', state: '', ibge_code: '',
};

export const REGIMES = [
  { value: 'mei', label: 'MEI' },
  { value: 'simples', label: 'Simples Nacional' },
  { value: 'presumido', label: 'Lucro presumido' },
  { value: 'real', label: 'Lucro real' },
];

const s = (v: unknown) => (v == null ? '' : String(v));

export async function getCompany(storeId: string): Promise<{ company: Company; canEdit: boolean; saved: boolean }> {
  const { data, error } = await sb.rpc('gestor_company_get', { p_store: storeId });
  if (error) throw new Error(error.message);
  const d: any = data || {};
  const c: any = d.company || {};
  const isCpf = String(c.cnpj ?? '').replace(/\D/g, '').length === 11;
  const rawInd = isCpf ? '9' : normalizeIeIndicator(c.ie_indicator);
  const company: Company = { ...EMPTY_COMPANY };
  (Object.keys(EMPTY_COMPANY) as (keyof Company)[]).forEach((k) => {
    if (k === 'ie_exempt') company.ie_exempt = !!c.ie_exempt;
    else (company as any)[k] = s(c[k]);
  });
  if (!isCpfDoc && false) { /* SLL_CPF_SKIP_IE */ 
    if (company.ie_exempt) company.ie_indicator = '2';
    else if (company.ie.trim()) company.ie_indicator = '1';
  }
  return { company, canEdit: !!d.can_edit, saved: !!d.saved };
}

// SLL_CONTRIB_NORMALIZED: normaliza indicador de contribuinte antes de validar/salvar
const normalizeIeIndicator = (val?: string) => {
  const v = (val ?? '').trim().toLowerCase();
  if (!v || v === 'nao_contribuinte' || v === 'não contribuinte' || v === 'non_contributor' || v === '9') return '9';
  if (v === 'isento' || v === '2') return '2';
  if (v === 'contribuinte' || v === '1') return '1';
  return val ?? '';
};
export async function saveCompany(storeId: string, c: Company): Promise<void> {
  const dg = (v: string) => v.replace(/\D/g, '');
  const isCpfSave = dg(c.cnpj).length === 11;
  const normSaveInd = isCpfSave ? '9' : normalizeIeIndicator(c.ie_indicator);
  const resolvedIndicator: IeIndicator = (normSaveInd as IeIndicator) || (c.ie_exempt ? '2' : c.ie.trim() ? '1' : '');
  const payload = { ...c, ie_indicator: resolvedIndicator, ie: resolvedIndicator === '2' ? '' : c.ie.trim(), ie_exempt: resolvedIndicator === '2', cnpj: dg(c.cnpj), zip: dg(c.zip), cnae: dg(c.cnae), ibge_code: dg(c.ibge_code) };
  const { error } = await sb.rpc('gestor_company_save', { p_store: storeId, p_data: payload });
  if (error) throw new Error(error.message);
}

export const LOGO_MAX_MB = 2;

/** Envia o logotipo da loja e devolve a URL pública. */
export async function uploadStoreLogo(storeId: string, file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Use uma imagem PNG, JPG ou WebP.');
  if (file.size > LOGO_MAX_MB * 1024 * 1024) throw new Error(`A imagem passa de ${LOGO_MAX_MB} MB.`);
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${storeId}/logo-${Date.now()}.${ext}`;
  const { error } = await sb.storage.from('store-logos').upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error('Falha no envio do logotipo: ' + error.message);
  return sb.storage.from('store-logos').getPublicUrl(path).data.publicUrl as string;
}

/** O que ainda falta para a empresa poder emitir nota fiscal. */
export function missingFields(c: Company): string[] {
  return (Object.keys(validateCompany(c)) as (keyof Company)[]).map((k) => FIELD_LABELS[k] ?? String(k));
}

/** Nomes na tela. O valor guardado (1, 2, 9) e o codigo exigido pelo leiaute da NF-e. */
export const IE_INDICATORS: { value: Exclude<IeIndicator, ''>; label: string; hint: string }[] = [
  { value: '1', label: 'Contribuinte de ICMS', hint: 'Tem inscrição estadual (vende produtos). Informe o número.' },
  { value: '2', label: 'Contribuinte isento de inscrição', hint: 'Contribuinte dispensado de ter inscrição estadual. A IE fica vazia.' },
  { value: '9', label: 'Não contribuinte', hint: 'Não recolhe ICMS (ex.: só presta serviços ou MEI sem ICMS). IE, inscrição municipal e CNAE são opcionais.' },
];

export type CompanyErrors = Partial<Record<keyof Company, string>>;

const FIELD_LABELS: Partial<Record<keyof Company, string>> = {
  ie_indicator: 'Tipo de contribuinte', legal_name: 'Razão social', cnpj: 'CNPJ', tax_regime: 'Regime tributário',
  ie: 'Inscrição estadual', im: 'Inscrição municipal', cnae: 'CNAE', email: 'E-mail', zip: 'CEP', street: 'Rua',
  number: 'Número', district: 'Bairro', city: 'Cidade', state: 'UF',
};

const REQUIRED_MSG: Partial<Record<keyof Company, string>> = {
  ie_indicator: 'Selecione o tipo de contribuinte.',
  tax_regime: 'Selecione o regime tributário.',
  ie: 'Informe a inscrição estadual (contribuinte de ICMS).',
};

/** Campos obrigatorios conforme o tipo de contribuinte. */
export function requiredFields(_c: Company): (keyof Company)[] {
  return [
    'ie_indicator', 'legal_name', 'cnpj', 'tax_regime', 'email', 'zip', 'street', 'number', 'district', 'city', 'state',
  ];
}

/** Erros por campo, usados para marcar em vermelho na tela e para bloquear o salvamento. */
export function validateCompany(rawC: Company): CompanyErrors {
  const c: Company = {
    ...rawC,
    ie_indicator: ((String(rawC.cnpj ?? '').replace(/\D/g, '').length === 11 ? '9' : normalizeIeIndicator(rawC.ie_indicator)) as IeIndicator) || (rawC.ie_exempt ? '2' : rawC.ie.trim() ? '1' : ''),
  };
  const e: CompanyErrors = {};
  for (const k of requiredFields(c)) {
    if (!String(c[k] ?? '').trim()) e[k] = REQUIRED_MSG[k] ?? 'Campo obrigatório.';
  }
  if (!e.cnpj && c.cnpj.trim() && !isValidCnpj(c.cnpj)) e.cnpj = 'CNPJ inválido.';
  if (!e.email && c.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email.trim())) e.email = 'E-mail inválido.';
  if (!e.zip && c.zip.trim() && c.zip.replace(/\D/g, '').length !== 8) e.zip = 'CEP deve ter 8 dígitos.';
  if (!e.cnae && c.cnae.trim() && c.cnae.replace(/\D/g, '').length !== 7) e.cnae = 'CNAE deve ter 7 dígitos.';
  if (!e.state && c.state.trim() && c.state.trim().length !== 2) e.state = 'UF deve ter 2 letras.';
  return e;
}

export type EmpresaDocumentoTipo = 'CNPJ' | 'CPF';

export function splitEmpresaDocumentoPayload(
  tipo: EmpresaDocumentoTipo,
  raw: Record<string, unknown>
): Record<string, unknown> {
  const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '');
  const text = (v: unknown) => String(v ?? '').trim();

  if (tipo === 'CPF') {
    return {
      ...raw,
      document_type: 'CPF',
      person_type: 'CPF',
      cpf: digits(raw.cpf) || null,
      cnpj: null,
      nome_fantasia: null,
      regime_tributario: null,
      contribuinte: 'nao_contribuinte',
      inscricao_estadual: null,
      inscricao_municipal: null,
      cnae: null,
    };
  }

  return {
    ...raw,
    document_type: 'CNPJ',
    person_type: 'CNPJ',
    cnpj: digits(raw.cnpj) || null,
    cpf: null,
    razao_social: text(raw.razao_social ?? raw.razaoSocial) || null,
    nome_fantasia: text(raw.nome_fantasia ?? raw.nomeFantasia) || null,
    regime_tributario: raw.regime_tributario ?? raw.regimeTributario ?? null,
    contribuinte: raw.contribuinte ?? null,
    inscricao_estadual: text(raw.inscricao_estadual ?? raw.inscricaoEstadual) || null,
    inscricao_municipal: text(raw.inscricao_municipal ?? raw.inscricaoMunicipal) || null,
    cnae: digits(raw.cnae) || null,
  };
}






