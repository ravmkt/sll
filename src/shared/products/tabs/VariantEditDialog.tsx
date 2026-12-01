import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { showError, showSuccess } from '@/utils/toast';

const sb: any = supabase;

interface Props {
  variantId: string | null;
  label: string;
  onClose: () => void;
  onSaved?: () => void;
}

type Key = 'price' | 'weight_g' | 'width_cm' | 'height_cm' | 'length_cm' | 'image_url';
type NumKey = 'weight_g' | 'width_cm' | 'height_cm' | 'length_cm';
type Form = Record<Key, string> & { sale_price: string };
type Inherit = Record<Key, boolean>;

interface Parent {
  price: number | null;
  image: string | null;
  gallery: string[];
  weight_g: number | null;
  width_cm: number | null;
  height_cm: number | null;
  length_cm: number | null;
  origin: string | null;
}

const EMPTY: Form = { price: '', sale_price: '', weight_g: '', width_cm: '', height_cm: '', length_cm: '', image_url: '' };
const ALL: Inherit = { price: true, weight_g: true, width_cm: true, height_cm: true, length_cm: true, image_url: true };

const FIELDS: { key: NumKey; label: string; mode: 'numeric' | 'decimal' }[] = [
  { key: 'weight_g', label: 'Peso (g)', mode: 'numeric' },
  { key: 'width_cm', label: 'Largura (cm)', mode: 'decimal' },
  { key: 'height_cm', label: 'Altura (cm)', mode: 'decimal' },
  { key: 'length_cm', label: 'Comprimento (cm)', mode: 'decimal' },
];

const txt = (n: number | string | null | undefined) => (n == null || n === '' ? '' : String(n).replace('.', ','));
const parse = (s: string): number | null => {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : Number.NaN;
};
const numOrNull = (v: unknown): number | null => (v == null || v === '' ? null : Number(v));

