import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw, X } from 'lucide-react';
import { getYampiStatus, pullYampiProducts, type PullOptions, type PullSummary } from '@/services/yampiService';

type Props = { storeId: string; onDone?: () => void; className?: string };

const GROUPS: { key: keyof PullOptions; label: string; hint: string }[] = [
  { key: 'texts', label: 'Textos e cadastro', hint: 'Nome, descrição, categoria, ativo e variações (título e opções)' },
  { key: 'media', label: 'Imagens e link', hint: 'Imagem principal, galeria e URL do produto' },
  { key: 'prices', label: 'Preços', hint: 'Preço do produto e das variações (cheio e promocional)' },
  { key: 'stock', label: 'Estoque', hint: 'Quantidade por variação e total do produto' },
  { key: 'measures', label: 'Medidas', hint: 'Peso e dimensões (produto e variações)' },
];

export default function YampiPullButton({ storeId, onDone, className }: Props) {
  const [connected, setConnected] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState<{ done: number; total: number; label: string } | null>(null);
  const [res, setRes] = useState<PullSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [opts, setOpts] = useState<PullOptions>({
    texts: true, media: true, prices: false, stock: false, measures: true, overwrite: false, createNew: false,
  });

  useEffect(() => {
    let alive = true;
    getYampiStatus(storeId).then((r) => { if (alive) setConnected(!!r.connected); }).catch(() => { if (alive) setConnected(false); });
    return () => { alive = false; };
  }, [storeId]);

  if (!connected) return null;

  const close = () => { if (!busy) { setOpen(false); setRes(null); setErr(null); setProg(null); } };

  const run = async () => {
    setBusy(true); setErr(null); setRes(null);
    try {
      const r = await pullYampiProducts(storeId, opts, (done, total, label) => setProg({ done, total, label }));
      setRes(r);
      onDone?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erro ao sincronizar.');
    } finally {
      setBusy(false);
    }
  };

  const anyGroup = opts.texts || opts.media || opts.prices || opts.stock || opts.measures || opts.createNew;
  const pct = prog && prog.total ? Math.round((prog.done / prog.total) * 100) : 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={className ?? 'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'}
      >
        <RefreshCw size={15} className="text-[color:var(--sll-b-brand)]" /> Sincronizar
      </button>

      {open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" onClick={close} role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">Sincronizar com a plataforma</h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Traz os dados da plataforma conectada para o Gestor. Nada é enviado à plataforma.</p>
              </div>
              <button type="button" onClick={close} disabled={busy} aria-label="Fechar" className="cursor-pointer p-1 text-slate-400 hover:text-slate-700 disabled:opacity-40 dark:hover:text-slate-200">
                <X size={18} />
              </button>
            </div>

            {!res && (
              <div className="space-y-2.5">
                {GROUPS.map((g) => (
                  <label key={g.key} className="flex cursor-pointer items-start gap-2.5">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 cursor-pointer" checked={opts[g.key]} disabled={busy} onChange={(e) => setOpts({ ...opts, [g.key]: e.target.checked })} />
                    <span>
                      <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">{g.label}</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">{g.hint}</span>
                    </span>
                  </label>
                ))}
                <label className="flex cursor-pointer items-start gap-2.5 border-t border-slate-200 pt-2.5 dark:border-slate-700">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 cursor-pointer" checked={opts.createNew} disabled={busy} onChange={(e) => setOpts({ ...opts, createNew: e.target.checked })} />
                  <span>
                    <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">Criar produtos e variações novos</span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">Importa o que existe na plataforma e ainda não está no Gestor</span>
                  </span>
                </label>
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 cursor-pointer" checked={opts.overwrite} disabled={busy} onChange={(e) => setOpts({ ...opts, overwrite: e.target.checked })} />
                  <span>
                    <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">Sobrescrever valores já preenchidos</span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      Desmarcado, só completa o que está vazio e preserva suas edições. Marcado, troca pelo valor da plataforma.
                    </span>
                  </span>
                </label>
                {opts.overwrite && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
                    Atenção: edições feitas no Gestor nos grupos marcados serão substituídas pelo que está na plataforma.
                  </p>
                )}
              </div>
            )}

            {busy && prog && (
              <div className="mt-4">
                <div className="mb-1 flex justify-between text-xs text-slate-500 dark:text-slate-400"><span>{prog.label}</span><span>{pct}%</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <div className="h-full bg-[color:var(--sll-b-brand)] transition-all" style={{ width: `${pct}%` }} />
                </div>
              </div>
            )}

            {err && <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-900/30 dark:text-rose-200">{err}</p>}

            {res && (
              <div className="space-y-1 text-sm text-slate-700 dark:text-slate-200">
                <p className="font-semibold text-emerald-600">Sincronização concluída</p>
                <p>Produtos criados: <b>{res.created}</b></p>
                <p>Produtos atualizados: <b>{res.products_updated}</b></p>
                <p>Variações atualizadas: <b>{res.variants_updated}</b> · novas: <b>{res.variants_added}</b></p>
                <p>Produtos que não estão mais na plataforma: <b>{res.not_found}</b></p>
                <p className="border-t border-slate-200 pt-1.5 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  A plataforma devolveu {res.yampi_products} produtos e {res.yampi_skus} SKUs: {res.yampi_with_weight} com peso e {res.yampi_with_dims} com altura, largura e comprimento.
                </p>
                {res.failed > 0 && <p className="text-xs text-rose-600">Falhas: {res.failed}{res.first_error ? ` (${res.first_error})` : ''}</p>}
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={close} disabled={busy} className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
                {res ? 'Fechar' : 'Cancelar'}
              </button>
              {!res && (
                <button type="button" onClick={run} disabled={busy || !anyGroup} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--sll-b-brand)] px-3 py-2 text-sm font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-50">
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />} {busy ? 'Sincronizando...' : 'Sincronizar agora'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}