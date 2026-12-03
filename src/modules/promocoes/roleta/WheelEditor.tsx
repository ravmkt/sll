import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Plus, Save, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  COUPON_TYPES, FREQUENCY_LABEL, PRIZE_TYPE_LABEL, STATUS_LABEL, getWheel, saveWheel, sumChance, validateWheel,
  type DisplayConfig, type DisplayFrequency, type DisplayPagesMode, type FieldMode, type Prize, type WidgetPosition, type PrizeType, type Wheel, type WheelStatus,
} from './roletaService';
import { AccordionGroup, Button, Input, Label, Section } from './roletaUi';
import { TEMPLATES, type TemplateKey, type WheelStyle } from './templates';
import { DeviceToggle, RoletaPopupPreview, type Device } from './RoletaPopupPreview';

type Tab = 'premios' | 'visual' | 'captura' | 'exibicao';
const TABS: { id: Tab; label: string }[] = [
  { id: 'premios', label: 'Prêmios' },
  { id: 'visual', label: 'Visual' },
  { id: 'captura', label: 'Captura' },
  { id: 'exibicao', label: 'Exibição' },
];
const FIELD = 'h-10 w-full rounded-lg border bg-[color:var(--sll-b-input-bg)] px-3 text-sm text-[color:var(--sll-b-tx-900)]';

interface Props { wheelId: string; storeId: string; onBack: () => void }

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-lg border bg-[color:var(--sll-b-input-bg)] px-3 py-2 text-sm text-[color:var(--sll-b-tx-900)]">
      <span>{label}</span>
      <span className="relative flex items-center gap-2">
        <span className="font-mono text-xs uppercase text-[color:var(--sll-b-tx-500)]">{value}</span>
        <span className="h-7 w-7 rounded-md border shadow-sm" style={{ background: value }} />
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </span>
    </label>
  );
}

