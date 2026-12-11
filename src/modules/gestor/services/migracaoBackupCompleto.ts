import { supabase } from '@/lib/supabase';
import { parseCsv, detectarMapeamento, importarProdutos, importarClientes } from './migracaoImport';
import type { ResumoImportacao } from './migracaoImport';
import { importFornecedores, readSupplierCsv } from './migracaoFornecedores';
import type { SupplierImportResult } from './migracaoFornecedores';
import { importPedidos, readPedidosCsv } from './migracaoPedidos';
import type { PedidoImportResult } from './migracaoPedidos';
import { importNFs, readNFsCsv } from './migracaoNFs';
import type { NFImportResult } from './migracaoNFs';

const sb: any = supabase;

export type BackupFileType =
  | 'produtos' | 'clientes' | 'fornecedores' | 'pedidos' | 'nfs' | 'saldos' | 'desconhecido';

/** Metadados do arquivo — SEM o conteudo na memoria (o texto e consumido na hora da importacao). */
export interface DetectedFile {
  name: string;
  type: BackupFileType;
  rows: number;
  motivo?: string;
}

const norm = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const MOTIVO_FUTURO = 'Entidade ainda não suportada (fase futura).';

export function detectType(fileName: string, headerLine: string): BackupFileType {
  const n = norm(fileName);
  if (n.includes('produto')) return 'produtos';
  if (n.includes('pedidos_venda') || n.includes('pedidos de venda')) return 'pedidos';
  if (n.includes('contatos') || n.includes('clientes') || n.includes('fornecedores')) return 'contatos';
  if (n.includes('saldos')) return 'saldos';
  if (n.endsWith('.xml') || n.includes('nfe')) return 'nfs';
  if (n.includes('caixa') || n.includes('contas') || n.includes('guia') || n.includes('pedidos_compra')) return 'desconhecido';

  const h = norm(headerLine);
  if (h.includes('chave de acesso') || h.includes('numero nota') || h.includes('serie')) return 'nfs';
  if (h.includes('pedido')) return 'pedidos';
  if (h.includes('fornecedor')) return 'fornecedores';
  if (h.includes('cliente') || h.includes('cpf') || h.includes('e mail')) return 'clientes';
  if (h.includes('descri') && (h.includes('custo') || h.includes('estoque'))) return 'produtos';
  return 'desconhecido';
}

