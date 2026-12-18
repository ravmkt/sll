import { supabase } from '@/lib/supabase';
import type { NoahTip } from '../components/DicaDoNoahCard';

const sb: any = supabase;

export interface PdfKpiItem {
  label: string;
  value: string;
  delta?: string;
  sub?: string;
}

export interface PdfChartBlock {
  title: string;
  items: { label: string; value: number; color?: string }[];
  formatValue: (v: number) => string;
}

export interface PdfTableBlock {
  title: string;
  columns: { key: string; label: string; align?: 'left' | 'right' | 'center' }[];
  rows: Record<string, string | number>[];
}

export interface TabMirrorPdfInput {
  storeId: string;
  tabLabel: string;
  periodLabel: string;
  filters: string[];
  includeLegacy: boolean;
  ordersCount: number;
  tips: NoahTip[];
  kpis: PdfKpiItem[];
  charts: PdfChartBlock[];
  tables: PdfTableBlock[];
  options: {
    includeTips: boolean;
    includeCharts: boolean;
    includeTables: boolean;
  };
}

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function renderBarSvg(chart: PdfChartBlock): string {
  const rows = chart.items.filter((i) => Number.isFinite(i.value));
  if (rows.length === 0) {
    return `<p class="muted">Sem dados para exibir no gráfico.</p>`;
  }
  const maxVal = Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  const rowH = 24;
  const height = rows.length * rowH + 10;
  const labelW = 155;
  const barW = 320;
  const valW = 110;
  const totalW = labelW + barW + valW + 16;

  const bars = rows
    .map((item, idx) => {
      const y = idx * rowH + 5;
      const w = Math.max(item.value !== 0 ? 4 : 0, (Math.abs(item.value) / maxVal) * barW);
      const short = item.label.length > 24 ? `${item.label.slice(0, 23)}…` : item.label;
      const fill = item.color || '#0284c7';
      return `
        <text x="${labelW - 8}" y="${y + 13}" text-anchor="end" font-size="10" fill="#1e293b" font-weight="600">${esc(short)}</text>
        <rect x="${labelW}" y="${y + 2}" width="${barW}" height="14" rx="4" fill="#f1f5f9" />
        <rect x="${labelW}" y="${y + 2}" width="${w.toFixed(1)}" height="14" rx="4" fill="${esc(fill)}" />
        <text x="${labelW + barW + 8}" y="${y + 13}" text-anchor="start" font-size="10" fill="#0f172a" font-weight="700">${esc(chart.formatValue(item.value))}</text>
      `;
    })
    .join('');

  return `<svg viewBox="0 0 ${totalW} ${height}" width="100%" style="max-height:${Math.min(height + 8, 360)}px;display:block;" xmlns="http://www.w3.org/2000/svg">${bars}</svg>`;
}

