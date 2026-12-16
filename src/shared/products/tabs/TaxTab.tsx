import { useState } from 'react';
import { AlertTriangle, Check, Info, Loader2, Search, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { showSuccess } from '@/utils/toast';
import type { ProductRow, ProductTax } from '../types';
import { onlyDigits, formatNcm, formatCest, formatCfop } from '../fiscalFormat';
import { searchNcmAndCest, type NcmSuggestion } from '../ncmLookup';

const ORIGINS = [
  '0 - Nacional, exceto as indicadas nos códigos 3, 4, 5 e 8',
  '1 - Estrangeira (importação direta)',
  '2 - Estrangeira (adquirida no mercado interno)',
  '3 - Nacional, conteúdo de importação superior a 40%',
  '4 - Nacional, processos produtivos básicos',
  '5 - Nacional, conteúdo de importação até 40%',
  '6 - Estrangeira, sem similar nacional (importação direta)',
  '7 - Estrangeira, sem similar nacional (mercado interno)',
  '8 - Nacional, conteúdo de importação superior a 70%',
];
const ITEM_TYPES = [
  'Mercadoria para revenda',
  'Matéria-prima',
  'Embalagem',
  'Produto em processo',
  'Produto acabado',
  'Subproduto',
  'Material de uso e consumo',
  'Outros insumos',
  'Outras',
];
const num = (v: string) => (v === '' ? null : Number(v));
const lbl = 'mb-1 block text-xs font-semibold text-slate-500';
const sel = 'h-10 w-full rounded-xl border border-slate-200 bg-transparent px-3 text-sm dark:border-slate-700';
const err = 'mt-1 text-[11px] font-semibold text-red-600';
const hint = 'mt-1 text-[11px] text-slate-400';

interface Props {
  product: ProductRow;
  onChange: (patch: Partial<ProductRow>) => void;
}

function defaultSearchTerm(productName?: string): string {
  const clean = (productName || '')
    .replace(/[-–—|/()[\]]/g, ' ')
    .replace(/\b(feminino|feminina|masculino|masculina|unissex|pp|p|m|g|gg|xg|xgg|preto|preta|branco|branca|azul|marinho|verde|rosa|bege|cinza)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = clean.split(' ').filter((w) => w.length >= 3);
  return words.slice(0, 2).join(' ');
}

export default function TaxTab({ product, onChange }: Props) {
  const t: ProductTax = product.tax || {};
  const set = (patch: Partial<ProductTax>) => onChange({ tax: { ...t, ...patch } });

  const [finderOpen, setFinderOpen] = useState(false);
  const [query, setQuery] = useState(() => defaultSearchTerm(product.name));
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState<string | null>(null);
  const [results, setResults] = useState<NcmSuggestion[]>([]);
  const [searchedOnce, setSearchedOnce] = useState(false);

  const ncmLen = onlyDigits(t.ncm).length;
  const cestLen = onlyDigits(t.cest).length;
  const cfop = onlyDigits(t.cfop);
  const cfopBad = cfop.length > 0 && (cfop.length !== 4 || !/^[123567]/.test(cfop));

  const runSearch = async (termOverride?: string) => {
    const q = (termOverride ?? query).trim();
    if (q.length < 2) {
      setSearchErr('Digite ao menos 2 letras para pesquisar (ex.: jaleco, camisa, mochila, vela).');
      return;
    }
    setSearching(true);
    setSearchErr(null);
    setSearchedOnce(true);
    try {
      const list = await searchNcmAndCest(q);
      setResults(list);
    } catch (e) {
      setSearchErr(e instanceof Error ? e.message : 'Erro ao consultar NCM.');
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const openFinder = () => {
    const nextOpen = !finderOpen;
    setFinderOpen(nextOpen);
    if (nextOpen && !searchedOnce) {
      const initial = query.trim() || defaultSearchTerm(product.name);
      if (initial) {
        setQuery(initial);
        void runSearch(initial);
      }
    }
  };

  const applySuggestion = (item: NcmSuggestion) => {
    set({
      ncm: item.code,
      ...(item.cest ? { cest: item.cest } : {}),
    });
    showSuccess(
      item.cest
        ? `NCM ${formatNcm(item.code)} e CEST ${formatCest(item.cest)} preenchidos.`
        : `NCM ${formatNcm(item.code)} preenchido.`
    );
    setFinderOpen(false);
  };

  const rate = (label: string, key: 'icms_rate' | 'ipi_rate' | 'pis_rate' | 'cofins_rate') => (
    <div>
      <label className={lbl}>{label} (%)</label>
      <Input type="number" step="0.01" min="0" value={t[key] ?? ''} onChange={(e) => set({ [key]: num(e.target.value) } as Partial<ProductTax>)} />
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Regra de prioridade + Aviso para consultar contador */}
      <div className="space-y-2.5">
        <div className="flex items-start gap-2.5 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-3.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
          <Info size={16} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
          <p>
            O NCM e o CEST da variação têm prioridade; os daqui valem para as variações que não têm os seus.
          </p>
        </div>

        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300/80 bg-amber-50/70 p-3.5 text-xs leading-relaxed text-amber-900 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <p>
            <strong>Importante:</strong> a classificação fiscal (NCM, CEST, CFOP, origem e alíquotas) varia conforme o regime tributário da sua empresa e a legislação do seu estado.{' '}
            <strong>Consulte sempre o seu contador</strong> para validar os códigos antes de emitir notas fiscais.
          </p>
        </div>
      </div>

      {/* Consulta inteligente de NCM e CEST */}
      <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-slate-800 dark:text-white">
              Não sabe o NCM ou CEST deste produto?
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pesquise pela descrição do item na tabela oficial da Receita Federal e preencha automaticamente.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={openFinder}
            className="rounded-xl border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand)] hover:text-white"
          >
            <Sparkles size={14} className="mr-1.5" />
            {finderOpen ? 'Fechar consulta NCM / CEST' : 'Consultar NCM e CEST'}
          </Button>
        </div>

        {finderOpen && (
          <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap gap-2">
              <div className="relative min-w-[14rem] flex-1">
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input
                  value={query}
                  placeholder="Ex.: camisa, tênis, perfume, capinha, caneca, ração, suplemento, ferramenta..."
                  className="pl-9 pr-8"
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void runSearch();
                    }
                  }}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-600"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <Button
                type="button"
                disabled={searching}
                onClick={() => void runSearch()}
                className="rounded-xl bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
              >
                {searching ? <Loader2 size={15} className="mr-1.5 animate-spin" /> : <Search size={15} className="mr-1.5" />}
                Buscar na tabela oficial
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-400">Sugestões rápidas:</span>
              {['Vestuário / Moda', 'Calçados', 'Cosméticos / Beleza', 'Eletrônicos / Celular', 'Casa / Decoração', 'Pet Shop', 'Suplementos / Alimentos', 'Ferramentas / Auto'].map((label) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    const term = label.split('/')[0].trim();
                    setQuery(term);
                    void runSearch(term);
                  }}
                  className="cursor-pointer rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 transition hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  {label}
                </button>
              ))}
            </div>

            {searchErr && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-600 dark:bg-rose-950/30 dark:text-rose-300">
                {searchErr}
              </p>
            )}

            {!searching && results.length > 0 && (
              <div className="sll-scroll max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {results.map((item) => (
                  <div
                    key={item.code}
                    className="flex items-center justify-between gap-3 p-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.02]"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-[color:var(--sll-b-brand-soft)] px-2 py-0.5 font-mono text-xs font-bold text-[color:var(--sll-b-brand)]">
                          NCM {formatNcm(item.code)}
                        </span>
                        {item.cest && (
                          <span className="rounded-lg bg-emerald-50 px-2 py-0.5 font-mono text-xs font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                            CEST {formatCest(item.cest)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-200">{item.description}</p>
                      {item.cestDescription && (
                        <p className="text-[11px] text-slate-400">ST: {item.cestDescription}</p>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => applySuggestion(item)}
                      className="shrink-0 rounded-xl bg-[color:var(--sll-b-brand)] text-xs font-semibold text-white hover:bg-[color:var(--sll-b-brand-hover)]"
                    >
                      <Check size={13} className="mr-1" /> Usar
                    </Button>
                  </div>
                ))}
              </div>
            )}

            {!searching && searchedOnce && !searchErr && results.length === 0 && (
              <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
                Nenhum NCM encontrado para "{query}". Tente usar o termo genérico do material ou peça (ex.: "camisa", "vestuário", "bolsa").
              </p>
            )}
          </div>
        )}
      </div>

      <div>
        <label className={lbl}>Origem da mercadoria</label>
        <select className={sel} value={t.origin ?? '0'} onChange={(e) => set({ origin: e.target.value })}>
          {ORIGINS.map((o) => <option key={o} value={o.slice(0, 1)}>{o}</option>)}
        </select>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <div>
          <label className={lbl}>NCM</label>
          <Input
            inputMode="numeric"
            maxLength={10}
            placeholder="0000.00.00"
            value={formatNcm(t.ncm)}
            onChange={(e) => set({ ncm: onlyDigits(e.target.value).slice(0, 8) })}
          />
          {ncmLen > 0 && ncmLen !== 8 && <p className={err}>O NCM precisa ter 8 dígitos.</p>}
        </div>
        <div>
          <label className={lbl}>CEST</label>
          <Input
            inputMode="numeric"
            maxLength={9}
            placeholder="00.000.00"
            value={formatCest(t.cest)}
            onChange={(e) => set({ cest: onlyDigits(e.target.value).slice(0, 7) })}
          />
          {cestLen > 0 && cestLen !== 7 && <p className={err}>O CEST precisa ter 7 dígitos.</p>}
          {cestLen === 0 && <p className={hint}>Opcional. Só para produtos com substituição tributária.</p>}
        </div>
        <div>
          <label className={lbl}>CFOP</label>
          <Input
            inputMode="numeric"
            maxLength={4}
            placeholder="5102"
            value={formatCfop(t.cfop)}
            onChange={(e) => set({ cfop: onlyDigits(e.target.value).slice(0, 4) })}
          />
          {cfopBad && <p className={err}>CFOP com 4 dígitos, começando em 1, 2, 3, 5, 6 ou 7.</p>}
          {!cfopBad && cfop === '' && <p className={hint}>Vazio = usa o CFOP padrão da loja (5102).</p>}
        </div>
        <div>
          <label className={lbl}>Tipo do item</label>
          <select className={sel} value={t.item_type ?? ''} onChange={(e) => set({ item_type: e.target.value })}>
            <option value="">Selecione</option>
            {ITEM_TYPES.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </div>
      </div>

      <details className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
        <summary className="cursor-pointer text-sm font-semibold">Alíquotas (ICMS, IPI, PIS, COFINS)</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-4">
          {rate('ICMS', 'icms_rate')}
          {rate('IPI', 'ipi_rate')}
          {rate('PIS', 'pis_rate')}
          {rate('COFINS', 'cofins_rate')}
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <div><label className={lbl}>CST ICMS</label><Input value={t.icms_cst ?? ''} onChange={(e) => set({ icms_cst: e.target.value })} /></div>
          <div><label className={lbl}>CST IPI</label><Input value={t.ipi_cst ?? ''} onChange={(e) => set({ ipi_cst: e.target.value })} /></div>
          <div><label className={lbl}>CST PIS</label><Input value={t.pis_cst ?? ''} onChange={(e) => set({ pis_cst: e.target.value })} /></div>
          <div><label className={lbl}>CST COFINS</label><Input value={t.cofins_cst ?? ''} onChange={(e) => set({ cofins_cst: e.target.value })} /></div>
        </div>
      </details>

      <div>
        <label className={lbl}>Informações adicionais (saem na nota)</label>
        <Textarea rows={4} value={t.additional_info ?? ''} onChange={(e) => set({ additional_info: e.target.value })} />
      </div>
    </div>
  );
}


