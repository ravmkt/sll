import { useEffect, useState } from 'react';
import { getPaymentExpiry } from '../services/financeiro';

type Props = { storeId: string | null; channel: string };

/** Resumo do modo do Pix do canal, exibido no card Pagamentos. */
export default function ChannelPixChip({ storeId, channel }: Props) {
  const [mode, setMode] = useState<string | null>(null);

  useEffect(() => {
    if (!storeId) return;
    let alive = true;
    getPaymentExpiry(storeId, channel)
      .then((p) => { if (alive) setMode(p.pix_mode ?? null); })
      .catch(() => { if (alive) setMode(null); });
    return () => { alive = false; };
  }, [storeId, channel]);

  if (!mode) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      <span className="rounded-full border border-[color:var(--sll-b-card-bd)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-tx-400)]">
        {mode === 'gateway' ? 'Pix: do gateway do canal' : 'Pix: chave Pix cadastrada (própria ou geral)'}
      </span>
    </div>
  );
}