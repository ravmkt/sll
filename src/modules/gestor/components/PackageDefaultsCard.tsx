import { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from 'react';
import { Loader2, Package } from 'lucide-react';
import { sllBtnGhost } from '@/components/sll/SllModal';
import { showError } from '@/utils/toast';
import { getPackageDefaults, listProductsSemMedidas, savePackageDefaults } from '../services/freteQuote';
import type { SemMedidas } from '../services/freteQuote';

const cardCls = 'flex h-full flex-col justify-between rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const inputCls = 'w-full rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-sm text-[color:var(--sll-text)] disabled:opacity-60';

const toStr = (n: number) => String(n).replace('.', ',');
const toNum = (s: string) => Number(s.replace(',', '.'));

export type SectionSaveHandle = {
  isDirty: () => boolean;
  save: () => Promise<boolean>;
};

type Props = { storeId: string; canEdit: boolean; onDirtyChange?: () => void };

const PackageDefaultsCard = forwardRef<SectionSaveHandle, Props>(function PackageDefaultsCard(
  { storeId, canEdit, onDirtyChange },
  ref,
) {
  const [f, setF] = useState({ length_cm: '16', width_cm: '11', height_cm: '2', weight_kg: '0,3' });
  const [baseStr, setBaseStr] = useState('');
  const [editable, setEditable] = useState(canEdit);
  const [loading, setLoading] = useState(true);
  const [sem, setSem] = useState<SemMedidas | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const [d, s] = await Promise.all([getPackageDefaults(storeId), listProductsSemMedidas(storeId, 50)]);
      const init = {
        length_cm: toStr(d.length_cm),
        width_cm: toStr(d.width_cm),
        height_cm: toStr(d.height_cm),
        weight_kg: toStr(d.weight_kg),
      };
      setF(init);
      setBaseStr(JSON.stringify(init));
      setEditable(canEdit && d.can_edit);
      setSem(s);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar a embalagem padrão.');
    } finally {
      setLoading(false);
    }
  }, [storeId, canEdit]);

  useEffect(() => { void load(); }, [load]);

  const isDirty = () => !loading && editable && JSON.stringify(f) !== baseStr;

  const save = async (): Promise<boolean> => {
    if (!isDirty()) return true;
    const d = {
      length_cm: toNum(f.length_cm),
      width_cm: toNum(f.width_cm),
      height_cm: toNum(f.height_cm),
      weight_kg: toNum(f.weight_kg),
    };
    if (![d.length_cm, d.width_cm, d.height_cm, d.weight_kg].every((n) => Number.isFinite(n) && n > 0)) {
      showError('Embalagem padrão: informe comprimento, largura, altura e peso maiores que zero.');
      return false;
    }
    try {
      await savePackageDefaults(storeId, d);
      setBaseStr(JSON.stringify(f));
      return true;
    } catch (e) {
      showError((e as Error).message);
      return false;
    }
  };

  useImperativeHandle(ref, () => ({ isDirty, save }));

  const field = (key: keyof typeof f, label: string) => (
    <label className="block space-y-1">
      <span className="sll-caption">{label}</span>
      <input
        className={inputCls}
        inputMode="decimal"
        disabled={!editable}
        value={f[key]}
        onChange={(e) => {
          setF((p) => ({ ...p, [key]: e.target.value }));
          onDirtyChange?.();
        }}
      />
    </label>
  );

  return (
    <section className={cardCls}>
      <div>
        <div className="flex items-center gap-2">
          <Package size={18} className="text-[color:var(--sll-b-brand)]" />
          <h3 className="sll-card-title">Embalagem padrão</h3>
        </div>
        <p className="sll-caption mt-1">
          Usada na cotação de frete quando o produto não tem peso ou medidas cadastrados. O resultado vira uma estimativa.
        </p>

        {loading ? (
          <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {field('length_cm', 'Comprimento (cm)')}
              {field('width_cm', 'Largura (cm)')}
              {field('height_cm', 'Altura (cm)')}
              {field('weight_kg', 'Peso (kg)')}
            </div>

            {sem && sem.total > 0 && (
              <div className="mt-3 rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span><b>{sem.total}</b> produto(s) sem peso ou medidas completas. A cotação deles usa a embalagem padrão.</span>
                  <button type="button" className={sllBtnGhost} onClick={() => setOpen((v) => !v)}>
                    {open ? 'Ocultar lista' : 'Ver lista'}
                  </button>
                </div>
                {open && (
                  <ul className="mt-2 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5">
                    {sem.items.map((p) => <li key={p.id}>{p.name}</li>)}
                    {sem.total > sem.items.length && <li>e mais {sem.total - sem.items.length}...</li>}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
});

export default PackageDefaultsCard;