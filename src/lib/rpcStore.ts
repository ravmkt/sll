/**
 * rpcStore — chamada RPC com normalizacao para a convencao do SLL Hub.
 *
 * O banco expoe todas as RPCs do Gestor com prefixo p_ (p_store, p_channel, p_items...).
 * O PostgREST resolve a assinatura ANTES de executar: se o nome do parametro divergir,
 * a resposta e 404 PGRST202 mesmo com a funcao existindo. Este helper elimina a classe
 * inteira de erro, convertendo store/store_id/storeId -> p_store e prefixando os demais.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type RpcParams = Record<string, unknown>;

export function normalizeRpcParams(params: RpcParams | undefined): RpcParams {
  if (!params) return {};
  const out: RpcParams = {};
  for (const [key, value] of Object.entries(params)) {
    let k = key;
    if (k === 'store_id' || k === 'storeId' || k === 'store') k = 'p_store';
    else if (!k.startsWith('p_')) k = `p_${k}`;
    out[k] = value;
  }
  return out;
}

export class RpcError extends Error {
  readonly fn: string;
  readonly code: string;
  readonly details: string;
  readonly hint: string;
  constructor(fn: string, code: string, message: string, details = '', hint = '') {
    super(`[rpc:${fn}] ${code} ${message}`);
    this.name = 'RpcError';
    this.fn = fn;
    this.code = code;
    this.details = details;
    this.hint = hint;
  }
}

/**
 * Executa a RPC normalizando os parametros e devolvendo o dado tipado.
 * Nunca engole o erro: 404/PGRST202 vira RpcError com o nome da funcao no log.
 */
export async function rpcStore<T = unknown>(
  sb: SupabaseClient,
  fn: string,
  params?: RpcParams,
): Promise<T> {
  const payload = normalizeRpcParams(params);
  const { data, error } = await sb.rpc(fn, payload);
  if (error) {
    const code = (error as { code?: string }).code ?? 'UNKNOWN';
    if (code === 'PGRST202' || code === 'PGRST205') {
      console.error(`[rpcStore] assinatura ausente`, {
        fn, code, message: error.message,
        details: (error as { details?: string }).details,
        hint: (error as { hint?: string }).hint,
        paramsEnviados: Object.keys(payload),
      });
    }
    throw new RpcError(fn, code, error.message,
      (error as { details?: string }).details ?? '',
      (error as { hint?: string }).hint ?? '');
  }
  return data as T;
}