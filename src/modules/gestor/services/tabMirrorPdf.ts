import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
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

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [2, 132, 199];
}

function slugTab(tabLabel: string): string {
  return (
    tabLabel
      .replace(/\s*\(\d+\)\s*$/g, '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '')
      .slice(0, 32) || 'Relatorio'
  );
}

function formatPeriodPtBr(raw: string): { label: string; filePart: string } {
  const dates = raw.match(/(\d{4})-(\d{2})-(\d{2})/g);
  if (dates && dates.length >= 2) {
    const [y1, m1, d1] = dates[0].split('-');
    const [y2, m2, d2] = dates[1].split('-');
    return {
      label: `${d1}/${m1}/${y1} a ${d2}/${m2}/${y2}`,
      filePart: `${d1}-${m1}-a-${d2}-${m2}-${y2}`,
    };
  }
  const brDates = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/g);
  if (brDates && brDates.length >= 2) {
    const [d1, m1] = brDates[0].split('/');
    const [d2, m2, y2] = brDates[1].split('/');
    return {
      label: `${brDates[0]} a ${brDates[1]}`,
      filePart: `${d1}-${m1}-a-${d2}-${m2}-${y2}`,
    };
  }
  const cleanFile = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'periodo';
  return { label: raw, filePart: cleanFile };
}

