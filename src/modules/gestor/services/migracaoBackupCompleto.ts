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

export interface DetectedFile {
  name: string;
  type: BackupFileType;
  rows: number;
  text: string;
  motivo?: string;
}

const norm = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const MOTIVO_FUTURO = 'Entidade ainda não suportada (fase futura).';

/** Detecta o tipo pelo NOME do arquivo do backup do Bling; fallback: cabecalho. */
export function detectType(fileName: string, headerLine: string): BackupFileType {
  const n = norm(fileName);
  if (n.includes('produto')) return 'produtos';
  if (n.includes('pedidos_venda') || n === 'pedidos venda' || n.includes('pedidos de venda')) return 'pedidos';
  if (n.includes('contatos') || n.includes('clientes') || n.includes('fornecedores')) return 'contatos';
  if (n.includes('saldos')) return 'saldos';
  if (n.endsWith('.xml') || n.includes('nfe')) return 'nfs';
  if (n.includes('caixa') || n.includes('contas') || n.includes('guia') || n.includes('pedidos_compra')) return 'desconhecido';

  // Fallback pelo cabecalho (arquivos renomeados)
  const h = norm(headerLine);
  if (h.includes('chave de acesso') || h.includes('numero nota') || h.includes('serie')) return 'nfs';
  if (h.includes('pedido')) return 'pedidos';
  if (h.includes('fornecedor')) return 'fornecedores';
  if (h.includes('cliente') || h.includes('cpf') || h.includes('e mail')) return 'clientes';
  if (h.includes('descri') && (h.includes('custo') || h.includes('estoque'))) return 'produtos';
  return 'desconhecido';
}

const csvEsc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;

/** Divide o contatos.csv do Bling em (CSV de clientes, CSV de fornecedores). */
export function splitContatos(text: string): { clientes: string; fornecedores: string; nClientes: number; nFornecedores: number } {
  const { colunas, linhas } = parseCsv(text);
  if (colunas.length === 0) throw new Error('contatos: CSV vazio ou ilegível.');

  // Coluna de tipo, se existir (Bling: "Tipo" com valores Cliente/Fornecedor/Ambos)
  const colTipo = colunas.find((c) => norm(c) === 'tipo' || norm(c) === 'tipo contato' || norm(c) === 'tipo de contato');
  const colDoc = colunas.find((c) => ['cpf cnpj', 'cpf/cnpj', 'cnpj', 'cpf', 'documento'].includes(norm(c))) ?? '';

  const headC = 'nome,cpf_cnpj,email,telefone,cep,endereco,numero,complemento,bairro,cidade,uf';
  const headF = 'nome,razao social,cnpj cpf,inscricao estadual,contato,email,telefone,cep,endereco,numero,bairro,cidade,uf';

  const linhaParaCampos = (l: Record<string, string>): Record<string, string> => {
    const g = (names: string[]) => {
      const col = colunas.find((c) => names.includes(norm(c)));
      return col ? String(l[col] ?? '').trim() : '';
    };
    return {
      nome: g(['nome', 'nome fantasia', 'razao social']),
      razao: g(['razao social', 'nome legal', 'nome']),
      doc: g(['cpf cnpj', 'cnpj', 'cpf', 'documento']).replace(/\D/g, ''),
      ie: g(['inscricao estadual', 'ie']),
      contato: g(['contato', 'nome do contato']),
      email: g(['email', 'e mail', 'e-mail']),
      fone: g(['telefone', 'celular', 'fone']),
      cep: g(['cep']),
      end: g(['endereco', 'logradouro', 'rua']),
      num: g(['numero']),
      comp: g(['complemento']),
      bairro: g(['bairro']),
      cid: g(['cidade', 'municipio']),
      uf: g(['uf', 'estado']),
      tipo: colTipo ? String(l[colTipo] ?? '').trim() : '',
    };
  };
  const linhaC = (f: ReturnType<typeof linhaParaCampos>) =>
    [f.nome, f.doc, f.email, f.fone, f.cep, f.end, f.num, f.comp, f.bairro, f.cid, f.uf].map(csvEsc).join(',');
  const linhaF = (f: ReturnType<typeof linhaParaCampos>) =>
    [f.nome, f.razao, f.doc, f.ie, f.contato, f.email, f.fone, f.cep, f.end, f.num, f.bairro, f.cid, f.uf].map(csvEsc).join(',');

  let nC = 0; let nF = 0;
  const rowsC: string[] = [];
  const rowsF: string[] = [];
  for (const l of linhas) {
    const f = linhaParaCampos(l);
    if (!f.nome && !f.doc) continue;
    const t = norm(f.tipo);
    const ehCliente = t.includes('client') || t.includes('ambos');
    const ehForn = t.includes('fornec') || t.includes('ambos');
    if (!colTipo) {
      // Sem coluna de tipo: CPF (11) = cliente, CNPJ (14) = fornecedor
      if (f.doc.length === 11) { rowsC.push(linhaC(f)); nC++; }
      else if (f.doc.length === 14) { rowsF.push(linhaF(f)); nF++; }
      else { rowsC.push(linhaC(f)); nC++; }
      continue;
    }
    if (ehCliente) { rowsC.push(linhaC(f)); nC++; }
    if (ehForn) { rowsF.push(linhaF(f)); nF++; }
  }

  return {
    clientes: rowsC.length > 0 ? headC + '\n' + rowsC.join('\n') : '',
    fornecedores: rowsF.length > 0 ? headF + '\n' + rowsF.join('\n') : '',
    nClientes: nC,
    nFornecedores: nF,
  };
}

