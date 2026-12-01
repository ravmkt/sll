import { useEffect, useState } from 'react';
import { Loader2, Truck } from 'lucide-react';
import { sllBtnPrimary } from '@/components/sll/SllModal';
import { quoteFreight } from '../services/freteQuote';
import type { QuoteItem, QuoteOption, QuoteResult } from '../services/freteQuote';

const inputCls = 'w-full rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-sm text-[color:var(--sll-text)]';

const maskCep = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const prazo = (o: QuoteOption) => {
  if (o.days_min == null && o.days_max == null) return 'prazo a confirmar';
  const a = o.days_min ?? o.days_max!;
  const b = o.days_max ?? o.days_min!;
  return a === b ? `${a} dia(s) úteis` : `${a} a ${b} dias úteis`;
};

export interface PickedFreight { price: number; label: string; service_id: number }

export default function FreightQuote({ storeId, items, onSelect, disabled }: {
  storeId: string;
  items: QuoteItem[];
  onSelect: (f: PickedFreight) => void;
  disabled?: boolean;
}) {
  const [zip, setZip] = useState('');
  const [loading, setLoading] = useState(false);
  const [res, setRes] = useState<QuoteResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);

  const key = JSON.stringify(items);
  useEffect(() => { setRes(null); setPicked(null); setError(null); }, [key]);

  const calc = async () => {
    setLoading(true); setError(null); setRes(null); setPicked(null);
    try {
      setRes(await quoteFreight(storeId, zip, items));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const canCalc = !disabled && !loading && items.length > 0 && zip.replace(/\D/g, '').length === 8;

  return (
    <div className="space-y-2">
      <div className="flex items-end gap-2">
        <label className="block flex-1 space-y-1">
          <span className="sll-caption">CEP do cliente</span>
          <input className={inputCls} inputMode="numeric" placeholder="00000-000" value={zip}
            onChange={(e) => setZip(maskCep(e.target.value))} />
        </label>
        <button type="button" className={sllBtnPrimary} disabled={!canCalc} onClick={() => void calc()}>
          {loading ? <Loader2 size={15} className="animate-spin" /> : <Truck size={15} />}Calcular frete
        </button>
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}

      {res && res.options.length === 0 && (
        <p className="sll-caption">Nenhuma transportadora atende este CEP com esses itens.</p>
      )}

      {res && res.options.length > 0 && (
        <div className="space-y-1.5">
          {res.estimated && (
            <p className="rounded-lg bg-amber-100 px-3 py-1.5 text-xs text-amber-800">
              Frete estimado: {res.estimated_items} item(ns) sem peso ou medidas usam a embalagem padrão.
            </p>
          )}
          {res.options.map((o) => (
            <button key={o.service_id} type="button"
              onClick={() => { setPicked(o.service_id); onSelect({ price: o.price, label: `${o.company} ${o.name}`.trim(), service_id: o.service_id }); }}
              className={'flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors ' +
                (picked === o.service_id
                  ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                  : 'border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] hover:border-[color:var(--sll-b-brand-border)]')}>
              <span className="min-w-0">
                <b className="block truncate text-[color:var(--sll-text)]">{o.company} {o.name}</b>
                <span className="sll-caption">{prazo(o)}</span>
              </span>
              <b className="shrink-0 text-[color:var(--sll-text)]">{brl(o.price)}</b>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}