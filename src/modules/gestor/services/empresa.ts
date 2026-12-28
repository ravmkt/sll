import { supabase } from '@/lib/supabase';
import { isValidCnpj } from './fornecedoresLookup';

const sb: any = supabase;

export type PersonType = 'pj' | 'pf';
export type IeIndicator = '' | '1' | '2' | '9';

export interface Company {
  person_type: PersonType;
  legal_name: string; trade_name: string; cnpj: string; ie: string; ie_indicator: IeIndicator; ie_exempt: boolean; im: string; cnae: string;
  tax_regime: string; email: string; phone: string; website: string; logo_url: string;
  zip: string; street: string; number: string; complement: string; district: string; city: string; state: string; ibge_code: string;
}

export const EMPTY_COMPANY: Company = {
  person_type: 'pj',
  legal_name: '', trade_name: '', cnpj: '', ie: '', ie_indicator: '2', ie_exempt: true, im: '', cnae: '', tax_regime: '', email: '', phone: '', website: '', logo_url: '',
  zip: '', street: '', number: '', complement: '', district: '', city: '', state: '', ibge_code: '',
};

export const REGIMES = [
  { value: 'mei', label: 'MEI' },
  { value: 'simples', label: 'Simples Nacional' },
  { value: 'presumido', label: 'Lucro presumido' },
  { value: 'real', label: 'Lucro real' },
];

const s = (v: unknown) => (v == null ? '' : String(v));
const onlyDigits = (v: string) => v.replace(/\D/g, '');

export function isValidCpf(v: string): boolean {
  const d = onlyDigits(v);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(d[i]) * (10 - i);
  let r1 = (sum * 10) % 11;
  if (r1 === 10) r1 = 0;
  if (r1 !== Number(d[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(d[i]) * (11 - i);
  let r2 = (sum * 10) % 11;
  if (r2 === 10) r2 = 0;
  return r2 === Number(d[10]);
}

function resolveIndicator(c: Company): IeIndicator {
  if (c.person_type === 'pf') return c.ie_indicator || '9';
  if (c.ie_indicator === '1' || c.ie_indicator === '2' || c.ie_indicator === '9') return c.ie_indicator;
  if (c.ie_exempt) return '2';
  if (c.ie.trim()) return '1';
  return '';
}

export async function getCompany(storeId: string): Promise<{ company: Company; canEdit: boolean; saved: boolean }> {
  const { data, error } = await sb.rpc('gestor_company_get', { p_store: storeId });
  if (error) throw new Error(error.message);
  const d: any = data || {};
  const c: any = d.company || {};
  const company: Company = { ...EMPTY_COMPANY };
  (Object.keys(EMPTY_COMPANY) as (keyof Company)[]).forEach((k) => {
    if (k === 'ie_exempt') company.ie_exempt = !!c.ie_exempt;
    else if (k === 'person_type') company.person_type = c.person_type === 'pf' ? 'pf' : 'pj';
    else (company as any)[k] = s(c[k]);
  });
  const digitsDoc = onlyDigits(company.cnpj);
  if (!c.person_type && digitsDoc.length === 11) company.person_type = 'pf';
  if (!company.ie_indicator) {
    if (company.person_type === 'pf') company.ie_indicator = '9';
    else if (company.ie_exempt) company.ie_indicator = '2';
    else if (company.ie.trim()) company.ie_indicator = '1';
  }
  company.ie_exempt = company.ie_indicator === '2';
  return { company, canEdit: !!d.can_edit, saved: !!d.saved };
}

export async function saveCompany(storeId: string, c: Company): Promise<void> {
  const resolvedIndicator = resolveIndicator(c);
  const isPf = c.person_type === 'pf';
  const payload = {
    ...c,
    person_type: isPf ? 'pf' : 'pj',
    ie_indicator: resolvedIndicator,
    ie: resolvedIndicator === '2' || isPf ? '' : c.ie.trim(),
    ie_exempt: !isPf && resolvedIndicator === '2',
    cnpj: onlyDigits(c.cnpj),
    zip: onlyDigits(c.zip),
    cnae: isPf ? '' : onlyDigits(c.cnae),
    ibge_code: onlyDigits(c.ibge_code),
  };
  const { error } = await sb.rpc('gestor_company_save', { p_store: storeId, p_data: payload });
  if (error) throw new Error(error.message);
}

export const LOGO_MAX_MB = 2;

export async function uploadStoreLogo(storeId: string, file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Use uma imagem PNG, JPG ou WebP.');
  if (file.size > LOGO_MAX_MB * 1024 * 1024) throw new Error(`A imagem passa de ${LOGO_MAX_MB} MB.`);
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${storeId}/logo-${Date.now()}.${ext}`;
  const { error } = await sb.storage.from('store-logos').upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error('Falha no envio do logotipo: ' + error.message);
  return sb.storage.from('store-logos').getPublicUrl(path).data.publicUrl as string;
}

export function missingFields(c: Company): string[] {
  return (Object.keys(validateCompany(c)) as (keyof Company)[]).map((k) => FIELD_LABELS[k] ?? String(k));
}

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

export function requiredFields(c: Company): (keyof Company)[] {
  if (c.person_type === 'pf') {
    return ['legal_name', 'cnpj', 'email', 'zip', 'street', 'number', 'district', 'city', 'state'];
  }
  const base: (keyof Company)[] = [
    'ie_indicator', 'legal_name', 'cnpj', 'tax_regime', 'email', 'zip', 'street', 'number', 'district', 'city', 'state',
  ];
  if (resolveIndicator(c) === '1') base.push('ie');
  return base;
}

export function validateCompany(rawC: Company): CompanyErrors {
  const indicator = resolveIndicator(rawC);
  const c: Company = { ...rawC, ie_indicator: indicator };
  const e: CompanyErrors = {};
  for (const k of requiredFields(c)) {
    if (!String(c[k] ?? '').trim()) e[k] = REQUIRED_MSG[k] ?? 'Campo obrigatório.';
  }
  if (!e.cnpj && c.cnpj.trim()) {
    if (c.person_type === 'pf') {
      if (!isValidCpf(c.cnpj)) e.cnpj = 'CPF inválido.';
    } else if (!isValidCnpj(c.cnpj)) {
      e.cnpj = 'CNPJ inválido.';
    }
  }
  if (!e.email && c.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email.trim())) e.email = 'E-mail inválido.';
  if (!e.zip && c.zip.trim() && onlyDigits(c.zip).length !== 8) e.zip = 'CEP deve ter 8 dígitos.';
  if (c.person_type === 'pj' && !e.cnae && c.cnae.trim() && onlyDigits(c.cnae).length !== 7) e.cnae = 'CNAE deve ter 7 dígitos.';
  if (!e.state && c.state.trim() && c.state.trim().length !== 2) e.state = 'UF deve ter 2 letras.';
  return e;
}
