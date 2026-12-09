import { useEffect, useRef, useState } from 'react';
import { Loader2, Truck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost } from '@/components/sll/SllModal';
import { brl } from '../services/clientes';
import { getChannelShipping } from '../services/canaisConfig';
import { getPdvShippingSettings, listPdvFreeShippingRules, listPdvShippingOptions } from '../services/logisticaFrete';
import type { CepRange, FreeShippingRule, RegionKey } from '../services/logisticaFrete';
import { quoteSimpleOptions, ufFromCep } from '../services/freteSimplesMatch';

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
type Row = {
  key: string;
  optionId?: string | null;
  title: string;
  subtitle: string;
  price: number;
  freeRuleName?: string | null;
  estimated: boolean;
  provider: string;
  service: string;
  serviceId?: number | null;
};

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

const UF_TO_REGION: Record<string, RegionKey> = {
  AC: 'norte', AP: 'norte', AM: 'norte', PA: 'norte', RO: 'norte', RR: 'norte', TO: 'norte',
  AL: 'nordeste', BA: 'nordeste', CE: 'nordeste', MA: 'nordeste', PB: 'nordeste', PE: 'nordeste', PI: 'nordeste', RN: 'nordeste', SE: 'nordeste',
  DF: 'centro_oeste', GO: 'centro_oeste', MT: 'centro_oeste', MS: 'centro_oeste',
  ES: 'sudeste', MG: 'sudeste', RJ: 'sudeste', SP: 'sudeste',
  PR: 'sul', RS: 'sul', SC: 'sul',
};

function matchesCepRanges(zipDigits: string, ranges: CepRange[]): boolean {
  if (!ranges || ranges.length === 0) return true;
  const z = Number(zipDigits.padEnd(8, '0'));
  return ranges.some((r) => {
    const a = String(r.from ?? '').replace(/\D/g, '').padEnd(8, '0');
    const b = String(r.to ?? r.from ?? '').replace(/\D/g, '').padEnd(8, '9');
    return a.length === 8 && z >= Number(a) && z <= Number(b);
  });
}

function normTxt(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}

function findMatchingFreeRule(
  rules: FreeShippingRule[],
  zipDigits: string,
  orderTotal: number,
  optionId?: string | null,
  rowTitle?: string | null,
): FreeShippingRule | null {
  const uf = ufFromCep(zipDigits);
  const now = new Date();
  const normTitle = rowTitle ? normTxt(rowTitle) : '';
  for (const r of rules) {
    if (!r.active) continue;
    if (orderTotal + 0.0001 < Number(r.min_order ?? 0)) continue;
    if (r.starts_at && now < new Date(r.starts_at)) continue;
    if (r.ends_at && now > new Date(r.ends_at)) continue;
    if (r.states.length > 0 && (!uf || !r.states.map((s) => s.toUpperCase()).includes(uf))) continue;
    if (!matchesCepRanges(zipDigits, r.cep_ranges)) continue;

    const matchKey = (r.service_match ?? '').trim();
    if (matchKey.startsWith('name:')) {
      const target = normTxt(matchKey.slice(5));
      if (!normTitle || !normTitle.includes(target)) continue;
    } else if (r.option_ids.length > 0) {
      if (!optionId || !r.option_ids.includes(optionId)) continue;
    }
    return r;
  }
  return null;
}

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
      optionId: null,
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

