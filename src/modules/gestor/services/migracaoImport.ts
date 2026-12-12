import { supabase } from '@/lib/supabase';

/* SLL_CHAVE_SKU_NORMALIZADA_V1 */
export function normalizarChaveSku(valor: unknown): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export const LOTE_PRODUTOS_SEGURO = 500;

export type PlataformaMigracao = 'bling' | 'tiny' | 'generica';
export type TipoMigracao = 'produtos' | 'clientes';

export interface LinhaMigracao {
  [coluna: string]: string;
}

export interface ResumoImportacao {
  criados: number;
  atualizados: number;
  erros: string[];
}

const SINONIMOS: Record<TipoMigracao, Record<string, string[]>> = {
  produtos: {
    sku: ['codigo', 'código', 'sku', 'codigo_produto', 'code', 'referencia'],
    name: ['descricao', 'nome', 'descrição', 'nome_produto', 'produto', 'title'],
    price: ['preco', 'preço', 'preco_venda', 'price', 'valor'],
    cost_price: ['preco_custo', 'preço de custo', 'custo', 'custo_medio'],
    stock: ['estoque', 'estoque_atual', 'saldo', 'stock', 'estoque_atual_total'],
    ean: ['ean', 'gtin', 'codigo_barras', 'barcode'],
    ncm: ['ncm'],
    cest: ['cest'],
    category: ['categoria', 'grupo', 'tipo'],
    weight_g: ['peso_liquido', 'peso_liq', 'peso liquido', 'peso_bruto', 'weight'],
    active: ['situacao', 'status', 'ativo'],
  },
  clientes: {
    name: ['nome', 'nome_completo', 'razao_social', 'cliente'],
    document: ['cpf_cnpj', 'cpf/cnpj', 'documento', 'cnpj', 'cpf'],
    email: ['email', 'e-mail'],
    phone: ['fone', 'telefone', 'celular', 'phone'],
    zip: ['cep'],
    street: ['endereco', 'endereço', 'logradouro'],
    number: ['numero', 'número', 'no'],
    district: ['bairro'],
    city: ['cidade', 'municipio'],
    state: ['uf', 'estado'],
  },
};

