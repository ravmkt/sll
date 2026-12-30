import { supabase } from '@/lib/supabase';
import { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Link as LinkIcon,
  Loader2,
  Settings2,
  Upload,
} from 'lucide-react';
import {
  ImportItem,
  ImportSummary,
  addCategory,
  categoryLeaf,
  importProducts,
  listCategories,
  normCat,
  normalizeSku,
} from '@/services/productsService';
import {
  fetchFeedText,
  getSavedCategoryField,
  listFeedCategories,
  parseXmlFeed,
  saveCategoryField,
  scanCategoryFields,
  type CategoryFieldInfo,
} from '@/lib/products/xmlFeed';
import { SHEET_TEMPLATE_CSV, parseSheet } from '@/lib/products/sheet';
import { showError, showSuccess } from '@/utils/toast';
import { humanizeChannelError } from '@/utils/humanizeChannelError';
import { cn } from '@/lib/utils';
import YampiImport from './YampiImport';
import { Modal, errMsg, ghostBtn, inputCls, labelCls, primaryBtn } from './Modal';

type Props = { storeId: string; onClose: () => void; onImported: () => void };

// Feed misto (Pai > Filho + nomes soltos): os nomes soltos sao colecoes, nao categorias.
const defaultSkip = (list: ImportItem[]): Set<string> => {
  const hasTree = list.some((i) => (i.category || '').includes('>'));
  if (!hasTree) return new Set();
  const tree = new Set(
    list
      .filter((i) => (i.category || '').includes('>'))
      .map((i) => normCat(categoryLeaf(i.category || ''))),
  );
  const flat = list
    .filter((i) => i.category && !i.category.includes('>'))
    .map((i) => normCat(categoryLeaf(i.category || '')))
    .filter((k) => k && !tree.has(k));
  return new Set(flat);
};

const brl = (n: number) =>
  Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const tabCls = (on: boolean) =>
  cn(
    'flex-1 py-3 text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition',
    on
      ? 'border-b-2 border-[color:var(--sll-b-brand)] text-[color:var(--sll-b-brand)]'
      : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300',
  );

