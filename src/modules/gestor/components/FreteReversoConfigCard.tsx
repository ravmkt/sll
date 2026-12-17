import { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, RotateCcw, Save } from 'lucide-react';
import { cn } from '@/lib/utils';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showSuccess } from '@/utils/toast';
import {
  getDefaultReverseTemplates,
  loadReverseTemplates,
  obsStorageKey,
  REVERSE_MESSAGE_TAGS,
  REVERSE_TEMPLATE_META,
  saveReverseTemplates,
} from '../utils/reverseMessageTemplates';
import type { ReverseMessageTemplates, ReverseTemplateKey } from '../utils/reverseMessageTemplates';

type Props = { storeId: string; canEdit: boolean };

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';

export default function FreteReversoConfigCard({ storeId, canEdit }: Props) {
  const [obs, setObs] = useState('');
  const [savedObs, setSavedObs] = useState('');
  const [templates, setTemplates] = useState<ReverseMessageTemplates>(() => getDefaultReverseTemplates());
  const [savedTemplates, setSavedTemplates] = useState<ReverseMessageTemplates>(() => getDefaultReverseTemplates());
  const [activeKey, setActiveKey] = useState<ReverseTemplateKey>('codigo_instrucoes');
  const [savedJustNow, setSavedJustNow] = useState(false);

  useEffect(() => {
    try {
      const val = localStorage.getItem(obsStorageKey(storeId)) || '';
      setObs(val);
      setSavedObs(val);
    } catch {
      setObs('');
      setSavedObs('');
    }
    const loaded = loadReverseTemplates(storeId);
    setTemplates(loaded);
    setSavedTemplates(loaded);
  }, [storeId]);

  const dirty = obs !== savedObs || JSON.stringify(templates) !== JSON.stringify(savedTemplates);
  const activeMeta = REVERSE_TEMPLATE_META.find((m) => m.key === activeKey) ?? REVERSE_TEMPLATE_META[0];

  const handleSave = () => {
    const cleanObs = obs.trim();
    try {
      localStorage.setItem(obsStorageKey(storeId), cleanObs);
    } catch {
      /* sem storage */
    }
    saveReverseTemplates(storeId, templates);
    setObs(cleanObs);
    setSavedObs(cleanObs);
    setSavedTemplates({ ...templates });
    setSavedJustNow(true);
    showSuccess('Mensagens e instruções de Trocas e Devoluções salvas.');
    setTimeout(() => setSavedJustNow(false), 2500);
  };

  const insertTag = (tag: string) => {
    if (!canEdit) return;
    setTemplates((prev) => ({
      ...prev,
      [activeKey]: prev[activeKey] + (prev[activeKey].endsWith(' ') || prev[activeKey].endsWith('\n') || !prev[activeKey] ? '' : ' ') + tag,
    }));
  };

  const restoreDefault = () => {
    if (!canEdit) return;
    const defaults = getDefaultReverseTemplates();
    setTemplates((prev) => ({ ...prev, [activeKey]: defaults[activeKey] }));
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
            Personalize as mensagens enviadas ao cliente pelo WhatsApp em cada etapa e defina observações adicionais.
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

      {/* Abas por situação */}
      <div className="mt-4 flex flex-wrap gap-2">
        {REVERSE_TEMPLATE_META.map((m) => {
          const active = activeKey === m.key;
          return (
            <button
              key={m.key}
              type="button"
              onClick={() => setActiveKey(m.key)}
              className={cn(
                'cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition',
                active
                  ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                  : 'border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] text-[color:var(--sll-b-tx-200)] hover:border-[color:var(--sll-b-brand)]'
              )}
            >
              {m.label}
            </button>
          );
        })}
      </div>

      <div className="mt-3 space-y-2 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[color:var(--sll-b-tx-300)]">{activeMeta.description}</p>
          {canEdit && (
            <button
              type="button"
              onClick={restoreDefault}
              className={sllBtnGhost + ' !py-1 !text-xs'}
            >
              <RotateCcw size={13} /> Restaurar padrão
            </button>
          )}
        </div>

        <textarea
          rows={7}
          disabled={!canEdit}
          className={sllFieldCls + ' !h-auto py-2 font-mono text-xs leading-relaxed'}
          value={templates[activeKey]}
          onChange={(e) => setTemplates((prev) => ({ ...prev, [activeKey]: e.target.value }))}
        />

        <div className="space-y-1.5 pt-1">
          <p className="text-[11px] font-semibold text-[color:var(--sll-b-tx-300)]">
            Tags dinâmicas (clique para inserir na mensagem):
          </p>
          <div className="flex flex-wrap gap-1.5">
            {REVERSE_MESSAGE_TAGS.map((t) => (
              <button
                key={t.tag}
                type="button"
                disabled={!canEdit}
                onClick={() => insertTag(t.tag)}
                title={t.label}
                className="cursor-pointer rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-2 py-0.5 text-[11px] font-mono text-[color:var(--sll-b-brand)] transition hover:border-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t.tag} <span className="font-sans text-[10px] text-[color:var(--sll-b-tx-400)]">({t.label})</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Observações adicionais */}
      <div className="mt-4 space-y-1.5">
        <label className="sll-caption block font-medium text-[color:var(--sll-b-tx-200)]">
          Observações adicionais ({'{observacoes}'})
        </label>
        <textarea
          rows={3}
          disabled={!canEdit}
          className={sllFieldCls + ' !h-auto py-2'}
          placeholder="Ex.: O produto deve estar sem uso, com etiqueta fixada e acompanhado da nota fiscal ou declaração de conteúdo."
          value={obs}
          onChange={(e) => setObs(e.target.value)}
        />
      </div>
    </section>
  );
}