import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight, CheckCircle2, Clock, FileUp, Loader2, Package, RefreshCcw, Table2, Truck, Users,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { showError, showSuccess } from '@/utils/toast';
import {
  detectarMapeamento, importarClientes, importarProdutos, parseCsv,
} from '../services/migracaoImport';
import { importFornecedores, readSupplierCsv } from '../services/migracaoFornecedores';
import type { LinhaMigracao, PlataformaMigracao, ResumoImportacao } from '../services/migracaoImport';
import type { ParsedSupplier, SupplierImportResult } from '../services/migracaoFornecedores';

type TipoAba = 'produtos' | 'clientes' | 'fornecedores';

const CAMPOS_PRODUTOS: { key: string; label: string }[] = [
  { key: 'sku', label: 'Código / SKU *' },
  { key: 'name', label: 'Nome / Descrição *' },
  { key: 'price', label: 'Preço de venda' },
  { key: 'cost_price', label: 'Preço de custo' },
  { key: 'stock', label: 'Estoque' },
  { key: 'ean', label: 'EAN / Código de barras' },
  { key: 'ncm', label: 'NCM' },
  { key: 'cest', label: 'CEST' },
  { key: 'category', label: 'Categoria' },
  { key: 'weight_g', label: 'Peso (KG no arquivo)' },
  { key: 'active', label: 'Situação' },
];

const CAMPOS_CLIENTES: { key: string; label: string }[] = [
  { key: 'name', label: 'Nome *' },
  { key: 'document', label: 'CPF / CNPJ' },
  { key: 'email', label: 'E-mail' },
  { key: 'phone', label: 'Telefone' },
  { key: 'zip', label: 'CEP' },
  { key: 'street', label: 'Endereço' },
  { key: 'number', label: 'Número' },
  { key: 'district', label: 'Bairro' },
  { key: 'city', label: 'Cidade' },
  { key: 'state', label: 'UF' },
];

const NOME_PLATAFORMA: Record<PlataformaMigracao, string> = {
  bling: 'Bling detectado',
  tiny: 'Tiny detectado',
  generica: 'Formato genérico',
};