/** Le os XMLs de NF-e (conteudo do nfe.zip) e gera um CSV sintetico no formato do leitor de NFs. */
export function xmlsParaCsvNFs(xmlTexts: { name: string; text: string }[]): { csv: string; count: number } {
  const head = 'numero,serie,situacao,data emissao,destinatario,cpf cnpj,email,valor total,chave de acesso,protocolo';
  const rows: string[] = [];
  const parser = new DOMParser();

  for (const { name, text } of xmlTexts) {
    try {
      const doc = parser.parseFromString(text, 'text/xml');
      const tag = (t: string) => doc.getElementsByTagName(t)[0]?.textContent?.trim() ?? '';
      const numero = tag('nNF');
      const serie = tag('serie') || '1';
      if (!numero) continue;
      const chave =
        tag('infProt').match(/NFe(\d{44})/)?.[1] ||
        (doc.getElementsByTagName('infProt')[0]?.getAttribute('Id') ?? '').replace(/\D/g, '') ||
        (doc.getElementsByTagName('infNFe')[0]?.getAttribute('Id') ?? '').replace(/\D/g, '');
      const data = tag('dEmi') || tag('dhEmi');
      const dataIso = data ? (data.length >= 10 ? data.slice(0, 10) : '') : '';
      const row = [
        numero, serie, 'emitida', dataIso,
        tag('xNome') && doc.getElementsByTagName('dest')[0] ? tag('xNome') : '',
        (tag('CPF') || tag('CNPJ')).replace(/\D/g, ''),
        tag('email') && doc.getElementsByTagName('dest')[0] ? tag('email') : '',
        tag('vNF'),
        chave,
        tag('nProt'),
      ].map(csvEsc).join(',');
      rows.push(row);
    } catch {
      // XML invalido: pula silenciosamente (nome fica no resumo como linha ignorada se count = 0)
      console.warn(`NF XML ilegível: ${name}`);
    }
  }
  return { csv: rows.length > 0 ? head + '\n' + rows.join('\n') : '', count: rows.length };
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
/** Aplica os saldos por SKU nas variantes (migracao inicial: o saldo do Bling vira o estoque do Gestor). */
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

/** Le varios arquivos do backup do Bling (CSVs e XMLs) e identifica cada um. */
export async function detectarArquivos(files: File[]): Promise<DetectedFile[]> {
  const out: DetectedFile[] = [];
  const xmls: { name: string; text: string }[] = [];

  for (const f of files) {
    const text = (await f.text()).replace(/^\uFEFF/, '');
    const headerLine = text.split('\n')[0] || '';
    const type = detectType(f.name, headerLine);

    if (type === 'contatos') {
      const split = splitContatos(text);
      if (split.clientes) out.push({ name: `${f.name} → Clientes`, type: 'clientes', rows: split.nClientes, text: split.clientes });
      if (split.fornecedores) out.push({ name: `${f.name} → Fornecedores`, type: 'fornecedores', rows: split.nFornecedores, text: split.fornecedores });
      if (!split.clientes && !split.fornecedores) out.push({ name: f.name, type: 'desconhecido', rows: 0, text: '', motivo: 'Nenhuma linha reconhecida no contatos.csv.' });
      continue;
    }
    if (f.name.toLowerCase().endsWith('.xml')) {
      xmls.push({ name: f.name, text });
      continue;
    }
    if (type === 'desconhecido') {
      out.push({ name: f.name, type, rows: 0, text, motivo: MOTIVO_FUTURO });
      continue;
    }
    if (type === 'saldos') {
      const pares = readSaldos(text);
      out.push({ name: f.name, type, rows: pares.length, text });
      continue;
    }
    const parsed = parseCsv(text);
    out.push({
      name: f.name,
      type,
      rows: parsed.linhas.length,
      text,
      motivo: parsed.linhas.length === 0 ? 'Arquivo sem linhas de dados.' : undefined,
    });
  }

  if (xmls.length > 0) {
    const conv = xmlsParaCsvNFs(xmls);
    out.push({
      name: `XMLs de NF-e (${xmls.length} arquivo(s))`,
      type: 'nfs',
      rows: conv.count,
      text: conv.csv,
      motivo: conv.count === 0 ? 'Nenhum XML de NF-e legível.' : undefined,
    });
  }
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

/** Importa tudo na ordem segura: fornecedores -> produtos -> saldos -> clientes -> pedidos -> NFs. */
export async function importarBackupCompleto(
  storeId: string,
  arquivos: DetectedFile[],
  plataforma: 'bling' | 'tiny' | 'generica',
  onProgress: (etapa: string, done: number, total: number) => void,
): Promise<BackupFullResult> {
  const res: BackupFullResult = { ignorados: [], ordem: [] };
  const run = arquivos.filter((a) => a.type !== 'desconhecido' && !a.motivo && a.rows > 0);

  const etapas: { type: BackupFileType; label: string }[] = [
    { type: 'fornecedores', label: 'Fornecedores' },
    { type: 'produtos', label: 'Produtos' },
    { type: 'saldos', label: 'Saldos de Estoque' },
    { type: 'clientes', label: 'Clientes' },
    { type: 'pedidos', label: 'Pedidos' },
    { type: 'nfs', label: 'Notas Fiscais' },
  ];

  for (const et of etapas) {
    const alvo = run.find((a) => a.type === et.type);
    if (!alvo) continue;
    res.ordem.push(et.label);

    if (et.type === 'fornecedores') {
      const rows = readSupplierCsv(alvo.text);
      res.fornecedores = await importFornecedores(storeId, rows, (d, t) => onProgress(et.label, d, t));
    } else if (et.type === 'produtos') {
      const parsed = parseCsv(alvo.text);
      const det = detectarMapeamento(parsed.colunas, 'produtos');
      if (!det.mapa.sku || !det.mapa.name) {
        res.ignorados.push({ name: alvo.name, motivo: 'CSV de produtos sem Código/Descrição reconhecíveis.' });
        continue;
      }
      res.produtos = await importarProdutos(storeId, parsed.linhas, det.mapa, plataforma, (d, t) => onProgress(et.label, d, t));
    } else if (et.type === 'saldos') {
      const pares = readSaldos(alvo.text);
      if (pares.length > 0) res.saldos = await importSaldos(storeId, pares, (d, t) => onProgress(et.label, d, t));
    } else if (et.type === 'clientes') {
      const parsed = parseCsv(alvo.text);
      const det = detectarMapeamento(parsed.colunas, 'clientes');
      if (!det.mapa.name) {
        res.ignorados.push({ name: alvo.name, motivo: 'CSV de clientes sem coluna de Nome reconhecível.' });
        continue;
      }
      res.clientes = await importarClientes(storeId, parsed.linhas, det.mapa, plataforma, (d, t) => onProgress(et.label, d, t));
    } else if (et.type === 'pedidos') {
      const groups = readPedidosCsv(alvo.text, plataforma);
      res.pedidos = await importPedidos(storeId, plataforma, groups, (d, t) => onProgress(et.label, d, t));
    } else if (et.type === 'nfs') {
      const rows = readNFsCsv(alvo.text, plataforma);
      res.nfs = await importNFs(storeId, plataforma, rows, (d, t) => onProgress(et.label, d, t));
    }
  }

  for (const a of arquivos) {
    if (a.type === 'desconhecido' || a.motivo) {
      res.ignorados.push({ name: a.name, motivo: a.motivo || MOTIVO_FUTURO });
    }
  }
  return res;
}