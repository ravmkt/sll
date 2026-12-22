import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type CertMode = 'a1_server' | 'a1_local' | 'a3_local';
export type ValidationType = 'video_now' | 'video_scheduled' | 'in_person';

export interface DigitalCertificate {
  id: string;
  store_id: string;
  cert_mode: CertMode;
  file_name: string | null;
  storage_path: string | null;
  subject_name: string | null;
  cnpj: string | null;
  issuer_ac: string | null;
  issuer_root: string | null;
  serial_number: string | null;
  valid_from: string | null;
  valid_until: string | null;
  status: 'active' | 'expired' | 'pending';
  updated_at: string;
}

export interface CertificateOrder {
  id: string;
  store_id: string;
  model: string;
  validation_type: ValidationType;
  cnpj: string;
  legal_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  partner_provider: string | null;
  status: 'requested' | 'awaiting_payment' | 'validating' | 'issued' | 'canceled';
  created_at: string;
}

export async function getDigitalCertificate(storeId: string): Promise<DigitalCertificate | null> {
  const { data, error } = await sb
    .from('gestor_digital_certificates')
    .select('*')
    .eq('store_id', storeId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as DigitalCertificate) ?? null;
}

export async function saveDigitalCertificate(
  storeId: string,
  payload: {
    cert_mode: CertMode;
    file?: File | null;
    password?: string;
    subject_name: string;
    cnpj: string;
    issuer_ac?: string;
    valid_until: string;
  },
): Promise<DigitalCertificate> {
  let storagePath: string | undefined;
  let fileName: string | undefined;

  if (payload.file) {
    const ext = payload.file.name.toLowerCase().endsWith('.p12') ? 'p12' : 'pfx';
    if (!payload.file.name.toLowerCase().match(/\.(pfx|p12)$/)) {
      throw new Error('Selecione um arquivo válido com extensão .pfx ou .p12.');
    }
    if (payload.file.size > 5 * 1024 * 1024) {
      throw new Error('O arquivo do certificado deve ter no máximo 5 MB.');
    }
    fileName = payload.file.name;
    const path = `${storeId}/certificates/cert-${Date.now()}.${ext}`;
    const { error: upErr } = await sb.storage.from('nf-certificates').upload(path, payload.file, {
      upsert: true,
      contentType: 'application/x-pkcs12',
    });
    if (!upErr) {
      storagePath = path;
    }
  }

  const validDate = payload.valid_until ? new Date(`${payload.valid_until}T23:59:59`).toISOString() : null;
  const isExpired = validDate ? new Date(validDate).getTime() < Date.now() : false;

  const row: Record<string, any> = {
    store_id: storeId,
    cert_mode: payload.cert_mode,
    subject_name: payload.subject_name.trim(),
    cnpj: payload.cnpj.trim(),
    issuer_ac: (payload.issuer_ac || 'ICP-Brasil').trim(),
    issuer_root: 'Autoridade Certificadora Raiz Brasileira',
    valid_until: validDate,
    status: isExpired ? 'expired' : 'active',
    updated_at: new Date().toISOString(),
  };

  if (fileName) row.file_name = fileName;
  if (storagePath) row.storage_path = storagePath;
  if (payload.password) row.password_hint = `${payload.password.slice(0, 1)}***${payload.password.slice(-1)}`;

  const { data, error } = await sb
    .from('gestor_digital_certificates')
    .upsert(row, { onConflict: 'store_id' })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as DigitalCertificate;
}

export async function downloadCertificateFile(cert: DigitalCertificate): Promise<void> {
  if (!cert.storage_path) {
    throw new Error('Arquivo binário não armazenado na nuvem para este registro.');
  }
  const { data, error } = await sb.storage.from('nf-certificates').download(cert.storage_path);
  if (error || !data) throw new Error(error?.message || 'Não foi possível baixar o certificado.');
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = cert.file_name || 'certificado.pfx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function deleteDigitalCertificate(storeId: string, cert: DigitalCertificate): Promise<void> {
  if (cert.storage_path) {
    await sb.storage.from('nf-certificates').remove([cert.storage_path]).catch(() => undefined);
  }
  const { error } = await sb
    .from('gestor_digital_certificates')
    .delete()
    .eq('store_id', storeId);
  if (error) throw new Error(error.message);
}

export async function listCertificateOrders(storeId: string): Promise<CertificateOrder[]> {
  const { data, error } = await sb
    .from('gestor_certificate_orders')
    .select('*')
    .eq('store_id', storeId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as CertificateOrder[];
}

export async function createCertificateOrder(
  storeId: string,
  input: {
    validation_type: ValidationType;
    cnpj: string;
    legal_name: string;
    contact_name: string;
    contact_email: string;
    contact_phone: string;
  },
): Promise<CertificateOrder> {
  const { data, error } = await sb
    .from('gestor_certificate_orders')
    .insert({
      store_id: storeId,
      model: 'e-CNPJ A1 (Validade 12 meses)',
      validation_type: input.validation_type,
      cnpj: input.cnpj.trim(),
      legal_name: input.legal_name.trim(),
      contact_name: input.contact_name.trim(),
      contact_email: input.contact_email.trim(),
      contact_phone: input.contact_phone.trim(),
      status: 'requested',
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as CertificateOrder;
}