async function loadImageAsDataUrl(url: string): Promise<{ dataUrl: string; w: number; h: number } | null> {
  if (!url) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || 200;
        const srcH = img.naturalHeight || 60;
        const maxW = 360;
        const maxH = 120;
        const ratio = Math.min(1, maxW / srcW, maxH / srcH);
        const w = Math.max(1, Math.round(srcW * ratio));
        const h = Math.max(1, Math.round(srcH * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve({
          dataUrl: canvas.toDataURL('image/jpeg', 0.82),
          w,
          h,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function fitSize(srcW: number, srcH: number, maxW: number, maxH: number): { w: number; h: number } {
  if (srcW <= 0 || srcH <= 0) return { w: maxW, h: maxH };
  const ratio = Math.min(maxW / srcW, maxH / srcH);
  return { w: srcW * ratio, h: srcH * ratio };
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

  const [storeLogo, gestorLogo] = await Promise.all([
    loadImageAsDataUrl(storeLogoUrl),
    loadImageAsDataUrl('/assets/gestor-logo-wide-transp.png'),
  ]);

  const periodFmt = formatPeriodPtBr(inp.periodLabel);
  const cleanTabTitle = inp.tabLabel.replace(/\s*\(\d+\)\s*$/g, '').trim();
  const baseTxt = inp.includeLegacy
    ? 'COM histórico migrado (Bling/Legado)'
    : 'SEM histórico migrado (somente nativo)';
  const filtersTxt = inp.filters.length > 0 ? inp.filters.join(' | ') : 'Nenhum filtro extra';
  const generatedAt = new Date().toLocaleString('pt-BR');

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentW = pageW - marginX * 2;
  const footerReserve = 16;

  doc.setProperties({
    title: `Relatório — ${cleanTabTitle} (${periodFmt.label})`,
    subject: `Relatório gerencial do SLL Gestor para ${storeName}`,
    author: 'SLL Gestor',
    creator: 'SLL Hub — Gestor',
  });

  const brandRgb: [number, number, number] = [2, 132, 199];
  const darkRgb: [number, number, number] = [15, 23, 42];
  const mutedRgb: [number, number, number] = [100, 116, 139];
  const lightBgRgb: [number, number, number] = [248, 250, 252];
  const borderRgb: [number, number, number] = [226, 232, 240];

  let y = 12;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - footerReserve) {
      doc.addPage();
      y = 14;
    }
  };

  // ============================================================================
  // Cabeçalho institucional (sem nenhum elemento de tela)
  // ============================================================================
  if (storeLogo) {
    const dim = fitSize(storeLogo.w, storeLogo.h, 38, 12);
    doc.addImage(storeLogo.dataUrl, 'JPEG', marginX, y, dim.w, dim.h, 'store-logo', 'FAST');
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...darkRgb);
    doc.text(storeName, marginX, y + 6);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...darkRgb);
  doc.text(`RELATÓRIO — ${cleanTabTitle.toUpperCase()}`, pageW - marginX, y + 5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...mutedRgb);
  doc.text(`${storeName} · Período: ${periodFmt.label}`, pageW - marginX, y + 10, { align: 'right' });

  y += 14;
  doc.setDrawColor(...brandRgb);
  doc.setLineWidth(0.7);
  doc.line(marginX, y, pageW - marginX, y);
  y += 4;

  // Barra de escopo (base + n + filtros + data emissão)
  const scopeText = `Base: ${baseTxt} · n = ${inp.ordersCount.toLocaleString('pt-BR')} pedido(s) · Filtros: ${filtersTxt} · Gerado em: ${generatedAt}`;
  const scopeLines = doc.splitTextToSize(scopeText, contentW - 6);
  const scopeH = Math.max(8, scopeLines.length * 4 + 3.5);
  doc.setFillColor(...lightBgRgb);
  doc.setDrawColor(...borderRgb);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, y, contentW, scopeH, 2, 2, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text(scopeLines, marginX + 3, y + 4.5);
  y += scopeH + 5;

  // ============================================================================
  // KPIs
  // ============================================================================
  if (inp.kpis.length > 0) {
    const cols = Math.min(4, inp.kpis.length);
    const gap = 3;
    const cardW = (contentW - gap * (cols - 1)) / cols;
    const cardH = 19;

    for (let i = 0; i < inp.kpis.length; i++) {
      const colIdx = i % cols;
      if (colIdx === 0 && i > 0) y += cardH + gap;
      if (colIdx === 0) ensureSpace(cardH + 2);
      const x = marginX + colIdx * (cardW + gap);
      const kpi = inp.kpis[i];

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...borderRgb);
      doc.roundedRect(x, y, cardW, cardH, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(...mutedRgb);
      doc.text(doc.splitTextToSize(kpi.label.toUpperCase(), cardW - 4)[0] || '', x + 2.5, y + 4.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...darkRgb);
      doc.text(kpi.value, x + 2.5, y + 10.5);

      if (kpi.delta) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(...brandRgb);
        doc.text(kpi.delta, x + 2.5, y + 14.5);
      } else if (kpi.sub) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(...mutedRgb);
        doc.text(doc.splitTextToSize(kpi.sub, cardW - 4)[0] || '', x + 2.5, y + 14.5);
      }
    }
    y += cardH + 6;
  }

  // ============================================================================
  // Resumo e Dicas do Noah (somente texto — sem imagem de mascote)
  // ============================================================================
  if (inp.options.includeTips && inp.tips.length > 0) {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...brandRgb);
    doc.text(`RESUMO E RECOMENDAÇÕES (${inp.tips.length})`, marginX, y);
    y += 4;

    const tipRows = inp.tips.map((t) => {
      const impact =
        !t.suppressImpact && t.impactMonthly > 0
          ? `~R$ ${Math.round(t.impactMonthly).toLocaleString('pt-BR')}/mês`
          : '—';
      const status = t.suspectData
        ? `${t.kind.toUpperCase()} · DADO SUSPEITO`
        : t.kind.toUpperCase();
      return [
        `#${t.ruleNumber}`,
        status,
        `${t.title}\n${t.summary}${t.suspectData && t.suspectReason ? `\nAviso: ${t.suspectReason}` : ''}`,
        impact,
      ];
    });

    autoTable(doc, {
      startY: y,
      head: [['Regra', 'Status', 'Análise', 'Impacto est.']],
      body: tipRows,
      margin: { left: marginX, right: marginX, bottom: footerReserve },
      styles: { fontSize: 7.5, cellPadding: 2.2, textColor: [30, 41, 59], lineColor: borderRgb, lineWidth: 0.2 },
      headStyles: { fillColor: brandRgb, textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      columnStyles: {
        0: { cellWidth: 14, halign: 'center' },
        1: { cellWidth: 32 },
        2: { cellWidth: 'auto' },
        3: { cellWidth: 26, halign: 'right' },
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });

    y = ((doc as any).lastAutoTable?.finalY ?? y) + 6;
  }

  // ============================================================================
  // Gráficos vetoriais nativos (barras horizontais limpas)
  // ============================================================================
  if (inp.options.includeCharts && inp.charts.length > 0) {
    for (const ch of inp.charts) {
      const items = ch.items.filter((i) => Number.isFinite(i.value)).slice(0, 14);
      if (items.length === 0) continue;

      const rowH = 6.2;
      const boxH = 11 + items.length * rowH + 3;
      ensureSpace(boxH + 4);

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...borderRgb);
      doc.roundedRect(marginX, y, contentW, boxH, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...darkRgb);
      doc.text(ch.title.toUpperCase(), marginX + 3, y + 6);

      const maxVal = Math.max(...items.map((i) => Math.abs(i.value)), 1);
      const labelW = 48;
      const valW = 28;
      const barAreaW = contentW - labelW - valW - 10;

      let cy = y + 10;
      for (const item of items) {
        const shortLabel = item.label.length > 26 ? `${item.label.slice(0, 25)}…` : item.label;
        const barW = Math.max(item.value !== 0 ? 1.5 : 0, (Math.abs(item.value) / maxVal) * barAreaW);
        const rgb = hexToRgb(item.color || '#0284c7');

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(51, 65, 85);
        doc.text(shortLabel, marginX + 3 + labelW - 2, cy + 3.4, { align: 'right' });

        doc.setFillColor(241, 245, 249);
        doc.roundedRect(marginX + 3 + labelW, cy + 0.6, barAreaW, 3.6, 0.8, 0.8, 'F');

        if (barW > 0) {
          doc.setFillColor(...rgb);
          doc.roundedRect(marginX + 3 + labelW, cy + 0.6, barW, 3.6, 0.8, 0.8, 'F');
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(...darkRgb);
        doc.text(ch.formatValue(item.value), pageW - marginX - 3, cy + 3.4, { align: 'right' });

        cy += rowH;
      }

      y += boxH + 5;
    }
  }

  // ============================================================================
  // Tabelas analíticas completas
  // ============================================================================
  if (inp.options.includeTables && inp.tables.length > 0) {
    for (const tb of inp.tables) {
      ensureSpace(16);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(...brandRgb);
      doc.text(`${tb.title.toUpperCase()} (${tb.rows.length})`, marginX, y);
      y += 3.5;

      const head = [tb.columns.map((c) => c.label)];
      const body =
        tb.rows.length > 0
          ? tb.rows.map((row) => tb.columns.map((c) => String(row[c.key] ?? '—')))
          : [['Sem registros neste recorte.']];

      const colStyles: Record<number, { halign?: 'left' | 'right' | 'center' }> = {};
      tb.columns.forEach((c, idx) => {
        if (c.align) colStyles[idx] = { halign: c.align };
      });

      autoTable(doc, {
        startY: y,
        head,
        body,
        margin: { left: marginX, right: marginX, bottom: footerReserve },
        styles: { fontSize: 7.2, cellPadding: 2, textColor: [30, 41, 59], lineColor: borderRgb, lineWidth: 0.2 },
        headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: 'bold', fontSize: 7 },
        columnStyles: colStyles,
        alternateRowStyles: { fillColor: [248, 250, 252] },
      });

      y = ((doc as any).lastAutoTable?.finalY ?? y) + 6;
    }
  }

  // ============================================================================
  // Rodapé em todas as páginas: logo do Gestor + período em PT-BR + Página X de Y
  // ============================================================================
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const fy = pageH - 11;
    doc.setDrawColor(...borderRgb);
    doc.setLineWidth(0.25);
    doc.line(marginX, fy - 2.5, pageW - marginX, fy - 2.5);

    if (gestorLogo) {
      const dim = fitSize(gestorLogo.w, gestorLogo.h, 24, 6.5);
      doc.addImage(gestorLogo.dataUrl, 'JPEG', marginX, fy - 0.5, dim.w, dim.h, 'gestor-logo', 'FAST');
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...brandRgb);
      doc.text('SLL GESTOR', marginX, fy + 3.5);
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...mutedRgb);
    doc.text(`Período: ${periodFmt.label}`, pageW / 2, fy + 3.5, { align: 'center' });
    doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, fy + 3.5, { align: 'right' });
  }

  const fileName = `Relatorio-${slugTab(cleanTabTitle)}-${periodFmt.filePart}.pdf`;
  doc.save(fileName);
}
