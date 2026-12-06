import { useEffect, useState } from 'react';
import { getFinConfig, getPaymentExpiry } from '../services/financeiro';

const GW_LABEL: Record<string, string> = { asaas: 'Asaas', pagarme: 'Pagar.me' };

type Props = { storeId: string | null; channel: string; refreshKey?: number };

export default function ChannelPixChip({ storeId, channel, refreshKey = 0 }: Props) {
  const [txt, setTxt] = useState<string | null>(null);

  useEffect(() => {
    if (!storeId) return;
    let off = false;
    void (async () => {
      try {
        const [p, f] = await Promise.all([getPaymentExpiry(storeId, channel), getFinConfig(storeId, channel)]);
        const gw = f.gateway_provider && f.gateways.some((g) => g.provider === f.gateway_provider && g.enabled && g.has_secret)
          ? f.gateway_provider : null;
        if (!off) setTxt(gw && p.pix_mode === 'gateway' ? `Pix: do gateway ${GW_LABEL[gw] ?? gw}` : 'Pix: chave própria do canal');
      } catch {
        if (!off) setTxt(null);
      }
    })();
    return () => { off = true; };
  }, [storeId, channel, refreshKey]);

  if (!txt) return null;
  return (
    <span className="inline-block rounded-full border border-[color:var(--sll-b-card-bd)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-tx-400)]">
      {txt}
    </span>
  );
}