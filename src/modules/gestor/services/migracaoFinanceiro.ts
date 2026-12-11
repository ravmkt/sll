import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export interface Lancamento {
  external_id: string;
  pessoa_nome: string;
  pessoa_doc: string;
  data_emissao: string | null;
  data_vencimento: string | null;
  data_liquidacao: string | null;
  valor_documento: number | null;
  valor_pago: number | null;
  situacao: string;
  numero_documento: string;
  categoria: string;
  historico: string;
  conta_financeira: string;
  forma_pagamento: string;
  data_competencia: string | null;
}

export interface LancResult { criados: number; atualizados: number; }

const norm = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function parseLinha(row: string, delim: string): string[] {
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

async function streamRows(file: File, cb: (fields: string[]) => void): Promise<void> {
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
    cb(parseLinha(row, delim));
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

/** Datas pt-BR dd/mm/aaaa -> ISO; ignora datas absurdas (dado sujo tipo 1979). */
const brDate = (s: string): string | null => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s.trim());
  if (!m) return null;
  const y = Number(m[3]);
  if (y < 1990 || y > 2100) return null;
  return m[3] + '-' + m[2] + '-' + m[1];
};

/** Valores pt-BR: 1.339,91 -> 1339.91 */
const brNum = (s: string): number | null => {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** Le contas_pagar.csv ou contas_receber.csv do Bling (cabecalho real, ;). */
export async function readLancamentos(file: File, tipo: 'pagar' | 'receber'): Promise<Lancamento[]> {
  const out: Lancamento[] = [];
  let header: string[] | null = null;
  let iId = -1, iPessoa = -1, iDoc = -1, iEmi = -1, iVen = -1, iLiq = -1, iVd = -1, iVp = -1, iSit = -1, iNum = -1, iCat = -1, iHis = -1, iCon = -1, iFp = -1, iCmp = -1;

  await streamRows(file, (f) => {
    if (!header) {
      header = f;
      iId = idxDe(header, ['id']);
      iPessoa = idxDe(header, tipo === 'pagar' ? ['fornecedor'] : ['cliente']);
      iDoc = idxDe(header, ['cpf cnpj', 'cpf/cnpj']);
      iEmi = idxDe(header, ['data emissao']);
      iVen = idxDe(header, ['data vencimento']);
      iLiq = idxDe(header, ['data liquidacao']);
      iVd = idxDe(header, ['valor documento']);
      iVp = idxDe(header, tipo === 'pagar' ? ['valor pago'] : ['valor recebido']);
      iSit = idxDe(header, ['situacao']);
      iNum = idxDe(header, ['numero documento']);
      iCat = idxDe(header, ['categoria']);
      iHis = idxDe(header, ['historico']);
      iCon = idxDe(header, ['conta financeira']);
      iFp = idxDe(header, ['forma pagamento']);
      iCmp = idxDe(header, ['data competencia']);
      return;
    }
    const id = g(f, iId);
    if (!id) return;
    out.push({
      external_id: id,
      pessoa_nome: g(f, iPessoa),
      pessoa_doc: g(f, iDoc).replace(/\D/g, ''),
      data_emissao: brDate(g(f, iEmi)),
      data_vencimento: brDate(g(f, iVen)),
      data_liquidacao: brDate(g(f, iLiq)),
      valor_documento: brNum(g(f, iVd)),
      valor_pago: brNum(g(f, iVp)),
      situacao: g(f, iSit),
      numero_documento: g(f, iNum),
      categoria: g(f, iCat),
      historico: g(f, iHis),
      conta_financeira: g(f, iCon),
      forma_pagamento: g(f, iFp),
      data_competencia: brDate(g(f, iCmp)),
    });
  });
  return out;
}

/** Upsert idempotente por (store_id, external_id='bling-<ID>'). */
export async function importLancamentos(storeId: string, tipo: 'pagar' | 'receber', lans: Lancamento[], onProgress: (d: number, t: number) => void): Promise<LancResult> {
  const res: LancResult = { criados: 0, atualizados: 0 };
  // dedupe: o Bling pode exportar o mesmo ID 2x (renegociacao/parcela);
  // ON CONFLICT nao pode afetar a mesma linha 2x no mesmo comando.
  const porId = new Map<string, Lancamento>();
  for (const l of lans) porId.set(l.external_id, l);
  const unicos = Array.from(porId.values());
  const dupes = lans.length - unicos.length;
  if (dupes > 0) console.info('[financeiro] ' + dupes + ' lancamento(s) duplicado(s) no CSV — mantido o ultimo.');
  onProgress(0, unicos.length);
  for (let i = 0; i < unicos.length; i += 500) {
    const chunk = unicos.slice(i, i + 500);
    const ids = chunk.map((l) => 'bling-' + l.external_id);
    const { data: existentes, error: eSel } = await sb
      .from('gestor_fin_lancamentos')
      .select('external_id')
      .eq('store_id', storeId)
      .eq('tipo', tipo)
      .in('external_id', ids);
    if (eSel) throw new Error(eSel.message);
    const jaTem = new Set((existentes || []).map((r: any) => String(r.external_id)));

    const rows = chunk.map((l) => ({
      store_id: storeId,
      tipo,
      external_id: 'bling-' + l.external_id,
      pessoa_nome: l.pessoa_nome || null,
      pessoa_doc: l.pessoa_doc || null,
      data_emissao: l.data_emissao,
      data_vencimento: l.data_vencimento,
      data_liquidacao: l.data_liquidacao,
      valor_documento: l.valor_documento,
      valor_pago: l.valor_pago,
      situacao: l.situacao || null,
      numero_documento: l.numero_documento || null,
      categoria: l.categoria || null,
      historico: l.historico || null,
      conta_financeira: l.conta_financeira || null,
      forma_pagamento: l.forma_pagamento || null,
      data_competencia: l.data_competencia,
      origem: 'bling',
    }));
    const { error } = await sb.from('gestor_fin_lancamentos').upsert(rows, { onConflict: 'store_id,external_id' });
    if (error) throw new Error(error.message);
    for (const r of rows) { if (jaTem.has(r.external_id)) res.atualizados++; else res.criados++; }
    onProgress(Math.min(i + chunk.length, unicos.length), unicos.length);
  }
  return res;
}