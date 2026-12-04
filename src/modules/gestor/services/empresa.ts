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
  const company: Company = { ...EMPTY_COMPANY };
  (Object.keys(EMPTY_COMPANY) as (keyof Company)[]).forEach((k) => {
    if (k === 'ie_exempt') company.ie_exempt = !!c.ie_exempt;
    else (company as any)[k] = s(c[k]);
  });
  return { company, canEdit: !!d.can_edit, saved: !!d.saved };
}

export async function saveCompany(storeId: string, c: Company): Promise<void> {
  const dg = (v: string) => v.replace(/\D/g, '');
  const payload = { ...c, ie: c.ie_indicator === '2' ? '' : c.ie.trim(), ie_exempt: c.ie_indicator === '2', cnpj: dg(c.cnpj), zip: dg(c.zip), cnae: dg(c.cnae), ibge_code: dg(c.ibge_code) };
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
  const out: string[] = [];
  if (!c.legal_name.trim()) out.push('Razão social');
  if (c.cnpj.replace(/\D/g, '').length !== 14) out.push('CNPJ');
  if (!c.tax_regime) out.push('Regime tributário');
  if (!c.ie_indicator) out.push('Tipo de contribuinte');
  else if (c.ie_indicator === '1' && !c.ie.trim()) out.push('Inscrição estadual');
  if (c.zip.replace(/\D/g, '').length !== 8) out.push('CEP');
  if (!c.street.trim()) out.push('Rua');
  if (!c.number.trim()) out.push('Número');
  if (!c.district.trim()) out.push('Bairro');
  if (!c.city.trim()) out.push('Cidade');
  if (c.state.trim().length !== 2) out.push('UF');
  if (!c.email.trim()) out.push('E-mail');
  return out;
}

export const IE_INDICATORS: { value: Exclude<IeIndicator, ''>; label: string; hint: string }[] = [
  { value: '1', label: '1 - Contribuinte ICMS', hint: 'Tem inscrição estadual. Informe o número.' },
  { value: '2', label: '2 - Contribuinte isento de Inscrição no Cadastro de Contribuintes', hint: 'Dispensado de inscrição. A IE fica vazia.' },
  { value: '9', label: '9 - Não contribuinte, que pode ou não possuir Inscrição Estadual no Cadastro de Contribuintes', hint: 'Ex.: só presta serviços (ISS) ou MEI sem ICMS. A IE é opcional.' },
];

export type CompanyErrors = Partial<Record<keyof Company, string>>;

/** Erros por campo, usados para marcar em vermelho na tela e para bloquear o salvamento. */
export function validateCompany(c: Company): CompanyErrors {
  const e: CompanyErrors = {};
  if (!c.ie_indicator) e.ie_indicator = 'Selecione o tipo de contribuinte.';
  else if (c.ie_indicator === '1' && !c.ie.trim()) e.ie = 'Informe a inscrição estadual (contribuinte de ICMS).';
  if (c.cnpj.trim() && !isValidCnpj(c.cnpj)) e.cnpj = 'CNPJ inválido.';
  if (c.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email.trim())) e.email = 'E-mail inválido.';
  if (c.zip.trim() && c.zip.replace(/\D/g, '').length !== 8) e.zip = 'CEP deve ter 8 dígitos.';
  if (c.cnae.trim() && c.cnae.replace(/\D/g, '').length !== 7) e.cnae = 'CNAE deve ter 7 dígitos.';
  if (c.state.trim() && c.state.trim().length !== 2) e.state = 'UF deve ter 2 letras.';
  return e;
}