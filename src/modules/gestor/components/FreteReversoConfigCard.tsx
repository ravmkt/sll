import { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, Save } from 'lucide-react';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnPrimary } from '@/components/sll/SllModal';
import { showSuccess } from '@/utils/toast';

type Props = { storeId: string; canEdit: boolean };

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const storageKey = (storeId: string) => `sll.gestor.reverse_obs.${storeId}`;

export default function FreteReversoConfigCard({ storeId, canEdit }: Props) {
  const [obs, setObs] = useState('');
  const [savedObs, setSavedObs] = useState('');
  const [savedJustNow, setSavedJustNow] = useState(false);

  useEffect(() => {
    try {
      const val = localStorage.getItem(storageKey(storeId)) || '';
      setObs(val);
      setSavedObs(val);
    } catch {
      setObs('');
      setSavedObs('');
    }
  }, [storeId]);

  const dirty = obs !== savedObs;

  const handleSave = () => {
    try {
      localStorage.setItem(storageKey(storeId), obs.trim());
    } catch {
      /* sem storage */
    }
    const clean = obs.trim();
    setObs(clean);
    setSavedObs(clean);
    setSavedJustNow(true);
    showSuccess('Instruções de Trocas e Devoluções salvas.');
    setTimeout(() => setSavedJustNow(false), 2500);
  };

  return (
    <section className={cardCls}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ArrowLeftRight size={18} className="text-[color:var(--sll-b-brand)]" />
            <h3 className="sll-card-title">Trocas e Devoluções (Frete Reverso)</h3>
          </div>
          <p className="sll-caption mt-1">
            Defina as instruções e observações adicionais que serão incluídas automaticamente na mensagem enviada ao cliente pelo WhatsApp.
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            disabled={!dirty && !savedJustNow}
            onClick={handleSave}
            className={sllBtnPrimary}
          >
            {savedJustNow ? <Check size={15} /> : <Save size={15} />}
            {savedJustNow ? 'Salvo' : 'Salvar'}
          </button>
        )}
      </div>

      <div className="mt-3 space-y-1.5">
        <label className="sll-caption block font-medium text-[color:var(--sll-b-tx-200)]">
          Observações adicionais e instruções para o cliente
        </label>
        <textarea
          rows={4}
          disabled={!canEdit}
          className={sllFieldCls + ' !h-auto py-2'}
          placeholder="Ex.: O produto deve estar sem uso, com etiqueta fixada e acompanhado da nota fiscal ou declaração de conteúdo. Prazo de análise: até 3 dias úteis após o recebimento."
          value={obs}
          onChange={(e) => setObs(e.target.value)}
        />
        <p className="text-[11px] text-[color:var(--sll-b-tx-400)]">
          Se deixar em branco, a mensagem enviará apenas os dados do pedido, os produtos a devolver e a instrução padrão de embalagem.
        </p>
      </div>
    </section>
  );
}
