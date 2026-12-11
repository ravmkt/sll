import { supabase } from '@/lib/supabase';
import { parseCsv } from './migracaoImport';

const sb: any = supabase;

export type SupplierImportError = { ref: string; msg: string };
export interface SupplierImportResult {
  created: number;
  skipped: number;
  errors: SupplierImportError[];
}

const norm = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const ALIASES: Record<string, string[]> = {
  name: ['nome', 'fornecedor', 'nome fantasia', 'razao social', 'nome do fornecedor'],
  legal_name: ['razao social', 'nome legal'],
  document: ['cnpj', 'cpf', 'cnpj cpf', 'cpf cnpj', 'documento'],
  ie: ['ie', 'inscricao estadual'],
  contact_name: ['contato', 'nome do contato'],
  email: ['email', 'e mail'],
  phone: ['telefone', 'celular', 'fone'],
  zip: ['cep'],
  street: ['endereco', 'logradouro', 'rua'],
  number: ['numero'],
  district: ['bairro'],
  city: ['cidade', 'municipio'],
  state: ['uf', 'estado'],
  payment_terms: ['condicao de pagamento', 'condicoes de pagamento', 'prazo de pagamento', 'pagamento'],
  lead_time_days: ['prazo de entrega', 'lead time'],
  notes: ['observacoes', 'obs'],
};

export interface ParsedSupplier {
  line: number;
  ref: string;
  f: Record<string, string>;
}

/** Le o CSV exportado do Bling/Tiny e detecta as colunas de fornecedores. */
export function readSupplierCsv(text: string): ParsedSupplier[] {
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
  if (!cols.name) {
    throw new Error('Não encontrei a coluna "Nome/Fornecedor" no arquivo. Confira o cabeçalho do CSV.');
  }
  const out: ParsedSupplier[] = [];
  linhas.forEach((l, i) => {
    const s = (k: string) => (cols[k] ? String(l[cols[k]] ?? '').trim() : '');
    const f: Record<string, string> = {};
    for (const k of Object.keys(ALIASES)) f[k] = s(k);
    if (f.name) out.push({ line: i + 2, ref: `Linha ${i + 2} · ${f.name}`, f });
  });
  if (out.length === 0) throw new Error('Nenhuma linha com Nome/Fornecedor válido foi encontrada.');
  return out;
}

/** Importa fornecedores pelo RPC testado gestor_supplier_save2, sem duplicar (por CNPJ/CPF ou nome). */
export async function importFornecedores(
  storeId: string,
  rows: ParsedSupplier[],
  onProgress: (done: number, total: number) => void,
): Promise<SupplierImportResult> {
  const res: SupplierImportResult = { created: 0, skipped: 0, errors: [] };

  const { data: existing, error: listErr } = await sb.rpc('gestor_suppliers', { p_store: storeId });
  if (listErr) throw new Error(listErr.message);
  const byDoc = new Map<string, any>();
  const byName = new Map<string, any>();
  for (const s of existing || []) {
    const d = String(s.document || '').replace(/\D/g, '');
    if (d) byDoc.set(d, s);
    byName.set(norm(s.name), s);
  }

  let done = 0;
  onProgress(0, rows.length);
  for (const r of rows) {
    try {
      const doc = (r.f.document || '').replace(/\D/g, '');
      const ex = (doc && byDoc.get(doc)) || byName.get(norm(r.f.name));
      if (ex) {
        res.skipped++;
      } else {
        const digits = (v: string) => v.replace(/\D/g, '');
        const lead = r.f.lead_time_days ? Number(digits(r.f.lead_time_days)) : NaN;
        const data: Record<string, unknown> = {
          name: r.f.name,
          document: doc,
          email: r.f.email || '',
          phone: r.f.phone || '',
          contact_name: r.f.contact_name || '',
          lead_time_days: Number.isFinite(lead) && lead >= 0 ? Math.floor(lead) : null,
          payment_terms: r.f.payment_terms || '',
          notes: r.f.notes || '',
          active: true,
        };
        if (r.f.legal_name) data.legal_name = r.f.legal_name;
        if (r.f.ie) data.ie = r.f.ie;
        if (r.f.zip) data.zip = digits(r.f.zip);
        if (r.f.street) data.street = r.f.street;
        if (r.f.number) data.number = digits(r.f.number) || r.f.number;
        if (r.f.district) data.district = r.f.district;
        if (r.f.city) data.city = r.f.city;
        if (r.f.state) data.state = r.f.state.toUpperCase().slice(0, 2);

        const { error } = await sb.rpc('gestor_supplier_save2', { p_store: storeId, p_id: null, p_data: data });
        if (error) res.errors.push({ ref: r.ref, msg: error.message });
        else res.created++;
      }
    } catch (e) {
      res.errors.push({ ref: r.ref, msg: (e as Error).message || 'Erro ao gravar fornecedor.' });
    }
    done++;
    onProgress(done, rows.length);
  }
  return res;
}