const PROXIMAS_FASES = [
  { titulo: 'Notas Fiscais', desc: 'Importação do cadastro de NF-e/NFC-e emitidas.' },
  { titulo: 'Pedidos & Vendas', desc: 'Histórico completo de pedidos do Bling/Tiny.' },
  { titulo: 'Contas a Pagar/Receber', desc: 'Financeiro em aberto e realizado.' },
  { titulo: 'Configurações da Empresa', desc: 'CNPJ, certificado e dados fiscais guiados.' },
];
export default function MigracaoPage() {
  const { storeId } = useLoja();
  const fileRef = useRef<HTMLInputElement>(null);

  const [tipo, setTipo] = useState<TipoAba>('produtos');
  const [fileName, setFileName] = useState('');
  const [colunas, setColunas] = useState<string[]>([]);
  const [linhas, setLinhas] = useState<LinhaMigracao[]>([]);
  const [mapa, setMapa] = useState<Record<string, string | null>>({});
  const [plataforma, setPlataforma] = useState<PlataformaMigracao>('generica');
  const [fornRows, setFornRows] = useState<ParsedSupplier[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [resumo, setResumo] = useState<ResumoImportacao | null>(null);
  const [resumoForn, setResumoForn] = useState<SupplierImportResult | null>(null);

  const campos = tipo === 'produtos' ? CAMPOS_PRODUTOS : CAMPOS_CLIENTES;
  const preview = useMemo(() => linhas.slice(0, 10), [linhas]);

  const resetFlow = () => {
    setFileName('');
    setLinhas([]);
    setColunas([]);
    setFornRows(null);
    setResumo(null);
    setResumoForn(null);
    setProgress({ done: 0, total: 0 });
  };

  const handleChangeTipo = (t: TipoAba) => {
    setTipo(t);
    resetFlow();
  };

  const handleFile = async (file?: File) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setFileName(file.name);
      setResumo(null);
      setResumoForn(null);
      if (tipo === 'fornecedores') {
        const rows = readSupplierCsv(text);
        setFornRows(rows);
        setProgress({ done: 0, total: rows.length });
      } else {
        const parsed = parseCsv(text);
        if (parsed.colunas.length === 0 || parsed.linhas.length === 0) {
          showError('Arquivo vazio ou em formato não reconhecido. Exporte um CSV do Bling ou Tiny.');
          return;
        }
        const det = detectarMapeamento(parsed.colunas, tipo);
        setColunas(parsed.colunas);
        setLinhas(parsed.linhas);
        setMapa(det.mapa);
        setPlataforma(det.plataforma);
      }
    } catch (e) {
      showError((e as Error).message || 'Não foi possível ler o arquivo.');
    }
  };

  const handleImport = async () => {
    if (!storeId) return;
    if (tipo === 'fornecedores') {
      if (!fornRows || fornRows.length === 0) { showError('Envie o arquivo de fornecedores primeiro.'); return; }
      setImporting(true);
      try {
        const res = await importFornecedores(storeId, fornRows, (done, total) => setProgress({ done, total }));
        setResumoForn(res);
        showSuccess(`Fornecedores: ${res.created} importado(s), ${res.skipped} já existente(s).`);
      } catch (e) {
        showError((e as Error).message || 'Erro na importação.');
      } finally {
        setImporting(false);
      }
      return;
    }
    if (!mapa.sku && tipo === 'produtos') { showError('Mapeie a coluna Código / SKU antes de importar.'); return; }
    if (!mapa.name) { showError('Mapeie a coluna de Nome/Descrição antes de importar.'); return; }
    setImporting(true);
    try {
      const fn = tipo === 'produtos' ? importarProdutos : importarClientes;
      const res = await fn(storeId, linhas, mapa, plataforma, (done, total) => setProgress({ done, total }));
      setResumo(res);
      showSuccess(`Importação concluída: ${res.atualizados} atualizado(s), ${res.criados} criado(s).`);
    } catch (e) {
      showError((e as Error).message || 'Erro na importação.');
    } finally {
      setImporting(false);
    }
  };

  const fileLoaded = tipo === 'fornecedores' ? Boolean(fornRows) : linhas.length > 0;
  const totalRegistros = tipo === 'fornecedores' ? (fornRows?.length ?? 0) : linhas.length;
  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Centro de Migração"
        subtitle="Chegou de outra plataforma? Importe seus dados do Bling, Tiny ou outro sistema em poucos cliques: envie o CSV, confira e importe — sem duplicar nada."
      />

      {/* Abas de tipo */}
      <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {(['produtos', 'clientes', 'fornecedores'] as TipoAba[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => handleChangeTipo(t)}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold transition ${
                tipo === t
                  ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                  : 'border-slate-200 text-slate-500 dark:border-slate-700'
              }`}
            >
              {t === 'produtos' ? <Package size={15} /> : t === 'clientes' ? <Users size={15} /> : <Truck size={15} />}
              {t === 'produtos' ? 'Produtos' : t === 'clientes' ? 'Clientes' : 'Fornecedores'}
            </button>
          ))}
        </div>

        <div
          onClick={() => fileRef.current?.click()}
          className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-10 text-center transition hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800/40"
        >
          <FileUp size={32} className="mb-3 text-[color:var(--sll-b-brand)]" />
          <p className="text-sm font-extrabold text-slate-800 dark:text-white">
            {fileName || 'Clique para escolher o arquivo CSV exportado do Bling ou Tiny'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {tipo === 'produtos' && 'Bling: Cadastros → Produtos → Exportar · Tiny: Produtos → Exportar (CSV)'}
            {tipo === 'clientes' && 'Bling: Cadastros → Clientes → Exportar · Tiny: Clientes → Exportar (CSV)'}
            {tipo === 'fornecedores' && 'Bling: Cadastros → Fornecedores → Exportar · Tiny: Fornecedores → Exportar (CSV)'}
          </p>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.txt,text/csv"
            className="hidden"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
        </div>
      </section>

      {/* Mapeamento (produtos/clientes) ou deteccao automatica (fornecedores) */}
      {fileLoaded && (
        <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-800 dark:text-white">
                <Table2 size={18} className="text-[color:var(--sll-b-brand)]" />
                {tipo === 'fornecedores' ? 'Fornecedores detectados' : 'Passo 2 · Conferir mapeamento'}
                <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[10px] font-extrabold text-[color:var(--sll-b-brand)]">
                  {tipo === 'fornecedores' ? `${totalRegistros} fornecedor(es)` : `${NOME_PLATAFORMA[plataforma]} · ${linhas.length} linha(s)`}
                </span>
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {tipo === 'fornecedores'
                  ? 'As colunas foram identificadas automaticamente. Fornecedores já cadastrados (mesmo CNPJ/CPF ou nome) não são duplicados.'
                  : 'Relacione as colunas do arquivo aos campos do Gestor. Registros com o mesmo SKU/CPF serão atualizados, não duplicados.'}
              </p>
            </div>
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleImport()}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[color:var(--sll-b-brand)] px-5 py-2.5 text-sm font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-50"
            >
              {importing ? <Loader2 size={15} className="animate-spin" /> : <ArrowRight size={15} />}
              Importar {totalRegistros} registro(s)
            </button>
          </div>

          {tipo !== 'fornecedores' && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {campos.map((c) => (
                <SllField key={c.key} label={c.label}>
                  <select
                    className={sllFieldCls}
                    value={mapa[c.key] ?? ''}
                    onChange={(e) => setMapa((m) => ({ ...m, [c.key]: e.target.value || null }))}
                  >
                    <option value="">- Não importar -</option>
                    {colunas.map((col) => (
                      <option key={col} value={col}>{col}</option>
                    ))}
                  </select>
                </SllField>
              ))}
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60">
                <tr>
                  {tipo === 'fornecedores'
                    ? ['Nome', 'CNPJ/CPF', 'Contato', 'Telefone', 'Cidade'].map((h) => (
                        <th key={h} className="px-3 py-2 font-extrabold text-slate-700 dark:text-slate-200">{h}</th>
                      ))
                    : campos.filter((c) => mapa[c.key]).map((c) => (
                        <th key={c.key} className="px-3 py-2 font-extrabold text-slate-700 dark:text-slate-200">{c.label}</th>
                      ))}
                </tr>
              </thead>
              <tbody>
                {tipo === 'fornecedores'
                  ? (fornRows || []).slice(0, 10).map((r, i) => (
                      <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="max-w-48 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.f.name}</td>
                        <td className="max-w-32 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.f.document}</td>
                        <td className="max-w-32 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.f.contact_name}</td>
                        <td className="max-w-32 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.f.phone}</td>
                        <td className="max-w-32 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.f.city}</td>
                      </tr>
                    ))
                  : preview.map((l, i) => (
                      <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                        {campos.filter((c) => mapa[c.key]).map((c) => (
                          <td key={c.key} className="max-w-48 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">
                            {mapa[c.key] ? (l[mapa[c.key]!] ?? '') : ''}
                          </td>
                        ))}
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-400">Pré-visualização das 10 primeiras linhas.</p>
        </section>
      )}

      {/* Progresso / resultado */}
      {(importing || resumo || resumoForn) && (
        <section className="space-y-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-800 dark:text-white">
            <RefreshCcw
              size={17}
              className={importing ? 'animate-spin text-[color:var(--sll-b-brand)]' : 'text-[color:var(--sll-b-brand)]'}
            />
            {importing ? 'Importando...' : 'Importação concluída'}
          </h2>

          {progress.total > 0 && (
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-[color:var(--sll-b-brand)] transition-all"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
              />
            </div>
          )}

          {resumo && (
            <div className="flex flex-wrap gap-2 text-xs font-bold">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                <CheckCircle2 size={12} /> {resumo.criados + resumo.atualizados} registro(s) importado(s)
              </span>
              {resumo.erros.length > 0 && (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800">{resumo.erros.length} aviso(s)</span>
              )}
            </div>
          )}
          {resumoForn && (
            <div className="flex flex-wrap gap-2 text-xs font-bold">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                <CheckCircle2 size={12} /> {resumoForn.created} fornecedor(es) importado(s)
              </span>
              {resumoForn.skipped > 0 && (
                <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {resumoForn.skipped} já existente(s) - não duplicado(s)
                </span>
              )}
              {resumoForn.errors.length > 0 && (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800">{resumoForn.errors.length} erro(s)</span>
              )}
            </div>
          )}
          {(resumo?.erros?.length || resumoForn?.errors?.length) ? (
            <div className="space-y-1">
              {(resumo?.erros ?? []).map((err, i) => (
                <p key={`r${i}`} className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{err}</p>
              ))}
              {(resumoForn?.errors ?? []).map((err, i) => (
                <p key={`f${i}`} className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  {err.ref}: {err.msg}
                </p>
              ))}
            </div>
          ) : null}
        </section>
      )}

      {/* Proximas fases */}
      <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-800 dark:text-white">
          <Clock size={17} className="text-[color:var(--sll-b-brand)]" />
          Próximas fases do Centro de Migração
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PROXIMAS_FASES.map((f) => (
            <div key={f.titulo} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <p className="text-sm font-extrabold text-slate-800 dark:text-white">{f.titulo}</p>
              <p className="mt-1 text-xs text-slate-500">{f.desc}</p>
              <span className="mt-2 inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                Em breve
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}