export function WheelEditor({ wheelId, storeId, onBack }: Props) {
  const [wheel, setWheel] = useState<Wheel | null>(null);
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [tab, setTab] = useState<Tab>('premios');
  const [device, setDevice] = useState<Device>('mobile');
  const [saving, setSaving] = useState(false);
  const [kwText, setKwText] = useState('');

  useEffect(() => {
    let alive = true;
    getWheel(wheelId, storeId)
      .then((r) => { if (alive) { setWheel(r.wheel); setPrizes(r.prizes); setKwText(r.wheel.display.page_keywords.join(', ')); } })
      .catch((err) => { console.error(err); toast.error('Erro ao carregar a roleta.'); });
    return () => { alive = false; };
  }, [wheelId, storeId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onBack(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);

  const check = useMemo(() => (wheel ? validateWheel(wheel, prizes) : null), [wheel, prizes]);

  if (!wheel || !check) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
        <div className="rounded-2xl border bg-[color:var(--sll-b-bg-0)] px-8 py-6 text-[color:var(--sll-b-tx-500)] shadow-2xl">Carregando...</div>
      </div>
    );
  }

  const setStyle = (patch: Partial<WheelStyle>) => setWheel({ ...wheel, style: { ...wheel.style, ...patch } });
  const setCapture = (patch: Partial<Wheel['capture']>) => setWheel({ ...wheel, capture: { ...wheel.capture, ...patch } });
  const setDisplay = (patch: Partial<DisplayConfig>) => setWheel({ ...wheel, display: { ...wheel.display, ...patch } });
  const setKeywords = (text: string) => {
    setKwText(text);
    setDisplay({ page_keywords: text.split(/[,\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean) });
  };
  const updatePrize = (id: string, patch: Partial<Prize>) => setPrizes((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const intOrNull = (v: string): number | null => (v === '' ? null : Number(v));
  const pickTemplate = (key: TemplateKey) => setWheel({ ...wheel, template_key: key, style: { ...TEMPLATES[key].style } });

  const addPrize = () =>
    setPrizes((prev) => [...prev, {
      id: crypto.randomUUID(), store_id: storeId, wheel_id: wheel.id, label: 'Novo prêmio', prize_type: 'no_prize',
      chance: 0, color: null, coupon_code: null, coupon_valid_days: null, stock_total: null, position: prev.length,
    }]);

  const handleSave = async () => {
    if (check.blocking.length) { toast.error(check.blocking[0]); return; }
    if (wheel.status === 'active' && check.publish.length) { toast.error(check.publish[0]); return; }
    setSaving(true);
    try { await saveWheel(wheel, prizes); toast.success('Roleta salva.'); onBack(); }
    catch (err) { console.error(err); toast.error('Erro ao salvar a roleta.'); }
    finally { setSaving(false); }
  };

  const handleTest = () => {
    toast.info('O teste usa a versão salva. Salve antes para ver as mudanças.');
    window.open(`/roleta-teste/${wheel.id}`, '_blank', 'noopener');
  };

  const s = wheel.style;
  const d = wheel.display;
  const total = sumChance(prizes);
  const diff = Math.round((100 - total) * 100) / 100;
  const pending = [...check.blocking, ...check.publish];
  const alertMsg = total !== 100 ? `Chances somam ${total}%: ${diff > 0 ? `faltam ${diff}%` : `passou ${-diff}%`}.` : pending[0] ?? null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" className="sll-modal-scope relative flex h-[95vh] w-[95vw] max-w-[1500px] flex-col overflow-hidden rounded-2xl border bg-[color:var(--sll-b-bg-0)] shadow-2xl">
        {/* HEADER */}
        <div className="flex items-center justify-between gap-3 px-6 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <Input className="h-10 w-[320px] max-w-full text-base font-bold" maxLength={60} placeholder="Nome da roleta"
              value={wheel.name} onChange={(e) => setWheel({ ...wheel, name: e.target.value })} />
            <select className={FIELD + ' w-[160px]'} value={wheel.status} onChange={(e) => setWheel({ ...wheel, status: e.target.value as WheelStatus })}>
              {(Object.keys(STATUS_LABEL) as WheelStatus[]).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}
            </select>
          </div>
          <button type="button" onClick={onBack} aria-label="Fechar" className="cursor-pointer text-[color:var(--sll-b-tx-500)] hover:text-[color:var(--sll-b-tx-900)]"><X size={24} /></button>
        </div>

        {/* ABAS */}
        <div className="flex items-center gap-2 overflow-x-auto border-b px-6 pb-4">
          {TABS.map((t) => (
            <button key={t.id} type="button" onClick={() => setTab(t.id)}
              className={'cursor-pointer whitespace-nowrap rounded-lg px-4 py-2 text-sm font-bold transition-colors ' +
                (tab === t.id ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm' : 'bg-[color:var(--sll-b-bg-100)] text-[color:var(--sll-b-tx-500)] hover:text-[color:var(--sll-b-tx-900)]')}>
              {t.label}
            </button>
          ))}
        </div>

        {/* CENTRO */}
        <div className="flex flex-1 overflow-hidden bg-[color:var(--sll-b-bg-50)]">
          {/* ESQUERDA: configurações */}
          <AccordionGroup key={tab} className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto border-r bg-[color:var(--sll-b-bg-0)] p-6 lg:w-[450px]">
            {tab === 'premios' && (
              <>
                {total === 100 ? (
                  <div className="flex items-center gap-2 rounded-lg border bg-[color:var(--sll-b-bg-50)] px-3 py-2 text-sm text-[color:var(--sll-b-tx-500)]">
                    <CheckCircle2 className="h-4 w-4 text-[color:var(--sll-b-brand)]" /> Soma das chances: 100%
                  </div>
                ) : (
                  <div role="alert" className="flex items-center gap-2 rounded-lg border-2 border-[color:var(--sll-danger)] bg-[color:color-mix(in_srgb,var(--sll-danger)_10%,transparent)] px-3 py-2 text-sm font-semibold text-[color:var(--sll-danger)]">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Soma das chances: {total}%. {diff > 0 ? `Faltam ${diff}%` : `Passou ${-diff}%`} para fechar 100%.
                  </div>
                )}
                {prizes.map((p, i) => (
                  <div key={p.id} className="space-y-3 rounded-xl border bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
                    <div className="grid gap-1.5"><Label>Prêmio {i + 1}</Label><Input value={p.label} onChange={(e) => updatePrize(p.id, { label: e.target.value })} /></div>
                    <div className="grid grid-cols-[1fr_100px_auto] items-end gap-3">
                      <div className="grid gap-1.5">
                        <Label>Tipo</Label>
                        <select className={FIELD} value={p.prize_type} onChange={(e) => updatePrize(p.id, { prize_type: e.target.value as PrizeType })}>
                          {(Object.keys(PRIZE_TYPE_LABEL) as PrizeType[]).map((k) => <option key={k} value={k}>{PRIZE_TYPE_LABEL[k]}</option>)}
                        </select>
                      </div>
                      <div className="grid gap-1.5"><Label>Chance (%)</Label><Input type="number" min={0} max={100} step="0.01" value={p.chance} onChange={(e) => updatePrize(p.id, { chance: Number(e.target.value) })} /></div>
                      <Button type="button" variant="outline" size="icon" title="Remover" disabled={prizes.length <= 2} onClick={() => setPrizes((prev) => prev.filter((x) => x.id !== p.id))}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                    {COUPON_TYPES.includes(p.prize_type) && (
                      <div className="grid grid-cols-2 gap-3 rounded-lg bg-[color:var(--sll-b-bg-50)] p-3">
                        <div className="col-span-2 grid gap-1.5"><Label>Código do cupom</Label><Input value={p.coupon_code ?? ''} placeholder="GIRO10" onChange={(e) => updatePrize(p.id, { coupon_code: e.target.value.toUpperCase() })} /></div>
                        <div className="grid gap-1.5"><Label>Validade (dias)</Label><Input type="number" min={1} value={p.coupon_valid_days ?? ''} onChange={(e) => updatePrize(p.id, { coupon_valid_days: intOrNull(e.target.value) })} /></div>
                        <div className="grid gap-1.5"><Label>Estoque (vazio = ilimitado)</Label><Input type="number" min={0} value={p.stock_total ?? ''} onChange={(e) => updatePrize(p.id, { stock_total: intOrNull(e.target.value) })} /></div>
                      </div>
                    )}
                  </div>
                ))}
                <Button type="button" variant="outline" disabled={prizes.length >= 12} onClick={addPrize}><Plus className="mr-2 h-4 w-4" /> Adicionar prêmio</Button>
                <p className="text-xs text-[color:var(--sll-b-tx-500)]">O mesmo código precisa estar cadastrado na plataforma da loja, com a mesma regra de desconto.</p>
              </>
            )}

            {tab === 'visual' && (
              <>
                <Section title="Template" hint="Trocar o template restaura as cores e os textos dele.">
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(TEMPLATES) as TemplateKey[]).map((k) => (
                      <button key={k} type="button" onClick={() => pickTemplate(k)}
                        className={'cursor-pointer rounded-lg border px-4 py-2 text-sm font-semibold ' +
                          (wheel.template_key === k ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white' : 'bg-[color:var(--sll-b-input-bg)] text-[color:var(--sll-b-tx-900)]')}>
                        {TEMPLATES[k].name}
                      </button>
                    ))}
                  </div>
                </Section>
                <Section title="Cores das fatias" hint="Repetem em ciclo.">
                  <div className="flex flex-wrap items-center gap-3">
                    {s.palette.map((c, i) => (
                      <div key={i} className="flex items-center gap-1 rounded-lg border bg-[color:var(--sll-b-input-bg)] p-1">
                        <span className="relative h-7 w-9 overflow-hidden rounded-md border" style={{ background: c }}>
                          <input type="color" value={c} className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                            onChange={(e) => setStyle({ palette: s.palette.map((x, j) => (j === i ? e.target.value : x)) })} />
                        </span>
                        <button type="button" disabled={s.palette.length <= 2} title="Remover cor" className="p-1 text-[color:var(--sll-b-tx-500)] disabled:opacity-40"
                          onClick={() => setStyle({ palette: s.palette.filter((_, j) => j !== i) })}><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    ))}
                    <Button type="button" variant="outline" size="sm" disabled={s.palette.length >= 8} onClick={() => setStyle({ palette: [...s.palette, s.palette[s.palette.length - 1] ?? s.bg] })}><Plus className="h-4 w-4" /></Button>
                  </div>
                </Section>
                <Section title="Cores do popup e da roleta" defaultOpen={false}>
                  <div className="grid gap-2">
                    <ColorField label="Fundo do popup" value={s.bg} onChange={(v) => setStyle({ bg: v })} />
                    <ColorField label="Texto do popup" value={s.popup_text} onChange={(v) => setStyle({ popup_text: v })} />
                    <ColorField label="Borda da roleta" value={s.border} onChange={(v) => setStyle({ border: v })} />
                    <ColorField label="Ponteiro" value={s.pointer} onChange={(v) => setStyle({ pointer: v })} />
                    <ColorField label="Texto das fatias" value={s.label_color} onChange={(v) => setStyle({ label_color: v })} />
                    <ColorField label="Fundo do botão" value={s.button_bg} onChange={(v) => setStyle({ button_bg: v })} />
                    <ColorField label="Texto do botão" value={s.button_fg} onChange={(v) => setStyle({ button_fg: v })} />
                  </div>
                </Section>
                <Section title="Textos" defaultOpen={false}>
                  <div className="grid gap-1.5"><Label>Título</Label><Input value={s.title} onChange={(e) => setStyle({ title: e.target.value })} /></div>
                  <div className="grid gap-1.5"><Label>Subtítulo</Label><Input value={s.subtitle} onChange={(e) => setStyle({ subtitle: e.target.value })} /></div>
                  <div className="grid gap-1.5"><Label>Texto do botão</Label><Input value={s.button_text} onChange={(e) => setStyle({ button_text: e.target.value })} /></div>
                </Section>
              </>
            )}

            {tab === 'captura' && (
              <div className="rounded-xl border bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
                <label className="flex cursor-pointer items-start gap-3 text-sm text-[color:var(--sll-b-tx-900)]">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                    checked={wheel.capture.enabled !== false} onChange={(e) => setCapture({ enabled: e.target.checked })} />
                  <span>
                    <span className="block font-bold">Capturar contatos antes de girar</span>
                    <span className="block text-xs text-[color:var(--sll-b-tx-500)]">Desmarcado, o visitante gira direto, sem formulário e sem virar lead. Cada navegador gira uma vez por roleta.</span>
                  </span>
                </label>
              </div>
            )}
            {tab === 'captura' && wheel.capture.enabled !== false && (
              <>
                <Section title="Campos do formulário" hint="É preciso pedir e-mail ou WhatsApp.">
                  <div className="grid grid-cols-3 gap-3">
                    {(['name', 'email', 'whatsapp'] as const).map((f) => (
                      <div key={f} className="grid gap-1.5">
                        <Label>{f === 'name' ? 'Nome' : f === 'email' ? 'E-mail' : 'WhatsApp'}</Label>
                        <select className={FIELD} value={wheel.capture[f]} onChange={(e) => setCapture({ [f]: e.target.value as FieldMode })}>
                          <option value="required">Obrigatório</option>
                          <option value="optional">Opcional</option>
                          <option value="off">Não pedir</option>
                        </select>
                      </div>
                    ))}
                  </div>
                </Section>
                <Section title="Consentimento (LGPD)">
                  <textarea className="min-h-[80px] w-full rounded-lg border bg-[color:var(--sll-b-input-bg)] p-3 text-sm text-[color:var(--sll-b-tx-900)]"
                    value={wheel.capture.consent_text} onChange={(e) => setCapture({ consent_text: e.target.value })} />
                  <p className="text-xs text-[color:var(--sll-b-tx-500)]">Os contatos vão para a lista única de Leads do Hub, com a tag <strong>roleta</strong>.</p>
                </Section>
              </>
            )}
            {tab === 'exibicao' && (
              <>
                <Section title="Atraso e frequência" hint="Quando o popup aparece para o visitante.">
                  <div className="grid gap-1.5">
                    <Label>Atraso para aparecer (segundos, 0 a 600)</Label>
                    <Input type="number" min={0} max={600} step={1} value={d.delay_seconds}
                      onChange={(e) => setDisplay({ delay_seconds: Math.min(600, Math.max(0, Math.floor(Number(e.target.value) || 0))) })} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label>Frequência</Label>
                    <select className={FIELD} value={d.frequency} onChange={(e) => setDisplay({ frequency: e.target.value as DisplayFrequency })}>
                      {(Object.keys(FREQUENCY_LABEL) as DisplayFrequency[]).map((k) => <option key={k} value={k}>{FREQUENCY_LABEL[k]}</option>)}
                    </select>
                  </div>
                </Section>

                <Section title="Páginas" hint="Em quais páginas da loja a roleta pode aparecer.">
                  <div className="grid gap-1.5">
                    <Label>Exibir em</Label>
                    <select className={FIELD} value={d.pages_mode} onChange={(e) => setDisplay({ pages_mode: e.target.value as DisplayPagesMode })}>
                      <option value="all">Todas as páginas</option>
                      <option value="contains">Somente páginas que contenham as palavras</option>
                    </select>
                  </div>
                  {d.pages_mode === 'contains' && (
                    <div className="grid gap-1.5">
                      <Label>Palavras na URL (separe por vírgula)</Label>
                      <Input value={kwText} placeholder="ex.: produto, colecao, oferta" onChange={(e) => setKeywords(e.target.value)} />
                      {d.page_keywords.length === 0 ? (
                        <p className="text-xs font-semibold text-[color:var(--sll-danger)]">Informe ao menos uma palavra para poder salvar.</p>
                      ) : (
                        <p className="text-xs text-[color:var(--sll-b-tx-500)]">A roleta aparece quando o endereço da página contém qualquer uma delas.</p>
                      )}
                    </div>
                  )}
                </Section>

                <Section title="Widget flutuante" hint="Botão fixo no canto da tela para reabrir a roleta.">
                  <label className="flex cursor-pointer items-center gap-3 text-sm text-[color:var(--sll-b-tx-900)]">
                    <input type="checkbox" className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]" checked={d.widget_enabled}
                      onChange={(e) => setDisplay({ widget_enabled: e.target.checked })} />
                    Mostrar widget flutuante
                  </label>
                  {d.widget_enabled && (
                    <div className="grid gap-1.5">
                      <Label>Posição</Label>
                      <div className="grid grid-cols-2 gap-2">
                        {([['bottom-left', 'Canto esquerdo'], ['bottom-right', 'Canto direito']] as [WidgetPosition, string][]).map(([k, lbl]) => (
                          <button key={k} type="button" onClick={() => setDisplay({ widget_position: k })}
                            className={'cursor-pointer rounded-lg border px-4 py-2 text-sm font-semibold ' +
                              (d.widget_position === k ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white' : 'bg-[color:var(--sll-b-input-bg)] text-[color:var(--sll-b-tx-900)]')}>
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </Section>
              </>
            )}          </AccordionGroup>

          {/* DIREITA: prévia */}
          <div className="hidden flex-1 flex-col items-center gap-4 overflow-y-auto p-6 lg:flex">
            <DeviceToggle value={device} onChange={setDevice} />
            <RoletaPopupPreview style={s} labels={prizes.map((p) => p.label)} device={device} />
          </div>
        </div>

        {/* FOOTER */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t bg-[color:var(--sll-b-bg-0)] px-6 py-4">
          {alertMsg ? (
            <div role="alert" className="flex items-center gap-2 rounded-full border-2 border-[color:var(--sll-danger)] bg-[color:color-mix(in_srgb,var(--sll-danger)_10%,transparent)] px-4 py-2 text-sm font-semibold text-[color:var(--sll-danger)]">
              <AlertTriangle className="h-4 w-4 shrink-0" /> {alertMsg}
            </div>
          ) : (
            <div className="hidden items-center gap-2 rounded-full border bg-[color:var(--sll-b-bg-50)] px-4 py-2 text-sm text-[color:var(--sll-b-tx-500)] lg:flex">
              <CheckCircle2 className="h-4 w-4 text-[color:var(--sll-b-brand)]" />
              <span>Prévia meramente visual. Use <strong>Testar</strong> para girar a roleta.</span>
            </div>
          )}
          <div className="ml-auto flex items-center gap-3">
            <Button type="button" variant="outline" onClick={handleTest}><ExternalLink className="mr-2 h-4 w-4" /> Testar</Button>
            <Button type="button" variant="outline" onClick={onBack}>Fechar</Button>
            <Button type="button" disabled={saving} onClick={() => void handleSave()} className="bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]">
              <Save className="mr-2 h-4 w-4" /> {saving ? 'Salvando...' : 'Salvar'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}