const csvEsc = (v: string) => '"' + String(v ?? '').replace(/"/g, '""') + '"';

/** Divide o contatos.csv do Bling em clientes/fornecedores (por coluna Tipo ou doc CPF/CNPJ). */
export function splitContatos(text: string): { clientes: string; fornecedores: string } {
  const { colunas, linhas } = parseCsv(text);
  if (colunas.length === 0) throw new Error('contatos: CSV vazio ou ilegível.');

  const colTipo = colunas.find((c) => ['tipo', 'tipo contato', 'tipo de contato'].includes(norm(c)));
  const g = (l: Record<string, string>, names: string[]) => {
    const col = colunas.find((c) => names.includes(norm(c)));
    return col ? String(l[col] ?? '').trim() : '';
  };

  const headC = 'nome,cpf_cnpj,email,telefone,cep,endereco,numero,complemento,bairro,cidade,uf';
  const headF = 'nome,razao social,cnpj cpf,inscricao estadual,contato,email,telefone,cep,endereco,numero,bairro,cidade,uf';
  const rowsC: string[] = [];
  const rowsF: string[] = [];

  for (const l of linhas) {
    const f = {
      nome: g(l, ['nome', 'nome fantasia']),
      razao: g(l, ['razao social', 'nome legal']) || g(l, ['nome']),
      doc: g(l, ['cpf cnpj', 'cnpj', 'cpf', 'documento']).replace(/\D/g, ''),
      ie: g(l, ['inscricao estadual', 'ie']),
      contato: g(l, ['contato', 'nome do contato']),
      email: g(l, ['email', 'e mail', 'e-mail']),
      fone: g(l, ['telefone', 'celular', 'fone']),
      cep: g(l, ['cep']),
      end: g(l, ['endereco', 'logradouro', 'rua']),
      num: g(l, ['numero']),
      comp: g(l, ['complemento']),
      bairro: g(l, ['bairro']),
      cid: g(l, ['cidade', 'municipio']),
      uf: g(l, ['uf', 'estado']),
      tipo: colTipo ? String(l[colTipo] ?? '').trim() : '',
    };
    if (!f.nome && !f.doc) continue;
    const t = norm(f.tipo);
    const ehC = t.includes('client') || t.includes('ambos');
    const ehF = t.includes('fornec') || t.includes('ambos');
    if (!colTipo) {
      if (f.doc.length === 14) rowsF.push([f.nome, f.razao, f.doc, f.ie, f.contato, f.email, f.fone, f.cep, f.end, f.num, f.bairro, f.cid, f.uf].map(csvEsc).join(','));
      else rowsC.push([f.nome, f.doc, f.email, f.fone, f.cep, f.end, f.num, f.comp, f.bairro, f.cid, f.uf].map(csvEsc).join(','));
      continue;
    }
    if (ehC) rowsC.push([f.nome, f.doc, f.email, f.fone, f.cep, f.end, f.num, f.comp, f.bairro, f.cid, f.uf].map(csvEsc).join(','));
    if (ehF) rowsF.push([f.nome, f.razao, f.doc, f.ie, f.contato, f.email, f.fone, f.cep, f.end, f.num, f.bairro, f.cid, f.uf].map(csvEsc).join(','));
  }
  return {
    clientes: rowsC.length > 0 ? headC + '\n' + rowsC.join('\n') : '',
    fornecedores: rowsF.length > 0 ? headF + '\n' + rowsF.join('\n') : '',
  };
}

/** Converte UM XML de NF-e para uma linha do CSV sintetico. */
export function xmlParaLinhaNF(text: string): string | null {
  try {
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) return null;
    const tag = (t: string) => doc.getElementsByTagName(t)[0]?.textContent?.trim() ?? '';
    const numero = tag('nNF');
    if (!numero) return null;
    const infProt = doc.getElementsByTagName('infProt')[0];
    const chave = (infProt?.getAttribute('Id') ?? tag('infNFe') && (doc.getElementsByTagName('infNFe')[0]?.getAttribute('Id') ?? '')).replace(/\D/g, '').slice(0, 44);
    const data = tag('dEmi') || tag('dhEmi');
    const dest = doc.getElementsByTagName('dest')[0];
    const tagDest = (t: string) => dest?.getElementsByTagName(t)[0]?.textContent?.trim() ?? '';
    const row = [
      numero,
      tag('serie') || '1',
      'emitida',
      data ? data.slice(0, 10) : '',
      tagDest('xNome'),
      (tagDest('CPF') || tagDest('CNPJ')).replace(/\D/g, ''),
      tagDest('email'),
      tag('vNF'),
      chave,
      tag('nProt'),
    ].map(csvEsc).join(',');
    return row;
  } catch {
    return null;
  }
}

/** Le o saldos_estoque.csv e devolve pares sku -> saldo. */
export function readSaldos(text: string): { sku: string; saldo: number }[] {
  const { colunas, linhas } = parseCsv(text);
  const colSku = colunas.find((c) => ['codigo', 'sku', 'codigo produto'].includes(norm(c)));
  const colSaldo = colunas.find((c) => ['saldo', 'estoque atual', 'saldo atual', 'estoque', 'fisico'].includes(norm(c)));
  if (!colSku || !colSaldo) return [];
  const out: { sku: string; saldo: number }[] = [];
  for (const l of linhas) {
    const sku = String(l[colSku] ?? '').trim();
    const n = Number(String(l[colSaldo] ?? '').replace(/\./g, '').replace(',', '.'));
    if (sku && Number.isFinite(n)) out.push({ sku, saldo: Math.round(n) });
  }
  return out;
}

export interface SaldoResult { updated: number; notfound: number; }