export default function ImportModal({ storeId, onClose, onImported }: Props) {
  const [tab, setTab] = useState<'xml' | 'sheet' | 'yampi'>('xml');
  const [selectedPlatform, setSelectedPlatform] = useState<'nuvemshop' | 'yampi' | null>(null);
  const [showYampiFlow, setShowYampiFlow] = useState(false);
  const [stage, setStage] = useState<'input' | 'preview' | 'running' | 'report'>('input');
  const [url, setUrl] = useState('');
  const [xmlFile, setXmlFile] = useState<File | null>(null);
  const [sheetFile, setSheetFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [progressDone, setProgressDone] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [items, setItems] = useState<ImportItem[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState('all');
  const [size, setSize] = useState(10);
  const [page, setPage] = useState(1);
  const [report, setReport] = useState<ImportSummary | null>(null);
  const [raw, setRaw] = useState('');
  const [fields, setFields] = useState<CategoryFieldInfo[]>([]);
  const [field, setField] = useState('');
  const [existingCats, setExistingCats] = useState<string[]>([]);
  const [skipCats, setSkipCats] = useState<Set<string>>(new Set());
  const [catsOpen, setCatsOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const xmlInputRef = useRef<HTMLInputElement | null>(null);
  const sheetInputRef = useRef<HTMLInputElement | null>(null);
  const errorBoxRef = useRef<HTMLDivElement | null>(null);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .map((it, i) => ({ it, i, sku: normalizeSku(it.sku) }))
      .filter(
        (r) =>
          (cat === 'all' || (r.it.category || 'Sem categoria') === cat) &&
          (!q || r.it.name.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q)),
      );
  }, [items, search, cat]);

  const cats = useMemo(
    () => Array.from(new Set(items.map((i) => i.category || 'Sem categoria'))).sort(),
    [items],
  );
  const feedCats = useMemo(() => listFeedCategories(items), [items]);
  const existingSet = useMemo(() => new Set(existingCats.map(normCat)), [existingCats]);
  const nExist = feedCats.filter((c) => existingSet.has(normCat(c.name))).length;
  const nSkip = feedCats.filter(
    (c) => !existingSet.has(normCat(c.name)) && skipCats.has(normCat(c.name)),
  ).length;
  const nCreate = feedCats.length - nExist - nSkip;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const safePage = Math.min(page, pages);
  const pageRows = rows.slice((safePage - 1) * size, safePage * size);
  const allVisible = pageRows.length > 0 && pageRows.every((r) => selected.has(r.i));
  const withSku = items
    .map((it, i) => ({ i, ok: !!normalizeSku(it.sku) }))
    .filter((r) => r.ok)
    .map((r) => r.i);

  const setMany = (idx: number[], on: boolean) =>
    setSelected((prev) => {
      const n = new Set(prev);
      idx.forEach((i) => (on ? n.add(i) : n.delete(i)));
      return n;
    });

  const handleDropFile = (e: React.DragEvent, kind: 'xml' | 'sheet') => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (kind === 'xml') setXmlFile(file);
    else setSheetFile(file);
  };

  const read = async () => {
    setBusy(true);
    try {
      let list: ImportItem[];
      if (tab === 'xml') {
        if (!url.trim() && !xmlFile)
          throw new Error('Informe a URL do feed ou escolha um arquivo XML.');
        setMsg('Lendo e interpretando o XML...');
        const text = xmlFile ? await xmlFile.text() : await fetchFeedText(url.trim());
        const found = scanCategoryFields(text);
        const saved = getSavedCategoryField(storeId);
        const chosenField = found.find((x) => x.field === saved)?.field || found[0]?.field || '';
        setRaw(text);
        setFields(found);
        setField(chosenField);
        list = parseXmlFeed(text, chosenField || undefined);
      } else {
        if (!sheetFile) throw new Error('Escolha um arquivo CSV ou XLSX.');
        setMsg('Lendo a planilha...');
        list = await parseSheet(sheetFile);
      }
      if (!list.length) throw new Error('Nenhum produto foi reconhecido.');
      setExistingCats((await listCategories(storeId)).map((c) => c.name));
      setSkipCats(defaultSkip(list));
      setItems(list);
      setSelected(new Set());
      setSearch('');
      setCat('all');
      setPage(1);
      setStage('preview');
      showSuccess(`${list.length} produtos encontrados.`);
    } catch (e) {
      showError(humanizeChannelError(errMsg(e)));
    } finally {
      setBusy(false);
      setMsg('');
    }
  };

  const run = async () => {
    const chosen = items
      .filter((_, i) => selected.has(i))
      .map((it) =>
        skipCats.has(normCat(categoryLeaf(it.category || ''))) ? { ...it, category: '' } : it,
      );
    if (!chosen.length) return showError('Selecione ao menos um produto.');
    setBusy(true);
    setStage('running');
    setProgressPct(1);
    setProgressDone(0);
    setProgressTotal(chosen.length);
    setMsg(`Importando 0 de ${chosen.length} produtos`);

    const timer = setInterval(() => {
      setProgressPct((prev) => (prev < 95 ? prev + 1 : prev));
    }, 300);

    try {
      const toCreate = new Map<string, string>();
      chosen.forEach((it) => {
        const n = categoryLeaf(it.category || '');
        if (n && !existingSet.has(normCat(n))) toCreate.set(normCat(n), n);
      });
      for (const n of toCreate.values()) {
        try {
          await addCategory(storeId, n);
        } catch {
          /* ja existe */
        }
      }
      if (tab === 'xml' && field) saveCategoryField(storeId, field);
      const summary = await importProducts(
        storeId,
        chosen,
        tab === 'xml' ? 'xml' : 'planilha',
        (d, t) => {
          setProgressDone(d);
          setProgressTotal(t);
          setProgressPct((prev) =>
            Math.max(prev, t > 0 ? Math.min(99, Math.round((d / t) * 100)) : 50),
          );
          setMsg(`Importando ${d} de ${t} produtos`);
        },
      );
      clearInterval(timer);
      setProgressPct(100);
      setReport(summary);
      setStage('report');
      if (summary.imported > 0 && summary.discarded.length === 0) {
        showSuccess(`${summary.imported} produto(s) importado(s).`);
      }
      onImported();
    } catch (e) {
      clearInterval(timer);
      showError(humanizeChannelError(errMsg(e)));
      setStage('preview');
    } finally {
      setBusy(false);
      setMsg('');
    }
  };

  const template = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob(['\uFEFF' + SHEET_TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' }),
    );
    a.download = 'modelo-produtos.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <Modal title="Importar produtos" onClose={onClose} wide>
      {stage === 'input' && (
        <>
          <div className="flex border-b border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setTab('xml')} className={tabCls(tab === 'xml')}>
              <FileText size={14} /> XML
            </button>
            <button
              type="button"
              onClick={() => setTab('sheet')}
              className={tabCls(tab === 'sheet')}
            >
              <FileSpreadsheet size={14} /> Planilha
            </button>
            <button
              type="button"
              onClick={() => setTab('yampi')}
              className={tabCls(tab === 'yampi')}
            >
              <LinkIcon size={14} /> Plataforma
            </button>
          </div>

          {/* bloco-d-plat-count */}
            <p className="mb-2 text-xs text-slate-500">Seleção atual: {selectedPlatform ? selectedPlatform : "nenhuma plataforma"} · {selected.size} {selected.size === 1 ? "item" : "itens"}</p>
            {tab === 'yampi' ? (
            showYampiFlow ? (
              <div className="space-y-2">
                <div className="px-6 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowYampiFlow(false)}
                    className="cursor-pointer text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline"
                  >
                    ← Voltar para plataformas
                  </button>
                </div>
                <YampiImport storeId={storeId} onClose={onClose} onImported={onImported} />
              </div>
            ) : (
              <div className="space-y-5 p-6">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-800 dark:text-white">
                    Escolha a plataforma
                  </label>
                  <div className="rounded-2xl border border-[color:var(--sll-b-brand-border)] bg-white p-3 dark:border-slate-700 dark:bg-[#111524]">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setSelectedPlatform('nuvemshop')}
                        className={cn(
                          'flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition',
                          selectedPlatform === 'nuvemshop'
                            ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] ring-1 ring-[color:var(--sll-b-brand-border)]'
                            : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900',
                        )}
                      >
                        <span
                          className={cn(
                            'flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold',
                            selectedPlatform === 'nuvemshop'
                              ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                              : 'border-slate-300 bg-white text-transparent',
                          )}
                        >
                          ✓
                        </span>
                        <img
                          src="/assets/platforms/nuvemshop-square.png"
                          alt="Nuvemshop"
                          className="h-14 w-14 shrink-0 object-contain"
                        />
                        <div className="min-w-0 leading-tight">
                          <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                            Nuvemshop
                          </p>
                          <p className="text-[10px] font-medium text-slate-500">Verificar conexão em Integrações</p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedPlatform('yampi')}
                        className={cn(
                          'flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition',
                          selectedPlatform === 'yampi'
                            ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] ring-1 ring-[color:var(--sll-b-brand-border)]'
                            : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900',
                        )}
                      >
                        <span
                          className={cn(
                            'flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold',
                            selectedPlatform === 'yampi'
                              ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                              : 'border-slate-300 bg-white text-transparent',
                          )}
                        >
                          ✓
                        </span>
                        <img
                          src="/assets/platforms/yampi-square.png"
                          alt="Yampi"
                          className="h-14 w-14 shrink-0 object-contain"
                        />
                        <div className="min-w-0 leading-tight">
                          <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                            Yampi
                          </p>
                          <p className="text-[10px] font-medium text-slate-500">Verificar conexão em Integrações</p>
                        </div>
                      </button>
                    </div>

                    <div className="mt-2.5 flex justify-end">
                      <a
                        href="/dashboard/modules/gestor/integracoes?categoria=plataformas"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[color:var(--sll-b-brand)] hover:underline"
                      >
                        <Settings2 size={12} />
                        Gerenciar integrações
                      </a>
                    </div>
                  </div>
                </div>

                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={busy || !selectedPlatform}
                    onClick={() => {
                      if (selectedPlatform === 'yampi') {
                        setShowYampiFlow(true);
                      } else {
                        void (async () => {
                          try {
                            setBusy(true);
                            setMsg('Importando da Nuvemshop...');
                            const { data, error } = await supabase.functions.invoke('nuvemshop-sync', {
                              body: { store_id: storeId, action: 'import_products', dry_run: false },
                            });
                            if (error) {
                              let detail = error.message || 'Falha ao importar da Nuvemshop.';
                              try {
                                const ctx = (error as any)?.context;
                                if (ctx && typeof ctx.json === 'function') {
                                  const body = await ctx.json();
                                  if (body?.error) detail = String(body.error);
                                }
                              } catch { /* ignora */ }
                              throw new Error(detail);
                            }
                            if (data?.error) throw new Error(String(data.error));
                            if (data?.action !== 'import_products') {
                              throw new Error('A função nuvemshop-sync no Supabase está desatualizada (não retornou action: import_products). Rode: npx supabase functions deploy nuvemshop-sync');
                            }
                            const created = Number(data?.created_count ?? 0);
                            const updated = Number(data?.updated_count ?? 0);
                            const errorsCount = Number(data?.errors_count ?? 0);
                            const firstErr = data?.errors?.[0]?.message ? ` | Erro: ${data.errors[0].message}` : '';
                            if (errorsCount > 0 && created === 0 && updated === 0) {
                              throw new Error(`Nenhum produto importado (${errorsCount} erro(s)).${firstErr}`);
                            }
                            if (onImported) await onImported();
                            if (created === 0 && updated === 0) {
                              showError(`Importação rodou, mas retornou 0 criados e 0 atualizados (total na Nuvemshop: ${Number(data?.total_scanned ?? 0)}).`);
                              return;
                            }
                            setMsg(`Concluído: ${created} criados, ${updated} atualizados.`);
                            onClose();
                          } catch (e: any) {
                            showError(e?.message || 'Erro ao importar produtos da Nuvemshop.');
                          } finally {
                            setBusy(false);
                          }
                        })();
                      }
                    }}
                    className={cn(primaryBtn, 'min-w-[180px]')}
                  >
                    {busy ? (
                      <>
                        <Loader2 size={16} className="animate-spin" /> {msg || 'Importando...'}
                      </>
                    ) : (
                      'Importar produtos'
                    )}
                  </button>
                </div>
              </div>
            )
          ) : tab === 'xml' ? (
            <div className="space-y-5 p-6">
              <div>
                <label className={labelCls}>URL do feed XML</label>
                <div className="relative mt-2">
                  <LinkIcon
                    size={16}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://sualoja.com/feed.xml"
                    className={cn(inputCls, 'pl-10')}
                  />
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => handleDropFile(e, 'xml')}
                onClick={() => xmlInputRef.current?.click()}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition',
                  dragActive
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                    : 'border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] hover:bg-[color:var(--sll-b-brand-soft)]',
                )}
              >
                <Upload size={26} className="text-[color:var(--sll-b-brand)]" />
                <p className="mt-2 text-sm font-bold text-slate-800 dark:text-white">
                  {xmlFile ? xmlFile.name : 'Arraste e solte o arquivo XML aqui'}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">ou clique para selecionar</p>
                <input
                  ref={xmlInputRef}
                  type="file"
                  accept=".xml"
                  onChange={(e) => setXmlFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={read}
                  disabled={busy || !selectedPlatform}
                  className={cn(primaryBtn, 'min-w-[180px]')}
                >
                  {busy ? (
                    <>
                      <Loader2 size={16} className="animate-spin" /> {msg}
                    </>
                  ) : (
                    'Ler feed XML'
                  )}
                </button>
              </div>
              <p className="text-center text-xs text-slate-400">
                Somente produtos com SKU (campo mpn) são importados.
              </p>
            </div>
          ) : (
            <div className="space-y-5 p-6">
              <div>
                <label className={labelCls}>Importe sua planilha de produtos (csv ou xlsx)</label>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => handleDropFile(e, 'sheet')}
                  onClick={() => sheetInputRef.current?.click()}
                  className={cn(
                    'mt-2 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition',
                    dragActive
                      ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                      : 'border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] hover:bg-[color:var(--sll-b-brand-soft)]',
                  )}
                >
                  <Upload size={26} className="text-[color:var(--sll-b-brand)]" />
                  <p className="mt-2 text-sm font-bold text-slate-800 dark:text-white">
                    {sheetFile ? sheetFile.name : 'Arraste e solte o arquivo CSV ou XLSX aqui'}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">ou clique para selecionar</p>
                  <input
                    ref={sheetInputRef}
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    onChange={(e) => setSheetFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </div>
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={template}
                  className="cursor-pointer text-xs font-semibold text-slate-600 hover:text-[color:var(--sll-b-brand)] hover:underline"
                >
                  Baixar modelo de planilha
                </button>
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={read}
                  disabled={busy || !sheetFile}
                  className={cn(primaryBtn, 'min-w-[180px]')}
                >
                  {busy ? (
                    <>
                      <Loader2 size={16} className="animate-spin" /> {msg}
                    </>
                  ) : (
                    'Ler planilha'
                  )}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {stage === 'running' && (
        <div className="space-y-4 p-6">
          <div className="flex items-center justify-center gap-3 py-2">
            <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
              {tab === 'xml' ? <FileText size={24} /> : <FileSpreadsheet size={24} />}
            </div>
            <img src="/assets/seta.png" alt="para" className="h-8 w-8 object-contain" />
            <img
              src="/assets/gestor-logo-ico.png"
              alt="SLL Hub"
              className="h-20 w-20 object-contain"
            />
          </div>

          <div className="space-y-2.5 rounded-2xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-4">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-[color:var(--sll-b-brand)]">
              <span>{msg || `Importando ${progressDone} de ${progressTotal} produtos`}</span>
              <span className="shrink-0 tabular-nums">{progressPct}%</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[color:var(--sll-b-brand-soft)]">
              <div
                className="h-full rounded-full bg-[color:var(--sll-b-brand)] transition-all duration-300"
                style={{ width: `${Math.max(progressPct, 1)}%` }}
              />
            </div>
          </div>

          <p className="text-xs text-slate-500">Mantenha esta janela aberta até concluir.</p>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" disabled className={cn(ghostBtn, 'opacity-60')}>
              Cancelar
            </button>
            <button type="button" disabled className={cn(primaryBtn, 'opacity-80')}>
              <Loader2 size={14} className="animate-spin" /> A importar...
            </button>
          </div>
        </div>
      )}

      {stage === 'preview' && (
        <div className="space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {items.length} produtos encontrados ({withSku.length} com SKU)
              </p>
              {/* bloco-d-import-count */ true && (
                <p className="mt-0.5 text-xs font-semibold text-[color:var(--sll-b-brand)]">
                  {selected.size} selecionados
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                placeholder="Buscar nome ou SKU..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className={cn(inputCls, '!w-48 !py-1.5 !text-xs')}
              />
              <select
                value={cat}
                onChange={(e) => {
                  setCat(e.target.value);
                  setPage(1);
                }}
                className={cn(inputCls, '!w-auto cursor-pointer !py-1.5 !text-xs')}
              >
                <option value="all">Todas categorias</option>
                {cats.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={size}
                onChange={(e) => {
                  setSize(Number(e.target.value));
                  setPage(1);
                }}
                className={cn(inputCls, '!w-auto cursor-pointer !py-1.5 !text-xs')}
              >
                <option value={10}>10 por pág.</option>
                <option value={50}>50 por pág.</option>
                <option value={100}>100 por pág.</option>
              </select>
            </div>
          </div>

          {tab === 'xml' && fields.length > 1 && (
            <div>
              <label className={labelCls}>Campo do XML usado como categoria</label>
              <select
                value={field}
                onChange={(e) => {
                  setField(e.target.value);
                  const l = parseXmlFeed(raw, e.target.value);
                  setItems(l);
                  setSkipCats(defaultSkip(l));
                  setCat('all');
                  setPage(1);
                }}
                className={cn(inputCls, 'mt-2 cursor-pointer !py-1.5 !text-xs')}
              >
                {fields.map((f) => (
                  <option key={f.field} value={f.field}>
                    {f.field} ({f.distinct}) - ex.: {f.sample.join(' | ').slice(0, 60)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-[#111524]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-semibold text-slate-700 dark:text-white">
                Categorias: {feedCats.length}
              </span>
              <span className="text-slate-400">
                {nExist} já existem · {nCreate} serão criadas · {nSkip} ignoradas
              </span>
              <button
                type="button"
                onClick={() => setCatsOpen((o) => !o)}
                className="ml-auto cursor-pointer font-semibold text-[color:var(--sll-b-brand)]"
              >
                {catsOpen ? 'Ocultar' : 'Revisar'}
              </button>
            </div>
            {catsOpen && (
              <div className="mt-2 space-y-2">
                <div className="flex flex-wrap gap-3 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() =>
                      setSkipCats(
                        new Set(
                          feedCats
                            .filter((c) => !existingSet.has(normCat(c.name)))
                            .map((c) => normCat(c.name)),
                        ),
                      )
                    }
                    className="cursor-pointer text-amber-600 underline"
                  >
                    Ignorar novas
                  </button>
                  <button
                    type="button"
                    onClick={() => setSkipCats(new Set())}
                    className="cursor-pointer text-[color:var(--sll-b-brand)] underline"
                  >
                    Criar novas
                  </button>
                  <span className="ml-auto font-normal text-slate-400">
                    Azul: criar · Cinza: já existe · Riscada: ignorada
                  </span>
                </div>
                <div className="flex max-h-16 flex-wrap gap-1.5 overflow-y-auto">
                  {feedCats.map((c) => {
                    const k = normCat(c.name);
                    const exists = existingSet.has(k);
                    const skip = skipCats.has(k);
                    return (
                      <button
                        key={k}
                        type="button"
                        disabled={exists}
                        onClick={() =>
                          setSkipCats((prev) => {
                            const n = new Set(prev);
                            if (n.has(k)) n.delete(k);
                            else n.add(k);
                            return n;
                          })
                        }
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                          exists
                            ? 'border-slate-200 text-slate-400'
                            : skip
                              ? 'cursor-pointer border-amber-300 text-amber-600 line-through'
                              : 'cursor-pointer border-[color:var(--sll-b-brand-border)] text-[color:var(--sll-b-brand)]',
                        )}
                      >
                        {c.name} · {c.count}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
            <label className="flex cursor-pointer items-center gap-2 text-slate-600 dark:text-slate-400">
              <input
                type="checkbox"
                checked={allVisible}
                onChange={(e) =>
                  setMany(
                    pageRows.filter((r) => r.sku).map((r) => r.i),
                    e.target.checked,
                  )
                }
                className="h-3.5 w-3.5"
              />
              Selecionar visíveis
            </label>
            <button
              type="button"
              onClick={() => setMany(withSku, true)}
              className="cursor-pointer text-[color:var(--sll-b-brand)] underline"
            >
              Selecionar todos com SKU ({withSku.length})
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="cursor-pointer text-slate-400 underline"
            >
              Limpar seleção
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 dark:bg-[#111524] dark:text-slate-400">
                <tr>
                  <th className="w-8 px-3 py-2" />
                  <th className="px-3 py-2 font-semibold">Produto</th>
                  <th className="px-3 py-2 font-semibold">SKU</th>
                  <th className="px-3 py-2 font-semibold">Preço</th>
                  <th className="px-3 py-2 font-semibold">Categoria</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pageRows.map((r) => (
                  <tr key={r.i} className="hover:bg-slate-50 dark:hover:bg-white/5">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        disabled={!r.sku}
                        checked={selected.has(r.i)}
                        onChange={(e) => setMany([r.i], e.target.checked)}
                        className="h-3.5 w-3.5"
                      />
                    </td>
                    <td className="max-w-[260px] truncate px-3 py-2 font-semibold text-slate-700 dark:text-white">
                      {r.it.name}
                    </td>
                    <td className="px-3 py-2 text-slate-500 dark:text-slate-400">
                      {r.sku || <span className="font-semibold text-rose-500">sem SKU</span>}
                    </td>
                    <td className="px-3 py-2 font-semibold text-slate-700 dark:text-slate-200">
                      {brl(r.it.price)}
                    </td>
                    <td className="px-3 py-2 text-slate-500 dark:text-slate-400">
                      {categoryLeaf(r.it.category || '') || 'Sem categoria'}
                    </td>
                  </tr>
                ))}
                {pageRows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                      Nenhum produto com esses filtros.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {pages > 1 && (
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage(safePage - 1)}
                className="cursor-pointer font-semibold text-[color:var(--sll-b-brand)] disabled:opacity-30"
              >
                ← Anterior
              </button>
              <span className="text-slate-400">
                {safePage} / {pages}
              </span>
              <button
                type="button"
                disabled={safePage >= pages}
                onClick={() => setPage(safePage + 1)}
                className="cursor-pointer font-semibold text-[color:var(--sll-b-brand)] disabled:opacity-30"
              >
                Próximo →
              </button>
            </div>
          )}

          <div className="flex gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              disabled={busy || (tab === 'yampi' && !selectedPlatform)}
              onClick={() => {
                setStage('input');
                setItems([]);
                setSelected(new Set());
              }}
              className={cn(ghostBtn, 'flex-1')}
            >
              Voltar
            </button>
            <button
              type="button"
              onClick={run}
              disabled={busy || selected.size === 0}
              className={cn(primaryBtn, 'flex-1')}
            >
              Importar{selected.size ? ` (${selected.size})` : ''}
            </button>
          </div>
        </div>
      )}

      {stage === 'report' && report && (
        <div className="space-y-4 p-6">
          {report.discarded.length === 0 ? (
            <>
              <div className="flex flex-col items-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                  <CheckCircle2 size={30} />
                </div>
                <p className="mt-2.5 text-sm font-bold text-slate-900 dark:text-white">
                  Importação concluída
                </p>
              </div>
              <div className="rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-4 py-3 text-center text-xs font-bold text-[color:var(--sll-b-brand)]">
                Criados: {report.imported} - Erros: 0
              </div>
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className={cn(primaryBtn, 'min-w-[160px]')}
                >
                  Fechar
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-center text-xs font-bold text-[color:var(--sll-b-brand)]">
                Criados: {report.imported} -{' '}
                <span className="text-red-600">Erros: {report.discarded.length}</span>
              </p>
              <div
                ref={errorBoxRef}
                className="max-h-60 space-y-1.5 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900"
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <p className="font-bold">Itens com erro ({report.discarded.length}):</p>
                  <button
                    type="button"
                    onClick={() => {
                      const txt = report.discarded
                        .map(
                          (d) =>
                            `${d.name}${d.sku ? ` [SKU: ${d.sku}]` : ''} — ${humanizeChannelError(d.reason)}`,
                        )
                        .join('\n');
                      navigator.clipboard?.writeText(txt);
                      showSuccess('Lista de erros copiada.');
                    }}
                    className="cursor-pointer rounded-md border border-amber-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    Copiar lista
                  </button>
                </div>
                {report.discarded.map((d, i) => (
                  <div key={i} className="break-words border-t border-amber-200/70 pt-1.5">
                    <p>
                      • <strong>{d.name}</strong>
                      {d.sku ? (
                        <span className="text-amber-800">
                          {' '}
                          · SKU: <code>{d.sku}</code>
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 text-amber-950">{humanizeChannelError(d.reason)}</p>
                    <details className="mt-0.5">
                      <summary className="cursor-pointer text-[10px] font-medium text-amber-700 hover:underline">
                        Ver detalhe técnico
                      </summary>
                      <p className="mt-0.5 break-all rounded bg-amber-100/70 px-1.5 py-1 font-mono text-[10px] text-amber-900">
                        {d.reason}
                      </p>
                    </details>
                  </div>
                ))}
              </div>
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => errorBoxRef.current?.scrollIntoView({ behavior: 'smooth' })}
                  className={cn(primaryBtn, 'min-w-[180px]')}
                >
                  Ver produtos com erro
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}


