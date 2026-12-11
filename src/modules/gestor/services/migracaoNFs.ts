import { supabase } from '@/lib/supabase';
import { parseCsv, toNumber } from './migracaoImport';
import { parseDateTime } from './migracaoPedidos';

const sb: any = supabase;

export type NFImportError = { ref: string; msg: string };
export interface NFImportResult {
  created: number;
  skipped: number;
  errors: NFImportError[];
}

const norm = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const ALIASES: Record<string, string[]> = {
  number: ['numero nota', 'numero', 'n nota', 'numero nf', 'numero da nota', 'nota fiscal', 'n nf'],
  serie: ['serie', 'serie nf'],
  status: ['situacao', 'status', 'status nf'],
  issued_at: ['data emissao', 'data de emissao', 'emissao', 'data'],
  recipient_name: ['cliente', 'destinatario', 'nome destinatario', 'nome cliente'],
  recipient_document: ['cpf cnpj', 'cpf/cnpj', 'cnpj', 'cpf', 'documento', 'documento destinatario'],
  recipient_email: ['email', 'e mail', 'e-mail'],
  total: ['valor total', 'valor da nota', 'total', 'valor'],
  access_key: ['chave de acesso', 'chave acesso', 'chave nf', 'chave'],
  protocol: ['protocolo', 'protocolo de autorizacao', 'protocolo autorizacao'],
  order_number: ['numero pedido', 'pedido', 'n pedido'],
  channel: ['canal', 'origem'],
};

export interface ParsedNF {
  line: number;
  ref: string;
  number: number;
  serie: number;
  status: string;
  issued_at: string | null;
  recipient_name: string;
  recipient_document: string;
  recipient_email: string;
  total: number;
  access_key: string;
  protocol: string;
  order_number: string;
  channel: string;
}

function mapNFStatus(raw: string): string {
  const n = norm(raw);
  if (n.includes('cancel') || n.includes('inutiliz') || n.includes('deneg')) return 'cancelada';
  if (n.includes('pend') || n.includes('digita')) return 'pendente';
  return 'emitida';
}

/** Le o CSV de NFs do Bling/Tiny e detecta as colunas automaticamente. */
export function readNFsCsv(text: string, plataforma: 'bling' | 'tiny' | 'generica'): ParsedNF[] {
  const { colunas, linhas } = parseCsv(text);
  if (colunas.length === 0 || linhas.length === 0) {
    throw new Error('Arquivo vazio ou em formato não reconhecido. Exporte um CSV do Bling ou Tiny.');
  }
  const cols: Record<string, string> = {};
  for (const key of colunas) {
    const n = norm(key);
    for (const [field, names] of Object.entries(ALIASES)) {
      if (!cols[field] && names.includes(n)) cols[field] = key;
    }
  }
  if (!cols.number) throw new Error('Não encontrei a coluna "Número da Nota" no arquivo. Confira o cabeçalho do CSV.');

  const out: ParsedNF[] = [];
  linhas.forEach((l, i) => {
    const line = i + 2;
    const num = Math.floor(toNumber(l[cols.number]) ?? NaN);
    if (!Number.isFinite(num)) return;
    const docRaw = cols.recipient_document ? String(l[cols.recipient_document] ?? '') : '';
    out.push({
      line,
      ref: `Linha ${line} · NF ${num}`,
      number: num,
      serie: Math.floor(toNumber(cols.serie ? l[cols.serie] : '') ?? 1) || 1,
      status: mapNFStatus(cols.status ? String(l[cols.status] ?? '') : ''),
      issued_at: (cols.issued_at ? parseDateTime(String(l[cols.issued_at] ?? '')) : null) ?? new Date().toISOString(),
      recipient_name: cols.recipient_name ? String(l[cols.recipient_name] ?? '').trim() : '',
      recipient_document: docRaw.replace(/\D/g, ''),
      recipient_email: cols.recipient_email ? String(l[cols.recipient_email] ?? '').trim().toLowerCase() : '',
      total: toNumber(cols.total ? l[cols.total] : '') ?? 0,
      access_key: cols.access_key ? String(l[cols.access_key] ?? '').replace(/\D/g, '') : '',
      protocol: cols.protocol ? String(l[cols.protocol] ?? '').trim() : '',
      order_number: cols.order_number ? String(l[cols.order_number] ?? '').replace(/\D/g, '') : '',
      channel: cols.channel ? String(l[cols.channel] ?? '').trim() : plataforma,
    });
  });
  if (out.length === 0) throw new Error('Nenhuma linha com Número de Nota válido foi encontrada.');
  return out;
}

/** Importa NFs sem duplicar (par serie+numero ja existente e pulado). Vincula ao pedido quando o numero existe. */
export async function importNFs(
  storeId: string,
  plataforma: 'bling' | 'tiny' | 'generica',
  rows: ParsedNF[],
  onProgress: (done: number, total: number) => void,
): Promise<NFImportResult> {
  const res: NFImportResult = { created: 0, skipped: 0, errors: [] };

  const existing = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from('gestor_nf_notas')
      .select('serie, number')
      .eq('store_id', storeId)
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data || []) existing.add(`${r.serie}:${r.number}`);
    if (!data || data.length < 1000) break;
  }

  const orderByExternal = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from('orders')
      .select('id, external_id')
      .eq('store_id', storeId)
      .not('external_id', 'is', null)
      .range(from, from + 999);
    if (error) break;
    for (const o of data || []) orderByExternal.set(String(o.external_id), o.id);
    if (!data || data.length < 1000) break;
  }

  let done = 0;
  onProgress(0, rows.length);
  for (const r of rows) {
    try {
      if (existing.has(`${r.serie}:${r.number}`)) {
        res.skipped++;
        done++;
        onProgress(done, rows.length);
        continue;
      }
      let orderId: string | null = null;
      if (r.order_number) {
        const ext = `${plataforma}-${r.order_number}`;
        if (orderByExternal.has(ext)) orderId = orderByExternal.get(ext)!;
      }
      const { error } = await sb.from('gestor_nf_notas').insert({
        store_id: storeId,
        order_id: orderId,
        serie: r.serie,
        number: r.number,
        status: r.status,
        issued_at: r.issued_at,
        recipient_name: r.recipient_name || null,
        recipient_document: r.recipient_document || null,
        recipient_email: r.recipient_email || null,
        total: r.total,
        channel: r.channel || plataforma,
        access_key: r.access_key || null,
        protocol: r.protocol || null,
        xml_url: r.access_key ? `https://www.nfe.fazenda.gov.br/portal/consultaRecibo.aspx?chacesso=${r.access_key}` : null,
      });
      if (error) res.errors.push({ ref: r.ref, msg: error.message });
      else res.created++;
    } catch (e) {
      res.errors.push({ ref: r.ref, msg: (e as Error).message || 'Erro ao gravar NF.' });
    }
    done++;
    onProgress(done, rows.length);
  }
  return res;
}