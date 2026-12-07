import { getChannelsConfig } from './canaisConfig';
import { getFinConfig, saveFinConfig } from './financeiro';

/** Canal-base de pagamentos (is_fin_base). Se nao houver, usa o pdv. */
export async function resolveBaseChannel(storeId: string): Promise<string> {
  const cfg = await getChannelsConfig(storeId);
  const b = cfg.channels.find((c) => (c as unknown as { is_fin_base?: boolean }).is_fin_base);
  return b?.channel ?? 'pdv';
}

/** Liga/desliga o gateway (so ativo + com chave aparece como opcao em Canais). Reaproveita gestor_fin_save. */
export async function setGatewayEnabled(storeId: string, channel: string, provider: string, enabled: boolean): Promise<void> {
  const c = await getFinConfig(storeId, channel);
  if (!c.can_edit) throw new Error('Sem permissão para editar o financeiro.');
  const exists = c.gateways.some((g) => g.provider === provider);
  const gateways = exists
    ? c.gateways.map((g) => (g.provider === provider ? { ...g, enabled } : g))
    : [...c.gateways, { provider, enabled, mode: 'test' as const, has_secret: true }];
  await saveFinConfig(storeId, { settings: c.settings, methods: c.methods, fees: c.fees, gateways, platform_map: c.platform_map }, channel);
}