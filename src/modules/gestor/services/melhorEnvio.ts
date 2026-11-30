import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type MelhorEnvioStatus = 'active' | 'expired' | 'revoked';

export interface MelhorEnvioConnection {
  env: 'sandbox' | 'production';
  status: MelhorEnvioStatus;
  token_expires_at: string | null;
  refresh_expires_at: string | null;
  connected_at: string | null;
  last_refresh_at: string | null;
  last_error: string | null;
}

export async function getMelhorEnvioConnection(storeId: string): Promise<MelhorEnvioConnection | null> {
  const { data, error } = await sb
    .from('melhorenvio_connections')
    .select('env, status, token_expires_at, refresh_expires_at, connected_at, last_refresh_at, last_error')
    .eq('store_id', storeId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.status === 'revoked') return null;
  return data as MelhorEnvioConnection;
}

export async function disconnectMelhorEnvio(storeId: string): Promise<void> {
  const { error } = await sb.rpc('gestor_melhorenvio_disconnect', { p_store: storeId });
  if (error) throw new Error(error.message);
}
export async function startMelhorEnvioConnect(storeId: string): Promise<string> {
  const { data, error } = await sb.functions.invoke('melhorenvio-oauth-start', { body: { store_id: storeId } });
  if (error) {
    let msg = error.message;
    try {
      const body = await (error as { context?: Response }).context?.json();
      if (body?.error) msg = String(body.error);
    } catch { /* mantem a mensagem padrao */ }
    throw new Error(msg);
  }
  if (!data?.url) throw new Error('Não foi possível iniciar a conexão com o Melhor Envio.');
  return data.url as string;
}