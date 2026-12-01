import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ruler, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';

const sb: any = supabase;

type Item = { id: string; name: string };
type Data = { total: number; items: Item[] };
type Row = { weight: string; width: string; height: string; depth: string };

const EMPTY: Row = { weight: '', width: '', height: '', depth: '' };
const FIELDS: (keyof Row)[] = ['weight', 'width', 'height', 'depth'];

const toNum = (s: string) => {
  const n = Number(String(s).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const touched = (r: Row) => FIELDS.some((f) => r[f].trim() !== '');
const complete = (r: Row) => {
  const w = toNum(r.weight);
  const dims = [r.width, r.height, r.depth].map(toNum);
  return w >= 0.001 && w <= 100 && dims.every((d) => d >= 0.1 && d <= 200);
};
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

async function fetchList(storeId: string, limit: number): Promise<Data> {
  const { data, error } = await sb.rpc('gestor_products_sem_medidas', { p_store: storeId, p_limit: limit });
  if (error) throw new Error(error.message);
  const d = (data ?? {}) as any;
  return { total: Number(d.total ?? 0), items: ((d.items ?? []) as any[]).map((i) => ({ id: String(i.id), name: String(i.name ?? '') })) };
}

const inputCls =
  'w-full rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-2 py-1.5 text-right text-sm text-[color:var(--sll-b-input-text)] outline-none focus:border-[color:var(--sll-b-brand)]';

function BulkModal({ storeId, onClose, onSaved }: { storeId: string; onClose: () => void; onSaved: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [bulk, setBulk] = useState<Row>(EMPTY);
  const [term, setTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchList(storeId, 200));
      setRows({});
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Erro ao carregar os produtos.' });
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !saving) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const items = data?.items ?? [];
  const shown = useMemo(() => {
    const q = norm(term.trim());
    return q ? items.filter((i) => norm(i.name).includes(q)) : items;
  }, [items, term]);

  const setCell = (id: string, f: keyof Row, v: string) =>
    setRows((p) => ({ ...p, [id]: { ...(p[id] ?? EMPTY), [f]: v } }));

  const applyAll = () => {
    if (!complete(bulk)) {
      setMsg({ ok: false, text: 'Preencha os 4 campos com valores validos (peso 0,001 a 100 kg; medidas 0,1 a 200 cm).' });
      return;
    }
    setMsg(null);
    setRows((p) => {
      const next = { ...p };
      for (const i of shown) if (!touched(next[i.id] ?? EMPTY)) next[i.id] = { ...bulk };
      return next;
    });
  };

  const ready = items.filter((i) => complete(rows[i.id] ?? EMPTY));
  const partial = items.filter((i) => touched(rows[i.id] ?? EMPTY) && !complete(rows[i.id] ?? EMPTY));

  const save = async () => {
    if (partial.length) { setMsg({ ok: false, text: `${partial.length} produto(s) com medidas incompletas ou fora do limite. Corrija ou apague os campos.` }); return; }
    if (!ready.length) { setMsg({ ok: false, text: 'Preencha ao menos um produto.' }); return; }
    setSaving(true);
    setMsg(null);
    try {
      const payload = ready.map((i) => {
        const r = rows[i.id];
        return { product_id: i.id, weight_kg: toNum(r.weight), width_cm: toNum(r.width), height_cm: toNum(r.height), depth_cm: toNum(r.depth) };
      });
      const { error } = await sb.rpc('gestor_products_medidas_save', { p_store: storeId, p_items: payload });
      if (error) throw new Error(error.message);
      onSaved();
      const d = await fetchList(storeId, 200);
      setData(d);
      setRows({});
      if (d.total === 0) { onClose(); return; }
      setMsg({ ok: true, text: `${payload.length} produto(s) atualizados. Restam ${d.total}.` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Erro ao salvar.' });
    } finally {
      setSaving(false);
    }
  };

  const labels: [keyof Row, string][] = [['weight', 'Peso (kg)'], ['width', 'Largura (cm)'], ['height', 'Altura (cm)'], ['depth', 'Profundidade (cm)']];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={() => { if (!saving) onClose(); }} role="dialog" aria-modal="true" aria-label="Medidas em massa">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Medidas em massa</h3>
            <p className="text-xs text-slate-500">Peso em kg e medidas em cm. Só os produtos com os 4 campos válidos são salvos.</p>
          </div>
          <button type="button" aria-label="Fechar" onClick={onClose} disabled={saving} className="cursor-pointer p-1 text-slate-400 hover:text-slate-700"><X className="h-5 w-5" /></button>
        </div>

        <div className="space-y-3 border-b border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/40">
          <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-5">
            {labels.map(([f, l]) => (
              <label key={f} className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                {l}
                <input className={inputCls + ' mt-1'} inputMode="decimal" placeholder="0" value={bulk[f]} onChange={(e) => setBulk((p) => ({ ...p, [f]: e.target.value }))} />
              </label>
            ))}
            <button type="button" onClick={applyAll} className="cursor-pointer rounded-lg border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-3 py-2 text-xs font-bold text-[color:var(--sll-b-brand)]">
              Aplicar a todos os vazios
            </button>
          </div>
          <input className={inputCls + ' !text-left'} placeholder="Buscar produto" value={term} onChange={(e) => setTerm(e.target.value)} />
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          {loading ? (
            <p className="p-6 text-sm text-slate-500">Carregando produtos...</p>
          ) : shown.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">Nenhum produto encontrado.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-slate-100 text-left text-[11px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2">Produto</th>
                  <th className="w-24 px-2 py-2 text-right">Peso kg</th>
                  <th className="w-24 px-2 py-2 text-right">Larg. cm</th>
                  <th className="w-24 px-2 py-2 text-right">Alt. cm</th>
                  <th className="w-24 px-2 py-2 pr-4 text-right">Prof. cm</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((i) => {
                  const r = rows[i.id] ?? EMPTY;
                  const bad = touched(r) && !complete(r);
                  return (
                    <tr key={i.id} className={'border-t border-slate-100 dark:border-slate-800 ' + (bad ? 'bg-amber-50 dark:bg-amber-500/10' : '')}>
                      <td className="px-4 py-1.5 text-slate-800 dark:text-slate-100">{i.name}</td>
                      {FIELDS.map((f, idx) => (
                        <td key={f} className={'px-2 py-1.5 ' + (idx === 3 ? 'pr-4' : '')}>
                          <input className={inputCls} inputMode="decimal" value={r[f]} onChange={(e) => setCell(i.id, f, e.target.value)} />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <div className="text-xs">
            {msg
              ? <span className={msg.ok ? 'font-semibold text-emerald-600' : 'font-semibold text-rose-600'}>{msg.text}</span>
              : <span className="text-slate-500">{data ? `Mostrando ${shown.length} de ${items.length}${data.total > items.length ? ` (faltam ${data.total} no total; salve para carregar os proximos)` : ''} · prontos: ${ready.length}` : ''}</span>}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-transparent dark:text-slate-200">Fechar</button>
            <button type="button" onClick={save} disabled={saving || !ready.length} className="cursor-pointer rounded-lg bg-[color:var(--sll-b-brand)] px-4 py-2 text-sm font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:cursor-not-allowed disabled:opacity-50">
              {saving ? 'Salvando...' : `Salvar ${ready.length || ''}`.trim()}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function MissingMeasuresBar({ storeId, onSaved }: { storeId: string; onSaved?: () => void }) {
  const [total, setTotal] = useState(0);
  const [open, setOpen] = useState(false);

  const refresh = useCallback(async () => {
    try { setTotal((await fetchList(storeId, 1)).total); } catch { setTotal(0); }
  }, [storeId]);

  useEffect(() => { void refresh(); }, [refresh]);

  if (total <= 0 && !open) return null;

  return (
    <>
      {total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 dark:border-amber-500/40 dark:bg-amber-500/10">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300">
            <Ruler className="h-4 w-4" />
            {total} {total === 1 ? 'produto sem medidas' : 'produtos sem medidas'} · o frete usa a embalagem padrão
          </div>
          <button type="button" onClick={() => setOpen(true)} className="cursor-pointer rounded-lg bg-[color:var(--sll-b-brand)] px-3 py-1.5 text-xs font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)]">
            Preencher em massa
          </button>
        </div>
      )}
      {open && (
        <BulkModal
          storeId={storeId}
          onClose={() => { setOpen(false); void refresh(); }}
          onSaved={() => { void refresh(); onSaved?.(); }}
        />
      )}
    </>
  );
}