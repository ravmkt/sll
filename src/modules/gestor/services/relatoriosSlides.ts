import PptxGenJS from 'pptxgenjs';
import { jsPDF } from 'jspdf';
import { supabase } from '@/lib/supabase';
import type { Reports360Data } from './relatorios';
import type { NoahTip } from '../components/DicaDoNoahCard';
import type { ReconciliationReport } from './reportsReconciliation';

const sb: any = supabase;

export type PresentationAudience = 'equipe' | 'socios' | 'banco';

export interface PresentationInput {
  storeId?: string | null;
  data: Reports360Data;
  tips: NoahTip[];
  audience: PresentationAudience;
  periodLabel: string;
  includeLegacy: boolean;
  storeName?: string;
  fixedCostMonth?: number | null;
  taxRatePct?: number | null;
  budgetMonth?: number | null;
  reconciliation?: ReconciliationReport | null;
}

const BRAND_BLUE = '0284C7';
const BRAND_ORANGE = 'F97316';
const DARK_NAVY = '0F172A';
const SLATE_TEXT = '1E293B';
const MUTED = '64748B';
const BORDER = 'E2E8F0';
const EMERALD = '10B981';

const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (v: number) => `${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

export function normalizePeriodBr(raw: string): { label: string; filePart: string } {
  const iso = raw.match(/(\d{4})-(\d{2})-(\d{2})/g);
  if (iso && iso.length >= 2) {
    const [y1, m1, d1] = iso[0].split('-');
    const [y2, m2, d2] = iso[1].split('-');
    return {
      label: `${d1}/${m1}/${y1} a ${d2}/${m2}/${y2}`,
      filePart: `${d1}-${m1}-a-${d2}-${m2}-${y2}`,
    };
  }
  const br = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/g);
  if (br && br.length >= 2) {
    const [d1, m1] = br[0].split('/');
    const [d2, m2, y2] = br[1].split('/');
    return {
      label: `${br[0]} a ${br[1]}`,
      filePart: `${d1}-${m1}-a-${d2}-${m2}-${y2}`,
    };
  }
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'periodo';
  return { label: raw, filePart: clean };
}

const AUDIENCE_LABEL: Record<PresentationAudience, string> = {
  equipe: 'Equipe (operação e metas)',
  socios: 'Sócios (margem e decisões)',
  banco: 'Banco / Investidor (caixa e solvência)',
};

async function fetchStoreBranding(storeId?: string | null, fallbackName?: string): Promise<{ name: string; logoUrl: string }> {
  let name = fallbackName || 'Minha Loja';
  let logoUrl = '';
  if (!storeId) return { name, logoUrl };
  try {
    const { data: s } = await sb
      .from('stores')
      .select('name, logo_url, settings')
      .eq('id', storeId)
      .maybeSingle();
    if (s) {
      name = String(s.name || name);
      logoUrl = String(s.logo_url || s.settings?.logo_url || '').trim();
    }
  } catch {
    /* segue com fallback */
  }
  return { name, logoUrl };
}

async function loadCompressedImage(
  url: string,
  maxW = 360,
  maxH = 120,
  bgWhite = true,
): Promise<{ dataUrl: string; w: number; h: number } | null> {
  if (!url) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const sw = img.naturalWidth || 200;
        const sh = img.naturalHeight || 60;
        const r = Math.min(1, maxW / sw, maxH / sh);
        const w = Math.max(1, Math.round(sw * r));
        const h = Math.max(1, Math.round(sh * r));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        if (bgWhite) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve({
          dataUrl: canvas.toDataURL(bgWhite ? 'image/jpeg' : 'image/png', 0.82),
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

function fitSize(srcW: number, srcH: number, maxW: number, maxH: number) {
  const ratio = Math.min(maxW / Math.max(1, srcW), maxH / Math.max(1, srcH));
  return { w: srcW * ratio, h: srcH * ratio };
}

function pickNoahSentence(tips: NoahTip[], tab: NoahTip['tab'], fallback: string): string {
  const hit = tips.find((t) => t.tab === tab && !t.suspectData) ?? tips.find((t) => t.tab === tab);
  if (!hit) return fallback;
  return hit.suspectData ? `[Atenção à base] ${hit.title}` : hit.title;
}

export async function generateRelatoriosPptx(inp: PresentationInput): Promise<void> {
  const { data, tips, audience, includeLegacy, reconciliation } = inp;
  const k = data.kpis;
  const period = normalizePeriodBr(inp.periodLabel);
  const branding = await fetchStoreBranding(inp.storeId, inp.storeName);
  const [storeLogo, gestorLogo] = await Promise.all([
    loadCompressedImage(branding.logoUrl, 360, 120, false),
    loadCompressedImage('/assets/gestor-logo-wide-transp.png', 280, 90, false),
  ]);

  const isSocios = audience === 'socios';
  const hasSuspectBase = Boolean(reconciliation?.hasLegacyOrPlaceholder);
  const baseFooter = `Período: ${period.label} · n=${k.orders_count} ped. · ${includeLegacy ? 'COM migrado' : 'SEM migrado'}`;

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.author = 'SLL Gestor';
  pptx.title = `Apresentação ${branding.name} (${period.label})`;

  const addShell = (title: string, heroLabel: string, heroValue: string, noahLine: string, slideNum: number, notes: string) => {
    const s = pptx.addSlide();
    s.background = { color: 'FFFFFF' };

    // Faixa superior azul + detalhe laranja
    s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 10, h: 0.09, fill: { color: BRAND_BLUE } });
    s.addShape(pptx.ShapeType.rect, { x: 7.5, y: 0, w: 2.5, h: 0.09, fill: { color: BRAND_ORANGE } });

    s.addText(title.toUpperCase(), { x: 0.55, y: 0.25, w: 6.2, h: 0.45, fontSize: 16, bold: true, color: DARK_NAVY });

    // Badge número-herói no topo direito
    s.addShape(pptx.ShapeType.roundRect, { x: 6.85, y: 0.2, w: 2.6, h: 0.72, rectRadius: 0.08, fill: { color: 'F0F9FF' }, line: { color: BRAND_BLUE, width: 1 } });
    s.addText(heroLabel.toUpperCase(), { x: 6.95, y: 0.26, w: 2.4, h: 0.2, fontSize: 7.5, bold: true, color: BRAND_BLUE, align: 'right' });
    s.addText(heroValue, { x: 6.95, y: 0.46, w: 2.4, h: 0.36, fontSize: 17, bold: true, color: DARK_NAVY, align: 'right' });

    // Frase do Noah
    s.addShape(pptx.ShapeType.rect, { x: 0.55, y: 0.76, w: 0.07, h: 0.32, fill: { color: BRAND_ORANGE } });
    s.addText(`Noah: ${noahLine}`, { x: 0.7, y: 0.74, w: 5.95, h: 0.36, fontSize: 10, italic: true, color: SLATE_TEXT });

    // Rodapé com logo do Gestor
    s.addShape(pptx.ShapeType.line, { x: 0.55, y: 5.12, w: 8.9, h: 0, line: { color: BORDER, width: 0.75 } });
    if (gestorLogo) {
      const dim = fitSize(gestorLogo.w, gestorLogo.h, 1.15, 0.28);
      s.addImage({ data: gestorLogo.dataUrl, x: 0.55, y: 5.18, w: dim.w, h: dim.h });
    } else {
      s.addText('SLL GESTOR', { x: 0.55, y: 5.2, w: 1.4, h: 0.25, fontSize: 8.5, bold: true, color: BRAND_BLUE });
    }
    s.addText(baseFooter, { x: 2.0, y: 5.2, w: 6.2, h: 0.25, fontSize: 8, color: MUTED, align: 'center' });
    s.addText(`Slide ${slideNum}`, { x: 8.4, y: 5.2, w: 1.05, h: 0.25, fontSize: 8, bold: true, color: MUTED, align: 'right' });

    s.addNotes(notes);
    return s;
  };

  // Slide 1 — Capa executiva azul + laranja com logo real da loja e selo SLL Gestor
  const s1 = pptx.addSlide();
  s1.background = { color: DARK_NAVY };
  s1.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 10, h: 0.14, fill: { color: BRAND_BLUE } });
  s1.addShape(pptx.ShapeType.rect, { x: 7.2, y: 0, w: 2.8, h: 0.14, fill: { color: BRAND_ORANGE } });
  s1.addShape(pptx.ShapeType.rect, { x: 0, y: 1.75, w: 0.14, h: 2.2, fill: { color: BRAND_ORANGE } });

  if (storeLogo) {
    const dim = fitSize(storeLogo.w, storeLogo.h, 2.5, 0.85);
    s1.addShape(pptx.ShapeType.roundRect, { x: 0.65, y: 0.55, w: dim.w + 0.35, h: dim.h + 0.24, rectRadius: 0.08, fill: { color: 'FFFFFF' } });
    s1.addImage({ data: storeLogo.dataUrl, x: 0.82, y: 0.67, w: dim.w, h: dim.h });
  }
  // Selo SLL Gestor no topo direito
  s1.addShape(pptx.ShapeType.roundRect, { x: 7.4, y: 0.55, w: 2.05, h: 0.52, rectRadius: 0.08, fill: { color: '1E293B' }, line: { color: BRAND_BLUE, width: 1 } });
  if (gestorLogo) {
    const gdim = fitSize(gestorLogo.w, gestorLogo.h, 1.5, 0.34);
    s1.addImage({ data: gestorLogo.dataUrl, x: 7.67, y: 0.64, w: gdim.w, h: gdim.h });
  } else {
    s1.addText('SLL GESTOR', { x: 7.5, y: 0.67, w: 1.85, h: 0.28, fontSize: 11, bold: true, color: '38BDF8', align: 'center' });
  }

  s1.addText('APRESENTAÇÃO EXECUTIVA', { x: 0.65, y: 1.78, w: 8.6, h: 0.35, fontSize: 12, bold: true, color: '38BDF8' });
  s1.addText(branding.name, { x: 0.65, y: 2.15, w: 8.6, h: 0.85, fontSize: 34, bold: true, color: 'FFFFFF' });
  s1.addText(`Período: ${period.label}`, { x: 0.65, y: 3.1, w: 8.6, h: 0.35, fontSize: 15, color: 'E2E8F0' });
  s1.addText(`Público: ${AUDIENCE_LABEL[audience]} · n = ${k.orders_count} pedidos (${includeLegacy ? 'COM migrado' : 'SEM migrado'})`, {
    x: 0.65, y: 3.5, w: 8.6, h: 0.35, fontSize: 11.5, color: '94A3B8',
  });
  if (isSocios && hasSuspectBase) {
    s1.addShape(pptx.ShapeType.roundRect, { x: 0.65, y: 4.1, w: 8.7, h: 0.48, rectRadius: 0.06, fill: { color: '450A0A' }, line: { color: 'F87171', width: 1 } });
    s1.addText('AVISO DE BASE: existem registros migrados ou saldo-placeholder não conferidos. Eles estão sinalizados e não entram como fato nos impactos mensais.', {
      x: 0.8, y: 4.19, w: 8.4, h: 0.3, fontSize: 9.5, bold: true, color: 'FECACA',
    });
  }
  s1.addText(`Emitido em ${new Date().toLocaleDateString('pt-BR')} · SLL Hub`, { x: 0.65, y: 5.1, w: 8.6, h: 0.25, fontSize: 9, color: '64748B' });
  s1.addNotes(`Abertura: apresentar os resultados de ${branding.name} no período de ${period.label} com foco em ${AUDIENCE_LABEL[audience]}. Confirmar se a base está com ou sem histórico migrado.`);

  // Slide 2 — Resumo do Período
  const revDelta =
    k.has_comparison && k.prev_revenue > 0 && k.orders_count >= 5 && k.prev_orders_count >= 5
      ? `${k.revenue >= k.prev_revenue ? '+' : ''}${(((k.revenue - k.prev_revenue) / k.prev_revenue) * 100).toFixed(1)}% vs ant.`
      : 'base pequena p/ comparação';
  const s2 = addShell(
    '1. Resumo do Período',
    'Receita do período',
    brl(k.revenue),
    pickNoahSentence(tips, 'geral', `Foram ${k.orders_count} pedido(s) válidos com ticket médio de ${brl(k.avg_ticket)}.`),
    2,
    `Destaque o faturamento de ${brl(k.revenue)} (${revDelta}) e explique o lucro operacional parcial de ${brl(k.net_profit)} antes de custos fixos e impostos.`,
  );
  const kpiCards = [
    { lbl: 'Pedidos válidos', val: String(k.orders_count), sub: `Cancel.: ${k.canceled_count} (${pct(k.cancel_rate)})` },
    { lbl: 'Ticket médio', val: brl(k.avg_ticket), sub: revDelta },
    { lbl: 'Lucro bruto parcial', val: k.no_cost_lines > 0 && k.cost_total <= 0 ? 'Sem custo' : brl(k.gross_profit), sub: k.no_cost_lines > 0 ? `${k.no_cost_lines} item(ns) s/ custo` : 'Receita − CMV' },
    { lbl: 'Lucro oper. parcial', val: brl(k.net_profit), sub: 'Antes de fixos/imposto' },
  ];
  kpiCards.forEach((c, i) => {
    const x = 0.55 + i * 2.28;
    s2.addShape(pptx.ShapeType.roundRect, { x, y: 1.35, w: 2.12, h: 1.25, rectRadius: 0.08, fill: { color: 'F8FAFC' }, line: { color: BORDER, width: 1 } });
    s2.addText(c.lbl.toUpperCase(), { x: x + 0.14, y: 1.5, w: 1.84, h: 0.25, fontSize: 8.5, bold: true, color: MUTED });
    s2.addText(c.val, { x: x + 0.14, y: 1.8, w: 1.84, h: 0.42, fontSize: 18, bold: true, color: i === 3 ? EMERALD : DARK_NAVY });
    s2.addText(c.sub, { x: x + 0.14, y: 2.25, w: 1.84, h: 0.24, fontSize: 8.5, color: MUTED });
  });
  s2.addChart(
    pptx.ChartType.bar,
    [{ name: 'Valor (R$)', labels: ['Receita', 'CMV', 'Frete', 'Taxas', 'Lucro Op. Parcial'], values: [k.revenue, k.cost_total, k.shipping_total, k.fees_total, k.net_profit] }],
    { x: 0.55, y: 2.85, w: 8.9, h: 2.05, barDir: 'col', chartColors: [BRAND_BLUE], showValue: true, valAxisNumFmt: 'R$ #,##0', showLegend: false },
  );

  // Slide 3 — Canais de Venda (gráfico editável)
  const chTop = data.channels.slice(0, 6);
  const s3 = addShell(
    '2. Desempenho por Canal',
    'Canais ativos',
    String(data.channels.length),
    pickNoahSentence(tips, 'geral', chTop[0] ? `${chTop[0].channel} lidera com ${brl(chTop[0].total)}.` : 'Sem vendas por canal no período.'),
    3,
    'Mostre qual canal concentrou o faturamento e se algum canal tem ticket médio abaixo da média.',
  );
  if (chTop.length > 0) {
    s3.addChart(
      pptx.ChartType.bar,
      [{ name: 'Receita (R$)', labels: chTop.map((c) => c.channel), values: chTop.map((c) => Number(c.total || 0)) }],
      { x: 0.55, y: 1.35, w: 5.0, h: 3.45, barDir: 'bar', chartColors: [BRAND_BLUE], showValue: true, valAxisNumFmt: 'R$ #,##0', showLegend: false },
    );
  }
  const chRows = [
    [{ text: 'Canal', options: { bold: true, fill: { color: 'F1F5F9' } } }, { text: 'Ped.', options: { bold: true, fill: { color: 'F1F5F9' } } }, { text: 'Receita', options: { bold: true, fill: { color: 'F1F5F9' } } }],
    ...chTop.map((c) => [c.channel, String(c.orders), brl(c.total)]),
  ];
  s3.addTable(chRows as any, { x: 5.75, y: 1.35, w: 3.7, fontSize: 10, border: { pt: 0.5, color: BORDER } });

  // Slide 4 — Pagamentos e Parcelamento (donut + barras laranja)
  const pmTop = data.payment_methods.filter((p) => Number(p.total || 0) > 0).slice(0, 6);
  const s4 = addShell(
    '3. Pagamentos e Parcelas',
    'Taxas totais',
    brl(k.fees_total),
    pickNoahSentence(tips, 'pagamentos', `Conversão de boletos: ${data.boleto_funnel.paid}/${data.boleto_funnel.issued}.`),
    4,
    'Explique o peso de Pix vs Cartão e avalie se vale incentivar pagamento à vista para economizar taxas.',
  );
  if (pmTop.length > 0) {
    s4.addChart(
      pptx.ChartType.doughnut,
      [{ name: 'Receita', labels: pmTop.map((p) => p.method), values: pmTop.map((p) => Number(p.total || 0)) }],
      { x: 0.55, y: 1.35, w: 4.1, h: 3.45, chartColors: [BRAND_BLUE, EMERALD, BRAND_ORANGE, '8B5CF6', '06B6D4', '94A3B8'], showPercent: true, showLegend: true, legendPos: 'b' },
    );
  }
  const inst = data.installments_dist.filter((i) => i.orders > 0);
  if (inst.length > 0) {
    s4.addChart(
      pptx.ChartType.bar,
      [{ name: 'Valor (R$)', labels: inst.map((i) => `${i.installments}×`), values: inst.map((i) => Number(i.total || 0)) }],
      { x: 4.9, y: 1.35, w: 4.55, h: 3.45, barDir: 'col', chartColors: [BRAND_ORANGE], showValue: false, valAxisNumFmt: 'R$ #,##0', showLegend: false, title: 'Parcelamento Cartão', showTitle: true, titleFontSize: 10 },
    );
  }

  // Slide 5 — Frete e Regiões
  const regTop = data.by_region.filter((r) => r.orders > 0).slice(0, 6);
  const s5 = addShell(
    '4. Frete e Distribuição Regional',
    'Frete médio',
    k.avg_shipping != null ? brl(k.avg_shipping) : '—',
    pickNoahSentence(tips, 'fretes', `Frete representou ${pct(k.shipping_pct)} da receita no período.`),
    5,
    'Destaque as regiões de maior venda e onde o frete médio está mais alto.',
  );
  if (regTop.length > 0) {
    s5.addChart(
      pptx.ChartType.bar,
      [{ name: 'Receita (R$)', labels: regTop.map((r) => r.label), values: regTop.map((r) => Number(r.revenue || 0)) }],
      { x: 0.55, y: 1.35, w: 5.0, h: 3.45, barDir: 'bar', chartColors: [BRAND_BLUE], showValue: true, valAxisNumFmt: 'R$ #,##0', showLegend: false },
    );
  }
  s5.addText([
    { text: `Frete cobrado: ${brl(k.shipping_total)}\n`, options: { fontSize: 12, bold: true } },
    { text: `Cobertura de UF: ${pct(k.uf_coverage_pct)}\n`, options: { fontSize: 11.5 } },
    { text: `Subsídio real: ${data.shipping_subsidy.subsidy_total != null ? brl(data.shipping_subsidy.subsidy_total) : 'Sem etiqueta real ainda'}\n`, options: { fontSize: 11.5 } },
    { text: `Pedidos com frete grátis: ${k.free_shipping_count}`, options: { fontSize: 11.5 } },
  ], { x: 5.85, y: 1.55, w: 3.6, h: 2.5, lineSpacingMultiple: 1.6, color: SLATE_TEXT });

  // Slide 6 — Clientes & Retenção (RFV)
  const cm = data.customers_metrics;
  const s6 = addShell(
    '5. Clientes e Retenção (RFV)',
    'Valor por cliente (LTV)',
    brl(cm.ltv_avg),
    pickNoahSentence(tips, 'clientes', `${data.rfv.length} cliente(s) na base histórica de 12 meses.`),
    6,
    'Reforce a taxa de segunda compra em 30, 60 e 90 dias. A base RFV usa histórico de 12 meses.',
  );
  s6.addChart(
    pptx.ChartType.bar,
    [{ name: 'Recompra (%)', labels: ['30 dias', '60 dias', '90 dias'], values: [cm.repurchase_30_pct, cm.repurchase_60_pct, cm.repurchase_90_pct] }],
    { x: 0.55, y: 1.35, w: 4.8, h: 3.35, barDir: 'col', chartColors: [EMERALD], showValue: true, valAxisNumFmt: '0.0"%"', showLegend: false },
  );
  s6.addText([
    { text: `Base RFV (12 meses): ${data.rfv.length} cliente(s)\n`, options: { fontSize: 12, bold: true } },
    { text: `Intervalo médio entre pedidos: ${cm.avg_days_between != null ? `${cm.avg_days_between} dias` : '—'}\n`, options: { fontSize: 11.5 } },
    { text: `Retorno 30d: ${cm.repurchase_30_count}/${cm.repurchase_base} (${pct(cm.repurchase_30_pct)})\n`, options: { fontSize: 11.5 } },
    { text: `Retorno 60d: ${cm.repurchase_60_count}/${cm.repurchase_base} (${pct(cm.repurchase_60_pct)})\n`, options: { fontSize: 11.5 } },
    { text: `Retorno 90d: ${cm.repurchase_90_count}/${cm.repurchase_base} (${pct(cm.repurchase_90_pct)})`, options: { fontSize: 11.5 } },
  ], { x: 5.65, y: 1.6, w: 3.8, h: 2.8, lineSpacingMultiple: 1.5, color: SLATE_TEXT });

  // Slide 7 — DRE e Caixa (com aviso claro quando premissa não informada)
  const hasFixed = typeof inp.fixedCostMonth === 'number' && inp.fixedCostMonth > 0;
  const hasTax = typeof inp.taxRatePct === 'number' && inp.taxRatePct >= 0;
  const s7 = addShell(
    '6. Resultado (DRE) e Caixa',
    'Inadimplência a receber',
    brl(data.finance.summary.overdue_receivable),
    pickNoahSentence(tips, 'financeiro', 'Conferir premissas de custo fixo e imposto antes de fechar o resultado líquido.'),
    7,
    'Deixe claro para sócios ou banco o que é dado realizado e o que depende de premissas manuais.',
  );
  const finRows = [
    [{ text: 'Indicador', options: { bold: true, fill: { color: 'F1F5F9' } } }, { text: 'Valor', options: { bold: true, fill: { color: 'F1F5F9' } } }],
    ['Receita líquida', brl(k.revenue)],
    ['(−) CMV', `${brl(k.cost_total)}${k.no_cost_lines > 0 ? ' (parcial)' : ''}`],
    ['(−) Fretes + Taxas', brl(k.shipping_total + k.fees_total)],
    ['(=) Lucro oper. parcial', brl(k.net_profit)],
    ['Impostos (%)', hasTax ? pct(inp.taxRatePct!) : 'Premissa não informada'],
    ['Custo fixo mensal', hasFixed ? brl(inp.fixedCostMonth!) : 'Premissa não informada'],
  ];
  s7.addTable(finRows as any, { x: 0.55, y: 1.4, w: 4.5, fontSize: 10.5, border: { pt: 0.5, color: BORDER } });
  const fm = data.finance.monthly.slice(-6);
  if (fm.length > 0) {
    s7.addChart(
      pptx.ChartType.bar,
      [
        { name: 'Entradas', labels: fm.map((m) => m.month), values: fm.map((m) => Number(m.inflows || 0)) },
        { name: 'Saídas', labels: fm.map((m) => m.month), values: fm.map((m) => Number(m.outflows || 0)) },
      ],
      { x: 5.25, y: 1.4, w: 4.2, h: 3.3, barDir: 'col', chartColors: [EMERALD, 'EF4444'], showLegend: true, legendPos: 'b', valAxisNumFmt: 'R$ #,##0' },
    );
  }

  // Slide 8 — Decisões Prioritárias do Noah (filtra suspeitos no modo sócios)
  const filteredTips = isSocios ? tips.filter((t) => !t.suspectData).slice(0, 5) : tips.slice(0, 5);
  const s8 = addShell(
    '7. Decisões Sugeridas pelo Noah',
    'Ações priorizadas',
    String(filteredTips.length),
    isSocios && hasSuspectBase
      ? 'Itens com base suspeita ou migrada foram omitidos desta lista para sócios.'
      : 'Defina um responsável e prazo para cada decisão abaixo.',
    8,
    'Leia as recomendações em ordem de prioridade e feche com dono e data para a próxima revisão.',
  );
  if (filteredTips.length === 0) {
    s8.addText('Nenhuma recomendação com base conferida atingiu o limiar mínimo neste período.', {
      x: 0.65, y: 2.0, w: 8.6, h: 0.6, fontSize: 14, color: MUTED, align: 'center',
    });
  } else {
    filteredTips.forEach((t, idx) => {
      const y = 1.38 + idx * 0.7;
      s8.addShape(pptx.ShapeType.roundRect, { x: 0.55, y, w: 8.9, h: 0.58, rectRadius: 0.06, fill: { color: idx % 2 === 0 ? 'F8FAFC' : 'FFFFFF' }, line: { color: BORDER, width: 0.75 } });
      s8.addText(`${idx + 1}`, { x: 0.7, y: y + 0.12, w: 0.35, h: 0.35, fontSize: 13, bold: true, color: BRAND_ORANGE });
      s8.addText(t.title, { x: 1.05, y: y + 0.08, w: 6.3, h: 0.24, fontSize: 11, bold: true, color: DARK_NAVY });
      s8.addText(t.summary, { x: 1.05, y: y + 0.31, w: 6.3, h: 0.22, fontSize: 8.5, color: MUTED });
      const impTxt = !t.suppressImpact && t.impactMonthly > 0 ? `~${brl(t.impactMonthly)}/mês` : 'Qualidade / Base';
      s8.addText(impTxt, { x: 7.45, y: y + 0.17, w: 1.85, h: 0.25, fontSize: 9.5, bold: true, color: BRAND_BLUE, align: 'right' });
    });
  }

  await pptx.writeFile({ fileName: `Apresentacao-${audience}-${period.filePart}.pptx` });
}

/**
 * Gera PDF Widescreen 16:9 nativo da Apresentação (zero window.print / zero diálogo do Chrome).
 */
export async function generateRelatoriosSlidesPdf(inp: PresentationInput): Promise<void> {
  const { data, tips, audience, includeLegacy, reconciliation } = inp;
  const k = data.kpis;
  const period = normalizePeriodBr(inp.periodLabel);
  const branding = await fetchStoreBranding(inp.storeId, inp.storeName);
  const [storeLogo, gestorLogo] = await Promise.all([
    loadCompressedImage(branding.logoUrl, 360, 120, true),
    loadCompressedImage('/assets/gestor-logo-wide-transp.png', 280, 90, true),
  ]);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [297, 167], compress: true });
  doc.setProperties({
    title: `Apresentação — ${branding.name} (${period.label})`,
    author: 'SLL Gestor',
    creator: 'SLL Hub — Gestor',
  });

  const blue: [number, number, number] = [2, 132, 199];
  const orange: [number, number, number] = [249, 115, 22];
  const navy: [number, number, number] = [15, 23, 42];
  const muted: [number, number, number] = [100, 116, 139];
  const W = 297;
  const H = 167;

  const drawFooter = (pageNum: number, total: number) => {
    doc.setDrawColor(226, 232, 240);
    doc.line(14, H - 14, W - 14, H - 14);
    if (gestorLogo) {
      const dim = fitSize(gestorLogo.w, gestorLogo.h, 24, 6.5);
      doc.addImage(gestorLogo.dataUrl, 'JPEG', 14, H - 11.5, dim.w, dim.h, 'gestor-logo', 'FAST');
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...blue);
      doc.text('SLL GESTOR', 14, H - 7);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...muted);
    doc.text(`Período: ${period.label} · n=${k.orders_count} ped. · ${includeLegacy ? 'COM migrado' : 'SEM migrado'}`, W / 2, H - 7, { align: 'center' });
    doc.text(`Slide ${pageNum} de ${total}`, W - 14, H - 7, { align: 'right' });
  };

  const drawHeader = (title: string, heroLabel: string, heroValue: string, noah: string) => {
    doc.setFillColor(...blue);
    doc.rect(0, 0, W * 0.75, 2.5, 'F');
    doc.setFillColor(...orange);
    doc.rect(W * 0.75, 0, W * 0.25, 2.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(...navy);
    doc.text(title.toUpperCase(), 14, 15);

    doc.setFillColor(240, 249, 255);
    doc.setDrawColor(...blue);
    doc.roundedRect(W - 82, 7, 68, 17, 2, 2, 'FD');
    doc.setFontSize(7);
    doc.setTextColor(...blue);
    doc.text(heroLabel.toUpperCase(), W - 17, 12.5, { align: 'right' });
    doc.setFontSize(13.5);
    doc.setTextColor(...navy);
    doc.text(heroValue, W - 17, 20.5, { align: 'right' });

    doc.setFillColor(...orange);
    doc.rect(14, 19.5, 1.5, 7, 'F');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text(doc.splitTextToSize(`Noah: ${noah}`, W - 104)[0] || '', 18, 24.5);
  };

  const drawBars = (x: number, y: number, w: number, items: { label: string; value: number }[], color: [number, number, number], fmt: (v: number) => string) => {
    const maxV = Math.max(...items.map((i) => Math.abs(i.value)), 1);
    const rowH = 11;
    items.forEach((it, idx) => {
      const ry = y + idx * rowH;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(30, 41, 59);
      doc.text(it.label.slice(0, 22), x, ry + 5);
      const bx = x + 46;
      const bwMax = w - 82;
      const bw = Math.max(it.value !== 0 ? 2 : 0, (Math.abs(it.value) / maxV) * bwMax);
      doc.setFillColor(241, 245, 249);
      doc.roundedRect(bx, ry + 1, bwMax, 5.5, 1, 1, 'F');
      if (bw > 0) {
        doc.setFillColor(...color);
        doc.roundedRect(bx, ry + 1, bw, 5.5, 1, 1, 'F');
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(...navy);
      doc.text(fmt(it.value), x + w, ry + 5, { align: 'right' });
    });
  };

  // Slide 1 — Capa
  doc.setFillColor(...navy);
  doc.rect(0, 0, W, H, 'F');
  doc.setFillColor(...blue);
  doc.rect(0, 0, W * 0.72, 3.5, 'F');
  doc.setFillColor(...orange);
  doc.rect(W * 0.72, 0, W * 0.28, 3.5, 'F');
  doc.rect(14, 52, 3, 52, 'F');

  if (storeLogo) {
    const dim = fitSize(storeLogo.w, storeLogo.h, 58, 18);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(14, 14, dim.w + 8, dim.h + 6, 2, 2, 'F');
    doc.addImage(storeLogo.dataUrl, 'JPEG', 18, 17, dim.w, dim.h, 'store-logo', 'FAST');
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(56, 189, 248);
  doc.text('APRESENTAÇÃO EXECUTIVA', 22, 60);
  doc.setFontSize(30);
  doc.setTextColor(255, 255, 255);
  doc.text(branding.name, 22, 76);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(13);
  doc.setTextColor(226, 232, 240);
  doc.text(`Período: ${period.label}`, 22, 91);
  doc.setFontSize(10);
  doc.setTextColor(148, 163, 184);
  doc.text(`Público: ${AUDIENCE_LABEL[audience]} · n=${k.orders_count} pedido(s) (${includeLegacy ? 'COM migrado' : 'SEM migrado'})`, 22, 100);

  if (audience === 'socios' && reconciliation?.hasLegacyOrPlaceholder) {
    doc.setFillColor(69, 10, 10);
    doc.roundedRect(14, 118, W - 28, 14, 2, 2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(254, 202, 202);
    doc.text('AVISO: base contém dados migrados ou placeholder não conferidos — itens suspeitos não entram como fato.', 20, 126.5);
  }

  // Slide 2 — Resumo
  doc.addPage();
  drawHeader('1. Resumo do Período', 'Receita', brl(k.revenue), pickNoahSentence(tips, 'geral', `${k.orders_count} pedido(s) válidos e ticket de ${brl(k.avg_ticket)}.`));
  drawBars(14, 42, 268, [
    { label: 'Receita', value: k.revenue },
    { label: 'CMV', value: k.cost_total },
    { label: 'Frete', value: k.shipping_total },
    { label: 'Taxas', value: k.fees_total },
    { label: 'Lucro oper. parcial', value: k.net_profit },
  ], blue, brl);
  drawFooter(2, 5);

  // Slide 3 — Canais
  doc.addPage();
  drawHeader('2. Desempenho por Canal', 'Canais ativos', String(data.channels.length), pickNoahSentence(tips, 'geral', 'Distribuição da receita entre os canais de venda.'));
  drawBars(14, 42, 268, data.channels.slice(0, 8).map((c) => ({ label: c.channel, value: Number(c.total || 0) })), blue, brl);
  drawFooter(3, 5);

  // Slide 4 — Pagamentos & Parcelas
  doc.addPage();
  drawHeader('3. Pagamentos e Taxas', 'Taxas totais', brl(k.fees_total), pickNoahSentence(tips, 'pagamentos', `Boletos pagos: ${data.boleto_funnel.paid}/${data.boleto_funnel.issued}.`));
  drawBars(14, 42, 128, data.payment_methods.slice(0, 7).map((p) => ({ label: p.method, value: Number(p.total || 0) })), blue, brl);
  drawBars(154, 42, 128, data.installments_dist.filter((i) => i.orders > 0).slice(0, 8).map((i) => ({ label: `${i.installments}×`, value: Number(i.total || 0) })), orange, brl);
  drawFooter(4, 5);

  // Slide 5 — Decisões do Noah
  doc.addPage();
  const isSocios = audience === 'socios';
  const decList = (isSocios ? tips.filter((t) => !t.suspectData) : tips).slice(0, 6);
  drawHeader('4. Decisões Sugeridas', 'Prioridades', String(decList.length), 'Recomendações ordenadas por impacto estimado e confiança da base.');
  decList.forEach((t, idx) => {
    const ry = 38 + idx * 18;
    doc.setFillColor(idx % 2 === 0 ? 248 : 255, idx % 2 === 0 ? 250 : 255, idx % 2 === 0 ? 252 : 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(14, ry, W - 28, 14, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...orange);
    doc.text(`${idx + 1}.`, 18, ry + 6.5);
    doc.setTextColor(...navy);
    doc.text(doc.splitTextToSize(t.title, 190)[0] || '', 26, ry + 6.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...muted);
    doc.text(doc.splitTextToSize(t.summary, 190)[0] || '', 26, ry + 11.2);
    const imp = !t.suppressImpact && t.impactMonthly > 0 ? `~${brl(t.impactMonthly)}/mês` : 'Qualidade de dado';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...blue);
    doc.text(imp, W - 18, ry + 8, { align: 'right' });
  });
  drawFooter(5, 5);

  doc.save(`Apresentacao-${audience}-${period.filePart}.pdf`);
}
