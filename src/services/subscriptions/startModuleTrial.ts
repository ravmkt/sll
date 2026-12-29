import { supabase } from '@/lib/supabase';

export type StartTrialDeniedReason =
  | 'trial_used'
  | 'store_url_required'
  | 'domain_used'
  | 'doc_required'
  | 'doc_invalid'
  | 'doc_used'
  | 'cnpj_required';

export interface TrialDocMeta {
  cep?: string;
  street?: string;
  number?: string;
  complement?: string;
  district?: string;
  city?: string;
  state?: string;
  phone?: string;
  email?: string;
}

export interface StartTrialOptions {
  doc?: string;
  legalName?: string;
  docMeta?: TrialDocMeta;
}

export interface StartTrialResult {
  status: 'started' | 'already_active' | 'denied';
  module: string;
  reason?: StartTrialDeniedReason;
  trial_ends_at?: string;
  trial_days?: number;
  subscription_id?: string;
  allow_cpf?: boolean;
}

export interface TrialDocStatus {
  module: string;
  trial_days: number;
  require_document: boolean;
  allow_cpf: boolean;
  has_valid_doc: boolean;
  doc_len: number;
  already_active: boolean;
  store_used: boolean;
  doc_used: boolean;
}

export const TRIAL_DENIED_TEXT: Record<StartTrialDeniedReason, string> = {
  trial_used: 'O teste gratuito deste módulo já foi utilizado nesta loja.',
  store_url_required: 'Informe o endereço da sua loja nas configurações da loja para iniciar o teste.',
  domain_used: 'O teste gratuito deste módulo já foi utilizado para este domínio.',
  doc_required: 'Informe o CNPJ ou CPF da sua loja para liberar o teste grátis (1 teste por documento).',
  cnpj_required: 'Informe um CNPJ válido para liberar o teste grátis (1 teste por CNPJ).',
  doc_invalid: 'O CNPJ ou CPF informado não é válido. Confira os números.',
  doc_used: 'Este CNPJ/CPF já utilizou o teste gratuito deste módulo. Assine um plano para ativar o acesso.',
};

const MODULE_TRIAL_ALIASES: Record<string, string> = {
  'sll-gestor': 'gestor',
  erp: 'gestor',
  live_commerce: 'stream_sell',
};

export function normalizeTrialModuleKey(moduleKey: string): string {
  const key = (moduleKey || '').trim().toLowerCase();
  return MODULE_TRIAL_ALIASES[key] ?? key;
}

export async function checkMyTrialDocStatus(storeId: string, moduleKey: string): Promise<TrialDocStatus | null> {
  try {
    const normalizedModule = normalizeTrialModuleKey(moduleKey);
    const { data, error } = await (supabase as any).rpc('check_my_trial_doc_status', {
      p_store_id: storeId,
      p_module: normalizedModule,
    });
    if (error || !data) return null;
    return data as TrialDocStatus;
  } catch {
    return null;
  }
}

export async function startModuleTrial(
  storeId: string,
  moduleKey: string,
  opts?: StartTrialOptions,
): Promise<StartTrialResult> {
  const normalizedModule = normalizeTrialModuleKey(moduleKey);
  const { data, error } = await (supabase as any).rpc('start_module_trial', {
    p_store_id: storeId,
    p_module: normalizedModule,
    p_doc: opts?.doc ? opts.doc.replace(/\D/g, '') : null,
    p_legal_name: opts?.legalName?.trim() || null,
    p_doc_meta: opts?.docMeta ?? null,
  });
  if (error) {
    if (error.message?.includes('MODULE_INVALID')) {
      throw new Error('Não foi possível liberar o teste deste módulo agora. Tente novamente ou fale com o suporte.');
    }
    throw new Error(error.message);
  }
  return data as StartTrialResult;
}
