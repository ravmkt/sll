import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { showError, showSuccess } from '@/utils/toast';
import { gatewayName, getChannelGateways, listGateways, setChannelGateway } from '../services/financeiroGateways';
import type { StoreGateway } from '../services/financeiroGateways';

interface Props {
  storeId: string | null;
  channel: string;
  /** Canal de quem este herda os pagamentos (mostra o gateway dele, sem editar). */
  inheritFrom: string | null;
  canEdit: boolean;
  disabled?: boolean;
  /** Mostra so o select (sem rotulo), para ficar na mesma linha do botao. */
  compact?: boolean;
}

export default function ChannelGatewayPicker({ storeId, channel, inheritFrom, canEdit, disabled, compact = false }: Props) {
  const [gws, setGws] = useState<StoreGateway[]>([]);
  const [map, setMap] = useState<Record<string, string | null>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    try {
      const [g, m] = await Promise.all([listGateways(storeId), getChannelGateways(storeId)]);
      setGws(g); setMap(m);
    } catch (e) { showError((e as Error).message || 'Erro ao carregar o gateway do canal.'); }
    finally { setLoading(false); }
  }, [storeId]);

  useEffect(() => { void load(); }, [load, channel]);

  const wrap = compact ? '' : 'mt-3 ';
  if (loading) return <Loader2 size={16} className={wrap + 'animate-spin text-[color:var(--sll-b-brand)]'} />;
  const integrated = gws.filter((g) => g.enabled && g.has_secret);
  const curGw = map[channel] ?? '';
  if (integrated.length === 0 && !curGw) return null;

  if (inheritFrom) {
    const g = map[inheritFrom] ?? null;
    return (
      <p className={wrap + 'text-xs text-[color:var(--sll-b-tx-400)]'}>
        Operadora de pagamento: {g ? gatewayName(g) : 'nenhum (usa as taxas do cartão do canal)'}, igual ao do canal de origem.
      </p>
    );
  }

  const cur = map[channel] ?? '';
  const change = async (v: string) => {
    if (!storeId) return;
    setBusy(true);
    try {
      await setChannelGateway(storeId, channel, v || null);
      showSuccess(v ? `Gateway do canal: ${gatewayName(v)}.` : 'Canal sem gateway: usa as taxas do cartão.');
      await load();
    } catch (e) { showError((e as Error).message); }
    finally { setBusy(false); }
  };

  const select = (
    <select
      className={sllFieldCls + (compact ? ' w-full' : ' w-64') + ' cursor-pointer'}
      disabled={!canEdit || busy || !!disabled}
      value={cur}
      onChange={(e) => void change(e.target.value)}
    >
      <option value="">Nenhum (taxas do cartão do canal)</option>
      {cur && !integrated.some((g) => g.provider === cur) && <option value={cur}>{gatewayName(cur)} (não integrado)</option>}
      {integrated.map((g) => <option key={g.provider} value={g.provider}>{gatewayName(g.provider)}</option>)}
    </select>
  );

  if (compact) return select;

  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <span className="text-sm font-semibold text-[color:var(--sll-p-text)]">Operadora de pagamento (gateway) deste canal</span>
      {select}
      {busy && <Loader2 size={16} className="animate-spin text-[color:var(--sll-b-brand)]" />}
    </div>
  );
}

