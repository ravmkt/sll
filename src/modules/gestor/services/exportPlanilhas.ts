import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';
import { listSuppliers } from './cadastros';

export type ExportFormat = 'xlsx' | 'csv';
export type ExportSectionKey = 'clientes' | 'pedidos' | 'produtos' | 'financeiro' | 'fornecedores';

function formatDateFile(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`;
}

function flattenRow(row: Record<string, any>): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(row || {})) {
    if (v === null || v === undefined) {
      out[k] = '';
    } else if (typeof v === 'object') {
      out[k] = JSON.stringify(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Exporta um array de objetos para Excel (.xlsx) ou CSV (UTF-8 com BOM para abrir acentos no Excel). */
export function downloadRowsAsSpreadsheet(
  rows: Record<string, any>[],
  baseName: string,
  format: ExportFormat,
  sheetName = 'Dados',
): void {
  const normalized = (rows || []).map(flattenRow);
  const ws = XLSX.utils.json_to_sheet(normalized.length ? normalized : [{ aviso: 'Sem registros encontrados' }]);
  const stamp = formatDateFile();

  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(ws, { FS: ';' });
    // BOM UTF-8 (\uFEFF) garante que o Excel no Windows abra acentos corretamente
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, `${baseName}_${stamp}.csv`);
    return;
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, `${baseName}_${stamp}.xlsx`);
}

async function fetchAllTable(table: string, storeId: string): Promise<Record<string, any>[]> {
  const out: Record<string, any>[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await (supabase as any)
      .from(table)
      .select('*')
      .eq('store_id', storeId)
      .range(from, from + 999);
    if (error) throw new Error(`Erro ao ler ${table}: ${error.message}`);
    if (!data || data.length === 0) break;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

export async function exportGestorSection(
  storeId: string,
  section: ExportSectionKey,
  format: ExportFormat,
): Promise<number> {
  if (section === 'clientes') {
    const rows = await fetchAllTable('customers', storeId);
    downloadRowsAsSpreadsheet(rows, 'sll-clientes', format, 'Clientes');
    return rows.length;
  }
  if (section === 'pedidos') {
    const rows = await fetchAllTable('orders', storeId);
    downloadRowsAsSpreadsheet(rows, 'sll-pedidos', format, 'Pedidos');
    return rows.length;
  }
  if (section === 'produtos') {
    const rows = await fetchAllTable('products', storeId);
    downloadRowsAsSpreadsheet(rows, 'sll-produtos', format, 'Produtos');
    return rows.length;
  }
  if (section === 'financeiro') {
    const rows = await fetchAllTable('financial_entries', storeId);
    downloadRowsAsSpreadsheet(rows, 'sll-financeiro', format, 'Financeiro');
    return rows.length;
  }
  if (section === 'fornecedores') {
    const rows = await listSuppliers(storeId);
    downloadRowsAsSpreadsheet(rows as Record<string, any>[], 'sll-fornecedores', format, 'Fornecedores');
    return rows.length;
  }
  return 0;
}

/** Exportação completa em um único arquivo Excel (.xlsx) com uma aba por seção (sem trava). */
export async function exportAllGestorToExcel(storeId: string): Promise<{ total: number; counts: Record<string, number> }> {
  const wb = XLSX.utils.book_new();
  const sections: { key: ExportSectionKey; table: string; sheet: string }[] = [
    { key: 'clientes', table: 'customers', sheet: 'Clientes' },
    { key: 'pedidos', table: 'orders', sheet: 'Pedidos' },
    { key: 'produtos', table: 'products', sheet: 'Produtos' },
    { key: 'financeiro', table: 'financial_entries', sheet: 'Financeiro' },
    { key: 'fornecedores', table: 'suppliers', sheet: 'Fornecedores' },
  ];

  const counts: Record<string, number> = {};
  let total = 0;

  for (const s of sections) {
    try {
      const rows = s.key === 'fornecedores' ? (await listSuppliers(storeId)) as Record<string, any>[] : await fetchAllTable(s.table, storeId);
      const normalized = rows.map(flattenRow);
      const ws = XLSX.utils.json_to_sheet(normalized.length ? normalized : [{ aviso: 'Sem registros' }]);
      XLSX.utils.book_append_sheet(wb, ws, s.sheet);
      counts[s.key] = rows.length;
      total += rows.length;
    } catch {
      const ws = XLSX.utils.json_to_sheet([{ aviso: `Tabela ${s.table} indisponível para esta loja` }]);
      XLSX.utils.book_append_sheet(wb, ws, s.sheet);
      counts[s.key] = 0;
    }
  }

  XLSX.writeFile(wb, `sll-exportacao-completa_${formatDateFile()}.xlsx`);
  return { total, counts };
}