export default function PdvFreightQuote({ storeId, channel, items, orderSubtotal, disabled, onSelect, presetZip }: {
  storeId: string;
  channel?: string | null;
  items: QuoteItem[];
  orderSubtotal?: number;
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
  const [cityLabel, setCityLabel] = useState<string | null>(null);

  const pickedRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const cartValue = orderSubtotal ?? items.reduce((s, it) => s + it.unit_value * it.quantity, 0);
  const signature = JSON.stringify({ items, channel: channel ?? '', cartValue });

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
      const [meRes, simpleRes, freeRes, settingsRes] = await Promise.allSettled([
        fetchMelhorEnvio(storeId, zipDigits, items),
        listPdvShippingOptions(storeId, channel),
        listPdvFreeShippingRules(storeId),
        getPdvShippingSettings(storeId),
      ]);

      const freeRules = freeRes.status === 'fulfilled' ? freeRes.value : [];
      const meRows: Row[] = meRes.status === 'fulfilled' ? meRes.value.rows : [];
      const integrationSubtitle = meRows.find((m) => !!m.subtitle)?.subtitle ?? null;

      const simpleOpts = simpleRes.status === 'fulfilled' ? simpleRes.value.options : [];
      const optIdByKey = new Map(simpleOpts.map((o, i) => [`simple:${o.id ?? i}`, o.id]));

      const simpleRows: Row[] = simpleRes.status === 'fulfilled'
        ? quoteSimpleOptions(simpleOpts, zipDigits).map((q) => ({
            key: q.key,
            optionId: optIdByKey.get(q.key) ?? null,
            title: q.title,
            subtitle: q.useIntegrationDays && integrationSubtitle ? integrationSubtitle : q.subtitle,
            price: q.price,
            estimated: false,
            provider: 'Frete fixo',
            service: q.title,
          }))
        : [];

      const merged = [...simpleRows, ...meRows].map((r) => {
        const hit = findMatchingFreeRule(freeRules, zipDigits, cartValue, r.optionId, r.title);
        if (!hit) return r;
        return {
          ...r,
          price: 0,
          freeRuleName: hit.name,
        };
      });

      // Se houver regra de frete gratis geral (sem option_ids) mas nenhuma opcao elegivel apareceu, cria opcao dedicada
      const genericFree = findMatchingFreeRule(freeRules, zipDigits, cartValue, null);
      if (genericFree && !merged.some((r) => r.price === 0)) {
        merged.unshift({
          key: `free:${genericFree.id ?? 'rule'}`,
          optionId: null,
          title: 'Frete Grátis',
          subtitle: genericFree.name,
          price: 0,
          freeRuleName: genericFree.name,
          estimated: false,
          provider: 'Frete Grátis',
          service: 'Frete Grátis',
        });
      }

      const shipSettings = settingsRes.status === 'fulfilled' ? settingsRes.value : null;
      const normalizedRows = merged.map((r) => ({
        ...r,
        price: shipSettings?.round_up && r.price > 0 ? Math.ceil(r.price) : r.price,
      }));
      if (shipSettings?.sort_by === 'price') {
        normalizedRows.sort((a, b) => a.price - b.price);
      }

      setRows(normalizedRows);
      setEstimatedItems(meRes.status === 'fulfilled' ? meRes.value.estimatedItems : 0);

      if (normalizedRows.length === 0) {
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

  // Busca cidade e estado do CEP digitado (ViaCEP com fallback BrasilAPI)
  useEffect(() => {
    if (zipDigits.length !== 8) {
      setCityLabel(null);
      return;
    }
    let cancelled = false;
    const resolveCity = async () => {
      try {
        const res = await fetch(`https://viacep.com.br/ws/${zipDigits}/json/`);
        if (res.ok) {
          const d = await res.json();
          if (!d?.erro && d?.localidade && d?.uf) {
            if (!cancelled) setCityLabel(`${d.localidade} - ${d.uf}`);
            return;
          }
        }
      } catch { /* tenta fallback */ }
      try {
        const res2 = await fetch(`https://brasilapi.com.br/api/cep/v1/${zipDigits}`);
        if (res2.ok) {
          const d2 = await res2.json();
          if (d2?.city && d2?.state) {
            if (!cancelled) setCityLabel(`${d2.city} - ${d2.state}`);
            return;
          }
        }
      } catch { /* ignora erro de rede */ }
      if (!cancelled) setCityLabel(null);
    };
    void resolveCity();
    return () => { cancelled = true; };
  }, [zipDigits]);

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

      {cityLabel && (
        <p className="px-1 text-[11px] text-[color:var(--sll-b-tx-400)]">{cityLabel}</p>
      )}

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
                  <span className="flex items-center gap-1.5 font-semibold text-[color:var(--sll-text)]">
                    <span className="truncate">{r.title}</span>
                    {r.freeRuleName && (
                      <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        FRETE GRÁTIS
                      </span>
                    )}
                  </span>
                  {r.subtitle && <span className="text-[11px] text-[color:var(--sll-b-tx-400)]">{r.subtitle}</span>}
                </span>
                <span className="shrink-0 font-mono text-sm font-bold text-[color:var(--sll-text)]">
                  {r.price === 0 ? 'Grátis' : brl(r.price)}
                </span>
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