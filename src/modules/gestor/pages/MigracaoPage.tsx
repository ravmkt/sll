import { maskDocument } from '../utils/privacy';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowDownCircle, ArrowRight, ArrowUpCircle, CheckCircle2, FileUp, HelpCircle,
  Layers, Loader2, Package, Receipt, ShoppingCart, Table2, Truck, Users, X,
} from 'lucide-react';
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
import { importSaldos, lerSaldosStream, xmlParaLinhaNF } from '../services/migracaoBackupCompleto';
import { importLancamentos, readLancamentos } from '../services/migracaoFinanceiro';
import {
  executarTarefaMigracao, inscreverTarefaMigracao, limparResumoTarefaMigracao,
} from '../services/migracaoFundo';
import type { BgTaskState } from '../services/migracaoFundo';
import type { LinhaMigracao, ModoConflitoSku, PlataformaMigracao } from '../services/migracaoImport';
import type { ParsedSupplier } from '../services/migracaoFornecedores';
import type { ParsedPedidoGroup } from '../services/migracaoPedidos';
import type { ParsedNF } from '../services/migracaoNFs';
import type { Lancamento } from '../services/migracaoFinanceiro';

type Tab =
  | 'produtos'
  | 'clientes'
  | 'fornecedores'
  | 'pedidos'
  | 'nfs'
  | 'saldos'
  | 'fin_pagar'
  | 'fin_receber';

const TABS: { key: Tab; label: string }[] = [
  { key: 'produtos', label: 'Produtos' },
  { key: 'clientes', label: 'Clientes' },
  { key: 'fornecedores', label: 'Fornecedores' },
  { key: 'pedidos', label: 'Pedidos' },
  { key: 'nfs', label: 'Notas Fiscais' },
  { key: 'saldos', label: 'Saldos de Estoque' },
  { key: 'fin_pagar', label: 'Contas a Pagar' },
  { key: 'fin_receber', label: 'Contas a Receber' },
];

const TAB_LABEL_PLURAL: Record<Tab, string> = {
  produtos: 'Produtos',
  clientes: 'Clientes',
  fornecedores: 'Fornecedores',
  pedidos: 'Pedidos',
  nfs: 'Notas Fiscais',
  saldos: 'Saldos de Estoque',
  fin_pagar: 'Contas a Pagar',
  fin_receber: 'Contas a Receber',
};

const TAB_ICON: Record<Tab, any> = {
  produtos: Package,
  clientes: Users,
  fornecedores: Truck,
  pedidos: ShoppingCart,
  nfs: Receipt,
  saldos: Layers,
  fin_pagar: ArrowUpCircle,
  fin_receber: ArrowDownCircle,
};

const HELP_UPLOAD: Record<Tab, string> = {
  produtos: 'Formato aceito: .csv',
  clientes: 'Formato aceito: .csv',
  fornecedores: 'Formato aceito: .csv',
  pedidos: 'Formato aceito: .csv',
  nfs: 'Formatos aceitos: .csv ou .xml (um ou vários arquivos)',
  saldos: 'Formato aceito: .csv (colunas de SKU/código e saldo)',
  fin_pagar: 'Formato aceito: .csv',
  fin_receber: 'Formato aceito: .csv',
};

