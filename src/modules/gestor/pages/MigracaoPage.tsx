import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowRight, CheckCircle2, FileUp, Loader2, Package, Receipt,
  ShoppingCart, Table2, Truck, Users, X } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { showError } from '@/utils/toast';
import {
  detectarMapeamento, importarClientes, importarProdutos, parseCsv,
} from '../services/migracaoImport';
import { importFornecedores, readSupplierCsv } from '../services/migracaoFornecedores';
import { CAMPOS_PEDIDOS, buildPedidosGroups, detectarMapeamentoPedidos, importPedidos } from '../services/migracaoPedidos';
import { importNFs, readNFsCsv } from '../services/migracaoNFs';
import { xmlParaLinhaNF } from '../services/migracaoBackupCompleto';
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

const TAB_LABEL_PLURAL: Record<Tab, string> = {
  produtos: 'Produtos',
  clientes: 'Clientes',
  fornecedores: 'Fornecedores',
  pedidos: 'Pedidos',
  nfs: 'Notas Fiscais',
};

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
  nfs: 'Bling: Notas Fiscais → Exportar (CSV) · Tiny: NFs → Exportar (CSV) · Ou selecione um ou mais arquivos XML de NF-e',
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
  const [modalOpen, setModalOpen] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [resumo, setResumo] = useState(null as ResumoImportacao | null);
  const [resumoForn, setResumoForn] = useState(null as SupplierImportResult | null);
  const [resumoPed, setResumoPed] = useState(null as PedidoImportResult | null);
  const [resumoNF, setResumoNF] = useState(null as NFImportResult | null);

  const campos = tipo === 'produtos' ? CAMPOS_PRODUTOS : tipo === 'pedidos' ? CAMPOS_PEDIDOS : CAMPOS_CLIENTES;
  const usaMapeamento = tipo === 'produtos' || tipo === 'clientes' || tipo === 'pedidos';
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
    setModalOpen(false);
    setProgress({ done: 0, total: 0 });
  };

  const handleChangeTipo = (t: Tab) => {
    setTipo(t);
    resetFlow();
  };

  const handleFile = async (files: File[]) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!files || files.length === 0) return;
    try {
      resetFlow();
      const xmlFiles = files.filter((f) => f.name.toLowerCase().endsWith('.xml'));
      if (tipo === 'nfs' && xmlFiles.length > 0) {
        const csvFiles = files.filter((f) => !f.name.toLowerCase().endsWith('.xml'));
        const rowsOut: ParsedNF[] = [];
        let plat: PlataformaMigracao = 'generica';
        const xmlLines: string[] = [];
        for (const xf of xmlFiles) {
          const line = xmlParaLinhaNF(await xf.text());
          if (line) xmlLines.push(line);
        }
        if (xmlLines.length > 0) {
          const xmlCsv = 'numero,serie,situacao,data emissao,destinatario,cpf cnpj,email,valor total,chave de acesso,protocolo\n' + xmlLines.join('\n');
          rowsOut.push(...readNFsCsv(xmlCsv, 'generica'));
        }
        for (const cf of csvFiles) {
          const txt = await cf.text();
          const det = detectarMapeamento(parseCsv(txt).colunas, 'produtos');
          plat = det.plataforma;
          rowsOut.push(...readNFsCsv(txt, det.plataforma));
        }
        if (rowsOut.length === 0) {
          showError('Nenhum XML ou CSV de NF-e legível foi encontrado.');
          return;
        }
        setFileName(files.length === 1 ? files[0].name : `${files.length} arquivo(s) selecionado(s)`);
        setPlataforma(plat);
        setNFRows(rowsOut);
        setProgress({ done: 0, total: rowsOut.length });
        return;
      }

      const file = files[0];
      const text = await file.text();
      setFileName(file.name);
      if (tipo === 'fornecedores') {
        const rows = readSupplierCsv(text);
        setFornRows(rows);
        setProgress({ done: 0, total: rows.length });
      } else if (tipo === 'pedidos') {
        const parsed = parseCsv(text);
        if (parsed.colunas.length === 0 || parsed.linhas.length === 0) {
          showError('Arquivo vazio ou em formato não reconhecido. Exporte um CSV do Bling ou Tiny.');
          return;
        }
        const detPlat = detectarMapeamento(parsed.colunas, 'produtos');
        const plat: PlataformaMigracao = parsed.colunas.some((c) => /comprador/i.test(c)) ? 'bling' : detPlat.plataforma;
        const mapaPed = detectarMapeamentoPedidos(parsed.colunas);
        setColunas(parsed.colunas);
        setLinhas(parsed.linhas);
        setMapa(mapaPed);
        setPlataforma(plat);
        const groups = buildPedidosGroups(parsed.linhas, plat, mapaPed);
        if (groups.length === 0) {
          showError('Nenhuma linha com Número de Pedido válido foi encontrada.');
          return;
        }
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
    if (usaMapeamento) {
      if (tipo === 'pedidos') {
        if (!mapa.number) {
          showError('Mapeie a coluna Número do Pedido antes de importar.');
          return;
        }
        if (!mapa.customer_name) {
          showError('Mapeie a coluna Nome do Cliente / Comprador antes de importar.');
          return;
        }
      } else {
        if (!mapa.sku && tipo === 'produtos') {
          showError('Mapeie a coluna Código / SKU antes de importar.');
          return;
        }
        if (!mapa.name) {
          showError('Mapeie a coluna de Nome/Descrição antes de importar.');
          return;
        }
      }
    }

    setResumo(null);
    setResumoForn(null);
    setResumoPed(null);
    setResumoNF(null);
    setProgress({ done: 0, total: totalRegistros });
    setImporting(true);
    setModalOpen(true);

    try {
      if (tipo === 'fornecedores') {
        if (!fornRows?.length) throw new Error('Envie o arquivo de fornecedores primeiro.');
        const r = await importFornecedores(storeId, fornRows, (d, t) => setProgress({ done: d, total: t }));
        setProgress({ done: r.created + r.skipped, total: Math.max(1, r.created + r.skipped) });
        setResumoForn(r);
      } else if (tipo === 'pedidos') {
        if (!pedGroups?.length) throw new Error('Envie o arquivo de pedidos primeiro.');
        const r = await importPedidos(storeId, plataforma, pedGroups, (d, t) => setProgress({ done: d, total: t }));
        setProgress({ done: r.created + r.skipped, total: Math.max(1, r.created + r.skipped) });
        setResumoPed(r);
      } else if (tipo === 'nfs') {
        if (!nfRows?.length) throw new Error('Envie o arquivo de notas fiscais primeiro.');
        const r = await importNFs(storeId, plataforma, nfRows, (d, t) => setProgress({ done: d, total: t }));
        setProgress({ done: r.created + r.skipped, total: Math.max(1, r.created + r.skipped) });
        setResumoNF(r);
      } else {
        const r =
          tipo === 'produtos'
            ? await importarProdutos(storeId, linhas, mapa, plataforma, (d, t) => setProgress({ done: d, total: t }), {
                modoConflito,
                incluirInativos,
              })
            : await importarClientes(storeId, linhas, mapa, plataforma, (d, t) => setProgress({ done: d, total: t }));
        setProgress((prev) => ({ done: Math.max(1, prev.total), total: Math.max(1, prev.total) }));
        setResumo(r);
      }
    } catch (e) {
      setModalOpen(false);
      showError((e as Error).message || 'Erro na importação.');
    } finally {
      setImporting(false);
    }
  };

  const temResumo = Boolean(resumo || resumoForn || resumoPed || resumoNF);
  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

  const modalStats = useMemo(() => {
    if (resumo) {
      return {
        criados: resumo.criados,
        atualizados: resumo.atualizados,
        ignorados: resumo.ignorados,
        erros: resumo.erros,
      };
    }
    if (resumoForn) {
      return {
        criados: resumoForn.created,
        atualizados: 0,
        ignorados: resumoForn.skipped,
        erros: resumoForn.errors.map((e) => `${e.ref}: ${e.msg}`),
      };
    }
    if (resumoPed) {
      return {
        criados: resumoPed.created,
        atualizados: 0,
        ignorados: resumoPed.skipped,
        erros: resumoPed.errors.map((e) => `${e.ref}: ${e.msg}`),
      };
    }
    if (resumoNF) {
      return {
        criados: resumoNF.created,
        atualizados: 0,
        ignorados: resumoNF.skipped,
        erros: resumoNF.errors.map((e) => `${e.ref}: ${e.msg}`),
      };
    }
    return null;
  }, [resumo, resumoForn, resumoPed, resumoNF]);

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
            {fileName || 'Clique para escolher o arquivo CSV'}
          </p>
          <p className="mt-1 text-xs text-slate-500">{HELP_UPLOAD[tipo]}</p>
          <input
            ref={fileRef}
            type="file"
            multiple={tipo === 'nfs'}
            accept={tipo === 'nfs' ? '.csv,.txt,.xml,text/csv,text/xml,application/xml' : '.csv,.txt,text/csv'}
            className="hidden"
            onChange={(e) => void handleFile(Array.from(e.target.files ?? []))}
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
                    onChange={(e) => {
                      const nextMapa = { ...mapa, [c.key]: e.target.value || null };
                      setMapa(nextMapa);
                      if (tipo === 'pedidos') {
                        try {
                          setPedGroups(buildPedidosGroups(linhas, plataforma, nextMapa));
                        } catch {
                          setPedGroups([]);
                        }
                      }
                    }}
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
                  {usaMapeamento && tipo !== 'pedidos' && campos.filter((c) => mapa[c.key]).map((c) => (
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
                {usaMapeamento && tipo !== 'pedidos' && preview.map((l, i) => (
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


      {/* MODAL CENTRALIZADO DE PROGRESSO E RESULTADO DA IMPORTAÇÃO */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                {importing ? (
                  <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
                ) : (
                  <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                )}
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {importing
                    ? `Importando ${TAB_LABEL_PLURAL[tipo]}...`
                    : `Importação de ${TAB_LABEL_PLURAL[tipo]} Concluída`}
                </h3>
              </div>
              {!importing && (
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Fechar"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
                >
                  <X size={18} />
                </button>
              )}
            </div>

            <div className="space-y-5 p-6">
              {/* Barra de progresso com porcentagem */}
              <div className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {importing
                      ? 'Processando lote de registros no catálogo...'
                      : 'Processamento finalizado'}
                  </span>
                  <span className="text-2xl font-black tabular-nums text-[color:var(--sll-b-brand)]">
                    {importing ? `${pct}%` : '100%'}
                  </span>
                </div>

                <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-[color:var(--sll-b-brand)] transition-all duration-300"
                    style={{ width: `${importing ? pct : 100}%` }}
                  />
                </div>

                {importing && (
                  <p className="text-right text-[11px] font-medium tabular-nums text-slate-400">
                    {progress.done} de {progress.total} registro(s)
                  </p>
                )}
              </div>

              {/* Resumo detalhado ao finalizar */}
              {!importing && temResumo && modalStats && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/70 p-3.5 text-center dark:border-emerald-900/50 dark:bg-emerald-950/30">
                      <p className="text-2xl font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                        {modalStats.criados}
                      </p>
                      <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                        Criados
                      </p>
                    </div>

                    <div className="rounded-xl border border-sky-200/70 bg-sky-50/70 p-3.5 text-center dark:border-sky-900/50 dark:bg-sky-950/30">
                      <p className="text-2xl font-black tabular-nums text-sky-600 dark:text-sky-400">
                        {modalStats.atualizados}
                      </p>
                      <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                        Atualizados
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-center dark:border-slate-800 dark:bg-slate-800/50">
                      <p className="text-2xl font-black tabular-nums text-slate-600 dark:text-slate-300">
                        {modalStats.ignorados}
                      </p>
                      <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Ignorados
                      </p>
                    </div>
                  </div>

                  {modalStats.erros.length > 0 && (
                    <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50/80 p-3 dark:border-amber-900/50 dark:bg-amber-950/30">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                        <AlertTriangle size={14} />
                        Observações ({modalStats.erros.length})
                      </p>
                      {modalStats.erros.map((errItem, idx) => (
                        <p key={idx} className="text-xs text-amber-700 dark:text-amber-200">
                          {errItem}
                        </p>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
                    {tipo === 'produtos' && (
                      <button
                        type="button"
                        onClick={() => { window.location.href = '/dashboard/modules/gestor/produtos'; }}
                        className="cursor-pointer rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Ver catálogo de produtos
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      className="cursor-pointer rounded-xl bg-[color:var(--sll-b-brand)] px-5 py-2 text-xs font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)]"
                    >
                      Concluir
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


