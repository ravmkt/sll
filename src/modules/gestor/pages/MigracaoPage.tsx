import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight, CheckCircle2, FileUp, Loader2, Package, Receipt, RefreshCcw,
  ShoppingCart, Table2, Truck, Users } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { showError, showSuccess } from '@/utils/toast';
import {
  detectarMapeamento, importarClientes, importarProdutos, parseCsv,
} from '../services/migracaoImport';
import { importFornecedores, readSupplierCsv } from '../services/migracaoFornecedores';
import { importPedidos, readPedidosCsv } from '../services/migracaoPedidos';
import { importNFs, readNFsCsv } from '../services/migracaoNFs';
import type { LinhaMigracao, ModoConflitoSku, PlataformaMigracao, ResumoImportacao } from '../services/migracaoImport';
import type { ParsedSupplier, SupplierImportResult } from '../services/migracaoFornecedores';
import type { ParsedPedidoGroup, PedidoImportResult } from '../services/migracaoPedidos';
import type { ParsedNF, NFImportResult } from '../services/migracaoNFs';

type Tab = 'produtos' | 'clientes' | 'fornecedores' | 'pedidos' | 'nfs';

const TABS: { key: Tab; label: string }[] = [
  { key: 'produtos', label: 'Produtos' },
  { key: 'clientes', label: 'Clientes' },
  { key: 'fornecedores', label: 'Fornecedores' },
  { key: 'pedidos', label: 'Pedidos' },
  { key: 'nfs', label: 'Notas Fiscais' },
];

const TAB_ICON: Record<Tab, any> = {
  produtos: Package,
  clientes: Users,
  fornecedores: Truck,
  pedidos: ShoppingCart,
  nfs: Receipt,
};

const HELP_UPLOAD: Record<Tab, string> = {
  produtos: 'Bling: Cadastros → Produtos → Exportar · Tiny: Produtos → Exportar (CSV)',
  clientes: 'Bling: Cadastros → Clientes → Exportar · Tiny: Clientes → Exportar (CSV)',
  fornecedores: 'Bling: Cadastros → Fornecedores → Exportar · Tiny: Fornecedores → Exportar (CSV)',
  pedidos: 'Bling: Vendas → Pedidos de venda → Exportar (CSV) · Tiny: Vendas → Exportar (CSV)',
  nfs: 'Bling: Notas Fiscais → Exportar (CSV) · Tiny: NFs → Exportar (CSV)',
};

const CAMPOS_PRODUTOS: { key: string; label: string }[] = [
  { key: 'sku', label: 'Código / SKU *' },
  { key: 'parent_sku', label: 'Código pai (variação)' },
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
  { titulo: 'Contas a Pagar/Receber', desc: 'Financeiro em aberto e realizado do sistema de origem.' },
  { titulo: 'Configurações da Empresa', desc: 'CNPJ, IE, certificado e dados fiscais em formulário guiado.' },
  { titulo: 'Estoque Inicial', desc: 'Saldos por SKU derivados da importação de produtos.' },
  { titulo: 'Migração via API', desc: 'Importação direta pelas APIs oficiais do Bling/Tiny (sem CSV).' },
];