export default function VariantEditDialog({ variantId, label, onClose, onSaved }: Props) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [parent, setParent] = useState<Parent | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [inh, setInh] = useState<Inherit>(ALL);

  useEffect(() => {
    if (!variantId) return;
    let alive = true;
    setLoading(true);
    (async () => {
      const v = await sb.from('product_variants')
        .select('product_id,price,price_inherit,sale_price,weight_g,width_cm,height_cm,length_cm,image_url')
        .eq('id', variantId).single();
      if (v.error) throw new Error(v.error.message);
      const p = await sb.from('products')
        .select('price,image_url,images,net_weight_kg,gross_weight_kg,width_cm,height_cm,depth_cm,origin')
        .eq('id', v.data.product_id).single();
      if (p.error) throw new Error(p.error.message);

      const kg = Number(p.data.gross_weight_kg) > 0 ? Number(p.data.gross_weight_kg) : Number(p.data.net_weight_kg) > 0 ? Number(p.data.net_weight_kg) : null;
      const gallery = Array.from(new Set([p.data.image_url, ...(Array.isArray(p.data.images) ? p.data.images : [])].filter((x: unknown): x is string => typeof x === 'string' && x.trim() !== '')));
      const par: Parent = {
        price: numOrNull(p.data.price),
        image: (p.data.image_url as string | null) || gallery[0] || null,
        gallery,
        weight_g: kg == null ? null : Math.round(kg * 1000),
        width_cm: numOrNull(p.data.width_cm),
        height_cm: numOrNull(p.data.height_cm),
        length_cm: numOrNull(p.data.depth_cm),
        origin: (p.data.origin as string | null) ?? null,
      };
      if (!alive) return;
      setParent(par);
      setForm({
        price: txt(v.data.price), sale_price: txt(v.data.sale_price),
        weight_g: txt(v.data.weight_g), width_cm: txt(v.data.width_cm), height_cm: txt(v.data.height_cm),
        length_cm: txt(v.data.length_cm), image_url: v.data.image_url ?? '',
      });
      setInh({
        price: !!v.data.price_inherit,
        weight_g: v.data.weight_g == null, width_cm: v.data.width_cm == null,
        height_cm: v.data.height_cm == null, length_cm: v.data.length_cm == null,
        image_url: !v.data.image_url,
      });
    })()
      .catch((e) => { console.error('[Variacao]', e); showError('Erro ao carregar a variação.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [variantId]);

  const locked = parent?.origin === 'yampi';
  const setF = (k: keyof Form, v: string) => setForm((p) => ({ ...p, [k]: v }));
  const parentText = (k: Key): string => {
    if (!parent) return '';
    return txt(k === 'image_url' ? parent.image : parent[k]);
  };
  const toggle = (k: Key, checked: boolean) => {
    if (!checked && !form[k]) setF(k, parentText(k));
    setInh((p) => ({ ...p, [k]: checked }));
  };
  const inheritAll = () => setInh({ ...ALL, price: locked ? false : true });

  async function save() {
    if (!variantId || !parent) return;
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

    for (const f of FIELDS) {
      if (inh[f.key]) { patch[f.key] = null; continue; }
      const n = parse(form[f.key]);
      if (n != null && (Number.isNaN(n) || n < 0)) { showError(`${f.label}: valor inválido.`); return; }
      patch[f.key] = n == null ? null : f.key === 'weight_g' ? Math.round(n) : n;
    }
    patch.image_url = inh.image_url ? null : form.image_url.trim() || null;

    if (!locked) {
      const sale = parse(form.sale_price);
      if (sale != null && (Number.isNaN(sale) || sale < 0)) { showError('Preço promocional inválido.'); return; }
      patch.sale_price = sale;
      patch.price_inherit = inh.price;
      if (inh.price) {
        patch.price = parent.price ?? 0;
      } else {
        const pr = parse(form.price);
        if (pr == null || Number.isNaN(pr) || pr < 0) { showError('Informe o preço da variação ou marque "Herdar do pai".'); return; }
        patch.price = pr;
      }
    }

    setSaving(true);
    try {
      const { error } = await sb.from('product_variants').update(patch).eq('id', variantId);
      if (error) throw new Error(error.message);
      showSuccess('Variação salva.');
      onSaved?.();
      onClose();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const field = (k: Key, text: string, mode: 'numeric' | 'decimal', readOnly = false) => (
    <div key={k}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label className="text-sm font-medium">{text}</label>
        {!readOnly && (
          <label className="flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-slate-500">
            <input type="checkbox" checked={inh[k]} onChange={(e) => toggle(k, e.target.checked)} className="accent-[color:var(--sll-b-brand)]" />
            Herdar do pai
          </label>
        )}
      </div>
      <Input
        value={readOnly ? form[k] : inh[k] ? parentText(k) : form[k]}
        inputMode={mode}
        disabled={readOnly || inh[k]}
        placeholder={inh[k] ? 'Pai sem valor' : ''}
        className="disabled:!bg-slate-100 disabled:!text-slate-500"
        onChange={(e) => setF(k, e.target.value)}
      />
      {!readOnly && inh[k] && <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Herdado do pai</p>}
    </div>
  );

  const preview = inh.image_url ? parent?.image : form.image_url.trim() || null;

  return (
    <Dialog open={!!variantId} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto bg-white text-slate-900 [&_input]:bg-white [&_input]:text-slate-900 [&_label]:text-slate-700">
        <DialogHeader><DialogTitle>Editar variação</DialogTitle></DialogHeader>
        <p className="-mt-2 truncate text-sm text-muted-foreground">{label}</p>

        {loading || !parent ? (
          <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-500">Marcado como <strong>Herdar do pai</strong>, o campo acompanha o produto principal. Desmarque só o que for diferente.</p>
              <Button type="button" variant="outline" className="shrink-0 rounded-xl text-xs" onClick={inheritAll}>Herdar tudo</Button>
            </div>

            <section className="space-y-3">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Foto</h4>
              <div className="flex items-start gap-3">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                  {preview ? <img src={preview} alt="" className="h-full w-full object-cover" /> : <span className="text-[10px] text-slate-400">Sem foto</span>}
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <label className="flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-slate-500">
                    <input type="checkbox" checked={inh.image_url} onChange={(e) => toggle('image_url', e.target.checked)} className="accent-[color:var(--sll-b-brand)]" />
                    Herdar do pai
                  </label>
                  <Input
                    value={inh.image_url ? '' : form.image_url}
                    disabled={inh.image_url}
                    placeholder={inh.image_url ? 'Usando a foto do produto principal' : 'Cole o link da foto'}
                    className="disabled:!bg-slate-100 disabled:!text-slate-500"
                    onChange={(e) => setF('image_url', e.target.value)}
                  />
                </div>
              </div>
              {parent.gallery.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {parent.gallery.map((u) => (
                    <button
                      key={u}
                      type="button"
                      title="Usar esta foto"
                      onClick={() => { setF('image_url', u); setInh((p) => ({ ...p, image_url: false })); }}
                      className={`h-14 w-14 cursor-pointer overflow-hidden rounded-lg border-2 ${!inh.image_url && form.image_url === u ? 'border-[color:var(--sll-b-brand)]' : 'border-transparent'}`}
                    >
                      <img src={u} alt="" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-3">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Preço</h4>
              {locked && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">Produto da Yampi: o preço vem da Yampi e é atualizado na sincronização.</p>}
              <div className="grid grid-cols-2 gap-3">
                {field('price', 'Preço (R$)', 'decimal', locked)}
                <div>
                  <label className="mb-1 block text-sm font-medium">Promocional (R$)</label>
                  <Input value={form.sale_price} inputMode="decimal" disabled={locked} className="disabled:!bg-slate-100 disabled:!text-slate-500" onChange={(e) => setF('sale_price', e.target.value)} />
                </div>
              </div>
            </section>

            <section className="space-y-3">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Peso e medidas da embalagem</h4>
              <div className="grid grid-cols-2 gap-3">
                {FIELDS.map((f) => field(f.key, f.label, f.mode))}
              </div>
            </section>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => void save()} disabled={saving || loading} className="bg-[color:var(--sll-b-brand)] font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)]">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}