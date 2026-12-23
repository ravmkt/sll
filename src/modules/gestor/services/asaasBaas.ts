import { supabase } from '@/lib/supabase';

export type BaasKycStatus = 'PENDING' | 'AWAITING_APPROVAL' | 'APPROVED' | 'REJECTED';

export interface BaasStatusResponse {
  exists: boolean;
  environment: 'sandbox' | 'production';
  kyc_status?: BaasKycStatus;
  commercial_status?: string;
  bank_account_status?: string;
  documentation_status?: string;
  status_label: string;
  wallet_id?: string | null;
  webhook_status?: string;
}

export interface BaasAccountInput {
  name: string;
  email: string;
  cpfCnpj: string;
  mobilePhone: string;
  incomeValue?: number;
  address: string;
  addressNumber: string;
  province: string;
  postalCode: string;
  companyType?: 'MEI' | 'LIMITED' | 'INDIVIDUAL' | 'ASSOCIATION';
  birthDate?: string;
}

async function callBaas<T>(payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('gestor-asaas-baas', { body: payload });
  if (error) {
    let msg = error.message || 'Erro ao comunicar com o Asaas BaaS';
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const body = await ctx.json();
        if (body?.error || body?.message) {
          msg = String(body.error || body.message);
        }
      } catch {
        // mantém a mensagem padrão caso o body não seja JSON
      }
    }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

export const getBaasStatus = (storeId: string) =>
  callBaas<BaasStatusResponse>({ action: 'status', store_id: storeId });

export const createBaasSubaccount = (storeId: string, account: BaasAccountInput) =>
  callBaas<{ ok: boolean; status_label: string; kyc_status: BaasKycStatus; environment: string }>({
    action: 'create_subaccount',
    store_id: storeId,
    account,
  });

export const getBaasBalance = (storeId: string) =>
  callBaas<{ balance: number }>({ action: 'balance', store_id: storeId });

export const requestBaasTransfer = (
  storeId: string,
  value: number,
  pixKey: string,
  pixKeyType: 'CPF' | 'CNPJ' | 'EMAIL' | 'PHONE' | 'EVP' = 'EVP',
) =>
  callBaas<{ ok: boolean; transfer_id: string; status: string; value: number }>({
    action: 'transfer',
    store_id: storeId,
    value,
    pix_key: pixKey,
    pix_key_type: pixKeyType,
  });

