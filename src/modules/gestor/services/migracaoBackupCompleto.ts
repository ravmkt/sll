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
  | 'produtos' | 'clientes' | 'fornecedores' | 'contatos' | 'pedidos' | 'nfs' | 'saldos' | 'desconhecido';

/** Metadados do arquivo — SEM conteudo na memoria. */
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
  if (n.includes('contatos') || n.includes('clientes') || n.includes('fornecedores')) {
    if (n.includes('forneced')) return 'fornecedores';
    if (n.includes('client')) return 'clientes';
    return 'contatos';
  }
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

/** Parser de UMA linha CSV (campos entre aspas, aspas duplas escapadas). */
export function parseLinhaCsv(row: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (c === '"') {
      if (q && row[i + 1] === '"') { cur += '"'; i++; } else q = !q;
    } else if (c === ',' && !q) {
      out.push(cur); cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

/**
 * Streaming: le o arquivo em blocos (file.stream() quando disponivel)
 * e entrega CADA LINHA completa — nunca carrega o arquivo inteiro.
 * Controla aspas entre blocos (linha citada quebra de linha incluida).
 */
export async function streamCsvRows(file: File, onRow: (fields: string[]) => void): Promise<void> {
  let buf = '';
  let inQ = false;
  let first = true;

  const emit = (raw: string) => {
    let row = raw;
    if (row.endsWith('\r')) row = row.slice(0, -1);
    if (first) { if (row.charCodeAt(0) === 0xfeff) row = row.slice(1); first = false; }
    if (row.length === 0) return;
    onRow(parseLinhaCsv(row));
  };
  const consumir = (chunk: string) => {
    buf += chunk;
    let i = 0;
    let start = 0;
    while (i < buf.length) {
      const ch = buf[i];
      if (ch === '"') {
        if (inQ && buf[i + 1] === '"') { i += 2; continue; }
        inQ = !inQ; i++; continue;
      }
      if (ch === '\n' && !inQ) { emit(buf.slice(start, i)); start = i + 1; }
      i++;
    }
    buf = buf.slice(start);
  };

  const anyFile = file as any;
  if (typeof anyFile.stream === 'function') {
    const dec = new TextDecoder('utf-8');
    const reader = anyFile.stream().getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      consumir(dec.decode(value, { stream: true }));
    }
    consumir(dec.decode());
  } else {
    consumir(await file.text());
  }
  if (buf.length > 0) emit(buf);
}

const idxDe = (headers: string[], names: string[]): number => {
  for (const n of names) {
    const i = headers.findIndex((h) => norm(h) === n);
    if (i >= 0) return i;
  }
  return -1;
};

const g = (row: string[], i: number) => (i >= 0 ? String(row[i] ?? '').trim() : '');

/** Converte UM XML de NF-e para uma linha do CSV sintetico. */
export function xmlParaLinhaNF(text: string): string | null {
  try {
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) return null;
    const tag = (t: string) => doc.getElementsByTagName(t)[0]?.textContent?.trim() ?? '';
    const numero = tag('nNF');
    if (!numero) return null;
    const infProt = doc.getElementsByTagName('infProt')[0];
    const chave = (infProt?.getAttribute('Id') ?? doc.getElementsByTagName('infNFe')[0]?.getAttribute('Id') ?? '').replace(/\D/g, '').slice(0, 44);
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

export interface SaldoResult { updated: number; notfound: number; }

/** Le saldos em streaming: devolve pares sku -> saldo sem parseCsv. */
export async function lerSaldosStream(file: File): Promise<{ sku: string; saldo: number }[]> {
  const pares: { sku: string; saldo: number }[] = [];
  let header: string[] | null = null;
  let iSku = -1;
  let iSaldo = -1;
  await streamCsvRows(file, (fields) => {
    if (!header) {
      header = fields;
      iSku = idxDe(header, ['codigo', 'sku', 'codigo produto']);
      iSaldo = idxDe(header, ['saldo', 'estoque atual', 'saldo atual', 'estoque', 'fisico']);
      return;
    }
    const sku = g(fields, iSku);
    const n = Number(g(fields, iSaldo).replace(/\./g, '').replace(',', '.'));
    if (sku && Number.isFinite(n)) pares.push({ sku, saldo: Math.round(n) });
  });
  return pares;
}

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

/**
 * Analisa TODOS os arquivos UM POR UM, em STREAMING — nenhum CSV
 * grande vira objeto na memoria; so contamos linhas.
 */
export async function detectarArquivos(
  files: File[],
  onProgress: (index: number, total: number) => void,
): Promise<DetectedFile[]> {
  const out: DetectedFile[] = [];
  let xmlCount = 0;
  const xmlRows: string[] = [];
  (window as any).__sll_clientes_csv = undefined;
  (window as any).__sll_fornecedores_csv = undefined;

  for (let i = 0; i < files.length; i++) {
    onProgress(i, files.length);
    const f = files[i];

    if (f.name.toLowerCase().endsWith('.xml')) {
      xmlCount++;
      try {
        const linha = xmlParaLinhaNF(await f.text());
        if (linha) xmlRows.push(linha);
      } catch { /* xml ilegivel: ignora */ }
      continue;
    }

    // Cabecalho para o tipo: primeiros 64 KB (nao carrega o arquivo)
    const head = (await f.slice(0, 64 * 1024).text()).replace(/^\uFEFF/, '');
    const headerLine = head.split('\n')[0] || '';
    const type = detectType(f.name, headerLine);

    try {
      if (type === 'contatos') {
        // Split streaming: acumula so as linhas de saida (strings)
        const headC = 'nome,cpf_cnpj,email,telefone,cep,endereco,numero,complemento,bairro,cidade,uf';
        const headF = 'nome,razao social,cnpj cpf,inscricao estadual,contato,email,telefone,cep,endereco,numero,bairro,cidade,uf';
        const rowsC: string[] = [];
        const rowsF: string[] = [];
        let header: string[] | null = null;
        let colTipo = -1;
        let iNome = -1, iRazao = -1, iDoc = -1, iIE = -1, iContato = -1, iEmail = -1, iFone = -1, iCep = -1, iEnd = -1, iNum = -1, iComp = -1, iBairro = -1, iCid = -1, iUf = -1;

        await streamCsvRows(f, (fields) => {
          if (!header) {
            header = fields;
            colTipo = idxDe(header, ['tipo', 'tipo contato', 'tipo de contato']);
            iNome = idxDe(header, ['nome', 'nome fantasia']);
            iRazao = idxDe(header, ['razao social', 'nome legal']);
            iDoc = idxDe(header, ['cnpj cpf', 'cpf cnpj', 'cnpj', 'cpf', 'documento']);
            iIE = idxDe(header, ['ie rg', 'inscricao estadual', 'ie']);
            iContato = idxDe(header, ['contato', 'nome do contato']);
            iEmail = idxDe(header, ['email', 'e mail', 'e-mail']);
            iFone = idxDe(header, ['telefone', 'celular', 'fone']);
            iCep = idxDe(header, ['cep']);
            iEnd = idxDe(header, ['endereco', 'logradouro', 'rua']);
            iNum = idxDe(header, ['numero']);
            iComp = idxDe(header, ['complemento']);
            iBairro = idxDe(header, ['bairro']);
            iCid = idxDe(header, ['cidade', 'municipio']);
            iUf = idxDe(header, ['uf', 'estado']);
            return;
          }
          const nome = g(fields, iNome) || g(fields, iRazao);
          const doc = g(fields, iDoc).replace(/\D/g, '');
          if (!nome && !doc) return;
          const t = norm(g(fields, colTipo));
          let ehC = t.includes('client') || t.includes('ambos');
          let ehF = t.includes('fornec') || t.includes('ambos');
          if (!t) { if (doc.length === 14) ehF = true; else ehC = true; }
          if (colTipo < 0) {
            if (doc.length === 14) rowsF.push([nome, g(fields, iRazao) || nome, doc, g(fields, iIE), g(fields, iContato), g(fields, iEmail), g(fields, iFone), g(fields, iCep), g(fields, iEnd), g(fields, iNum), g(fields, iBairro), g(fields, iCid), g(fields, iUf)].map(csvEsc).join(','));
            else rowsC.push([nome, doc, g(fields, iEmail), g(fields, iFone), g(fields, iCep), g(fields, iEnd), g(fields, iNum), g(fields, iComp), g(fields, iBairro), g(fields, iCid), g(fields, iUf)].map(csvEsc).join(','));
            return;
          }
          if (ehC) rowsC.push([nome, doc, g(fields, iEmail), g(fields, iFone), g(fields, iCep), g(fields, iEnd), g(fields, iNum), g(fields, iComp), g(fields, iBairro), g(fields, iCid), g(fields, iUf)].map(csvEsc).join(','));
          if (ehF) rowsF.push([nome, g(fields, iRazao) || nome, doc, g(fields, iIE), g(fields, iContato), g(fields, iEmail), g(fields, iFone), g(fields, iCep), g(fields, iEnd), g(fields, iNum), g(fields, iBairro), g(fields, iCid), g(fields, iUf)].map(csvEsc).join(','));
        });

        if (rowsC.length > 0) {
          (window as any).__sll_clientes_csv = headC + '\n' + rowsC.join('\n');
          out.push({ name: f.name + ' → Clientes', type: 'clientes', rows: rowsC.length });
        }
        if (rowsF.length > 0) {
          (window as any).__sll_fornecedores_csv = headF + '\n' + rowsF.join('\n');
          out.push({ name: f.name + ' → Fornecedores', type: 'fornecedores', rows: rowsF.length });
        }
        if (rowsC.length === 0 && rowsF.length === 0) {
          out.push({ name: f.name, type: 'desconhecido', rows: 0, motivo: 'Nenhuma linha reconhecida no contatos.csv.' });
        }
      } else if (type === 'desconhecido') {
        out.push({ name: f.name, type, rows: 0, motivo: MOTIVO_FUTURO });
      } else {
        // So CONTA linhas em streaming — zero parse de objetos
        let rows = 0;
        let first = true;
        await streamCsvRows(f, () => { if (first) { first = false; return; } rows++; });
        out.push({
          name: f.name,
          type,
          rows,
          motivo: rows === 0 ? 'Arquivo sem linhas de dados.' : undefined,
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
    (window as any).__sll_nf_csv = 'numero,serie,situacao,data emissao,destinatario,cpf cnpj,email,valor total,chave de acesso,protocolo\n' + xmlRows.join('\n');
  } else {
    (window as any).__sll_nf_csv = undefined;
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

/** Importa tudo na ordem segura, re-lendo cada arquivo so na sua vez. */
export async function importarBackupCompleto(
  storeId: string,
  files: File[],
  plataforma: 'bling' | 'tiny' | 'generica',
  onProgress: (etapa: string, done: number, total: number) => void,
): Promise<BackupFullResult> {
  const res: BackupFullResult = { ignorados: [], ordem: [] };

  const tipos = new Map<string, BackupFileType>();
  for (const f of files) {
    if (f.name.toLowerCase().endsWith('.xml')) { tipos.set(f.name, 'nfs'); continue; }
    const head = (await f.slice(0, 64 * 1024).text()).replace(/^\uFEFF/, '');
    tipos.set(f.name, detectType(f.name, head.split('\n')[0] || ''));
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

      if (et.type === 'nfs' && fname.toLowerCase().endsWith('.xml')) {
        const csv = (window as any).__sll_nf_csv as string;
        if (csv && csv.includes('\n')) {
          res.nfs = await importNFs(storeId, plataforma, readNFsCsv(csv, plataforma), (d, t) => onProgress('Notas Fiscais (XMLs)', d, t));
        }
        continue;
      }
      if (ftype === 'desconhecido') { res.ignorados.push({ name: fname, motivo: MOTIVO_FUTURO }); continue; }

      const text = (await file.text()).replace(/^\uFEFF/, '');

      if (et.type === 'fornecedores') {
        res.fornecedores = await importFornecedores(storeId, readSupplierCsv(text), (d, t) => onProgress(et.label, d, t));
      } else if (et.type === 'produtos') {
        const parsed = parseCsv(text);
        const det = detectarMapeamento(parsed.colunas, 'produtos');
        if (!det.mapa.sku || !det.mapa.name) { res.ignorados.push({ name: fname, motivo: 'CSV de produtos sem Código/Descrição reconhecíveis.' }); continue; }
        res.produtos = await importarProdutos(storeId, parsed.linhas, det.mapa, plataforma, (d, t) => onProgress(et.label, d, t));
      } else if (et.type === 'saldos') {
        const pares = await lerSaldosStream(file);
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

    // contatos.csv: usa o split em cache (feito na deteccao, streaming)
    if (et.type === 'clientes' || et.type === 'fornecedores') {
      const key = et.type === 'clientes' ? '__sll_clientes_csv' : '__sll_fornecedores_csv';
      const csv = (window as any)[key] as string | undefined;
      if (csv && csv.includes('\n')) {
        if (et.type === 'clientes') {
          const parsed = parseCsv(csv);
          const det = detectarMapeamento(parsed.colunas, 'clientes');
          if (det.mapa.name) {
            res.clientes = await importarClientes(storeId, parsed.linhas, det.mapa, plataforma, (d, t) => onProgress('Clientes (contatos.csv)', d, t));
          }
        } else {
          res.fornecedores = await importFornecedores(storeId, readSupplierCsv(csv), (d, t) => onProgress('Fornecedores (contatos.csv)', d, t));
        }
      }
    }
  }

  for (const [fname, ftype] of tipos) {
    if (ftype === 'desconhecido') res.ignorados.push({ name: fname, motivo: MOTIVO_FUTURO });
  }
  (window as any).__sll_nf_csv = undefined;
  (window as any).__sll_clientes_csv = undefined;
  (window as any).__sll_fornecedores_csv = undefined;
  return res;
}