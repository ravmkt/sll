import { supabase } from '@/lib/supabase';
import { readLancamentos, importLancamentos } from './migracaoFinanceiro';
import type { LancResult } from './migracaoFinanceiro';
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
  | 'produtos' | 'clientes' | 'fornecedores' | 'contatos' | 'pedidos' | 'nfs' | 'saldos' | 'fin_pagar' | 'fin_receber' | 'desconhecido';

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
  if (n.includes('pedidos compra')) return 'desconhecido';
  if (n.includes('pedidos_venda') || n.includes('pedidos de venda') || n.includes('pedidos') || n.includes('pedido')) return 'pedidos';
  if (n.includes('contatos') || n.includes('clientes') || n.includes('fornecedores')) {
    if (n.includes('forneced')) return 'fornecedores';
    if (n.includes('client')) return 'clientes';
    return 'contatos';
  }
  if (n.includes('saldos')) return 'saldos';
  if (n.endsWith('.xml') || n.includes('nfe')) return 'nfs';
  if (n.includes('contas pagar')) return 'fin_pagar';
  if (n.includes('contas receber')) return 'fin_receber';
  if (n.includes('caixa') || n.includes('guia') || n.includes('pedidos_compra')) return 'desconhecido';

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
export function parseLinhaCsv(row: string, delim = ','): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (c === '"') {
      if (q && row[i + 1] === '"') { cur += '"'; i++; } else q = !q;
    } else if (c === delim && !q) {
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
  // Delimitador automatico: o Bling exporta com ";", Tiny/outros com ","
  const headTxt = await file.slice(0, 64 * 1024).text();
  const l0 = headTxt.split('\n')[0] || '';
  const delim = l0.split(';').length > l0.split(',').length ? ';' : ',';
  let buf = '';
  let inQ = false;
  let first = true;

  const emit = (raw: string) => {
    let row = raw;
    if (row.endsWith('\r')) row = row.slice(0, -1);
    if (first) { if (row.charCodeAt(0) === 0xfeff) row = row.slice(1); first = false; }
    if (row.length === 0) return;
    onRow(parseLinhaCsv(row, delim));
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
      const find = (names: string[]) => header!.findIndex((h) => { const nh = norm(h); return names.some((n) => nh === n || nh.includes(n)); });
      iSku = find(['codigo', 'sku']);
      iSaldo = find(['saldo', 'estoque']);
      if (iSku < 0 || iSaldo < 0) console.info('[saldos] colunas do cabecalho: ' + header!.join(' | '));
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
        const headC = 'codigo,nome,cpf_cnpj,email,telefone,cep,endereco,numero,complemento,bairro,cidade,uf';
        const headF = 'nome,razao social,cnpj cpf,inscricao estadual,contato,email,telefone,cep,endereco,numero,bairro,cidade,uf';
        const rowsC: string[] = [];
        const rowsF: string[] = [];
        let header: string[] | null = null;
        let colTipo = -1;
        let iId = -1, iNome = -1, iRazao = -1, iDoc = -1, iIE = -1, iContato = -1, iEmail = -1, iFone = -1, iCep = -1, iEnd = -1, iNum = -1, iComp = -1, iBairro = -1, iCid = -1, iUf = -1;

        await streamCsvRows(f, (fields) => {
          if (!header) {
            header = fields;
            colTipo = idxDe(header, ['tipo', 'tipo contato', 'tipo de contato']);
            iId = idxDe(header, ['id', 'codigo', 'id contato']);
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
          if (!t) { ehC = true; }
          if (colTipo < 0) {
            rowsC.push([g(fields, iId), nome, doc, g(fields, iEmail), g(fields, iFone), g(fields, iCep), g(fields, iEnd), g(fields, iNum), g(fields, iComp), g(fields, iBairro), g(fields, iCid), g(fields, iUf)].map(csvEsc).join(','));
            return;
          }
          if (ehC) rowsC.push([g(fields, iId), nome, doc, g(fields, iEmail), g(fields, iFone), g(fields, iCep), g(fields, iEnd), g(fields, iNum), g(fields, iComp), g(fields, iBairro), g(fields, iCid), g(fields, iUf)].map(csvEsc).join(','));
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
          const cols = (header || []).slice(0, 12).join(' | ');
          out.push({ name: f.name, type: 'desconhecido', rows: 0, motivo: 'contatos sem classificacao. Cabecalho: ' + cols + ' || tipo@' + colTipo + ' doc@' + iDoc + ' nome@' + iNome + ' | linhas lidas: ' + ((header) ? 'sim' : 'nao') });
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
    onProgress(i + 1, files.length);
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
  fin_pagar?: LancResult;
  fin_receber?: LancResult;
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
    { type: 'fin_pagar', label: 'Contas a Pagar' },
    { type: 'fin_receber', label: 'Contas a Receber' },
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
      } else if (et.type === 'fin_pagar' || et.type === 'fin_receber') {
        const tipoFin = et.type === 'fin_pagar' ? 'pagar' : 'receber';
        const lans = await readLancamentos(file, tipoFin);
        if (lans.length > 0) {
          const rFin = await importLancamentos(storeId, tipoFin, lans, (d, t) => onProgress(et.label, d, t));
          if (et.type === 'fin_pagar') res.fin_pagar = rFin; else res.fin_receber = rFin;
        }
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

// ==================== IMPORTACAO POR CARD (memoria limitada) ====================

const CHUNK_SIZE = 8 * 1024 * 1024;

/** Indice logo apos a ultima quebra de linha FORA de aspas (-1 se nenhuma). */
const lastCompleteLine = (s: string): number => {
  let q = false;
  let last = -1;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') { if (q && s[i + 1] === '"') { i++; continue; } q = !q; }
    else if (c === '\n' && !q) last = i + 1;
  }
  return last;
};

/** Percorre File ou string entregando BLOCOS de linhas completas (memoria limitada). */
async function porBlocos(source: File | string, cb: (txt: string, first: boolean) => Promise<void>): Promise<void> {
  if (typeof source === 'string') {
    let rest = source.replace(/^\uFEFF/, '');
    let first = true;
    while (rest.length > 0) {
      const cut = rest.length > CHUNK_SIZE ? lastCompleteLine(rest) : rest.length;
      const txt = cut > 0 ? rest.slice(0, cut) : rest;
      rest = cut > 0 ? rest.slice(cut) : '';
      await cb(txt, first);
      first = false;
    }
    return;
  }
  const file = source as File;
  let start = 0;
  let carry = '';
  let first = true;
  while (start < file.size) {
    const end = Math.min(start + CHUNK_SIZE, file.size);
    let txt = carry + (await file.slice(start, end).text()).replace(/^\uFEFF/, '');
    start = end;
    if (start < file.size) {
      const cut = lastCompleteLine(txt);
      if (cut < 0) continue;
      carry = txt.slice(cut);
      txt = txt.slice(0, cut);
    } else {
      carry = '';
    }
    await cb(txt, first);
    first = false;
  }
}

const somaResumo = (a: any, b: any): any => {
  if (!a) return b ?? undefined;
  const out: any = { ...a };
  for (const k of Object.keys(b || {})) {
    const vb = (b as any)[k];
    if (typeof vb === 'number') out[k] = (typeof out[k] === 'number' ? out[k] : 0) + vb;
    else if (Array.isArray(vb)) out[k] = [...(Array.isArray(out[k]) ? out[k] : []), ...vb];
    else if (vb) out[k] = vb;
  }
  return out;
};

export interface UnicoResult {
  type: BackupFileType;
  label: string;
  resumo?: unknown;
  motivo?: string;
}

/** Produtos/clientes em blocos: importa lote a lote, sem carregar o arquivo inteiro. */
async function importarCsvChunked(
  source: File | string,
  entidade: 'produtos' | 'clientes',
  storeId: string,
  plataforma: 'bling' | 'tiny' | 'generica',
  onProgress: (done: number, total: number) => void,
): Promise<any> {
  let res: any = null;
  let mapa: any = null;
  let done = 0;
  let colunasChunk: string[] = [];
  let lidasTot = 0;
  let validasTot = 0;
  const vistosGlobal = new Set<string>();
  let dupGlobal = 0;
  let semSku = 0;
  await porBlocos(source, async (txt, first) => {
    // Converte o bloco para {colunas, linhas} respeitando o delimitador
    // real do arquivo (Bling exporta com ";").
    const l0 = txt.split('\n')[0] || '';
    const delim = l0.split(';').length > l0.split(',').length ? ';' : ',';
    const linhasBrutas = txt.split('\n').filter((l) => l.trim().length > 0);
    if (first) {
      colunasChunk = parseLinhaCsv(linhasBrutas[0] ?? '', delim);
    }
    const linhasObj: Record<string, string>[] = [];
    for (let k = first ? 1 : 0; k < linhasBrutas.length; k++) {
      const f = parseLinhaCsv(linhasBrutas[k], delim);
      const o: Record<string, string> = {};
      for (let c = 0; c < colunasChunk.length; c++) o[colunasChunk[c]] = f[c] ?? '';
      linhasObj.push(o);
    }
    // Dedupe GLOBAL por SKU (mantem a 1a ocorrencia): o CSV do Bling
    // repete produtos, e o upsert nao pode afetar a mesma linha 2x.
    if (mapa && mapa.sku) {
      const antes = linhasObj.length;
      const unicos = linhasObj.filter((o) => {
        const k = String(o[mapa.sku] ?? '').trim();
        if (!k) { semSku++; return false; }
        // Normalizacao igual ao collation do Postgres (case/acento-insensitive):
        const kN = k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (vistosGlobal.has(kN)) { dupGlobal++; return false; }
        vistosGlobal.add(kN);
        return true;

      });
      dupGlobal += antes - unicos.length;
      linhasObj.length = 0;
      for (const u of unicos) linhasObj.push(u);
    }
    const parsed = { colunas: colunasChunk, linhas: linhasObj };
    if (first) {
      const det = detectarMapeamento(parsed.colunas, entidade);
      if (entidade === 'produtos' && (!det.mapa.sku || !det.mapa.name)) throw new Error('CSV de produtos sem Código/Descrição reconhecíveis.');
      if (entidade === 'clientes' && !det.mapa.name) throw new Error('CSV de clientes sem coluna de Nome reconhecível.');
      mapa = det.mapa;
      if (entidade === 'produtos' && !linhasObj.some((o) => (o[mapa.sku] ?? '').trim() !== '' && (o[mapa.name] ?? '').trim() !== '')) {
        throw new Error('Cabecalho reconhecido, mas as linhas vieram tortas. Delimitador: "' + delim + '". 1a linha: ' + (linhasBrutas[1] ?? '').slice(0, 160));
      }
      if (entidade === 'clientes' && !linhasObj.some((o) => (o[mapa.name] ?? '').trim() !== '')) {
        throw new Error('Cabecalho de clientes reconhecido, mas as linhas vieram tortas. Delimitador: "' + delim + '". 1a linha: ' + (linhasBrutas[1] ?? '').slice(0, 160));
      }
    }
    lidasTot += linhasObj.length;
    const skuK = mapa?.sku as string | undefined;
    const nameK = mapa?.name as string | undefined;
    validasTot += linhasObj.filter((o) => {
      const hasName = nameK ? String(o[nameK] ?? '').trim() !== '' : false;
      const hasSku = skuK ? String(o[skuK] ?? '').trim() !== '' : true;
      return hasName && hasSku;
    }).length;
    if (parsed.linhas.length > 0 && mapa) {
      const r = entidade === 'produtos'
        ? await importarProdutos(storeId, parsed.linhas, mapa, plataforma, () => {})
        : await importarClientes(storeId, parsed.linhas, mapa, plataforma, () => {});
      const totIns = r && typeof r === 'object'
        ? ((r.criados ?? 0) + (r.created ?? 0) + (r.atualizados ?? 0) + (r.updated ?? 0))
        : 0;
      if (!r || totIns === 0) {
        throw new Error('Resultado suspeito: ' + validasTot + ' linhas validas lidas, mas o importador nao informou nenhum registro inserido/atualizado. Detalhe: ' + JSON.stringify(r ?? null).slice(0, 220));
      }
      res = somaResumo(res, r);
      done += parsed.linhas.length;
      onProgress(done, done);
    }
  });
  if (lidasTot > 0 && validasTot === 0) {
    throw new Error('Linhas lidas: ' + lidasTot + ', mas NENHUMA com colunas validas preenchidas. Delimitador/cabecalho nao casam com o conteudo das linhas.');
  }
  return { linhasLidas: lidasTot, linhasValidas: validasTot, duplicadosNoArquivo: dupGlobal, semLinhasSku: semSku, ...(res ?? {}) };
}

/** Importa UM card (um arquivo, ou o split do contatos.csv em cache). */
export async function importarArquivoUnico(
  storeId: string,
  file: File | null,
  nomeCard: string,
  plataforma: 'bling' | 'tiny' | 'generica',
  onProgress: (etapa: string, done: number, total: number) => void,
): Promise<UnicoResult> {
  if (nomeCard.includes('→ Clientes')) {
    const csv = (window as any).__sll_clientes_csv as string | undefined;
    if (!csv) return { type: 'clientes', label: 'Clientes', motivo: 'Cache vazio — reanalise os arquivos (escolha os CSVs de novo) antes de importar.' };
    const res = await importarCsvChunked(csv, 'clientes', storeId, plataforma, (d, t) => onProgress('Clientes', d, t));
    return { type: 'clientes', label: 'Clientes', resumo: res };
  }
  if (nomeCard.includes('→ Fornecedores')) {
    const csv = (window as any).__sll_fornecedores_csv as string | undefined;
    if (!csv) return { type: 'fornecedores', label: 'Fornecedores', motivo: 'Cache vazio — reanalise os arquivos antes de importar.' };
    const r = await importFornecedores(storeId, readSupplierCsv(csv), (d, t) => onProgress('Fornecedores', d, t));
    return { type: 'fornecedores', label: 'Fornecedores', resumo: r };
  }
  if (!file) return { type: 'desconhecido', label: nomeCard, motivo: 'Arquivo não encontrado na seleção.' };

  if (file.name.toLowerCase().endsWith('.xml')) {
    const linha = xmlParaLinhaNF(await file.text());
    if (!linha) return { type: 'nfs', label: file.name, motivo: 'XML de NF-e ilegível (sem nNF).' };
    const csv = 'numero,serie,situacao,data emissao,destinatario,cpf cnpj,email,valor total,chave de acesso,protocolo\n' + linha;
    const r = await importNFs(storeId, plataforma, readNFsCsv(csv, plataforma), (d, t) => onProgress(file.name, d, t));
    return { type: 'nfs', label: file.name, resumo: r };
  }

  const head = (await file.slice(0, 64 * 1024).text()).replace(/^\uFEFF/, '');
  const type = detectType(file.name, head.split('\n')[0] || '');

  if (type === 'produtos') {
    const res = await importarCsvChunked(file, 'produtos', storeId, plataforma, (d, t) => onProgress('Produtos', d, t));
    return { type, label: 'Produtos', resumo: res };
  }
  if (type === 'clientes' || type === 'contatos') {
    const res = await importarCsvChunked(file, 'clientes', storeId, plataforma, (d, t) => onProgress('Clientes', d, t));
    return { type: 'clientes', label: 'Clientes', resumo: res };
  }
  if (type === 'fornecedores') {
    const text = (await file.text()).replace(/^\uFEFF/, '');
    const r = await importFornecedores(storeId, readSupplierCsv(text), (d, t) => onProgress('Fornecedores', d, t));
    return { type, label: 'Fornecedores', resumo: r };
  }
  if (type === 'saldos') {
    const pares = await lerSaldosStream(file);
    if (pares.length === 0) return { type, label: 'Saldos de Estoque', motivo: 'Nenhum saldo reconhecido.' };
    const r = await importSaldos(storeId, pares, (d, t) => onProgress('Saldos de Estoque', d, t));
    return { type, label: 'Saldos de Estoque', resumo: r };
  }
  if (type === 'pedidos') {
    const text = (await file.text()).replace(/^\uFEFF/, '');
    const groups = readPedidosCsv(text, plataforma);
    const r = await importPedidos(storeId, plataforma, groups, (d, t) => onProgress('Pedidos', d, t));
    return { type, label: 'Pedidos', resumo: r };
  }
  if (type === 'nfs') {
    const text = (await file.text()).replace(/^\uFEFF/, '');
    const r = await importNFs(storeId, plataforma, readNFsCsv(text, plataforma), (d, t) => onProgress('Notas Fiscais', d, t));
    return { type, label: 'Notas Fiscais', resumo: r };
  }
  if (type === 'fin_pagar' || type === 'fin_receber') {
    const tipoFin = type === 'fin_pagar' ? 'pagar' : 'receber';
    const lans = await readLancamentos(file, tipoFin);
    if (lans.length === 0) return { type, label: file.name, motivo: 'Nenhum lançamento reconhecido no CSV.' };
    const rFin = await importLancamentos(storeId, tipoFin, lans, (d, t) => onProgress(file.name, d, t));
    return { type, label: file.name, resumo: rFin };
  }
  return { type, label: file.name, motivo: MOTIVO_FUTURO };
}

const ORDEM_IMPORT = ['fornecedores', 'produtos', 'saldos', 'clientes', 'pedidos', 'nfs'];
export function ordenarParaImportacao(arquivos: DetectedFile[]): DetectedFile[] {
  return [...arquivos].sort((a, b) => {
    const ia = ORDEM_IMPORT.indexOf(a.type);
    const ib = ORDEM_IMPORT.indexOf(b.type);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}

/** Importa TODOS os XMLs de NF-e da selecao de uma vez (card virtual). */
export async function importarXMLsTodos(
  storeId: string,
  files: File[],
  plataforma: 'bling' | 'tiny' | 'generica',
  onProgress: (d: number, t: number) => void,
): Promise<{ motivo?: string; resumo?: unknown }> {
  const linhas: string[] = [];
  let lidos = 0;
  for (const f of files) {
    try {
      const l = xmlParaLinhaNF(await f.text());
      if (l) linhas.push(l);
    } catch { /* xml ilegivel: ignora */ }
    lidos++;
    onProgress(lidos, files.length);
  }
  if (linhas.length === 0) return { motivo: 'Nenhum XML de NF-e legível na seleção.' };
  const csv = 'numero,serie,situacao,data emissao,destinatario,cpf cnpj,email,valor total,chave de acesso,protocolo\n' + linhas.join('\n');
  const r = await importNFs(storeId, plataforma, readNFsCsv(csv, plataforma), onProgress);
  return { resumo: r };
}

/* SLL_ABORTAR_FALHA_LOTE_V1 */
function validarResumoLoteProdutos(resumo: {
  lidas?: number;
  validas?: number;
  criados?: number;
  atualizados?: number;
  erros?: string[];
  naoImportados?: number;
}): void {
  const erros = Array.isArray(resumo.erros) ? resumo.erros : [];
  if (erros.length > 0) {
    throw new Error(`Falha no lote de produtos (` + erros.length + ` erro(s)): ` + erros.slice(0, 3).join(' | '));
  }
  const validas = Number(resumo.validas ?? 0);
  const criados = Number(resumo.criados ?? 0);
  const atualizados = Number(resumo.atualizados ?? 0);
  if (validas > 0 && criados + atualizados === 0) {
    throw new Error(`Resultado suspeito na importação de produtos: ` + JSON.stringify(resumo));
  }
}