const TUTORIAIS_ERP: Record<'bling' | 'tiny', {
  nome: string;
  logo: string;
  dica: string;
  passos: { titulo: string; caminho: string }[];
}> = {
  bling: {
    nome: 'Bling',
    logo: '/assets/platforms/erp-bling.png',
    dica: 'Dica: você também pode baixar tudo de uma vez em Configurações → Backup → tudo ativado → Formato CSV → Gerar arquivo, extrair o ZIP (e o nfe.zip) e enviar cada arquivo na aba correspondente aqui.',
    passos: [
      { titulo: 'Produtos', caminho: 'Cadastros → Produtos → Mais ações → Exportar planilha (CSV).' },
      { titulo: 'Clientes e Fornecedores', caminho: 'Cadastros → Clientes e Fornecedores → Exportar planilha (CSV).' },
      { titulo: 'Pedidos de venda', caminho: 'Vendas → Pedidos de venda → Mais ações → Exportar pedidos (CSV).' },
      { titulo: 'Notas Fiscais', caminho: 'Vendas → Notas fiscais → Exportar XML (ou CSV) das notas emitidas.' },
      { titulo: 'Saldos de Estoque', caminho: 'Cadastros → Produtos → Exportar saldos de estoque (CSV com código/SKU e saldo).' },
      { titulo: 'Contas a Pagar', caminho: 'Financeiro → Contas a pagar → Exportar planilha (CSV).' },
      { titulo: 'Contas a Receber', caminho: 'Financeiro → Contas a receber → Exportar planilha (CSV).' },
    ],
  },
  tiny: {
    nome: 'Tiny',
    logo: '/assets/platforms/erp-tiny.png',
    dica: 'Dica: prefira exportar em formato CSV (UTF-8) e envie cada arquivo na aba correspondente acima. O sistema reconhece o separador e as colunas automaticamente.',
    passos: [
      { titulo: 'Produtos', caminho: 'Cadastros → Produtos → Mais ações → Exportar produtos (CSV).' },
      { titulo: 'Clientes e Fornecedores', caminho: 'Cadastros → Clientes e Fornecedores → Exportar para planilha (CSV).' },
      { titulo: 'Pedidos de venda', caminho: 'Vendas → Pedidos de venda → Exportar pedidos (CSV).' },
      { titulo: 'Notas Fiscais', caminho: 'Vendas → Notas fiscais → Exportar XML (ou planilha CSV).' },
      { titulo: 'Saldos de Estoque', caminho: 'Suprimentos → Controle de estoque → Exportar saldos (CSV com SKU e saldo).' },
      { titulo: 'Contas a Pagar', caminho: 'Financeiro → Contas a pagar → Exportar para planilha (CSV).' },
      { titulo: 'Contas a Receber', caminho: 'Financeiro → Contas a receber → Exportar para planilha (CSV).' },
    ],
  },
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

const fmtMoney = (v: number | null | undefined) =>
  v == null ? '-' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function MigracaoPage() {
  const { storeId } = useLoja();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [tipo, setTipo] = useState<Tab>('produtos');
  const [fileName, setFileName] = useState('');
  const [reading, setReading] = useState(false);
  const [colunas, setColunas] = useState<string[]>([]);
  const [linhas, setLinhas] = useState<LinhaMigracao[]>([]);
  const [mapa, setMapa] = useState<Record<string, string | null>>({});
  const [plataforma, setPlataforma] = useState<PlataformaMigracao>('generica');
  const [modoConflito, setModoConflito] = useState<ModoConflitoSku>('ignorar');
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [cutoffDate, setCutoffDate] = useState('');

  const [fornRows, setFornRows] = useState<ParsedSupplier[] | null>(null);
  const [pedGroups, setPedGroups] = useState<ParsedPedidoGroup[] | null>(null);
  const [nfRows, setNFRows] = useState<ParsedNF[] | null>(null);
  const [saldosRows, setSaldosRows] = useState<{ sku: string; saldo: number }[] | null>(null);
  const [finRows, setFinRows] = useState<Lancamento[] | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [tutorialErp, setTutorialErp] = useState<'bling' | 'tiny' | null>(null);
  const [bgTask, setBgTask] = useState<BgTaskState>({
    ativa: false,
    titulo: '',
    done: 0,
    total: 0,
    resumo: null,
    erroFatal: null,
  });

  useEffect(() => inscreverTarefaMigracao(setBgTask), []);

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
    setSaldosRows(null);
    setFinRows(null);
  };

  const handleChangeTipo = (t: Tab) => {
    setTipo(t);
    resetFlow();
  };

  const handleFile = async (files: File[]) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!files || files.length === 0) return;
    setReading(true);
    try {
      resetFlow();

      if (tipo === 'nfs') {
        const xmlFiles = files.filter((f) => f.name.toLowerCase().endsWith('.xml'));
        const csvFiles = files.filter((f) => !f.name.toLowerCase().endsWith('.xml'));
        const rowsOut: ParsedNF[] = [];
        let plat: PlataformaMigracao = 'generica';

        if (xmlFiles.length > 0) {
          const xmlLines: string[] = [];
          for (const xf of xmlFiles) {
            const line = xmlParaLinhaNF(await xf.text());
            if (line) xmlLines.push(line);
          }
          if (xmlLines.length > 0) {
            const xmlCsv = 'numero,serie,situacao,data emissao,destinatario,cpf cnpj,email,valor total,chave de acesso,protocolo\n' + xmlLines.join('\n');
            rowsOut.push(...readNFsCsv(xmlCsv, 'generica'));
          }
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
        return;
      }

      const file = files[0];
      setFileName(file.name);

      if (tipo === 'saldos') {
        const pares = await lerSaldosStream(file);
        if (pares.length === 0) {
          showError('Nenhum saldo reconhecido. Confira se o CSV possui colunas de código/SKU e saldo/estoque.');
          return;
        }
        setSaldosRows(pares);
        setPlataforma('bling');
        return;
      }

      if (tipo === 'fin_pagar' || tipo === 'fin_receber') {
        const tipoFin = tipo === 'fin_pagar' ? 'pagar' : 'receber';
        const lans = await readLancamentos(file, tipoFin);
        if (lans.length === 0) {
          showError('Nenhum lançamento reconhecido no CSV.');
          return;
        }
        setFinRows(lans);
        setPlataforma('bling');
        return;
      }

      const text = await file.text();
      if (tipo === 'fornecedores') {
        setFornRows(readSupplierCsv(text));
      } else if (tipo === 'pedidos') {
        const parsed = parseCsv(text);
        if (parsed.colunas.length === 0 || parsed.linhas.length === 0) {
          showError('Arquivo vazio ou em formato não reconhecido.');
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
      } else {
        const parsed = parseCsv(text);
        if (parsed.colunas.length === 0 || parsed.linhas.length === 0) {
          showError('Arquivo vazio ou em formato não reconhecido.');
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
    } finally {
      setReading(false);
    }
  };

  const totalRegistros =
    tipo === 'fornecedores' ? (fornRows?.length ?? 0)
    : tipo === 'pedidos' ? (pedGroups?.length ?? 0)
    : tipo === 'nfs' ? (nfRows?.length ?? 0)
    : tipo === 'saldos' ? (saldosRows?.length ?? 0)
    : (tipo === 'fin_pagar' || tipo === 'fin_receber') ? (finRows?.length ?? 0)
    : linhas.length;

  const fileLoaded = totalRegistros > 0;

  const handleImport = () => {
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

    const tabAtual = tipo;
    const labelAtual = TAB_LABEL_PLURAL[tabAtual];
    const snapLinhas = linhas;
    const snapMapa = mapa;
    const snapPlat = plataforma;
    const snapOpcoes = { modoConflito, incluirInativos };
    const snapForn = fornRows;
    const snapPed = pedGroups;
      const snapCutoff = cutoffDate;
    const snapNF = nfRows;
    const snapSaldos = saldosRows;
    const snapFin = finRows;

    setModalOpen(true);

    void executarTarefaMigracao(labelAtual, totalRegistros, async (onProgress) => {
      if (tabAtual === 'fornecedores') {
        const r = await importFornecedores(storeId, snapForn ?? [], onProgress);
        return { criados: r.created, atualizados: 0, ignorados: r.skipped, erros: r.errors.map((e) => `${e.ref}: ${e.msg}`) };
      }
      if (tabAtual === 'pedidos') {
        const r = await importPedidos(storeId, snapPlat, snapPed ?? [], onProgress, { cutoffBeforeIso: snapCutoff ? new Date(snapCutoff + 'T00:00:00Z').toISOString() : null });
        return { criados: r.created, atualizados: 0, ignorados: r.skipped, erros: r.errors.map((e) => `${e.ref}: ${e.msg}`) };
      }
      if (tabAtual === 'nfs') {
        const r = await importNFs(storeId, snapPlat, snapNF ?? [], onProgress);
        return { criados: r.created, atualizados: 0, ignorados: r.skipped, erros: r.errors.map((e) => `${e.ref}: ${e.msg}`) };
      }
      if (tabAtual === 'saldos') {
        const r = await importSaldos(storeId, snapSaldos ?? [], onProgress);
        return {
          criados: 0,
          atualizados: r.updated,
          ignorados: r.notfound,
          erros: r.notfound > 0 ? [`${r.notfound} SKU(s) do arquivo não foram encontrados no catálogo.`] : [],
        };
      }
      if (tabAtual === 'fin_pagar' || tabAtual === 'fin_receber') {
        const tipoFin = tabAtual === 'fin_pagar' ? 'pagar' : 'receber';
        const r = await importLancamentos(storeId, tipoFin, snapFin ?? [], onProgress);
        return { criados: r.criados, atualizados: r.atualizados, ignorados: 0, erros: [] };
      }
      if (tabAtual === 'produtos') {
        return await importarProdutos(storeId, snapLinhas, snapMapa, snapPlat, onProgress, snapOpcoes);
      }
      return await importarClientes(storeId, snapLinhas, snapMapa, snapPlat, onProgress);
    });
  };

  const pct = bgTask.total > 0 ? Math.min(100, Math.round((bgTask.done / bgTask.total) * 100)) : 0;

  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Centro de Migração"
        subtitle="Importe produtos, clientes, fornecedores, pedidos, notas fiscais, saldos e financeiro — tudo roda em segundo plano para você continuar trabalhando."
      />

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
                className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-bold transition ${
                  tipo === t.key
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                    : 'border-slate-200 text-slate-500 hover:border-slate-300 dark:border-slate-700'
                }`}
              >
                <Icon size={15} />
                {t.label}
              </button>
            );
          })}
        </div>

        <div
          onClick={() => !reading && fileRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!reading) setDragging(true);
          }}
          onDragEnter={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!reading) setDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragging(false);
            if (reading) return;
            const dropped = Array.from(e.dataTransfer.files ?? []);
            if (dropped.length > 0) void handleFile(dropped);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-10 text-center transition ${
            dragging
              ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]/60'
              : 'border-slate-300 bg-slate-50/70 hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800/40'
          }`}
        >
          {reading ? (
            <Loader2 size={32} className="mb-3 animate-spin text-[color:var(--sll-b-brand)]" />
          ) : (
            <FileUp size={32} className="mb-3 text-[color:var(--sll-b-brand)]" />
          )}
          <p className="text-sm font-extrabold text-slate-800 dark:text-white">
            {reading
              ? 'Lendo arquivo...'
              : dragging
                ? 'Solte o arquivo aqui para importar'
                : fileName || (tipo === 'nfs'
                  ? 'Clique ou arraste o arquivo CSV ou XML aqui'
                  : 'Clique ou arraste o arquivo CSV aqui')}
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

      {/* Cards de tutorial de exportação (padrão Integrações, pronto para novos ERPs) */}
      <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
        <div className="mb-4">
          <div className="flex items-center gap-2">
            <HelpCircle size={18} className="text-[color:var(--sll-b-brand)]" />
            <h3 className="sll-card-title">Tutoriais de exportação</h3>
          </div>
          <p className="sll-caption mt-1">
            Clique em uma plataforma para ver o passo a passo de como exportar seus arquivos.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(['bling', 'tiny'] as const).map((key) => {
            const erp = TUTORIAIS_ERP[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTutorialErp(key)}
                className="group flex min-h-[156px] cursor-pointer flex-col items-center justify-between gap-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 text-center shadow-sm transition hover:border-[color:var(--sll-b-brand)] hover:shadow-md"
              >
                <div className="flex flex-1 items-center justify-center w-full">
                  <img
                    src={erp.logo}
                    alt={erp.nome}
                    className="h-20 w-full max-w-[85%] object-contain transition group-hover:scale-105"
                  />
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-4 py-1.5 text-xs font-bold text-[color:var(--sll-b-brand)] transition group-hover:bg-[color:var(--sll-b-brand)] group-hover:text-white">
                  Ver tutorial <ArrowRight size={13} />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Conferencia + importacao */}
      {fileLoaded && (
        <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex flex-wrap items-center gap-2 text-base font-extrabold text-slate-800 dark:text-white">
                <Table2 size={18} className="text-[color:var(--sll-b-brand)]" />
                {usaMapeamento ? 'Passo 2 · Conferir mapeamento' : 'Colunas detectadas automaticamente'}
                <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[10px] font-extrabold text-[color:var(--sll-b-brand)]">
                  {NOME_PLATAFORMA[plataforma]} · {totalRegistros} registro(s)
                </span>
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Registros já existentes não são duplicados. A importação roda em segundo plano.
              </p>

        {tipo === 'pedidos' && (
          <div className="mt-3 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-1)] p-3">
            <label className="block text-xs font-bold text-[color:var(--sll-text)]">
              Data de corte para histórico (opcional)
            </label>
            <p className="mt-0.5 text-[11px] text-[color:var(--sll-text-muted)]">
              Pedidos não cancelados anteriores a essa data entram como <strong>Entregue</strong> (histórico) para não poluir a Expedição.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={cutoffDate}
                onChange={(e) => setCutoffDate(e.target.value)}
                className="rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3 py-1.5 text-xs text-[color:var(--sll-text)]"
              />
              {cutoffDate && (
                <button
                  type="button"
                  onClick={() => setCutoffDate('')}
                  className="cursor-pointer text-xs font-semibold text-[color:var(--sll-text-muted)] hover:text-[color:var(--sll-text)]"
                >
                  Limpar data
                </button>
              )}
            </div>
          </div>
        )}
            </div>
            <button
              type="button"
              disabled={bgTask.ativa}
              onClick={handleImport}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[color:var(--sll-b-brand)] px-5 py-2.5 text-sm font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-50"
            >
              {bgTask.ativa ? <Loader2 size={15} className="animate-spin" /> : <ArrowRight size={15} />}
              {bgTask.ativa ? 'Importação em andamento...' : `Importar ${totalRegistros} registro(s)`}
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
                  Por padrão, traz somente produtos ativos. Itens marcados como Excluídos são sempre ignorados.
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
                  {tipo === 'saldos' && ['SKU / Código', 'Saldo'].map((h) => (
                    <th key={h} className="px-3 py-2 font-extrabold text-slate-700 dark:text-slate-200">{h}</th>
                  ))}
                  {(tipo === 'fin_pagar' || tipo === 'fin_receber') && [tipo === 'fin_pagar' ? 'Fornecedor' : 'Cliente', 'Vencimento', 'Valor', 'Situação', 'Histórico'].map((h) => (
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
                    <td className="max-w-32 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{maskDocument(r.f.document)}</td>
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
                    <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">{fmtMoney(g.orderTotal)}</td>
                    <td className="px-3 py-1.5 font-bold text-slate-700 dark:text-slate-200">{g.status}</td>
                  </tr>
                ))}
                {tipo === 'nfs' && (nfRows || []).slice(0, 10).map((r, i) => (
                  <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-3 py-1.5 font-mono text-slate-600 dark:text-slate-300">{r.number}</td>
                    <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.serie}</td>
                    <td className="max-w-40 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.recipient_name || '-'}</td>
                    <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">{fmtMoney(r.total)}</td>
                    <td className="px-3 py-1.5 font-bold text-slate-700 dark:text-slate-200">{r.status}</td>
                  </tr>
                ))}
                {tipo === 'saldos' && (saldosRows || []).slice(0, 10).map((r, i) => (
                  <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-3 py-1.5 font-mono text-slate-600 dark:text-slate-300">{r.sku}</td>
                    <td className="px-3 py-1.5 font-bold text-slate-700 dark:text-slate-200">{r.saldo}</td>
                  </tr>
                ))}
                {(tipo === 'fin_pagar' || tipo === 'fin_receber') && (finRows || []).slice(0, 10).map((r, i) => (
                  <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="max-w-44 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.pessoa_nome || '-'}</td>
                    <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.data_vencimento || '-'}</td>
                    <td className="px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200">{fmtMoney(r.valor_documento)}</td>
                    <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.situacao || '-'}</td>
                    <td className="max-w-48 truncate px-3 py-1.5 text-slate-500">{r.historico || '-'}</td>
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

      {/* MODAL DE TUTORIAL DE EXPORTAÇÃO */}
      {tutorialErp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setTutorialErp(null)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <img
                  src={TUTORIAIS_ERP[tutorialErp].logo}
                  alt={TUTORIAIS_ERP[tutorialErp].nome}
                  className="h-7 max-w-[100px] object-contain"
                />
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Como exportar do {TUTORIAIS_ERP[tutorialErp].nome}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTutorialErp(null)}
                aria-label="Fechar"
                className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X size={18} />
              </button>
            </div>

            <div className="sll-scroll max-h-[70vh] space-y-3 overflow-y-auto p-6">
              {TUTORIAIS_ERP[tutorialErp].passos.map((passo) => (
                <div
                  key={passo.titulo}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/40"
                >
                  <p className="text-xs font-extrabold text-slate-800 dark:text-white">{passo.titulo}</p>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{passo.caminho}</p>
                </div>
              ))}

              <p className="rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)]/50 p-3 text-xs text-slate-700 dark:text-slate-200">
                {TUTORIAIS_ERP[tutorialErp].dica}
              </p>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setTutorialErp(null)}
                  className="cursor-pointer rounded-xl bg-[color:var(--sll-b-brand)] px-5 py-2 text-xs font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)]"
                >
                  Entendi
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE PROGRESSO / RESULTADO (permite continuar em segundo plano) */}
      {modalOpen && (bgTask.ativa || bgTask.resumo || bgTask.erroFatal) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                {bgTask.ativa ? (
                  <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
                ) : bgTask.erroFatal ? (
                  <AlertTriangle className="h-5 w-5 text-red-500" />
                ) : (
                  <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                )}
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {bgTask.ativa
                    ? `Importando ${bgTask.titulo}...`
                    : bgTask.erroFatal
                      ? `Erro ao importar ${bgTask.titulo}`
                      : `Importação de ${bgTask.titulo} concluída`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  if (!bgTask.ativa) limparResumoTarefaMigracao();
                }}
                aria-label="Fechar"
                className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-5 p-6">
              {bgTask.erroFatal ? (
                <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{bgTask.erroFatal}</p>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {bgTask.ativa
                        ? 'Processando em segundo plano — você pode fechar esta janela e continuar trabalhando.'
                        : 'Processamento finalizado'}
                    </span>
                    <span className="text-2xl font-black tabular-nums text-[color:var(--sll-b-brand)]">
                      {bgTask.ativa ? `${pct}%` : '100%'}
                    </span>
                  </div>

                  <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-[color:var(--sll-b-brand)] transition-all duration-300"
                      style={{ width: `${bgTask.ativa ? pct : 100}%` }}
                    />
                  </div>

                  {bgTask.ativa && (
                    <div className="flex items-center justify-between pt-2">
                      <span className="text-[11px] font-medium tabular-nums text-slate-400">
                        {bgTask.done} de {bgTask.total} registro(s)
                      </span>
                      <button
                        type="button"
                        onClick={() => setModalOpen(false)}
                        className="cursor-pointer rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-4 py-1.5 text-xs font-bold text-[color:var(--sll-b-brand)]"
                      >
                        Continuar em segundo plano
                      </button>
                    </div>
                  )}
                </div>
              )}

              {!bgTask.ativa && bgTask.resumo && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/70 p-3.5 text-center dark:border-emerald-900/50 dark:bg-emerald-950/30">
                      <p className="text-2xl font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                        {bgTask.resumo.criados}
                      </p>
                      <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                        Criados
                      </p>
                    </div>

                    <div className="rounded-xl border border-sky-200/70 bg-sky-50/70 p-3.5 text-center dark:border-sky-900/50 dark:bg-sky-950/30">
                      <p className="text-2xl font-black tabular-nums text-sky-600 dark:text-sky-400">
                        {bgTask.resumo.atualizados}
                      </p>
                      <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                        Atualizados
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-center dark:border-slate-800 dark:bg-slate-800/50">
                      <p className="text-2xl font-black tabular-nums text-slate-600 dark:text-slate-300">
                        {bgTask.resumo.ignorados}
                      </p>
                      <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Ignorados
                      </p>
                    </div>
                  </div>

                  {bgTask.resumo.erros.length > 0 && (
                    <div className="sll-scroll max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50/80 p-3 dark:border-amber-900/50 dark:bg-amber-950/30">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                        <AlertTriangle size={14} />
                        Observações ({bgTask.resumo.erros.length})
                      </p>
                      {bgTask.resumo.erros.map((errItem, idx) => (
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
                        onClick={() => {
                          setModalOpen(false);
                          limparResumoTarefaMigracao();
                          window.location.href = '/dashboard/modules/gestor/produtos';
                        }}
                        className="cursor-pointer rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Ver catálogo de produtos
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setModalOpen(false);
                        limparResumoTarefaMigracao();
                      }}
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