export default function MigracaoPage() {
  const { storeId } = useLoja();
  const fileRef = useRef(null as HTMLInputElement | null);

  const [tipo, setTipo] = useState('produtos' as Tab);
  const [fileName, setFileName] = useState('');
  const [colunas, setColunas] = useState([] as string[]);
  const [linhas, setLinhas] = useState([] as LinhaMigracao[]);
  const [mapa, setMapa] = useState({} as Record<string, string | null>);
  const [plataforma, setPlataforma] = useState('generica' as PlataformaMigracao);
  const [modoConflito, setModoConflito] = useState('ignorar' as ModoConflitoSku);
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [fornRows, setFornRows] = useState(null as ParsedSupplier[] | null);
  const [pedGroups, setPedGroups] = useState(null as ParsedPedidoGroup[] | null);
  const [nfRows, setNFRows] = useState(null as ParsedNF[] | null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [resumo, setResumo] = useState(null as ResumoImportacao | null);
  const [resumoForn, setResumoForn] = useState(null as SupplierImportResult | null);
  const [resumoPed, setResumoPed] = useState(null as PedidoImportResult | null);
  const [resumoNF, setResumoNF] = useState(null as NFImportResult | null);

  const campos = tipo === 'produtos' ? CAMPOS_PRODUTOS : CAMPOS_CLIENTES;
  const usaMapeamento = tipo === 'produtos' || tipo === 'clientes';
  const preview = useMemo(() => linhas.slice(0, 10), [linhas]);

  const resetFlow = () => {
    setFileName('');
    setLinhas([]);
    setColunas([]);
    setFornRows(null);
    setPedGroups(null);
    setNFRows(null);
    setResumo(null);
    setResumoForn(null);
    setResumoPed(null);
    setResumoNF(null);
    setProgress({ done: 0, total: 0 });
  };

  const handleChangeTipo = (t: Tab) => {
    setTipo(t);
    resetFlow();
  };

  const handleFile = async (file?: File) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      resetFlow();
      setFileName(file.name);
      if (tipo === 'fornecedores') {
        const rows = readSupplierCsv(text);
        setFornRows(rows);
        setProgress({ done: 0, total: rows.length });
      } else if (tipo === 'pedidos') {
        const det = detectarMapeamento(parseCsv(text).colunas, 'produtos');
        setPlataforma(det.plataforma);
        const groups = readPedidosCsv(text, det.plataforma);
        setPedGroups(groups);
        setProgress({ done: 0, total: groups.length });
      } else if (tipo === 'nfs') {
        const det = detectarMapeamento(parseCsv(text).colunas, 'produtos');
        setPlataforma(det.plataforma);
        const rows = readNFsCsv(text, det.plataforma);
        setNFRows(rows);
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

  const totalRegistros =
    tipo === 'fornecedores' ? (fornRows?.length ?? 0)
    : tipo === 'pedidos' ? (pedGroups?.length ?? 0)
    : tipo === 'nfs' ? (nfRows?.length ?? 0)
    : linhas.length;

  const fileLoaded = totalRegistros > 0;

  const handleImport = async () => {
    if (!storeId) return;
    setImporting(true);
    try {
      if (tipo === 'fornecedores') {
        if (!fornRows?.length) throw new Error('Envie o arquivo de fornecedores primeiro.');
        const r = await importFornecedores(storeId, fornRows, (d, t) => setProgress({ done: d, total: t }));
        setResumoForn(r);
        showSuccess(`Fornecedores: ${r.created} importado(s), ${r.skipped} já existente(s).`);
      } else if (tipo === 'pedidos') {
        if (!pedGroups?.length) throw new Error('Envie o arquivo de pedidos primeiro.');
        const r = await importPedidos(storeId, plataforma, pedGroups, (d, t) => setProgress({ done: d, total: t }));
        setResumoPed(r);
        showSuccess(`Pedidos: ${r.created} importado(s), ${r.skipped} já existente(s).`);
      } else if (tipo === 'nfs') {
        if (!nfRows?.length) throw new Error('Envie o arquivo de notas fiscais primeiro.');
        const r = await importNFs(storeId, plataforma, nfRows, (d, t) => setProgress({ done: d, total: t }));
        setResumoNF(r);
        showSuccess(`Notas fiscais: ${r.created} importada(s), ${r.skipped} já existente(s).`);
      } else {
        if (!mapa.sku && tipo === 'produtos') throw new Error('Mapeie a coluna Código / SKU antes de importar.');
        if (!mapa.name) throw new Error('Mapeie a coluna de Nome/Descrição antes de importar.');
        const r =
          tipo === 'produtos'
            ? await importarProdutos(storeId, linhas, mapa, plataforma, (d, t) => setProgress({ done: d, total: t }), {
                modoConflito,
                incluirInativos,
              })
            : await importarClientes(storeId, linhas, mapa, plataforma, (d, t) => setProgress({ done: d, total: t }));
        setResumo(r);
        showSuccess(
          `Concluído: ${r.criados} criado(s), ${r.atualizados} atualizado(s)${r.ignorados ? `, ${r.ignorados} ignorado(s)` : ''}.`,
        );
      }
    } catch (e) {
      showError((e as Error).message || 'Erro na importação.');
    } finally {
      setImporting(false);
    }
  };
  const temResumo = Boolean(resumo || resumoForn || resumoPed || resumoNF);

  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Centro de Migração"
        subtitle="Chegou de outra plataforma? Importe produtos, clientes, fornecedores, pedidos e notas fiscais do Bling, Tiny ou outro sistema — sem duplicar nada."
      />

      <div className="grid gap-3 lg:grid-cols-2">
        <button
          type="button"
          onClick={() => { window.location.href = "/dashboard/modules/gestor/migracao-completo"; }}
          className="group cursor-pointer overflow-hidden rounded-2xl border-2 border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-bg-0)] p-4 text-left transition hover:shadow-md"
        >
          <img src="/assets/platforms/erp-bling.png" alt="Bling" className="mx-auto max-h-20 w-full object-contain" />
          <p className="mt-3 text-center text-xs text-slate-500 group-hover:text-[color:var(--sll-b-brand)]">
            Backup Completo: envie todos os CSVs + XMLs de uma vez - produtos, clientes, fornecedores, pedidos e NFs.
          </p>
        </button>
        <button
          type="button"
          onClick={() => { window.location.href = "/dashboard/modules/gestor/migracao-completo?erp=tiny"; }}
          className="group cursor-pointer overflow-hidden rounded-2xl border-2 border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-bg-0)] p-4 text-left transition hover:shadow-md"
        >
          <img src="/assets/platforms/erp-tiny.png" alt="Tiny" className="mx-auto max-h-20 w-full object-contain" />
          <p className="mt-3 text-center text-xs text-slate-500 group-hover:text-[color:var(--sll-b-brand)]">
            Exporte os CSVs do Tiny e envie aqui - o SLL identifica cada arquivo e importa na ordem certa.
          </p>
        </button>
      </div>

      {/* Abas + upload */}
      <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {TABS.map((t) => {
            const Icon = TAB_ICON[t.key];
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => handleChangeTipo(t.key)}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold transition ${
                  tipo === t.key
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                    : 'border-slate-200 text-slate-500 dark:border-slate-700'
                }`}
              >
                <Icon size={15} />
                {t.label}
              </button>
            );
          })}
        </div>

        <div
          onClick={() => fileRef.current?.click()}
          className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-10 text-center transition hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800/40"
        >
          <FileUp size={32} className="mb-3 text-[color:var(--sll-b-brand)]" />
          <p className="text-sm font-extrabold text-slate-800 dark:text-white">
            {fileName || 'Clique para escolher o arquivo CSV exportado do Bling ou Tiny'}
          </p>
          <p className="mt-1 text-xs text-slate-500">{HELP_UPLOAD[tipo]}</p>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.txt,text/csv"
            className="hidden"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
        </div>
      </section>

      {/* Conferencia + importacao */}
      {fileLoaded && (
        <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-800 dark:text-white">
                <Table2 size={18} className="text-[color:var(--sll-b-brand)]" />
                {usaMapeamento ? 'Passo 2 · Conferir mapeamento' : 'Colunas detectadas automaticamente'}
                <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[10px] font-extrabold text-[color:var(--sll-b-brand)]">
                  {NOME_PLATAFORMA[plataforma]} · {totalRegistros} registro(s)
                </span>
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Registros já existentes (mesmo SKU, CPF/CNPJ ou número) não são duplicados.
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

          {tipo === 'produtos' && (
            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 dark:border-slate-700 dark:bg-slate-800/40">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                  Se o SKU já existir no catálogo:
                </label>
                <select
                  className={`${sllFieldCls} mt-1.5`}
                  value={modoConflito}
                  onChange={(e) => setModoConflito(e.target.value as ModoConflitoSku)}
                >
                  <option value="ignorar">Ignorar (não importar nem alterar o existente)</option>
                  <option value="atualizar">Atualizar dados do produto existente</option>
                </select>
              </div>
              <div className="flex flex-col justify-center">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={incluirInativos}
                    onChange={(e) => setIncluirInativos(e.target.checked)}
                    className="h-4 w-4"
                  />
                  Importar também produtos inativos
                </label>
                <p className="mt-1 text-[11px] text-slate-500">
                  Por padrão, traz somente produtos ativos. Itens marcados como Excluídos no Bling/Tiny são sempre ignorados.
                </p>
              </div>
            </div>
          )}

          {usaMapeamento && (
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
                  {tipo === 'fornecedores' && ['Nome', 'CNPJ/CPF', 'Contato', 'Telefone', 'Cidade'].map((h) => (
                    <th key={h} className="px-3 py-2 font-extrabold text-slate-700 dark:text-slate-200">{h}</th>
                  ))}
                  {tipo === 'pedidos' && ['Pedido', 'Cliente', 'Itens', 'Total', 'Situação'].map((h) => (
                    <th key={h} className="px-3 py-2 font-extrabold text-slate-700 dark:text-slate-200">{h}</th>
                  ))}
                  {tipo === 'nfs' && ['NF', 'Série', 'Destinatário', 'Total', 'Situação'].map((h) => (
                    <th key={h} className="px-3 py-2 font-extrabold text-slate-700 dark:text-slate-200">{h}</th>
                  ))}
                  {usaMapeamento && campos.filter((c) => mapa[c.key]).map((c) => (
                    <th key={c.key} className="px-3 py-2 font-extrabold text-slate-700 dark:text-slate-200">{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tipo === 'fornecedores' && (fornRows || []).slice(0, 10).map((r, i) => (
                  <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="max-w-48 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.f.name}</td>
                    <td className="max-w-32 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.f.document}</td>
                    <td className="max-w-32 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.f.contact_name}</td>
                    <td className="max-w-32 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.f.phone}</td>
                    <td className="max-w-32 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.f.city}</td>
                  </tr>
                ))}
                {tipo === 'pedidos' && (pedGroups || []).slice(0, 10).map((g, i) => (
                  <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-3 py-1.5 font-mono text-slate-600 dark:text-slate-300">{g.number}</td>
                    <td className="max-w-40 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{g.customerName || '-'}</td>
                    <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">{g.items.length}</td>
                    <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">
                      {g.orderTotal != null ? g.orderTotal.toFixed(2) : '-'}
                    </td>
                    <td className="px-3 py-1.5 font-bold text-slate-700 dark:text-slate-200">{g.status}</td>
                  </tr>
                ))}
                {tipo === 'nfs' && (nfRows || []).slice(0, 10).map((r, i) => (
                  <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-3 py-1.5 font-mono text-slate-600 dark:text-slate-300">{r.number}</td>
                    <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.serie}</td>
                    <td className="max-w-40 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.recipient_name || '-'}</td>
                    <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.total.toFixed(2)}</td>
                    <td className="px-3 py-1.5 font-bold text-slate-700 dark:text-slate-200">{r.status}</td>
                  </tr>
                ))}
                {usaMapeamento && preview.map((l, i) => (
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
      {(importing || temResumo) && (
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

          <div className="flex flex-wrap gap-2 text-xs font-bold">
            {resumo && (
              <>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                  <CheckCircle2 size={12} /> {resumo.criados} criado(s) · {resumo.atualizados} atualizado(s)
                </span>
                {resumo.ignorados > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {resumo.ignorados} ignorado(s)
                  </span>
                )}
              </>
            )}
            {resumoForn && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                <CheckCircle2 size={12} /> {resumoForn.created} fornecedor(es) · {resumoForn.skipped} já existente(s)
              </span>
            )}
            {resumoPed && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                <CheckCircle2 size={12} /> {resumoPed.created} pedido(s) · {resumoPed.items_created} item(ns) · {resumoPed.skipped} já existente(s)
              </span>
            )}
            {resumoNF && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                <CheckCircle2 size={12} /> {resumoNF.created} nota(s) · {resumoNF.skipped} já existente(s)
              </span>
            )}
          </div>

          {temResumo && (
            <div className="space-y-1">
              {[
                ...(resumo?.erros ?? []).map((e) => e),
                ...(resumoForn?.errors ?? []).map((e) => `${e.ref}: ${e.msg}`),
                ...(resumoPed?.errors ?? []).map((e) => `${e.ref}: ${e.msg}`),
                ...(resumoNF?.errors ?? []).map((e) => `${e.ref}: ${e.msg}`),
              ].map((msg, i) => (
                <p key={i} className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  {msg}
                </p>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Proximas fases */}
      <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-800 dark:text-white">
          <RefreshCcw size={17} className="text-[color:var(--sll-b-brand)]" />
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
