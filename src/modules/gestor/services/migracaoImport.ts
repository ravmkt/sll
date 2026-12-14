import { supabase } from '@/lib/supabase';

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
export type ModoConflitoSku = 'ignorar' | 'atualizar';

export interface LinhaMigracao {
  [coluna: string]: string;
}

export interface ResumoImportacao {
  criados: number;
  atualizados: number;
  ignorados: number;
  erros: string[];
}

export interface OpcoesImportacaoProdutos {
  modoConflito: ModoConflitoSku;
  incluirInativos: boolean;
}

const SINONIMOS: Record<TipoMigracao, Record<string, string[]>> = {
  produtos: {
    sku: ['codigo', 'código', 'sku', 'codigo_produto', 'codigo do produto', 'code', 'referencia', 'referência'],
    parent_sku: ['codigo pai', 'código pai', 'sku pai', 'sku_pai', 'codigo_pai', 'produto pai', 'produto_pai'],
    name: ['descricao', 'nome', 'descrição', 'nome_produto', 'nome do produto', 'produto', 'title'],
    price: ['preco', 'preço', 'preco_venda', 'preco de venda', 'preço de venda', 'price', 'valor'],
    cost_price: ['preco_custo', 'preco de custo', 'preço de custo', 'valor de custo', 'custo', 'custo_medio', 'custo medio'],
    stock: ['estoque', 'estoque_atual', 'estoque atual', 'saldo', 'stock', 'estoque_atual_total'],
    ean: ['ean', 'gtin', 'gtin/ean', 'gtin / ean', 'ean/gtin', 'codigo_barras', 'codigo de barras', 'código de barras', 'barcode'],
    ncm: ['ncm', 'classificacao fiscal', 'classificação fiscal'],
    cest: ['cest'],
    category: ['categoria', 'categoria do produto', 'categorias', 'grupo'],
    weight_g: ['peso_liquido', 'peso_liq', 'peso liquido', 'peso líquido', 'peso liquido (kg)', 'peso líquido (kg)', 'peso bruto', 'peso bruto (kg)', 'peso_bruto', 'peso (kg)', 'peso', 'weight'],
    active: ['situacao', 'situação', 'status', 'ativo'],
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

function norm(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export function toNumber(v: string | undefined): number | null {
  if (!v) return null;
  const clean = v.replace(/[^\d,.-]/g, '').trim();
  if (!clean) return null;
  const br = clean.includes(',');
  const n = br ? Number(clean.replace(/\./g, '').replace(',', '.')) : Number(clean);
  return Number.isFinite(n) ? n : null;
}

function detectDelimiter(headerLine: string): string {
  const semi = (headerLine.match(/;/g) || []).length;
  const comma = (headerLine.match(/,/g) || []).length;
  return semi >= comma ? ';' : ',';
}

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

type SkuExistenteInfo = { id: string; sku: string; source_platform?: string | null; origin?: string | null; extra_fields?: Record<string, any> | null };

async function carregarSkusExistentes(storeId: string) {
  const map = new Map() as Map<string, SkuExistenteInfo>;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('products')
      .select('id, sku, source_platform, origin, extra_fields')
      .eq('store_id', storeId)
      .not('sku', 'is', null)
      .range(from, from + 999);
    if (error) throw new Error(`Erro ao consultar SKUs existentes: ${error.message}`);
    for (const r of data || []) {
      const k = normalizarChaveSku(r.sku);
      if (k) map.set(k, { id: String(r.id), sku: String(r.sku), source_platform: r.source_platform ?? null, origin: r.origin ?? null, extra_fields: (r.extra_fields as Record<string, any> | null) ?? {} });
    }
    if (!data || data.length < 1000) break;
  }
  return map;
}

interface LinhaNormalizada {
  sku: string;
  skuKey: string;
  parentSku: string;
  parentSkuKey: string;
  name: string;
  price: number | null;
  cost: number | null;
  stock: number | null;
  ean: string | null;
  ncm: string | null;
  cest: string | null;
  category: string | null;
  weight_kg: number | null;
  weight_g: number | null;
  active: boolean;
}

function limparGtin(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (!digits || /^0+$/.test(digits)) return null;
  return digits;
}

function resolverDadosPai(p: LinhaNormalizada, filhas: LinhaNormalizada[]) {
  const precosFilhas = filhas.map((f) => f.price ?? 0).filter((n) => n > 0);
  const precoFinal = p.price && p.price > 0 ? p.price : (precosFilhas.length ? Math.min(...precosFilhas) : p.price);

  const custosFilhas = filhas.map((f) => f.cost ?? 0).filter((n) => n > 0);
  const custoFinal = p.cost && p.cost > 0 ? p.cost : (custosFilhas.length ? Math.min(...custosFilhas) : p.cost);

  const eanFilha = filhas.find((f) => Boolean(f.ean))?.ean ?? null;
  const eanFinal = p.ean || eanFilha;

  const ncmFinal = p.ncm || filhas.find((f) => Boolean(f.ncm))?.ncm || null;
  const cestFinal = p.cest || filhas.find((f) => Boolean(f.cest))?.cest || null;
  const pesoKgFinal = p.weight_kg && p.weight_kg > 0 ? p.weight_kg : (filhas.find((f) => (f.weight_kg ?? 0) > 0)?.weight_kg ?? p.weight_kg);

  return { precoFinal, custoFinal, eanFinal, ncmFinal, cestFinal, pesoKgFinal };
}

export async function importarProdutos(
  storeId: string,
  linhas: LinhaMigracao[],
  mapa: Record<string, string | null>,
  plataforma: PlataformaMigracao,
  onProgress: (done: number, total: number) => void,
  opcoes: OpcoesImportacaoProdutos = { modoConflito: 'ignorar', incluirInativos: false },
): Promise<ResumoImportacao> {
  const resumo: ResumoImportacao = { criados: 0, atualizados: 0, ignorados: 0, erros: [] };
  const val = (l: LinhaMigracao, campo: string) => (mapa[campo] ? (l[mapa[campo]!] ?? '') : '');

  const existentes = await carregarSkusExistentes(storeId);
  const vistos = new Set() as Set<string>;
  const todasValidas: LinhaNormalizada[] = [];

  for (const l of linhas) {
    const skuRaw = val(l, 'sku').trim();
    const name = val(l, 'name').trim();
    if (!skuRaw || !name) continue;

    const skuKey = normalizarChaveSku(skuRaw);
    if (!skuKey || vistos.has(skuKey)) continue;
    vistos.add(skuKey);

    const activeRaw = norm(val(l, 'active'));
    if (['excluido', 'excluida', 'e', 'deletado', 'removed'].includes(activeRaw)) {
      resumo.ignorados++;
      continue;
    }

    const isActive = activeRaw ? !['inativo', 'inativa', 'i', 'desativado', 'n', '0', 'false'].includes(activeRaw) : true;
    if (!isActive && !opcoes.incluirInativos) {
      resumo.ignorados++;
      continue;
    }

    const parentRaw = val(l, 'parent_sku').trim();
    const parentKey = normalizarChaveSku(parentRaw);
    const wKg = toNumber(val(l, 'weight_g'));

    todasValidas.push({
      sku: skuRaw,
      skuKey,
      parentSku: parentKey && parentKey !== skuKey ? parentRaw : '',
      parentSkuKey: parentKey && parentKey !== skuKey ? parentKey : '',
      name,
      price: toNumber(val(l, 'price')),
      cost: toNumber(val(l, 'cost_price')),
      stock: toNumber(val(l, 'stock')),
      ean: limparGtin(val(l, 'ean')),
      ncm: val(l, 'ncm').trim() || null,
      cest: val(l, 'cest').trim() || null,
      category: val(l, 'category').trim() || null,
      weight_kg: wKg != null && wKg > 0 ? wKg : null,
      weight_g: wKg != null && wKg > 0 ? Math.round(wKg * 1000) : null,
      active: isActive,
    });
  }

  const pais = todasValidas.filter((item) => !item.parentSkuKey);
  const filhasPorPai = new Map() as Map<string, LinhaNormalizada[]>;
  const filhasOrfas: LinhaNormalizada[] = [];

  const skusPaisNoArquivo = new Set(pais.map((p) => p.skuKey));

  for (const item of todasValidas) {
    if (!item.parentSkuKey) continue;
    if (skusPaisNoArquivo.has(item.parentSkuKey) || existentes.has(item.parentSkuKey)) {
      const arr = filhasPorPai.get(item.parentSkuKey) ?? [];
      arr.push(item);
      filhasPorPai.set(item.parentSkuKey, arr);
    } else {
      filhasOrfas.push(item);
    }
  }

  const listaProdutos = [...pais, ...filhasOrfas];
  const paraProcessar = listaProdutos.filter((p) => {
    const found = existentes.get(p.skuKey);
    if (found && opcoes.modoConflito === 'ignorar') {
      resumo.ignorados++;
      return false;
    }
    return true;
  });

  if (paraProcessar.length === 0 && filhasPorPai.size === 0 && resumo.ignorados === 0) {
    throw new Error('Nenhuma linha com Código e Descrição válidos foi encontrada no arquivo.');
  }

  const now = new Date().toISOString();
  const idPorSkuPai = new Map() as Map<string, string>;
  existentes.forEach((v, k) => idPorSkuPai.set(k, v.id));

  let done = 0;
  const totalWork = Math.max(1, paraProcessar.length);

  for (const grupo of chunk(paraProcessar, 300)) {
    const novos = grupo.filter((p) => !existentes.has(p.skuKey));
    const atualizar = grupo.filter((p) => existentes.has(p.skuKey));

    if (novos.length > 0) {
      const { data: inserted, error } = await supabase
        .from('products')
        .insert(
          novos.map((p) => {
            const filhas = filhasPorPai.get(p.skuKey) ?? [];
            const { precoFinal, custoFinal, eanFinal, ncmFinal, cestFinal, pesoKgFinal } = resolverDadosPai(p, filhas);
            const taxObj: Record<string, string> = {};
            if (ncmFinal) taxObj.ncm = ncmFinal;
            if (cestFinal) taxObj.cest = cestFinal;

            return {
              store_id: storeId,
              sku: p.sku,
              name: p.name,
              format: filhas.length > 0 ? 'variation' : 'simple',
              price: precoFinal,
              cost_price: custoFinal,
              ean: eanFinal,
              gtin: eanFinal,
              net_weight_kg: pesoKgFinal,
              gross_weight_kg: pesoKgFinal,
              tax: taxObj,
              category: p.category,
              active: p.active,
              is_active: p.active,
              source_platform: plataforma === 'generica' ? 'migracao' : plataforma,
              import_source: 'migracao-manual',
              last_imported_at: now,
            };
          }),
        )
        .select('id, sku, source_platform, origin, extra_fields');

      if (error) {
        resumo.erros.push(`Novos produtos: ${error.message}`);
      } else if (inserted) {
        resumo.criados += inserted.length;
        for (const r of inserted) {
          idPorSkuPai.set(normalizarChaveSku(r.sku), String(r.id));
        }

        const variantesSimples = novos
          .filter((p) => idPorSkuPai.has(p.skuKey) && !(filhasPorPai.get(p.skuKey)?.length))
          .map((p) => ({
            store_id: storeId,
            product_id: idPorSkuPai.get(p.skuKey),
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
        if (variantesSimples.length > 0) {
          const { error: vErr } = await supabase
            .from('product_variants')
            .upsert(variantesSimples, { onConflict: 'store_id,sku' });
          if (vErr) resumo.erros.push(`Variantes (simples): ${vErr.message}`);
        }
      }
    }

    if (atualizar.length > 0) {
      for (const p of atualizar) {
        const existing = existentes.get(p.skuKey)!;
        const filhas = filhasPorPai.get(p.skuKey) ?? [];
        const { precoFinal, custoFinal, eanFinal, ncmFinal, cestFinal, pesoKgFinal } = resolverDadosPai(p, filhas);

        const platAtual = plataforma === 'generica' ? 'planilha' : plataforma;
        const origBase = (existing.source_platform || existing.origin || '').toLowerCase();
        const prevExtra = existing.extra_fields && typeof existing.extra_fields === 'object' ? existing.extra_fields : {};
        const patchProd: Record<string, any> = {
          name: p.name,
          active: p.active,
          is_active: p.active,
          last_imported_at: now,
          updated_at: now,
          extra_fields: {
            ...prevExtra,
            last_updated_platform: platAtual,
            last_updated_at: now,
          },
        };
        if (!origBase) {
          patchProd.source_platform = platAtual;
          patchProd.origin = platAtual;
        }
        if (filhas.length > 0) patchProd.format = 'variation';
        if (precoFinal !== null && precoFinal > 0) patchProd.price = precoFinal;
        if (custoFinal !== null && custoFinal > 0) patchProd.cost_price = custoFinal;
        if (eanFinal) {
          patchProd.ean = eanFinal;
          patchProd.gtin = eanFinal;
        }
        if (pesoKgFinal !== null && pesoKgFinal > 0) {
          patchProd.net_weight_kg = pesoKgFinal;
          patchProd.gross_weight_kg = pesoKgFinal;
        }
        if (ncmFinal || cestFinal) {
          const taxObj: Record<string, string> = {};
          if (ncmFinal) taxObj.ncm = ncmFinal;
          if (cestFinal) taxObj.cest = cestFinal;
          patchProd.tax = taxObj;
        }
        if (p.category !== null) patchProd.category = p.category;

        const { error: uErr } = await supabase
          .from('products')
          .update(patchProd)
          .eq('id', existing.id)
          .eq('store_id', storeId);

        if (uErr) {
          resumo.erros.push(`Atualizar SKU ${p.sku}: ${uErr.message}`);
          continue;
        }

        if (filhas.length === 0) {
          const patchVar: Record<string, any> = { title: p.name, updated_at: now };
          if (p.price !== null) patchVar.price = p.price;
          if (p.cost !== null) patchVar.cost_price = p.cost;
          if (p.stock !== null) patchVar.stock = p.stock;
          if (p.ean !== null) patchVar.ean = p.ean;
          if (p.ncm !== null) patchVar.ncm = p.ncm;
          if (p.cest !== null) patchVar.cest = p.cest;
          if (p.weight_g !== null) patchVar.weight_g = p.weight_g;

          await supabase
            .from('product_variants')
            .update(patchVar)
            .eq('store_id', storeId)
            .eq('product_id', existing.id);
        }

        resumo.atualizados++;
      }
    }

    done += grupo.length;
    onProgress(done, totalWork);
  }

  const todasVariantesFilhas: any[] = [];
  filhasPorPai.forEach((filhas, parentKey) => {
    const productId = idPorSkuPai.get(parentKey);
    if (!productId) return;
    for (const f of filhas) {
      todasVariantesFilhas.push({
        store_id: storeId,
        product_id: productId,
        sku: f.sku,
        title: f.name,
        price: f.price,
        cost_price: f.cost,
        stock: f.stock,
        ean: f.ean,
        ncm: f.ncm,
        cest: f.cest,
        weight_g: f.weight_g,
        min_stock: 0,
      });
    }
  });

  for (const loteVar of chunk(todasVariantesFilhas, 400)) {
    const { error: vfErr } = await supabase
      .from('product_variants')
      .upsert(loteVar, { onConflict: 'store_id,sku' });
    if (vfErr) resumo.erros.push(`Variações agrupadas: ${vfErr.message}`);
  }

  return resumo;
}

export async function importarClientes(
  storeId: string,
  linhas: LinhaMigracao[],
  mapa: Record<string, string | null>,
  plataforma: PlataformaMigracao,
  onProgress: (done: number, total: number) => void,
): Promise<ResumoImportacao> {
  const resumo: ResumoImportacao = { criados: 0, atualizados: 0, ignorados: 0, erros: [] };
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

