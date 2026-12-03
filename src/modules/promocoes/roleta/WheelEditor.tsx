import { NEW_SLICE_COLOR } from './templates';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  COUPON_TYPES, PRIZE_TYPE_LABEL, STATUS_LABEL, getWheel, saveWheel, sumChance, validateWheel,
  type FieldMode, type Prize, type PrizeType, type Wheel, type WheelStatus,
} from './roletaService';
import { TEMPLATES, type TemplateKey, type WheelStyle } from './templates';
import { WheelPreview } from './WheelPreview';

type Tab = 'premios' | 'visual' | 'captura';
const TABS: { id: Tab; label: string }[] = [
  { id: 'premios', label: 'Prêmios' },
  { id: 'visual', label: 'Visual' },
  { id: 'captura', label: 'Captura' },
];
const FIELD = 'h-10 w-full rounded-md border bg-background px-3 text-sm text-[color:var(--sll-p-text)]';

interface Props {
  wheelId: string;
  storeId: string;
  onBack: () => void;
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm text-[color:var(--sll-p-text)]">
      {label}
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-12 cursor-pointer rounded border bg-transparent" />
    </label>
  );
}

export function WheelEditor({ wheelId, storeId, onBack }: Props) {
  const [wheel, setWheel] = useState<Wheel | null>(null);
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [tab, setTab] = useState<Tab>('premios');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    getWheel(wheelId, storeId)
      .then((r) => { if (alive) { setWheel(r.wheel); setPrizes(r.prizes); } })
      .catch((err) => { console.error(err); toast.error('Erro ao carregar a roleta.'); });
    return () => { alive = false; };
  }, [wheelId, storeId]);

  const check = useMemo(() => (wheel ? validateWheel(wheel, prizes) : null), [wheel, prizes]);
  if (!wheel || !check) return <div className="p-6 text-muted-foreground">Carregando...</div>;

  const setStyle = (patch: Partial<WheelStyle>) => setWheel({ ...wheel, style: { ...wheel.style, ...patch } });
  const setCapture = (patch: Partial<Wheel['capture']>) => setWheel({ ...wheel, capture: { ...wheel.capture, ...patch } });
  const updatePrize = (id: string, patch: Partial<Prize>) =>
    setPrizes((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const intOrNull = (v: string): number | null => (v === '' ? null : Number(v));

  const addPrize = () =>
    setPrizes((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(), store_id: storeId, wheel_id: wheel.id, label: 'Novo prêmio', prize_type: 'no_prize',
        chance: 0, color: null, coupon_code: null, coupon_valid_days: null, stock_total: null, position: prev.length,
      },
    ]);

  const pickTemplate = (key: TemplateKey) =>
    setWheel({ ...wheel, template_key: key, style: { ...TEMPLATES[key].style } });

  const handleSave = async () => {
    if (check.blocking.length) { toast.error(check.blocking[0]); return; }
    if (wheel.status === 'active' && check.publish.length) { toast.error(check.publish[0]); return; }
    setSaving(true);
    try {
      await saveWheel(wheel, prizes);
      toast.success('Roleta salva.');
    } catch (err) {
      console.error(err);
      toast.error('Erro ao salvar a roleta.');
    } finally {
      setSaving(false);
    }
  };

  const s = wheel.style;
  const total = sumChance(prizes);

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="icon" onClick={onBack} title="Voltar"><ArrowLeft className="h-4 w-4" /></Button>
        <Input className="max-w-xs" value={wheel.name} onChange={(e) => setWheel({ ...wheel, name: e.target.value })} />
        <select className={FIELD + ' max-w-[160px]'} value={wheel.status} onChange={(e) => setWheel({ ...wheel, status: e.target.value as WheelStatus })}>
          {(Object.keys(STATUS_LABEL) as WheelStatus[]).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}
        </select>
        <Button
          type="button" disabled={saving} onClick={() => void handleSave()}
          className="ml-auto bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
        >
          <Save className="mr-2 h-4 w-4" /> {saving ? 'Salvando...' : 'Salvar'}
        </Button>
      </div>

      <div className="flex gap-1 border-b">
        {TABS.map((t) => (
          <button
            key={t.id} type="button" onClick={() => setTab(t.id)}
            className={
              '-mb-px border-b-2 px-4 py-2 text-sm font-medium ' +
              (tab === t.id ? 'border-[color:var(--sll-b-brand)] text-[color:var(--sll-b-brand)]' : 'border-transparent text-muted-foreground')
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-3">
          {tab === 'premios' && (
            <>
              {prizes.map((p, i) => (
                <Card key={p.id}>
                  <CardContent className="space-y-3 p-4">
                    <div className="grid items-end gap-3 sm:grid-cols-[1fr_150px_90px_auto]">
                      <div className="grid gap-1.5">
                        <Label>Prêmio {i + 1}</Label>
                        <Input value={p.label} onChange={(e) => updatePrize(p.id, { label: e.target.value })} />
                      </div>
                      <div className="grid gap-1.5">
                        <Label>Tipo</Label>
                        <select className={FIELD} value={p.prize_type} onChange={(e) => updatePrize(p.id, { prize_type: e.target.value as PrizeType })}>
                          {(Object.keys(PRIZE_TYPE_LABEL) as PrizeType[]).map((k) => <option key={k} value={k}>{PRIZE_TYPE_LABEL[k]}</option>)}
                        </select>
                      </div>
                      <div className="grid gap-1.5">
                        <Label>Chance (%)</Label>
                        <Input type="number" min={0} max={100} step="0.01" value={p.chance} onChange={(e) => updatePrize(p.id, { chance: Number(e.target.value) })} />
                      </div>
                      <Button type="button" variant="outline" size="icon" title="Remover" disabled={prizes.length <= 2}
                        onClick={() => setPrizes((prev) => prev.filter((x) => x.id !== p.id))}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    {COUPON_TYPES.includes(p.prize_type) && (
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="grid gap-1.5">
                          <Label>Código do cupom</Label>
                          <Input value={p.coupon_code ?? ''} placeholder="GIRO10" onChange={(e) => updatePrize(p.id, { coupon_code: e.target.value.toUpperCase() })} />
                        </div>
                        <div className="grid gap-1.5">
                          <Label>Validade (dias)</Label>
                          <Input type="number" min={1} value={p.coupon_valid_days ?? ''} onChange={(e) => updatePrize(p.id, { coupon_valid_days: intOrNull(e.target.value) })} />
                        </div>
                        <div className="grid gap-1.5">
                          <Label>Estoque (vazio = ilimitado)</Label>
                          <Input type="number" min={0} value={p.stock_total ?? ''} onChange={(e) => updatePrize(p.id, { stock_total: intOrNull(e.target.value) })} />
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
              <Button type="button" variant="outline" disabled={prizes.length >= 12} onClick={addPrize}>
                <Plus className="mr-2 h-4 w-4" /> Adicionar prêmio
              </Button>
              <p className={total === 100 ? 'text-sm text-muted-foreground' : 'text-sm text-destructive'}>
                Soma das chances: {total}% {total === 100 ? '' : '(precisa fechar em 100% para ativar)'}
              </p>
              <p className="text-xs text-muted-foreground">
                O mesmo código precisa estar cadastrado na plataforma da loja, com a mesma regra de desconto.
              </p>
            </>
          )}

          {tab === 'visual' && (
            <Card>
              <CardHeader><CardTitle className="text-[color:var(--sll-p-text)]">Template e cores</CardTitle></CardHeader>
              <CardContent className="space-y-5">
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(TEMPLATES) as TemplateKey[]).map((k) => (
                    <Button key={k} type="button" variant="outline" onClick={() => pickTemplate(k)}
                      className={wheel.template_key === k ? 'border-[color:var(--sll-b-brand)] text-[color:var(--sll-b-brand)]' : ''}>
                      {TEMPLATES[k].name}
                    </Button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">Trocar o template restaura as cores e os textos dele.</p>

                <div className="space-y-2">
                  <Label>Cores das fatias (repetem em ciclo)</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    {s.palette.map((c, i) => (
                      <div key={i} className="flex items-center gap-1">
                        <input type="color" value={c} className="h-8 w-10 cursor-pointer rounded border bg-transparent"
                          onChange={(e) => setStyle({ palette: s.palette.map((x, j) => (j === i ? e.target.value : x)) })} />
                        <Button type="button" variant="outline" size="icon" className="h-8 w-8" disabled={s.palette.length <= 2}
                          onClick={() => setStyle({ palette: s.palette.filter((_, j) => j !== i) })}>
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    ))}
                    <Button type="button" variant="outline" size="sm" disabled={s.palette.length >= 8}
                      onClick={() => setStyle({ palette: [...s.palette, NEW_SLICE_COLOR] })}>
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <ColorField label="Fundo do popup" value={s.bg} onChange={(v) => setStyle({ bg: v })} />
                  <ColorField label="Texto do popup" value={s.popup_text} onChange={(v) => setStyle({ popup_text: v })} />
                  <ColorField label="Borda da roleta" value={s.border} onChange={(v) => setStyle({ border: v })} />
                  <ColorField label="Ponteiro" value={s.pointer} onChange={(v) => setStyle({ pointer: v })} />
                  <ColorField label="Texto das fatias" value={s.label_color} onChange={(v) => setStyle({ label_color: v })} />
                  <ColorField label="Fundo do botão" value={s.button_bg} onChange={(v) => setStyle({ button_bg: v })} />
                  <ColorField label="Texto do botão" value={s.button_fg} onChange={(v) => setStyle({ button_fg: v })} />
                </div>

                <div className="grid gap-3">
                  <div className="grid gap-1.5"><Label>Título</Label><Input value={s.title} onChange={(e) => setStyle({ title: e.target.value })} /></div>
                  <div className="grid gap-1.5"><Label>Subtítulo</Label><Input value={s.subtitle} onChange={(e) => setStyle({ subtitle: e.target.value })} /></div>
                  <div className="grid gap-1.5"><Label>Texto do botão</Label><Input value={s.button_text} onChange={(e) => setStyle({ button_text: e.target.value })} /></div>
                </div>
              </CardContent>
            </Card>
          )}

          {tab === 'captura' && (
            <Card>
              <CardHeader><CardTitle className="text-[color:var(--sll-p-text)]">Captura de lead</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                {(['name', 'email', 'whatsapp'] as const).map((f) => (
                  <div key={f} className="grid gap-1.5 sm:max-w-xs">
                    <Label>{f === 'name' ? 'Nome' : f === 'email' ? 'E-mail' : 'WhatsApp'}</Label>
                    <select className={FIELD} value={wheel.capture[f]} onChange={(e) => setCapture({ [f]: e.target.value as FieldMode })}>
                      <option value="required">Obrigatório</option>
                      <option value="optional">Opcional</option>
                      <option value="off">Não pedir</option>
                    </select>
                  </div>
                ))}
                <div className="grid gap-1.5">
                  <Label>Texto de consentimento (LGPD)</Label>
                  <textarea className="min-h-[80px] w-full rounded-md border bg-background p-3 text-sm text-[color:var(--sll-p-text)]"
                    value={wheel.capture.consent_text} onChange={(e) => setCapture({ consent_text: e.target.value })} />
                </div>
                <p className="text-xs text-muted-foreground">
                  Os contatos vão para a lista única de Leads do Hub, com a tag <strong>roleta</strong>. É preciso pedir e-mail ou WhatsApp.
                </p>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-3 lg:sticky lg:top-4 lg:self-start">
          <div className="rounded-lg border p-4 text-center" style={{ background: s.bg, color: s.popup_text }}>
            <p className="text-lg font-bold">{s.title}</p>
            <p className="mb-3 text-sm opacity-80">{s.subtitle}</p>
            <div className="flex justify-center">
              <WheelPreview labels={prizes.map((p) => p.label)} style={s} />
            </div>
            <span className="mt-3 inline-block rounded-md px-5 py-2 text-sm font-semibold" style={{ background: s.button_bg, color: s.button_fg }}>
              {s.button_text}
            </span>
          </div>
          <div className="rounded-md border p-3 text-sm">
            <p className="mb-1 font-medium text-[color:var(--sll-p-text)]">Para ativar</p>
            {check.blocking.length + check.publish.length === 0 ? (
              <p className="text-muted-foreground">Tudo certo. Falta só o widget da loja (fase 3).</p>
            ) : (
              <ul className="list-disc space-y-1 pl-4 text-destructive">
                {[...check.blocking, ...check.publish].map((m) => <li key={m}>{m}</li>)}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}