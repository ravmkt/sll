import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';
import { isValidGtin } from '@/shared/products/productService';

export interface EanPoolStats {
  total: number;
  used: number;
  available: number;
  autoFill: boolean;
  nextSeq: number;
  missingProducts: number;
}

export interface EanImportResult {
  inserted: number;
  alreadyUsedInCatalog: number;
  duplicatesOrExisting: number;
  invalid: number;
}

export interface EanApplyResult {
  updated: number;
  skippedNoPool: number;
}

const sb = supabase as any;

export async function getEanPoolStats(storeId: string): Promise<EanPoolStats> {
  const [totRes, usedRes, availRes, setRes, missRes] = await Promise.all([
    sb.from('store_ean_pool').select('id', { count: 'exact', head: true }).eq('store_id', storeId),
    sb.from('store_ean_pool').select('id', { count: 'exact', head: true }).eq('store_id', storeId).eq('status', 'used'),
    sb.from('store_ean_pool').select('id', { count: 'exact', head: true }).eq('store_id', storeId).eq('status', 'available'),
    sb.from('store_ean_settings').select('auto_fill, next_seq').eq('store_id', storeId).maybeSingle(),
    sb.from('products').select('id', { count: 'exact', head: true }).eq('store_id', storeId).or('gtin.is.null,gtin.eq.'),
  ]);

  return {
    total: totRes.count ?? 0,
    used: usedRes.count ?? 0,
    available: availRes.count ?? 0,
    autoFill: setRes.data ? Boolean(setRes.data.auto_fill) : true,
    nextSeq: setRes.data?.next_seq ? Number(setRes.data.next_seq) : 7000,
    missingProducts: missRes.count ?? 0,
  };
}

export async function setEanAutoFill(storeId: string, autoFill: boolean): Promise<void> {
  const { error } = await sb
    .from('store_ean_settings')
    .upsert({ store_id: storeId, auto_fill: autoFill, updated_at: new Date().toISOString() }, { onConflict: 'store_id' });
  if (error) throw new Error(error.message);
}

/** Busca o próximo EAN disponível (sem dar baixa ainda; a baixa acontece via trigger ao salvar o produto). */
export async function peekNextAvailableEan(storeId: string, respectAutoFill = false): Promise<string | null> {
  if (respectAutoFill) {
    const { data: cfg } = await sb
      .from('store_ean_settings')
      .select('auto_fill')
      .eq('store_id', storeId)
      .maybeSingle();
    if (cfg && cfg.auto_fill === false) return null;
  }

  const { data, error } = await sb
    .from('store_ean_pool')
    .select('code')
    .eq('store_id', storeId)
    .eq('status', 'available')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error || !data?.code) return null;
  return String(data.code);
}

function extractCodesFromWorkbook(wb: XLSX.WorkBook): string[] {
  const found: string[] = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const rows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false });
    for (const row of rows) {
      for (const cell of row || []) {
        const digits = String(cell ?? '').replace(/\D/g, '');
        if ([8, 12, 13, 14].includes(digits.length)) {
          found.push(digits);
        }
      }
    }
  }
  return found;
}

export async function importEanFile(storeId: string, file: File): Promise<EanImportResult> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const rawCodes = extractCodesFromWorkbook(wb);

  const validUnique = new Set<string>();
  let invalid = 0;
  let dupInFile = 0;

  for (const code of rawCodes) {
    if (!isValidGtin(code)) {
      invalid++;
      continue;
    }
    if (validUnique.has(code)) {
      dupInFile++;
      continue;
    }
    validUnique.add(code);
  }

  if (validUnique.size === 0) {
    throw new Error('Nenhum código EAN válido (8, 12, 13 ou 14 dígitos) encontrado no arquivo.');
  }

  // Cruza com EANs já cadastrados nos produtos da loja
  const usedInCatalog = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from('products')
      .select('gtin')
      .eq('store_id', storeId)
      .not('gtin', 'is', null)
      .range(from, from + 999);
    if (error) break;
    if (!data || data.length === 0) break;
    for (const row of data) {
      const d = String(row.gtin || '').replace(/\D/g, '');
      if (d) usedInCatalog.add(d);
    }
    if (data.length < 1000) break;
  }

  const beforeStats = await getEanPoolStats(storeId);
  const allList = Array.from(validUnique);
  let alreadyUsedInCatalog = 0;

  const payload = allList.map((code) => {
    const isUsed = usedInCatalog.has(code);
    if (isUsed) alreadyUsedInCatalog++;
    return {
      store_id: storeId,
      code,
      status: isUsed ? 'used' : 'available',
      used_at: isUsed ? new Date().toISOString() : null,
    };
  });

  // Insere em lotes de 500 ignorando códigos já existentes no pool
  for (let i = 0; i < payload.length; i += 500) {
    const chunk = payload.slice(i, i + 500);
    const { error } = await sb
      .from('store_ean_pool')
      .upsert(chunk, { onConflict: 'store_id,code', ignoreDuplicates: true });
    if (error) throw new Error(`Erro ao importar lote de EANs: ${error.message}`);
  }

  const afterStats = await getEanPoolStats(storeId);
  const inserted = Math.max(0, afterStats.total - beforeStats.total);
  const duplicatesOrExisting = dupInFile + Math.max(0, allList.length - inserted);

  return { inserted, alreadyUsedInCatalog, duplicatesOrExisting, invalid };
}

