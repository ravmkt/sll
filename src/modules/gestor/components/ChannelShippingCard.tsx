import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { showError, showSuccess } from '@/utils/toast';
import { brl } from '../services/clientes';
import { getChannelShipping, setChannelShipping } from '../services/canaisConfig';
import type { ChannelShippingData } from '../services/canaisConfig';

const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';

type Props = { storeId: string | null; channel: string; canEdit: boolean };

export default function ChannelShippingCard({ storeId, channel, canEdit }: Props) {
  const [data, setData] = useState<ChannelShippingData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) return;
    try {
      setErr(null);
      setData(await getChannelShipping(storeId, channel));
    } catch (e) {
      setData(null);
      setErr((e as Error).message);
    }
  }, [storeId, channel]);

  useEffect(() => { setData(null); void load(); }, [load]);

  const toggle = async (id: string, enabled: boolean) => {
    if (!storeId || !data) return;
    const prev = data;
    const next = data.options.map((o) => (o.id === id ? { ...o, enabled } : o));
    setData({ ...data, options: next });
    setBusy(true);
    try {
      await setChannelShipping(storeId, channel, next.filter((o) => !o.enabled).map((o) => o.id));
      showSuccess('Fretes do canal salvos.');
    } catch (e) {
      setData(prev);
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (err) return <p className="text-xs text-[color:var(--sll-b-tx-400)]">{err}</p>;
  if (!data) return <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  if (data.options.length === 0) {
    return <p className="text-sm text-[color:var(--sll-b-tx-400)]">Nenhum frete simples ativo cadastrado. Cadastre em Configurações › Logística.</p>;
  }

  const editable = canEdit && data.can_edit;

  return (
    <div className="space-y-2">
      {data.options.map((o) => (
        <label
          key={o.id}
          className="flex cursor-pointer items-center gap-3 rounded-xl border border-[color:var(--sll-b-card-bd)] px-3 py-2 text-sm"
        >
          <input type="checkbox" className={checkCls} disabled={!editable || busy} checked={o.enabled} onChange={(e) => void toggle(o.id, e.target.checked)} />
          <span className="flex-1 font-semibold text-[color:var(--sll-p-text)]">
            {o.label}
            {o.kind === 'pickup' && (
              <span className="ml-2 rounded-full border border-[color:var(--sll-b-card-bd)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-tx-400)]">RETIRADA</span>
            )}
          </span>
          {(o.days_min != null || o.days_max != null) && (
            <span className="text-xs text-[color:var(--sll-b-tx-400)]">
              {o.days_min != null && o.days_max != null && o.days_min !== o.days_max ? `${o.days_min} a ${o.days_max} dias` : `${o.days_max ?? o.days_min} dia(s)`}
            </span>
          )}
          <span className="font-mono text-[color:var(--sll-p-text)]">{brl(o.value)}</span>
        </label>
      ))}
      <p className="text-[11px] text-[color:var(--sll-b-tx-400)]">Fretes desmarcados não aparecem na cotação do PDV deste canal.</p>
    </div>
  );
}