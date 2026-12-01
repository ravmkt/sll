import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export interface PackageDefaults { length_cm: number; width_cm: number; height_cm: number; weight_kg: number; can_edit: boolean; saved: boolean }
export interface OriginStatus { complete: boolean; missing: string[]; zip: string; label: string }
export interface SemMedidas { total: number; items: { id: string; name: string }[] }
export interface QuoteItem { product_id: string; variant_id?: string | null; quantity: number; unit_value?: number }
export interface QuoteOption { service_id: number; name: string; company: string; price: number; days_min: number | null; days_max: number | null }
export interface QuoteResult { options: QuoteOption[]; estimated: boolean; estimated_items: number; origin_zip: string }

async function fnError(error: any): Promise<Error> {
  let msg = error?.message || 'Erro ao cotar o frete.';
  try {
    const body = await error?.context?.json();
    if (body?.error) msg = String(body.error);
  } catch { /* mantem a mensagem padrao */ }
  return new Error(msg);
}

export async function getOriginStatus(storeId: string): Promise<OriginStatus> {
  const { data, error } = await sb.rpc('gestor_company_get', { p_store: storeId });
  if (error) throw new Error(error.message);
  const c = (data?.company ?? {}) as Record<string, string | null>;
  const zip = String(c.zip ?? '').replace(/\D/g, '');
  const street = String(c.street ?? '').trim();
  const number = String(c.number ?? '').trim();
  const city = String(c.city ?? '').trim();
  const state = String(c.state ?? '').trim().toUpperCase();
  const missing: string[] = [];
  if (zip.length !== 8) missing.push('CEP');
  if (!street) missing.push('rua');
  if (!number) missing.push('número');
  if (!city) missing.push('cidade');
  if (state.length !== 2) missing.push('UF');
  const cep = zip.length === 8 ? `${zip.slice(0, 5)}-${zip.slice(5)}` : zip;
  return { complete: missing.length === 0, missing, zip, label: `${street}, ${number} - ${city}/${state} · CEP ${cep}` };
}

export async function getPackageDefaults(storeId: string): Promise<PackageDefaults> {
  const { data, error } = await sb.rpc('gestor_package_defaults_get', { p_store: storeId });
  if (error) throw new Error(error.message);
  return {
    length_cm: Number(data.length_cm), width_cm: Number(data.width_cm), height_cm: Number(data.height_cm),
    weight_kg: Number(data.weight_kg), can_edit: !!data.can_edit, saved: !!data.saved,
  };
}

export async function savePackageDefaults(
  storeId: string,
  d: Pick<PackageDefaults, 'length_cm' | 'width_cm' | 'height_cm' | 'weight_kg'>,
): Promise<void> {
  const { error } = await sb.rpc('gestor_package_defaults_save', { p_store: storeId, p_data: d });
  if (error) throw new Error(error.message);
}

export async function listProductsSemMedidas(storeId: string, limit = 50): Promise<SemMedidas> {
  const { data, error } = await sb.rpc('gestor_products_sem_medidas', { p_store: storeId, p_limit: limit });
  if (error) throw new Error(error.message);
  return { total: Number(data?.total ?? 0), items: Array.isArray(data?.items) ? data.items : [] };
}

export async function quoteFreight(storeId: string, toZip: string, items: QuoteItem[]): Promise<QuoteResult> {
  const { data, error } = await sb.functions.invoke('melhorenvio-quote', { body: { store_id: storeId, to_zip: toZip, items } });
  if (error) throw await fnError(error);
  if (!data?.options) throw new Error(data?.error || 'Resposta inválida da cotação.');
  return data as QuoteResult;
}