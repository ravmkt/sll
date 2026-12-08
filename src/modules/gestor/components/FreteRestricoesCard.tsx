import { useCallback, useEffect, useState } from 'react';
import { Loader2, ShieldAlert } from 'lucide-react';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { getShippingSettings, saveShippingSettings } from '../services/logisticaFrete';

type Props = { storeId: string; canEdit: boolean };

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';

export default function FreteRestricoesCard({ storeId, canEdit }: Props) {
  const [handlingDays, setHandlingDays] = useState('0');
  const [roundUp, setRoundUp] = useState(false);
  const [sortBy, setSortBy] = useState<'price' | 'days' | 'manual'>('price');
  const [editable, setEditable] = useState(canEdit);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = await getShippingSettings(storeId);
      setHandlingDays(String(s.handling_days));
      setRoundUp(s.round_up);
      setSortBy(s.sort_by);
      setEditable(canEdit && s.can_edit);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar restrições e regras gerais.');
    } finally {
      setLoading(false);
    }
  }, [storeId, canEdit]);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    const days = Number(handlingDays);
    if (!Number.isInteger(days) || days < 0 || days > 60) {
      showError('O prazo de manuseio deve ficar entre 0 e 60 dias.');
      return;
    }
    setSaving(true);
    try {
      await saveShippingSettings(storeId, { handling_days: days, round_up: roundUp, sort_by: sortBy });
      showSuccess('Restrições e regras de cotação salvas.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={cardCls}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ShieldAlert size={18} className="text-[color:var(--sll-b-brand)]" />
            <h3 className="sll-card-title">Restrições</h3>
          </div>
          <p className="sll-caption mt-1">
            Regras de prazo adicional de preparo, arredondamento e ordenação das cotações de frete.
          </p>
        </div>
        {editable && (
          <button type="button" disabled={saving || loading} onClick={() => void save()} className={sllBtnPrimary}>
            {saving && <Loader2 size={15} className="animate-spin" />}Salvar
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>
      ) : (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="sll-caption">Prazo adicional de manuseio / expedição (dias)</span>
            <input
              type="number"
              min={0}
              max={60}
              disabled={!editable}
              className={sllFieldCls}
              value={handlingDays}
              onChange={(e) => setHandlingDays(e.target.value)}
            />
          </label>

          <label className="block space-y-1">
            <span className="sll-caption">Ordenar opções na cotação por</span>
            <select
              disabled={!editable}
              className={sllFieldCls + ' cursor-pointer'}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'price' | 'days' | 'manual')}
            >
              <option value="price">Menor preço primeiro</option>
              <option value="days">Menor prazo de entrega</option>
              <option value="manual">Ordem de cadastro</option>
            </select>
          </label>

          <label className="flex items-center gap-2 text-sm text-[color:var(--sll-b-tx-200)] sm:col-span-2">
            <input
              type="checkbox"
              className={checkCls}
              disabled={!editable}
              checked={roundUp}
              onChange={(e) => setRoundUp(e.target.checked)}
            />
            Arredondar valores de frete cotados para cima (próximo real inteiro)
          </label>
        </div>
      )}
    </section>
  );
}