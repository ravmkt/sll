import * as XLSX from 'xlsx';

export interface ExportScopeMeta {
  aba: string;
  tabela?: string;
  periodo: string;
  filtros: string[];
  includeLegacy: boolean;
  totalRegistros: number;
  loja?: string;
}

export function formatScopeLine(scope: ExportScopeMeta): string {
  const migrado = scope.includeLegacy ? 'COM histórico migrado (Bling/Legado)' : 'SEM histórico migrado';
  const filtrosTxt = scope.filtros.length > 0 ? scope.filtros.join(' | ') : 'Nenhum filtro extra';
  const geradoEm = new Date().toLocaleString('pt-BR');
  return [
    scope.loja ? `Loja: ${scope.loja}` : null,
    `Aba: ${scope.aba}`,
    scope.tabela ? `Tabela: ${scope.tabela}` : null,
    `Período: ${scope.periodo}`,
    `Base: ${migrado}`,
    `Filtros: ${filtrosTxt}`,
    `Registros: ${scope.totalRegistros}`,
    `Gerado em: ${geradoEm}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

function buildScopeSheet(scope: ExportScopeMeta) {
  const rows = [
    { Campo: 'Loja', Valor: scope.loja || 'Loja atual' },
    { Campo: 'Aba', Valor: scope.aba },
    { Campo: 'Tabela', Valor: scope.tabela || 'Conjunto da aba' },
    { Campo: 'Período', Valor: scope.periodo },
    { Campo: 'Histórico migrado', Valor: scope.includeLegacy ? 'INCLUÍDO (Bling/Legado)' : 'EXCLUÍDO (somente nativo)' },
    { Campo: 'Filtros ativos', Valor: scope.filtros.length > 0 ? scope.filtros.join('; ') : 'Nenhum' },
    { Campo: 'Total de registros', Valor: scope.totalRegistros },
    { Campo: 'Gerado em', Valor: new Date().toLocaleString('pt-BR') },
  ];
  return XLSX.utils.json_to_sheet(rows);
}

function safeFileSlug(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'relatorio';
}

export function exportTableExcel(
  filenameBase: string,
  sheetName: string,
  rows: Record<string, unknown>[],
  scope: ExportScopeMeta,
): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildScopeSheet(scope), 'Escopo');
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Aviso: 'Sem registros neste recorte.' }]),
    sheetName.slice(0, 31),
  );
  XLSX.writeFile(wb, `${safeFileSlug(filenameBase)}.xlsx`);
}

export function exportTableCsv(
  filenameBase: string,
  rows: Record<string, unknown>[],
  scope: ExportScopeMeta,
): void {
  const scopeComment = `# ESCOPO: ${formatScopeLine(scope)}`;
  const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Aviso: 'Sem registros neste recorte.' }]);
  const csvBody = XLSX.utils.sheet_to_csv(ws, { FS: ';' });
  const blob = new Blob([`\uFEFF${scopeComment}\n${csvBody}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeFileSlug(filenameBase)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportWorkbookWithScope(
  filenameBase: string,
  sheets: { name: string; rows: Record<string, unknown>[] }[],
  scope: ExportScopeMeta,
): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildScopeSheet(scope), 'Escopo');
  for (const sh of sheets) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(sh.rows.length > 0 ? sh.rows : [{ Aviso: 'Sem registros neste recorte.' }]),
      sh.name.slice(0, 31),
    );
  }
  XLSX.writeFile(wb, `${safeFileSlug(filenameBase)}.xlsx`);
}

export function printTabReportPdf(): void {
  window.print();
}
