import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Check, MessageCircle, RotateCcw, Save } from 'lucide-react';
import { cn } from '@/lib/utils';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import {
  ERR_EMOJI,
  getDefaultReverseTemplates,
  loadReverseTemplates,
  OK_EMOJI,
  openWhatsAppMessage,
  renderReverseTemplate,
  REVERSE_MESSAGE_TAGS,
  REVERSE_TEMPLATE_META,
  saveReverseTemplates,
  testPhoneStorageKey,
  WHATSAPP_QUICK_EMOJIS,
} from '../utils/reverseMessageTemplates';
import type { ReverseMessageTemplates, ReverseTemplateKey } from '../utils/reverseMessageTemplates';

type Props = { storeId: string; canEdit: boolean };

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';

export default function FreteReversoConfigCard({ storeId, canEdit }: Props) {
  const [templates, setTemplates] = useState<ReverseMessageTemplates>(() => getDefaultReverseTemplates());
  const [savedTemplates, setSavedTemplates] = useState<ReverseMessageTemplates>(() => getDefaultReverseTemplates());
  const [activeKey, setActiveKey] = useState<ReverseTemplateKey>('codigo_instrucoes');
  const [testPhone, setTestPhone] = useState('');
  const [savedJustNow, setSavedJustNow] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const loaded = loadReverseTemplates(storeId);
    setTemplates(loaded);
    setSavedTemplates(loaded);
    try {
      setTestPhone(localStorage.getItem(testPhoneStorageKey(storeId)) || '');
    } catch {
      setTestPhone('');
    }
  }, [storeId]);

  const dirty = JSON.stringify(templates) !== JSON.stringify(savedTemplates);
  const activeMeta = REVERSE_TEMPLATE_META.find((m) => m.key === activeKey) ?? REVERSE_TEMPLATE_META[0];

  const handleSave = () => {
    saveReverseTemplates(storeId, templates);
    try {
      localStorage.setItem(testPhoneStorageKey(storeId), testPhone.trim());
    } catch { /* sem storage */ }
    setSavedTemplates({ ...templates });
    setSavedJustNow(true);
    showSuccess('Mensagens de Trocas e Devoluções salvas.');
    setTimeout(() => setSavedJustNow(false), 2500);
  };

  const handleTestPhoneChange = (val: string) => {
    setTestPhone(val);
    try {
      localStorage.setItem(testPhoneStorageKey(storeId), val.trim());
    } catch { /* sem storage */ }
  };

  const handleSendTest = () => {
    const digits = testPhone.replace(/\D/g, '');
    if (digits.length < 10) {
      showError('Informe um número de WhatsApp de teste válido com DDD.');
      return;
    }
    const sample = renderReverseTemplate(templates[activeKey], {
      nome: 'Cliente Exemplo',
      pedido: '7069',
      protocolo: 'RMA-0001',
      tipo: 'troca',
      rastreio: 'AA123456789BR',
      servico: 'PAC Reverso',
      validade: '27/12/2026',
      prazo_texto: '*vence amanhã*',
      produtos: '- 1x Blusa Confort Verde Jade - G (blu-confort-vd-g)\n- 1x Calça Confort Verde Jade - G (cal-confort-vd-g)',
      resultado_conferencia: `${OK_EMOJI} 1x Blusa Confort Verde Jade - G — Entrega OK (seguirá para troca)\n${ERR_EMOJI} 1x Calça Confort Verde Jade - G — Avariado (manchada)`,
      resumo_conferencia: 'Vamos manter você informado(a) sobre o envio das peças da sua troca que estão com Entrega OK.\nAs peças marcadas como avariadas não puderam seguir para a troca; qualquer dúvida, estamos à disposição por aqui.',
    });
    openWhatsAppMessage(testPhone, sample);
  };

  const insertAtCursor = (snippet: string) => {
    if (!canEdit) return;
    const el = textareaRef.current;
    const prevScrollTop = el?.scrollTop ?? 0;
    const start = el?.selectionStart ?? null;
    const end = el?.selectionEnd ?? null;

    setTemplates((prev) => {
      const current = prev[activeKey];
      if (!el || start === null || end === null) {
        const sep = current.endsWith(' ') || current.endsWith('\n') || !current ? '' : ' ';
        return { ...prev, [activeKey]: current + sep + snippet };
      }
      const next = current.slice(0, start) + snippet + current.slice(end);
      const pos = start + snippet.length;
      requestAnimationFrame(() => {
        el.focus({ preventScroll: true });
        el.setSelectionRange(pos, pos);
        el.scrollTop = prevScrollTop;
      });
      return { ...prev, [activeKey]: next };
    });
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
            Personalize as mensagens enviadas ao cliente pelo WhatsApp em cada etapa. Use <strong>*texto*</strong> para deixar em negrito no WhatsApp.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            className={sllFieldCls + ' !h-9 !w-44 text-xs'}
            placeholder="WhatsApp de teste (DDD+nº)"
            value={testPhone}
            onChange={(e) => handleTestPhoneChange(e.target.value)}
          />
          <button
            type="button"
            onClick={handleSendTest}
            className={sllBtnGhost + ' !h-9 !text-xs'}
            title="Enviar esta mensagem com dados de exemplo para o WhatsApp de teste"
          >
            <MessageCircle size={15} className="text-emerald-600" />
            Enviar teste
          </button>
          {canEdit && (
            <button
              type="button"
              disabled={!dirty && !savedJustNow}
              onClick={handleSave}
              className={sllBtnPrimary + ' !h-9'}
            >
              {savedJustNow ? <Check size={15} /> : <Save size={15} />}
              {savedJustNow ? 'Salvo' : 'Salvar'}
            </button>
          )}
        </div>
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

      <div className="mt-3 space-y-2.5 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3">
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

        {/* Barra rápida de emojis */}
        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-[11px] font-semibold text-[color:var(--sll-b-tx-300)]">Emojis:</span>
          {WHATSAPP_QUICK_EMOJIS.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={!canEdit}
              title={item.label}
              onClick={() => insertAtCursor(item.emoji)}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] text-sm transition hover:border-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {item.emoji}
            </button>
          ))}
        </div>

        <textarea
          ref={textareaRef}
          rows={7}
          disabled={!canEdit}
          className={sllFieldCls + ' !h-auto py-2 font-mono text-xs leading-relaxed'}
          value={templates[activeKey]}
          onChange={(e) => setTemplates((prev) => ({ ...prev, [activeKey]: e.target.value }))}
        />

        <div className="space-y-1.5 pt-1">
          <p className="text-[11px] font-semibold text-[color:var(--sll-b-tx-300)]">
            Tags dinâmicas (clique para inserir onde o cursor estiver):
          </p>
          <div className="flex flex-wrap gap-1.5">
            {REVERSE_MESSAGE_TAGS.map((t) => (
              <button
                key={t.tag}
                type="button"
                disabled={!canEdit}
                onClick={() => insertAtCursor(t.tag)}
                title={t.label}
                className="cursor-pointer rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-2 py-0.5 text-[11px] font-mono text-[color:var(--sll-b-brand)] transition hover:border-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t.tag} <span className="font-sans text-[10px] text-[color:var(--sll-b-tx-400)]">({t.label})</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}