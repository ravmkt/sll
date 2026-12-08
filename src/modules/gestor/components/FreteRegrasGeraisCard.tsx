import { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from 'react';
import { Loader2, SlidersHorizontal } from 'lucide-react';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { showError } from '@/utils/toast';
import { getShippingSettings, saveShippingSettings } from '../services/logisticaFrete';
import type { SectionSaveHandle } from './PackageDefaultsCard';

type Props = { storeId: string; canEdit: boolean; onDirtyChange?: () => void };

const cardCls = 'flex h-full flex-col justify-between rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';

const FreteRegrasGeraisCard = forwardRef<SectionSaveHandle, Props>(function FreteRegrasGeraisCard(
  { storeId, canEdit, onDirtyChange },
  ref,
) {
  const [handlingDays, setHandlingDays] = useState('0');
  const [roundUp, setRoundUp] = useState(false);
  const [sortBy, setSortBy] = useState<'price' | 'days' | 'manual'>('price');
  const [baseStr, setBaseStr] = useState('');
  const [editable, setEditable] = useState(canEdit);
  const [loading, setLoading] = useState(true);

  const snapshot = useCallback(
    (days: string, rUp: boolean, sBy: string) => JSON.stringify({ days, rUp, sBy }),
    [],
  );

  const load = useCallback(async () => {
    try {
      const s = await getShippingSettings(storeId);
      const d = String(s.handling_days);
      setHandlingDays(d);
      setRoundUp(s.round_up);
      setSortBy(s.sort_by);
      setBaseStr(snapshot(d, s.round_up, s.sort_by));
      setEditable(canEdit && s.can_edit);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar regras de cotação.');
    } finally {
      setLoading(false);
    }
  }, [storeId, canEdit, snapshot]);

  useEffect(() => { void load(); }, [load]);

  const isDirty = () => !loading && editable && snapshot(handlingDays, roundUp, sortBy) !== baseStr;

  const save = async (): Promise<boolean> => {
    if (!isDirty()) return true;
    const days = Number(handlingDays);
    if (!Number.isInteger(days) || days < 0 || days > 60) {
      showError('Regras de cotação: o prazo de manuseio deve ficar entre 0 e 60 dias.');
      return false;
    }
    try {
      const latest = await getShippingSettings(storeId);
      await saveShippingSettings(storeId, {
        handling_days: days,
        round_up: roundUp,
        sort_by: sortBy,
        blocked_regions: latest.blocked_regions,
        blocked_states: latest.blocked_states,
        blocked_cep_ranges: latest.blocked_cep_ranges,
        block_message: latest.block_message,
      });
      setBaseStr(snapshot(String(days), roundUp, sortBy));
      return true;
    } catch (e) {
      showError((e as Error).message);
      return false;
    }
  };

  useImperativeHandle(ref, () => ({ isDirty, save }));

  return (
    <section className={cardCls}>
      <div>
        <div className="flex items-center gap-2">
          <SlidersHorizontal size={18} className="text-[color:var(--sll-b-brand)]" />
          <h3 className="sll-card-title">Regras de cotação</h3>
        </div>
        <p className="sll-caption mt-1">
          Prazo adicional de preparo, ordenação e arredondamento dos fretes cotados.
        </p>

        {loading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="sll-caption">Prazo adicional de manuseio / expedição (dias)</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  disabled={!editable}
                  className={sllFieldCls}
                  value={handlingDays}
                  onChange={(e) => {
                    setHandlingDays(e.target.value);
                    onDirtyChange?.();
                  }}
                />
              </label>

              <label className="block space-y-1">
                <span className="sll-caption">Ordenar opções na cotação por</span>
                <select
                  disabled={!editable}
                  className={sllFieldCls + ' cursor-pointer'}
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as 'price' | 'days' | 'manual');
                    onDirtyChange?.();
                  }}
                >
                  <option value="price">Menor preço primeiro</option>
                  <option value="days">Menor prazo de entrega</option>
                  <option value="manual">Ordem de cadastro</option>
                </select>
              </label>
            </div>

            <label className="flex cursor-pointer items-center gap-2 pt-1 text-sm text-[color:var(--sll-b-tx-200)]">
              <input
                type="checkbox"
                className={checkCls}
                disabled={!editable}
                checked={roundUp}
                onChange={(e) => {
                  setRoundUp(e.target.checked);
                  onDirtyChange?.();
                }}
              />
              Arredondar valores de frete cotados para cima (próximo real inteiro)
            </label>
          </div>
        )}
      </div>
    </section>
  );
});

export default FreteRegrasGeraisCard;