/** Normaliza cabecalhos: minusculas, sem acento, sem espacos duplicados. */
function norm(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/** Converte "1.234,56" ou "1234.56" para number. */
export function toNumber(v: string | undefined): number | null {
  if (!v) return null;
  const clean = v.replace(/[^\d,.-]/g, '').trim();
  if (!clean) return null;
  const br = clean.includes(',');
  const n = br ? Number(clean.replace(/\./g, '').replace(',', '.')) : Number(clean);
  return Number.isFinite(n) ? n : null;
}

/** Detecta separador ; ou , do cabecalho. */
function detectDelimiter(headerLine: string): string {
  const semi = (headerLine.match(/;/g) || []).length;
  const comma = (headerLine.match(/,/g) || []).length;
  return semi >= comma ? ';' : ',';
}

/** Parser CSV com suporte a campos entre aspas e quebra de linha interna. */
export function parseCsv(text: string): { colunas: string[]; linhas: LinhaMigracao[] } {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const firstLine = clean.split('\n')[0] || '';
  const delim = detectDelimiter(firstLine);

  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (c === '"') {
      if (inQuotes && clean[i + 1] === '"') { field += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (c === delim && !inQuotes) {
      row.push(field); field = '';
    } else if (c === '\n' && !inQuotes) {
      row.push(field); field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    if (row.some((f) => f.trim() !== '')) rows.push(row);
  }
  if (rows.length === 0) return { colunas: [], linhas: [] };

  const colunas = rows[0].map((c) => c.trim());
  const linhas = rows.slice(1).map((r) => {
    const obj: LinhaMigracao = {};
    colunas.forEach((col, idx) => { obj[col] = (r[idx] ?? '').trim(); });
    return obj;
  });
  return { colunas, linhas };
}

/** Detecta a plataforma pelos cabecalhos e sugere o mapeamento de colunas. */
export function detectarMapeamento(
  colunas: string[],
  tipo: TipoMigracao,
): { plataforma: PlataformaMigracao; mapa: Record<string, string | null> } {
  const normCols = colunas.map(norm);
  const has = (sinonimos: string[]) => sinonimos.some((s) => normCols.includes(norm(s)));
  const plataforma: PlataformaMigracao = has(['preco_custo', 'codigo_produto']) || colunas.some((c) => /tiny/i.test(c))
    ? 'tiny'
    : has(['situacao']) && has(['preço de custo', 'preco_custo'])
      ? 'bling'
      : 'generica';

  const mapa: Record<string, string | null> = {};
  for (const [campo, sinonimos] of Object.entries(SINONIMOS[tipo])) {
    const found = colunas.find((c) => sinonimos.includes(norm(c)));
    mapa[campo] = found ?? null;
  }
  return { plataforma, mapa };
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** Importa produtos + variantes a partir das linhas mapeadas. */
export async function importarProdutos(
  storeId: string,
  linhas: LinhaMigracao[],
  mapa: Record<string, string | null>,
  plataforma: PlataformaMigracao,
  onProgress: (done: number, total: number) => void,
): Promise<ResumoImportacao> {
  const resumo: ResumoImportacao = { criados: 0, atualizados: 0, erros: [] };
  const val = (l: LinhaMigracao, campo: string) => (mapa[campo] ? (l[mapa[campo]!] ?? '') : '');

  const produtos: {
    sku: string; name: string; price: number | null; cost: number | null;
    stock: number | null; ean: string | null; ncm: string | null; cest: string | null;
    category: string | null; weight_g: number | null; active: boolean;
  }[] = [];
  const vistos = new Set<string>();

  for (const l of linhas) {
    const sku = val(l, 'sku');
    const name = val(l, 'name');
    if (!sku || !name) continue;
    if (vistos.has(sku)) continue;
    vistos.add(sku);

    // Bling/Tiny exportam peso em KG (decimal); product_variants guarda gramas
    const wKg = toNumber(val(l, 'weight_g'));
    const activeRaw = norm(val(l, 'active'));
    produtos.push({
      sku,
      name,
      price: toNumber(val(l, 'price')),
      cost: toNumber(val(l, 'cost_price')),
      stock: toNumber(val(l, 'stock')),
      ean: val(l, 'ean') || null,
      ncm: val(l, 'ncm') || null,
      cest: val(l, 'cest') || null,
      category: val(l, 'category') || null,
      weight_g: wKg != null ? Math.round(wKg * 1000) : null,
      active: activeRaw ? !['inativo', 'i', 'desativado', 'n'].includes(activeRaw) : true,
    });
  }
  if (produtos.length === 0) throw new Error('Nenhuma linha com Código e Descrição válidos foi encontrada no arquivo.');

  let done = 0;
  for (const grupo of chunk(produtos, 400)) {
    const { error } = await supabase
      .from('products')
      .upsert(
        grupo.map((p) => ({
          store_id: storeId,
          sku: p.sku,
          name: p.name,
          price: p.price,
          ean: p.ean,
          category: p.category,
          active: p.active,
          is_active: p.active,
          source_platform: plataforma === 'generica' ? 'migracao' : plataforma,
          import_source: 'migracao-manual',
          last_imported_at: new Date().toISOString(),
        })),
        { onConflict: 'store_id,sku' },
      );
    if (error) {
      resumo.erros.push(`Produtos: ${error.message}`);
      done += grupo.length;
      onProgress(done, produtos.length);
      continue;
    }

    // Recupera ids para criar as variantes (1 variante por produto importado)
    const skus = grupo.map((p) => p.sku);
    const { data: criados, error: selErr } = await supabase
      .from('products')
      .select('id, sku')
      .eq('store_id', storeId)
      .in('sku', skus);
    if (selErr || !criados) {
      resumo.erros.push(`Produtos (relacao id): ${selErr?.message ?? 'vazio'}`);
      done += grupo.length;
      onProgress(done, produtos.length);
      continue;
    }
    const idBySku = new Map(criados.map((r: any) => [r.sku, r.id]));

    const variantes = grupo
      .filter((p) => idBySku.has(p.sku))
      .map((p) => ({
        store_id: storeId,
        product_id: idBySku.get(p.sku),
        sku: p.sku,
        title: p.name,
        price: p.price,
        cost_price: p.cost,
        stock: p.stock,
        ean: p.ean,
        ncm: p.ncm,
        cest: p.cest,
        weight_g: p.weight_g,
        min_stock: 0,
      }));
    if (variantes.length > 0) {
      const { error: vErr } = await supabase
        .from('product_variants')
        .upsert(variantes, { onConflict: 'store_id,sku' });
      if (vErr) resumo.erros.push(`Variantes: ${vErr.message}`);
    }
    resumo.atualizados += grupo.filter((p) => idBySku.has(p.sku)).length;
    done += grupo.length;
    onProgress(done, produtos.length);
  }
  return resumo;
}

/** Importa clientes a partir das linhas mapeadas (upsert por CPF/CNPJ quando existir). */
export async function importarClientes(
  storeId: string,
  linhas: LinhaMigracao[],
  mapa: Record<string, string | null>,
  plataforma: PlataformaMigracao,
  onProgress: (done: number, total: number) => void,
): Promise<ResumoImportacao> {
  const resumo: ResumoImportacao = { criados: 0, atualizados: 0, erros: [] };
  const val = (l: LinhaMigracao, campo: string) => (mapa[campo] ? (l[mapa[campo]!] ?? '') : '');

  const clientes = linhas
    .map((l) => ({
      store_id: storeId,
      name: val(l, 'name'),
      email: val(l, 'email') || null,
      phone: val(l, 'phone') || null,
      document: val(l, 'document') ? val(l, 'document').replace(/\D/g, '') : '',
      zip: val(l, 'zip') || null,
      street: val(l, 'street') || null,
      number: val(l, 'number') || null,
      district: val(l, 'district') || null,
      city: val(l, 'city') || null,
      state: val(l, 'state') || null,
      source_platform: plataforma === 'generica' ? 'migracao' : plataforma,
      external_id: val(l, 'sku') || null,
    }))
    .filter((c) => c.name);
  if (clientes.length === 0) throw new Error('Nenhuma linha com Nome válido foi encontrada no arquivo.');

  let done = 0;
  for (const grupo of chunk(clientes, 400)) {
    const comDoc = grupo.filter((c) => c.document);
    const semDoc = grupo.filter((c) => !c.document);

    if (comDoc.length > 0) {
      const { error } = await supabase
        .from('customers')
        .upsert(comDoc, { onConflict: 'store_id,document' });
      if (error) resumo.erros.push(`Clientes (com documento): ${error.message}`);
      else resumo.atualizados += comDoc.length;
    }
    if (semDoc.length > 0) {
      const { error } = await supabase.from('customers').insert(semDoc);
      if (error) resumo.erros.push(`Clientes (sem documento): ${error.message}`);
      else resumo.criados += semDoc.length;
    }
    done += grupo.length;
    onProgress(done, clientes.length);
  }
  return resumo;
}