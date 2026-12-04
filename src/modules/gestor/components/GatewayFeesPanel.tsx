import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { gatewayName, getGatewayFees, listGateways, saveGatewayFees } from '../services/financeiroGateways';
import type { GatewayFee, StoreGateway } from '../services/financeiroGateways';

interface Props { storeId: string | null; canEdit: boolean; maxN: number; reloadKey: number }
type FeeForm = { debit: string; credit: Record<number, string> };

const str = (n: number) => (n ? String(n).replace('.', ',') : '');
const num = (s: string) => { const t = s.trim().replace(',', '.'); return t === '' ? 0 : Number(t); };

function toForm(fees: GatewayFee[]): FeeForm {
  const credit: Record<number, string> = {};
  for (let n = 1; n <= 24; n++) credit[n] = str(fees.find((f) => f.method === 'credit' && f.installments === n)?.fee_pct ?? 0);
  return { debit: str(fees.find((f) => f.method === 'debit' && f.installments === 1)?.fee_pct ?? 0), credit };
}

export default function GatewayFeesPanel({ storeId, canEdit, maxN, reloadKey }: Props) {
  const [gws, setGws] = useState<StoreGateway[]>([]);
  const [sel, setSel] = useState('');
  const [base, setBase] = useState<FeeForm | null>(null);
  const [form, setForm] = useState<FeeForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const dirty = useMemo(() => !!form && !!base && JSON.stringify(form) !== JSON.stringify(base), [form, base]);

  useEffect(() => {
    if (!storeId) { setLoading(false); return; }
    let off = false;
    void listGateways(storeId)
      .then((l) => { if (off) return; setGws(l); setSel((cur) => (cur && l.some((g) => g.provider === cur) ? cur : l[0]?.provider ?? '')); })
      .catch((e: Error) => { if (!off) showError(e.message); })
      .finally(() => { if (!off) setLoading(false); });
    return () => { off = true; };
  }, [storeId, reloadKey]);

  const loadFees = useCallback(async () => {
    if (!storeId || !sel) { setBase(null); setForm(null); return; }
    try {
      const f = toForm(await getGatewayFees(storeId, sel));
      setBase(f); setForm(f);
    } catch (e) { showError((e as Error).message || 'Erro ao carregar as taxas.'); }
  }, [storeId, sel]);

  useEffect(() => { void loadFees(); }, [loadFees]);

  const changeGateway = (p: string) => {
    if (dirty && !window.confirm('Há taxas não salvas. Descartar e trocar de gateway?')) return;
    setSel(p);
  };

  const save = async () => {
    if (!storeId || !sel || !form) return;
    const fees: GatewayFee[] = [];
    const deb = num(form.debit);
    if (!Number.isFinite(deb) || deb < 0 || deb >= 100) { showError('A taxa do débito deve ficar entre 0 e 99,999.'); return; }
    fees.push({ method: 'debit', installments: 1, fee_pct: deb });
    for (let n = 1; n <= 24; n++) {
      const v = num(form.credit[n] ?? '');
      if (!Number.isFinite(v) || v < 0 || v >= 100) { showError(`A taxa do crédito em ${n}x deve ficar entre 0 e 99,999.`); return; }
      if (n <= maxN || v > 0) fees.push({ method: 'credit', installments: n, fee_pct: v });
    }
    setSaving(true);
    try {
      await saveGatewayFees(storeId, sel, fees);
      showSuccess(`Taxas de ${gatewayName(sel)} salvas.`);
      await loadFees();
    } catch (e) { showError((e as Error).message); }
    finally { setSaving(false); }
  };

  if (loading) return <Loader2 size={18} className="animate-spin text-[color:var(--sll-b-brand)]" />;
  if (gws.length === 0) return <p className="text-sm text-[color:var(--sll-b-tx-400)]">Cadastre um gateway na aba Integrações para informar as taxas dele.</p>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <SllField label="Gateway" className="w-56">
          <select className={sllFieldCls + ' cursor-pointer'} value={sel} onChange={(e) => changeGateway(e.target.value)}>
            {gws.map((g) => <option key={g.provider} value={g.provider}>{gatewayName(g.provider)}</option>)}
          </select>
        </SllField>
        {canEdit && (
          <div className="flex gap-2 pb-0.5">
            {dirty && <button type="button" disabled={saving} onClick={() => setForm(base)} className={sllBtnGhost}>Descartar</button>}
            <button type="button" disabled={!dirty || saving} onClick={() => void save()} className={sllBtnPrimary}>
              {saving && <Loader2 size={15} className="animate-spin" />}Salvar taxas
            </button>
          </div>
        )}
      </div>
      {form && (
        <>
          <div className="max-w-[12rem]">
            <SllField label="Débito (1x) %">
              <input className={sllFieldCls + ' text-center'} inputMode="decimal" disabled={!canEdit} placeholder="0" value={form.debit}
                onChange={(e) => setForm((f) => (f ? { ...f, debit: e.target.value } : f))} />
            </SllField>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {Array.from({ length: maxN }, (_, i) => i + 1).map((n) => (
              <SllField key={n} label={`Crédito ${n}x %`}>
                <input className={sllFieldCls + ' text-center'} inputMode="decimal" disabled={!canEdit} placeholder="0" value={form.credit[n] ?? ''}
                  onChange={(e) => setForm((f) => (f ? { ...f, credit: { ...f.credit, [n]: e.target.value } } : f))} />
              </SllField>
            ))}
            {maxN === 0 && <p className="col-span-full text-sm text-[color:var(--sll-b-tx-400)]">Informe o máximo de parcelas em Regras do parcelamento.</p>}
          </div>
        </>
      )}
    </div>
  );
}