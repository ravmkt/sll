import { getChannelPix } from './canaisConfig';
import type { PixInfo } from './canaisConfig';
import { loadCache, saveCache } from './pdvOffline';

/**
 * Chave Pix que vale para o canal da venda:
 * chave propria do canal (pix_own) se existir, senao a geral da loja.
 * Online: busca e guarda. Sem rede: usa o que foi guardado.
 */
export async function pixEffectiveCached(storeId: string, channel: string): Promise<PixInfo | null> {
  const k = `pix-effective:${storeId}:${channel}`;
  if (navigator.onLine) {
    try {
      const d = await getChannelPix(storeId, channel);
      await saveCache(k, d.effective);
      return d.effective;
    } catch (e) {
      const cached = await loadCache<PixInfo>(k);
      if (cached) return cached.value;
      throw e;
    }
  }
  return (await loadCache<PixInfo>(k))?.value ?? null;
}