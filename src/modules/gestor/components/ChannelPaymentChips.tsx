import { useEffect, useState } from 'react';
import { METHOD_LABEL, getFinConfig } from '../services/financeiro';
import type { FinMethodKey } from '../services/financeiro';

type Props = { storeId: string | null; channel: string; physical: boolean; refreshKey?: number };

const SHOW_ORDER: FinMethodKey[] = ['pix', 'credit', 'debit', 'boleto', 'cash', 'transfer', 'receivable'];

const okChip =
  'rounded-full border border-[color:var(--sll-success)] bg-[color:color-mix(in_srgb,var(--sll-success)_10%,transparent)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-success)]';
const mutedChip =
  'rounded-full border border-[color:var(--sll-border)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-text-muted)]';

/** Chips dos meios de pagamento ativos no canal (lidos de getFinConfig). */
export default function ChannelPaymentChips({ storeId, channel, physical, refreshKey = 0 }: Props) {
  const [data, setData] = useState<{ ok: string[]; extra: string[] } | null>(null);

  useEffect(() => {
    if (!storeId) return;
    let alive = true;
    getFinConfig(storeId, channel)
      .then((f) => {
        if (!alive) return;
        const scopes: string[] = physical ? ['both', 'pdv'] : ['both', 'ecommerce'];
        const on = new Set<string>(f.methods.filter((m) => m.enabled && scopes.includes(m.scope)).map((m) => m.method));
        const ok = SHOW_ORDER.filter((k) => on.has(k)).map((k) => METHOD_LABEL[k]);
        const extra: string[] = [];
        const free = f.settings.max_interest_free;
        if (on.has('credit') && free > 1) extra.push(`até ${free}x sem juros`);
        setData({ ok, extra });
      })
      .catch(() => { if (alive) setData({ ok: [], extra: [] }); });
    return () => { alive = false; };
  }, [storeId, channel, physical, refreshKey]);

  if (!data) return null;
  return (
    <>
      {data.ok.length === 0 && <span className={mutedChip}>Nenhum meio ativo</span>}
      {data.ok.map((l) => <span key={l} className={okChip}>{l}</span>)}
      {data.extra.map((l) => <span key={l} className={mutedChip}>{l}</span>)}
    </>
  );
}