export async function importSaldos(storeId: string, pares: { sku: string; saldo: number }[], onProgress: (d: number, t: number) => void): Promise<SaldoResult> {
  const res: SaldoResult = { updated: 0, notfound: 0 };
  const bySku = new Map(pares.map((p) => [p.sku, p.saldo]));
  const skus = Array.from(bySku.keys());
  let done = 0;
  onProgress(0, skus.length);
  for (let i = 0; i < skus.length; i += 400) {
    const chunk = skus.slice(i, i + 400);
    const { data, error } = await sb.from('product_variants').select('id, sku').eq('store_id', storeId).in('sku', chunk);
    if (error) throw new Error(error.message);
    for (const v of data || []) {
      const saldo = bySku.get(String(v.sku));
      if (saldo == null) continue;
      const { error: upErr } = await sb.from('product_variants').update({ stock: saldo }).eq('id', v.id).eq('store_id', storeId);
      if (!upErr) res.updated++;
    }
    const found = new Set((data || []).map((v: any) => String(v.sku)));
    res.notfound += chunk.filter((s) => !found.has(s)).length;
    done += chunk.length;
    onProgress(done, skus.length);
  }
  return res;
}

/** Analisa TODOS os arquivos UM POR UM — nunca dois textos na memoria ao mesmo tempo. */
export async function detectarArquivos(
  files: File[],
  onProgress: (index: number, total: number) => void,
): Promise<DetectedFile[]> {
  const out: DetectedFile[] = [];
  let xmlCount = 0;
  let xmlRows: string[] = [];

  for (let i = 0; i < files.length; i++) {
    onProgress(i, files.length);
    const f = files[i];

    // XML de NF-e: nao guarda o texto — converte na hora e descarta
    if (f.name.toLowerCase().endsWith('.xml')) {
      xmlCount++;
      try {
        const linha = xmlParaLinhaNF(await f.text());
        if (linha) xmlRows.push(linha);
      } catch { /* xml ilegivel: conta como nao lido */ }
      continue;
    }

    const text = (await f.text()).replace(/^\uFEFF/, '');
    const headerLine = text.split('\n')[0] || '';
    const type = detectType(f.name, headerLine);

    try {
      if (type === 'contatos') {
        const split = splitContatos(text);
        if (split.clientes) out.push({ name: f.name + ' → Clientes', type: 'clientes', rows: split.clientes.split('\n').length - 1 });
        if (split.fornecedores) out.push({ name: f.name + ' → Fornecedores', type: 'fornecedores', rows: split.fornecedores.split('\n').length - 1 });
        if (!split.clientes && !split.fornecedores) out.push({ name: f.name, type: 'desconhecido', rows: 0, motivo: 'Nenhuma linha reconhecida no contatos.csv.' });
      } else if (type === 'desconhecido') {
        out.push({ name: f.name, type, rows: 0, motivo: MOTIVO_FUTURO });
      } else if (type === 'saldos') {
        out.push({ name: f.name, type, rows: readSaldos(text).length });
      } else {
        const parsed = parseCsv(text);
        out.push({
          name: f.name,
          type,
          rows: parsed.linhas.length,
          motivo: parsed.linhas.length === 0 ? 'Arquivo sem linhas de dados.' : undefined,
        });
      }
    } catch (e) {
      out.push({ name: f.name, type, rows: 0, motivo: (e as Error).message || 'Não foi possível interpretar o arquivo.' });
    }
  }

  if (xmlCount > 0) {
    out.push({
      name: 'XMLs de NF-e (' + xmlCount + ' arquivo(s))',
      type: 'nfs',
      rows: xmlRows.length,
      motivo: xmlRows.length === 0 ? 'Nenhum XML de NF-e legível.' : undefined,
    });
    // Persiste o CSV sintetico para a importacao (memoria controlada: so as linhas extraidas)
    (window as any).__sll_nf_csv = 'numero,serie,situacao,data emissao,destinatario,cpf cnpj,email,valor total,chave de acesso,protocolo\n' + xmlRows.join('\n');
    xmlRows = [];
  }

  onProgress(files.length, files.length);
  return out;
}

export interface BackupFullResult {
  produtos?: ResumoImportacao;
  clientes?: ResumoImportacao;
  fornecedores?: SupplierImportResult;
  pedidos?: PedidoImportResult;
  nfs?: NFImportResult;
  saldos?: SaldoResult;
  ignorados: { name: string; motivo: string }[];
  ordem: string[];
}

