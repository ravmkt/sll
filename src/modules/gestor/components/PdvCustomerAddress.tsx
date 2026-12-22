import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, MapPin } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';

const sb: any = supabase;

type Addr = {
  zip: string; street: string; number: string; complement: string;
  district: string; city: string; state: string;
};

const EMPTY: Addr = { zip: '', street: '', number: '', complement: '', district: '', city: '', state: '' };

const digits = (s: string) => s.replace(/\D/g, '');
const maskZip = (v: string) => {
  const d = digits(v).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fromRpc = (d: any): Addr => ({
  zip: maskZip(String(d?.zip ?? '')),
  street: String(d?.street ?? ''),
  number: String(d?.number ?? ''),
  complement: String(d?.complement ?? ''),
  district: String(d?.district ?? ''),
  city: String(d?.city ?? ''),
  state: String(d?.state ?? ''),
});

export default function PdvCustomerAddress({ storeId, customerId, onZip }: {
  storeId: string;
  customerId: string;
  onZip: (zipDigits: string) => void;
}) {
  const [addr, setAddr] = useState<Addr>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [looking, setLooking] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const onZipRef = useRef(onZip);
  onZipRef.current = onZip;
  const lookRef = useRef('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setMsg(null);
    setAddr(EMPTY);
    lookRef.current = '';
    onZipRef.current('');
    (async () => {
      try {
        const { data, error } = await sb.rpc('gestor_pdv_customer_address_get', { p_store: storeId, p_customer: customerId });
        if (error) throw new Error(error.message);
        if (!alive) return;
        const a = fromRpc(data);
        const z = digits(a.zip);
        setAddr(a);
        setEditing(false);
        onZipRef.current(z.length === 8 ? z : '');
      } catch (e) {
        if (!alive) return;
        setMsg((e as Error).message);
        setEditing(false);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [storeId, customerId]);

  const patch = (p: Partial<Addr>) => setAddr((a) => ({ ...a, ...p }));

  const onZipChange = (v: string) => {
    const m = maskZip(v);
    patch({ zip: m });
    const d = digits(m);
    if (d.length !== 8) { lookRef.current = ''; return; }
    if (lookRef.current === d) return;
    lookRef.current = d;
    setLooking(true);
    fetch(`https://viacep.com.br/ws/${d}/json/`)
      .then((r) => r.json())
      .then((j) => {
        if (lookRef.current !== d || j?.erro) return;
        patch({
          street: String(j.logradouro || ''),
          district: String(j.bairro || ''),
          city: String(j.localidade || ''),
          state: String(j.uf || '').toUpperCase(),
        });
      })
      .catch(() => { /* preenchimento manual */ })
      .finally(() => { if (lookRef.current === d) setLooking(false); });
  };

  const save = async () => {
    const d = digits(addr.zip);
    if (d.length !== 8) { setMsg('Informe um CEP com 8 dígitos.'); return; }
    setSaving(true);
    setMsg(null);
    try {
      const { data, error } = await sb.rpc('gestor_pdv_customer_address_set', {
        p_store: storeId, p_customer: customerId, p_address: addr,
      });
      if (error) throw new Error(error.message);
      setAddr(fromRpc(data));
      setEditing(false);
      onZipRef.current(d);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const line = [
    [addr.street, addr.number].filter(Boolean).join(', '),
    addr.district,
    addr.city && addr.state ? `${addr.city}/${addr.state}` : addr.city,
    addr.zip,
  ].filter(Boolean).join(' · ');

  if (loading) {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-xs text-[color:var(--sll-b-tx-400)]">
        <Loader2 size={13} className="animate-spin" /> Carregando endereço...
      </p>
    );
  }

  return (
    <div className="mt-2 space-y-2">
      {!editing ? (
        digits(addr.zip).length !== 8 ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 dark:border-amber-500/40 dark:bg-amber-500/10">
            <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
              <AlertTriangle size={14} className="shrink-0" />
              <span className="truncate">{msg ? `Falta endereço (${msg})` : 'Falta endereço'}</span>
            </p>
            <button type="button" onClick={() => setEditing(true)} className={sllBtnGhost + ' shrink-0 !py-1 !text-xs'}>Informar endereço</button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <p className="flex min-w-0 items-center gap-1.5 text-xs text-[color:var(--sll-b-tx-500)]">
              <MapPin size={13} className="shrink-0" />
              <span className="truncate">{line}</span>
            </p>
            <button type="button" onClick={() => setEditing(true)} className={sllBtnGhost + ' shrink-0'}>Editar</button>
          </div>
        )
      ) : (
        <>
          {digits(addr.zip).length !== 8 && (
            <p className="text-xs text-[color:var(--sll-b-tx-500)]">Cliente sem CEP. Informe para cotar o frete.</p>
          )}
          <div className="grid grid-cols-6 gap-2">
            <div className="col-span-2">
              <SllField label={looking ? 'CEP (buscando...)' : 'CEP'}>
                <input className={sllFieldCls} inputMode="numeric" placeholder="00000-000" value={addr.zip} onChange={(e) => onZipChange(e.target.value)} />
              </SllField>
            </div>
            <div className="col-span-4">
              <SllField label="Rua">
                <input className={sllFieldCls} value={addr.street} onChange={(e) => patch({ street: e.target.value })} />
              </SllField>
            </div>
            <div className="col-span-2">
              <SllField label="Número">
                <input className={sllFieldCls} value={addr.number} onChange={(e) => patch({ number: e.target.value })} />
              </SllField>
            </div>
            <div className="col-span-4">
              <SllField label="Complemento">
                <input className={sllFieldCls} value={addr.complement} onChange={(e) => patch({ complement: e.target.value })} />
              </SllField>
            </div>
            <div className="col-span-3">
              <SllField label="Bairro">
                <input className={sllFieldCls} value={addr.district} onChange={(e) => patch({ district: e.target.value })} />
              </SllField>
            </div>
            <div className="col-span-2">
              <SllField label="Cidade">
                <input className={sllFieldCls} value={addr.city} onChange={(e) => patch({ city: e.target.value })} />
              </SllField>
            </div>
            <div className="col-span-1">
              <SllField label="UF">
                <input className={sllFieldCls} maxLength={2} value={addr.state} onChange={(e) => patch({ state: e.target.value.toUpperCase() })} />
              </SllField>
            </div>
          </div>
          {msg && <p className="text-xs text-[color:var(--sll-b-tx-600)]">{msg}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={saving} onClick={() => void save()} className={sllBtnPrimary}>
              {saving && <Loader2 size={15} className="animate-spin" />}Salvar endereço
            </button>
            {!saving && (
              <button type="button" onClick={() => { setEditing(false); setMsg(null); }} className={sllBtnGhost}>Cancelar</button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