export async function generateTabMirrorPdf(inp: TabMirrorPdfInput): Promise<void> {
  let storeName = 'Minha Loja';
  let storeLogoUrl = '';
  try {
    const { data: s } = await sb
      .from('stores')
      .select('name, logo_url, settings')
      .eq('id', inp.storeId)
      .maybeSingle();
    if (s) {
      storeName = String(s.name || storeName);
      storeLogoUrl = String(s.logo_url || s.settings?.logo_url || '').trim();
    }
  } catch {
    /* segue com fallback */
  }

  let gestorLogoUrl = '';
  const domLogo = Array.from(document.querySelectorAll('img')).find((img) => {
    const src = (img.getAttribute('src') || '').toLowerCase();
    const alt = (img.getAttribute('alt') || '').toLowerCase();
    return src.includes('gestor') || alt.includes('gestor') || src.includes('sll-logo');
  });
  if (domLogo) gestorLogoUrl = domLogo.src;

  const baseTxt = inp.includeLegacy ? 'COM histórico migrado (Bling/Legado)' : 'SEM histórico migrado (somente nativo)';
  const filtersTxt = inp.filters.length > 0 ? inp.filters.join(' | ') : 'Nenhum filtro extra';
  const generatedAt = new Date().toLocaleString('pt-BR');

  const kpisHtml = inp.kpis.length
    ? `<div class="kpi-grid">${inp.kpis
        .map(
          (k) => `
      <div class="kpi-card">
        <div class="lbl">${esc(k.label)}</div>
        <div class="val">${esc(k.value)}</div>
        ${k.delta ? `<div class="delta">${esc(k.delta)}</div>` : ''}
        ${k.sub ? `<div class="sub">${esc(k.sub)}</div>` : ''}
      </div>`,
        )
        .join('')}</div>`
    : '';

  const tipsHtml =
    inp.options.includeTips && inp.tips.length > 0
      ? `<section class="section">
          <h2>Resumo e Dicas do Noah (${inp.tips.length})</h2>
          <div class="tips-list">
            ${inp.tips
              .map(
                (t) => `
              <div class="tip-card">
                <div class="tip-head">
                  <strong>#${t.ruleNumber} · ${esc(t.title)}</strong>
                  <span class="badge">${esc(t.kind.toUpperCase())}</span>
                  ${t.suspectData ? '<span class="badge suspect">DADO SUSPEITO</span>' : ''}
                </div>
                <p>${esc(t.summary)}</p>
                ${t.suspectData && t.suspectReason ? `<p class="suspect-note">${esc(t.suspectReason)}</p>` : ''}
                <div class="tip-meta">
                  Base: ${esc(t.baseLabel)}${typeof t.n === 'number' ? ` · n=${t.n}` : ''}
                  ${!t.suppressImpact && t.impactMonthly > 0 ? ` · Impacto est.: ~R$ ${Math.round(t.impactMonthly).toLocaleString('pt-BR')}/mês` : ''}
                </div>
              </div>`,
              )
              .join('')}
          </div>
        </section>`
      : '';

  const chartsHtml =
    inp.options.includeCharts && inp.charts.length > 0
      ? `<section class="section">
          <h2>Gráficos</h2>
          <div class="charts-grid">
            ${inp.charts
              .map(
                (ch) => `
              <div class="chart-box">
                <h3>${esc(ch.title)}</h3>
                ${renderBarSvg(ch)}
              </div>`,
              )
              .join('')}
          </div>
        </section>`
      : '';

  const tablesHtml =
    inp.options.includeTables && inp.tables.length > 0
      ? inp.tables
          .map(
            (tb) => `
          <section class="section table-section">
            <h2>${esc(tb.title)} (${tb.rows.length})</h2>
            <table>
              <thead>
                <tr>
                  ${tb.columns.map((c) => `<th class="${c.align || 'left'}">${esc(c.label)}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${
                  tb.rows.length === 0
                    ? `<tr><td colspan="${tb.columns.length}" class="muted center">Sem registros neste recorte.</td></tr>`
                    : tb.rows
                        .map(
                          (row) => `<tr>${tb.columns
                            .map((c) => `<td class="${c.align || 'left'}">${esc(row[c.key] ?? '—')}</td>`)
                            .join('')}</tr>`,
                        )
                        .join('')
                }
              </tbody>
            </table>
          </section>`,
          )
          .join('')
      : '';

  const win = window.open('', '_blank', 'width=1120,height=860');
  if (!win) {
    throw new Error('Não foi possível abrir a janela do PDF. Verifique o bloqueador de pop-ups.');
  }

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Relatório — ${esc(inp.tabLabel)} (${esc(storeName)})</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a; background: #fff; margin: 0; padding: 16px; font-size: 10.5px; line-height: 1.4;
    }
    .header {
      display: flex; align-items: center; justify-content: space-between;
      border-bottom: 2px solid #0284c7; padding-bottom: 10px; margin-bottom: 12px; gap: 12px;
    }
    .logo-img { max-height: 36px; max-width: 160px; object-fit: contain; }
    .brand-fallback { font-size: 15px; font-weight: 800; color: #0f172a; }
    .header-center { text-align: center; flex: 1; }
    .header-center h1 { font-size: 15px; margin: 0 0 2px 0; font-weight: 800; text-transform: uppercase; }
    .header-center p { margin: 0; font-size: 10px; color: #475569; }
    .scope-bar {
      background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;
      padding: 7px 10px; font-size: 9.5px; color: #334155; margin-bottom: 12px;
    }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .kpi-card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; break-inside: avoid; }
    .kpi-card .lbl { font-size: 8.5px; font-weight: 700; text-transform: uppercase; color: #64748b; }
    .kpi-card .val { font-size: 15px; font-weight: 800; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .kpi-card .delta { font-size: 9px; font-weight: 700; color: #0284c7; margin-top: 2px; }
    .kpi-card .sub { font-size: 8.5px; color: #64748b; margin-top: 2px; }
    .section { margin-top: 14px; }
    .section h2 {
      font-size: 11px; font-weight: 800; text-transform: uppercase; color: #0284c7;
      margin: 0 0 6px 0; border-left: 3px solid #0284c7; padding-left: 6px;
      break-after: avoid;
    }
    .tips-list { display: grid; gap: 6px; }
    .tip-card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 7px 9px; break-inside: avoid; }
    .tip-head { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; font-size: 10px; }
    .badge { background: #e2e8f0; color: #334155; font-size: 8px; font-weight: 800; padding: 1px 5px; border-radius: 99px; }
    .badge.suspect { background: #ffe4e6; color: #be123c; }
    .suspect-note { color: #be123c; font-weight: 700; font-size: 9px; margin: 2px 0; }
    .tip-card p { margin: 3px 0; font-size: 9.5px; color: #334155; }
    .tip-meta { font-size: 8.5px; color: #64748b; }
    .charts-grid { display: grid; grid-template-columns: 1fr; gap: 10px; }
    .chart-box { border: 1px solid #e2e8f0; border-radius: 8px; padding: 9px 11px; break-inside: avoid; }
    .chart-box h3 { margin: 0 0 6px 0; font-size: 10px; font-weight: 800; text-transform: uppercase; }
    table { width: 100%; border-collapse: collapse; font-size: 9px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 4px 5px; vertical-align: top; }
    th { background: #f1f5f9; font-size: 8px; font-weight: 800; text-transform: uppercase; color: #475569; }
    .left { text-align: left; }
    .right { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .center { text-align: center; }
    .muted { color: #64748b; }
    .footer {
      margin-top: 16px; padding-top: 8px; border-top: 1px solid #e2e8f0;
      font-size: 8.5px; color: #64748b; display: flex; justify-content: space-between;
    }
    @media print {
      body { padding: 0; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="no-print" style="background:#e0f2fe;border:1px solid #7dd3fc;color:#0c4a6e;padding:8px 12px;border-radius:8px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;">
    <span>No diálogo de impressão, selecione <strong>"Salvar como PDF"</strong> para baixar o espelho completo desta aba.</span>
    <button onclick="window.print()" style="background:#0284c7;color:#fff;border:none;border-radius:6px;padding:6px 12px;font-weight:700;cursor:pointer;">Salvar PDF / Imprimir</button>
  </div>

  <header class="header">
    <div>${gestorLogoUrl ? `<img src="${esc(gestorLogoUrl)}" alt="Gestor" class="logo-img" />` : '<div class="brand-fallback">GESTOR <span style="color:#0284c7;">SLL</span></div>'}</div>
    <div class="header-center">
      <h1>Relatório — ${esc(inp.tabLabel)}</h1>
      <p>${esc(storeName)} · Período: ${esc(inp.periodLabel)}</p>
    </div>
    <div style="text-align:right;">${storeLogoUrl ? `<img src="${esc(storeLogoUrl)}" alt="${esc(storeName)}" class="logo-img" />` : `<div class="brand-fallback">${esc(storeName)}</div>`}</div>
  </header>

  <div class="scope-bar">
    <strong>Base:</strong> ${esc(baseTxt)} · <strong>n = ${inp.ordersCount.toLocaleString('pt-BR')}</strong> pedido(s) · <strong>Filtros:</strong> ${esc(filtersTxt)} · <strong>Emitido em:</strong> ${esc(generatedAt)}
  </div>

  ${kpisHtml}
  ${tipsHtml}
  ${chartsHtml}
  ${tablesHtml}

  <footer class="footer">
    <span>${esc(storeName)} · Gerado via Gestor SLL</span>
    <span>Espelho completo da aba: ${esc(inp.tabLabel)}</span>
  </footer>

  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 350); };</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}