export async function applyEansToProducts(
  storeId: string,
  mode: 'missing' | 'replace',
): Promise<EanApplyResult> {
  // 1) Busca produtos alvo
  const targets: { id: string; gtin: string | null }[] = [];
  for (let from = 0; ; from += 1000) {
    let q = sb
      .from('products')
      .select('id, gtin')
      .eq('store_id', storeId)
      .order('created_at', { ascending: true })
      .range(from, from + 999);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    for (const p of data) {
      const hasGtin = String(p.gtin || '').replace(/\D/g, '').length > 0;
      if (mode === 'replace' || !hasGtin) {
        targets.push(p);
      }
    }
    if (data.length < 1000) break;
  }

  if (targets.length === 0) {
    return { updated: 0, skippedNoPool: 0 };
  }

  // 2) Busca códigos disponíveis suficientes
  const pool: { id: string; code: string }[] = [];
  for (let from = 0; pool.length < targets.length; from += 1000) {
    const { data, error } = await sb
      .from('store_ean_pool')
      .select('id, code')
      .eq('store_id', storeId)
      .eq('status', 'available')
      .order('created_at', { ascending: true })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    pool.push(...data);
    if (data.length < 1000) break;
  }

  let updated = 0;
  const count = Math.min(targets.length, pool.length);

  for (let i = 0; i < count; i++) {
    const prod = targets[i];
    const ean = pool[i];
    const { error } = await sb
      .from('products')
      .update({ gtin: ean.code })
      .eq('id', prod.id)
      .eq('store_id', storeId);
    if (!error) {
      updated++;
    }
  }

  return {
    updated,
    skippedNoPool: Math.max(0, targets.length - pool.length),
  };
}

export async function clearAvailableEans(storeId: string): Promise<void> {
  const { error } = await sb
    .from('store_ean_pool')
    .delete()
    .eq('store_id', storeId)
    .eq('status', 'available');
  if (error) throw new Error(error.message);
}
/** Calcula o dígito verificador EAN-13 (posições ímpares x1, pares x3 da esquerda). */
export function computeEan13CheckDigit(base12: string): string {
  const digits = base12.replace(/\D/g, '');
  if (digits.length !== 12) return '';
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(digits[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

/**
 * Monta EAN-13 interno (padrão Camila Carvalho):
 * 789 + 5 primeiros dígitos do CNPJ/CPF (se começar com 0, troca por 1) + sequencial 4 dígitos + verificador.
 */
export function buildInternalEan13(doc: string, seq: number): string {
  const digits = (doc || '').replace(/\D/g, '');
  if (digits.length < 5 || seq < 0 || seq > 9999) return '';
  let prefix5 = digits.slice(0, 5);
  if (prefix5.startsWith('0')) prefix5 = '1' + prefix5.slice(1);
  const base12 = `789${prefix5}${String(seq).padStart(4, '0')}`;
  return base12 + computeEan13CheckDigit(base12);
}

export async function generateInternalEans(
  storeId: string,
  doc: string,
  qty: number,
): Promise<string[]> {
  const { data, error } = await sb.rpc('gestor_generate_eans', {
    p_store: storeId,
    p_doc: doc,
    p_qty: qty,
  });
  if (error) throw new Error(error.message);
  return ((data || []) as { code: string }[]).map((r) => r.code);
}