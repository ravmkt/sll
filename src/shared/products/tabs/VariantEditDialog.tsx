import { useEffect, useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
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
      const own = (mine: unknown, fallback: number | null) => txt(mine == null || mine === '' ? fallback : (mine as number));
      const yampi = par.origin === 'yampi';
      setParent(par);
      setForm({
        price: yampi ? txt(v.data.price) : txt(v.data.price_inherit ? par.price : (v.data.price ?? par.price)),
        sale_price: txt(v.data.sale_price),
        weight_g: own(v.data.weight_g, par.weight_g),
        width_cm: own(v.data.width_cm, par.width_cm),
        height_cm: own(v.data.height_cm, par.height_cm),
        length_cm: own(v.data.length_cm, par.length_cm),
        image_url: (v.data.image_url as string | null) || par.image || '',
      });
    })()
      .catch((e) => { console.error('[Variacao]', e); showError('Erro ao carregar a variação.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [variantId]);

  const locked = parent?.origin === 'yampi';
  const setF = (k: keyof Form, v: string) => setForm((p) => ({ ...p, [k]: v }));
  const parentText = (k: Key): string => (parent ? txt(k === 'image_url' ? parent.image : parent[k]) : '');
  const custom = (k: Key): boolean => {
    if (!parent) return false;
    if (k === 'image_url') return form.image_url.trim() !== (parent.image ?? '');
    return parse(form[k]) !== parse(parentText(k));
  };

  const resetAll = () => {
    if (!parent) return;
    setForm((p) => ({
      ...p,
      price: locked ? p.price : txt(parent.price),
      weight_g: txt(parent.weight_g),
      width_cm: txt(parent.width_cm),
      height_cm: txt(parent.height_cm),
      length_cm: txt(parent.length_cm),
      image_url: parent.image ?? '',
    }));
  };

  async function save() {
    if (!variantId || !parent) return;
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

    for (const f of FIELDS) {
      const n = parse(form[f.key]);
      if (n != null && (Number.isNaN(n) || n < 0)) { showError(`${f.label}: valor inválido.`); return; }
      const val = n == null ? null : f.key === 'weight_g' ? Math.round(n) : n;
      patch[f.key] = val != null && val === parent[f.key] ? null : val;
    }
    const img = form.image_url.trim();
    patch.image_url = !img || img === (parent.image ?? '') ? null : img;

    if (!locked) {
      const sale = parse(form.sale_price);
      if (sale != null && (Number.isNaN(sale) || sale < 0)) { showError('Preço promocional inválido.'); return; }
      patch.sale_price = sale;
      const pr = parse(form.price);
      if (pr == null || Number.isNaN(pr) || pr < 0) { showError('Informe o preço da variação.'); return; }
      patch.price = pr;
      patch.price_inherit = parent.price != null && pr === parent.price;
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
          <span className={custom(k) ? 'text-[10px] font-bold uppercase tracking-wide text-[color:var(--sll-b-brand)]' : 'text-[10px] font-semibold uppercase tracking-wide text-slate-400'}>
            {custom(k) ? 'Personalizado' : 'Do SKU principal'}
          </span>
        )}
      </div>
      <Input
        value={form[k]}
        inputMode={mode}
        disabled={readOnly}
        placeholder="Sem valor no SKU principal"
        className="disabled:!bg-slate-100 disabled:!text-slate-500"
        onChange={(e) => setF(k, e.target.value)}
      />
    </div>
  );

  const preview = form.image_url.trim() || null;

  return (
    <Dialog open={!!variantId} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto bg-white text-slate-900 [&_input]:bg-white [&_input]:text-slate-900 [&_label]:text-slate-700">
        <DialogHeader><DialogTitle>Editar variação</DialogTitle></DialogHeader>
        <p className="-mt-2 truncate text-sm text-muted-foreground">{label}</p>

        {loading || !parent ? (
          <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="space-y-5">
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
              Os campos já vêm preenchidos com os dados do <strong>SKU principal</strong>. Altere só o que for diferente nesta variação e salve.
            </p>

            <section className="space-y-3">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Foto</h4>
              <div className="flex items-start gap-3">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                  {preview ? <img src={preview} alt="" className="h-full w-full object-cover" /> : <span className="text-[10px] text-slate-400">Sem foto</span>}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <span className={custom('image_url') ? 'text-[10px] font-bold uppercase tracking-wide text-[color:var(--sll-b-brand)]' : 'text-[10px] font-semibold uppercase tracking-wide text-slate-400'}>
                    {custom('image_url') ? 'Personalizado' : 'Do SKU principal'}
                  </span>
                  <Input value={form.image_url} placeholder="Cole o link da foto" onChange={(e) => setF('image_url', e.target.value)} />
                </div>
              </div>
              {parent.gallery.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {parent.gallery.map((u) => (
                    <button
                      key={u}
                      type="button"
                      title="Usar esta foto"
                      onClick={() => setF('image_url', u)}
                      className={`h-14 w-14 cursor-pointer overflow-hidden rounded-lg border-2 ${form.image_url.trim() === u ? 'border-[color:var(--sll-b-brand)]' : 'border-transparent'}`}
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
          <Button type="button" variant="outline" disabled={loading || !parent} onClick={resetAll} title="Preenche foto, preço, peso e medidas com os dados do SKU principal. Clique em Salvar para aplicar." className="rounded-xl text-xs sm:mr-auto">
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />Voltar ao SKU principal
          </Button>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => void save()} disabled={saving || loading} className="bg-[color:var(--sll-b-brand)] font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)]">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}