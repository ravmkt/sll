import { useEffect, useRef, useState } from 'react';
import { Loader2, Truck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost } from '@/components/sll/SllModal';
import { brl } from '../services/clientes';
import { listPdvShippingOptions } from '../services/logisticaFrete';
import { quoteSimpleOptions } from '../services/freteSimplesMatch';

export type QuoteItem = {
  product_id: string;
  variant_id: string | null;
  quantity: number;
  unit_value: number;
};

type QuoteOption = {
  service_id: number;
  name: string;
  company: string;
  price: number;
  days_min: number | null;
  days_max: number | null;
};

export type FreightPick = { provider: string; service: string; serviceId?: number | null };
type Row = { key: string; title: string; subtitle: string; price: number; estimated: boolean; provider: string; service: string; serviceId?: number | null };

const maskZip = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

const prazo = (o: QuoteOption) => {
  if (o.days_min == null && o.days_max == null) return '';
  if (o.days_min === o.days_max || o.days_max == null) return `${o.days_min} dia(s) úteis`;
  if (o.days_min == null) return `${o.days_max} dia(s) úteis`;
  return `${o.days_min} a ${o.days_max} dias úteis`;
};

async function fetchMelhorEnvio(
  storeId: string, zip: string, items: QuoteItem[],
): Promise<{ rows: Row[]; estimatedItems: number }> {
  const { data, error } = await supabase.functions.invoke('melhorenvio-quote', {
    body: { store_id: storeId, to_zip: zip, items },
  });
  if (error) {
    let msg = 'Não foi possível cotar o frete.';
    try {
      const r = (error as unknown as { context?: Response }).context;
      if (r && typeof r.json === 'function') {
        const b = await r.json();
        if (b?.error) msg = String(b.error);
      }
    } catch { /* mantém a mensagem padrão */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(String(data.error));
  const list = (data?.options ?? []) as QuoteOption[];
  return {
    rows: list.map((o) => ({
      key: `me:${o.service_id}`,
      title: `${o.company} ${o.name}`,
      subtitle: prazo(o),
      price: o.price,
      estimated: true,
      provider: o.company,
      service: o.name,
      serviceId: o.service_id,
    })),
    estimatedItems: Number(data?.estimated_items ?? 0),
  };
}

export default function PdvFreightQuote({ storeId, channel, items, disabled, onSelect, presetZip }: {
  storeId: string;
  channel?: string | null;
  items: QuoteItem[];
  disabled?: boolean;
  onSelect: (price: number | null, pick?: FreightPick | null) => void;
  presetZip?: string;
}) {
  const [zip, setZip] = useState('');
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [estimatedItems, setEstimatedItems] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const pickedRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const signature = JSON.stringify({ items, channel: channel ?? '' });

  // carrinho mudou: a cotação anterior deixa de valer
  useEffect(() => {
    setRows([]);
    setEstimatedItems(0);
    setErr(null);
    if (pickedRef.current != null) {
      pickedRef.current = null;
      setPicked(null);
      onSelectRef.current(null);
    }
  }, [signature]);

  const zipDigits = zip.replace(/\D/g, '');
  const canQuote = !disabled && !loading && items.length > 0 && zipDigits.length === 8 && navigator.onLine;

  const quote = async () => {
    setLoading(true);
    setErr(null);
    setRows([]);
    if (pickedRef.current != null) {
      pickedRef.current = null;
      setPicked(null);
      onSelectRef.current(null);
    }
    try {
      const [meRes, simpleRes] = await Promise.allSettled([
        fetchMelhorEnvio(storeId, zipDigits, items),
        listPdvShippingOptions(storeId, channel),
      ]);

      const meRows: Row[] = meRes.status === 'fulfilled' ? meRes.value.rows : [];
      const integrationSubtitle = meRows.find((m) => !!m.subtitle)?.subtitle ?? null;
      const simpleRows: Row[] = simpleRes.status === 'fulfilled'
        ? quoteSimpleOptions(simpleRes.value.options, zipDigits).map((q) => ({
            key: q.key,
            title: q.title,
            subtitle: q.useIntegrationDays && integrationSubtitle ? integrationSubtitle : q.subtitle,
            price: q.price,
            estimated: false,
            provider: 'Frete fixo',
            service: q.title,
          }))
        : [];

      const all = [...simpleRows, ...meRows];
      setRows(all);
      setEstimatedItems(meRes.status === 'fulfilled' ? meRes.value.estimatedItems : 0);

      if (all.length === 0) {
        setErr(meRes.status === 'rejected'
          ? (meRes.reason as Error).message
          : 'Nenhuma opção de frete para este CEP.');
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const presetDigits = (presetZip ?? '').replace(/\D/g, '').slice(0, 8);
  const autoRef = useRef('');

  // CEP do cliente: preenche o campo
  useEffect(() => {
    if (presetDigits.length === 8) setZip(maskZip(presetDigits));
    else autoRef.current = '';
  }, [presetDigits]);

  // cota sozinho, uma vez por CEP do cliente
  useEffect(() => {
    if (presetDigits.length !== 8 || zipDigits !== presetDigits) return;
    if (!canQuote || autoRef.current === presetDigits) return;
    autoRef.current = presetDigits;
    void quote();
  });

  const pick = (r: Row) => {
    pickedRef.current = r.key;
    setPicked(r.key);
    onSelectRef.current(r.price, { provider: r.provider, service: r.service, serviceId: r.serviceId ?? null });
  };

  const hasEstimated = rows.some((r) => r.estimated);

  return (
    <div className="space-y-2 rounded-xl border border-[color:var(--sll-b-card-bd)] p-2">
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <SllField label="Cotar frete (CEP de entrega)">
            <input
              className={sllFieldCls}
              inputMode="numeric"
              placeholder="00000-000"
              value={zip}
              onChange={(e) => setZip(maskZip(e.target.value))}
              onKeyDown={(e) => { if (e.key === 'Enter' && canQuote) void quote(); }}
            />
          </SllField>
        </div>
        <button type="button" disabled={!canQuote} onClick={() => void quote()} className={sllBtnGhost + ' shrink-0'}>
          {loading ? <Loader2 size={15} className="animate-spin" /> : <Truck size={15} />} Cotar
        </button>
      </div>

      {items.length === 0 && <p className="text-[11px] text-[color:var(--sll-b-tx-400)]">Adicione produtos ao carrinho para cotar.</p>}
      {err && <p className="text-xs text-rose-600">{err}</p>}

      {rows.length > 0 && (
        <ul className="max-h-44 space-y-1 overflow-auto">
          {rows.map((r) => (
            <li key={r.key}>
              <button
                type="button"
                onClick={() => pick(r)}
                className={cn(
                  'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition',
                  picked === r.key
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                    : 'border-[color:var(--sll-b-card-bd)] hover:border-[color:var(--sll-b-brand)]',
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-[color:var(--sll-text)]">{r.title}</span>
                  {r.subtitle && <span className="text-[11px] text-[color:var(--sll-b-tx-400)]">{r.subtitle}</span>}
                </span>
                <span className="shrink-0 font-mono text-sm font-bold text-[color:var(--sll-text)]">{brl(r.price)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {hasEstimated && estimatedItems > 0 && (
        <p className="text-[11px] text-amber-700 dark:text-amber-300">
          Valor estimado: {estimatedItems} item(ns) sem peso/medidas usaram a embalagem padrão.
        </p>
      )}
    </div>
  );
}