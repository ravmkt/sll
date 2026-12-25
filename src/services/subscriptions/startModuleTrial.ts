import { supabase } from '@/lib/supabase';

export type StartTrialDeniedReason = 'trial_used' | 'store_url_required' | 'domain_used';

export interface StartTrialResult {
  status: 'started' | 'already_active' | 'denied';
  module: string;
  reason?: StartTrialDeniedReason;
  trial_ends_at?: string;
}

export const TRIAL_DENIED_TEXT: Record<StartTrialDeniedReason, string> = {
  trial_used: 'O teste gratuito deste módulo já foi utilizado nesta loja.',
  store_url_required: 'Informe o endereço da sua loja nas configurações da loja para iniciar o teste.',
  domain_used: 'O teste gratuito deste módulo já foi utilizado para este domínio.',
};

const MODULE_TRIAL_ALIASES: Record<string, string> = {
  'sll-gestor': 'gestor',
  erp: 'gestor',
  live_commerce: 'stream_sell',
};

function normalizeTrialModuleKey(moduleKey: string): string {
  const key = (moduleKey || '').trim().toLowerCase();
  return MODULE_TRIAL_ALIASES[key] ?? key;
}

export async function startModuleTrial(storeId: string, moduleKey: string): Promise<StartTrialResult> {
  const normalizedModule = normalizeTrialModuleKey(moduleKey);
  const { data, error } = await (supabase as any).rpc('start_module_trial', {
    p_store_id: storeId,
    p_module: normalizedModule,
  });
  if (error) {
    if (error.message?.includes('MODULE_INVALID')) {
      throw new Error('Não foi possível liberar o teste deste módulo agora. Tente novamente ou fale com o suporte.');
    }
    throw new Error(error.message);
  }
  return data as StartTrialResult;
}