/** Importa tudo na ordem segura, re-Lendo cada arquivo so na sua vez (memoria: 1 por vez). */
export async function importarBackupCompleto(
  storeId: string,
  files: File[],
  plataforma: 'bling' | 'tiny' | 'generica',
  onProgress: (etapa: string, done: number, total: number) => void,
): Promise<BackupFullResult> {
  const res: BackupFullResult = { ignorados: [], ordem: [] };

  // Identifica os arquivos de novo (rapido: so cabecalho)
  const tipos = new Map<string, BackupFileType>();
  const nomes = new Map<string, string>();
  for (const f of files) {
    if (f.name.toLowerCase().endsWith('.xml')) { tipos.set(f.name, 'nfs'); nomes.set(f.name, f.name); continue; }
    const head = (await f.slice(0, 64 * 1024).text()).replace(/^\uFEFF/, '');
    const headerLine = head.split('\n')[0] || '';
    const t = detectType(f.name, headerLine);
    tipos.set(f.name, t);
    nomes.set(f.name, f.name);
  }

  const tem = (t: BackupFileType) => Array.from(tipos.values()).includes(t);

  const etapas: { type: BackupFileType; label: string }[] = [
    { type: 'fornecedores', label: 'Fornecedores' },
    { type: 'produtos', label: 'Produtos' },
    { type: 'saldos', label: 'Saldos de Estoque' },
    { type: 'clientes', label: 'Clientes' },
    { type: 'pedidos', label: 'Pedidos' },
    { type: 'nfs', label: 'Notas Fiscais' },
  ];

  for (const et of etapas) {
    if (!tem(et.type)) continue;
    res.ordem.push(et.label);

    for (const [fname, ftype] of tipos) {
      if (ftype !== et.type) continue;
      const file = files.find((f) => f.name === fname);
      if (!file) continue;

      // XML de NF: usa o CSV sintetico gerado na deteccao
      if (et.type === 'nfs' && fname.toLowerCase().endsWith('.xml')) {
        const csv = (window as any).__sll_nf_csv as string;
        if (csv && csv.includes('\n')) {
          res.nfs = await importNFs(storeId, plataforma, readNFsCsv(csv, plataforma), (d, t) => onProgress('Notas Fiscais (XMLs)', d, t));
        }
        continue;
      }
      if (ftype === 'desconhecido') { res.ignorados.push({ name: fname, motivo: MOTIVO_FUTURO }); continue; }

      // Le o arquivo INTEIRO so agora, processa e o texto sai de escopo
      const text = (await file.text()).replace(/^\uFEFF/, '');

      if (et.type === 'fornecedores') {
        res.fornecedores = await importFornecedores(storeId, readSupplierCsv(text), (d, t) => onProgress(et.label, d, t));
      } else if (et.type === 'produtos') {
        const parsed = parseCsv(text);
        const det = detectarMapeamento(parsed.colunas, 'produtos');
        if (!det.mapa.sku || !det.mapa.name) { res.ignorados.push({ name: fname, motivo: 'CSV de produtos sem Código/Descrição reconhecíveis.' }); continue; }
        res.produtos = await importarProdutos(storeId, parsed.linhas, det.mapa, plataforma, (d, t) => onProgress(et.label, d, t));
      } else if (et.type === 'saldos') {
        const pares = readSaldos(text);
        if (pares.length > 0) res.saldos = await importSaldos(storeId, pares, (d, t) => onProgress(et.label, d, t));
      } else if (et.type === 'clientes') {
        const parsed = parseCsv(text);
        const det = detectarMapeamento(parsed.colunas, 'clientes');
        if (!det.mapa.name) { res.ignorados.push({ name: fname, motivo: 'CSV de clientes sem coluna de Nome reconhecível.' }); continue; }
        res.clientes = await importarClientes(storeId, parsed.linhas, det.mapa, plataforma, (d, t) => onProgress(et.label, d, t));
      } else if (et.type === 'pedidos') {
        const groups = readPedidosCsv(text, plataforma);
        res.pedidos = await importPedidos(storeId, plataforma, groups, (d, t) => onProgress(et.label, d, t));
      } else if (et.type === 'nfs') {
        res.nfs = await importNFs(storeId, plataforma, readNFsCsv(text, plataforma), (d, t) => onProgress(et.label, d, t));
      }
    }
  }

  for (const [fname, ftype] of tipos) {
    if (ftype === 'desconhecido') res.ignorados.push({ name: fname, motivo: MOTIVO_FUTURO });
  }
  (window as any).__sll_nf_csv = undefined;
  return res;
}