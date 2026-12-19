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
  hasPlaceholderStock?: boolean;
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

function clampToToday(y: number, m: number, d: number): [number, number, number] {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dt = new Date(y, m - 1, d);
  if (dt.getTime() > today.getTime()) {
    return [today.getFullYear(), today.getMonth() + 1, today.getDate()];
  }
  return [y, m, d];
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function normalizePeriodBr(raw: string): { label: string; filePart: string } {
  const iso = raw.match(/(\d{4})-(\d{2})-(\d{2})/g);
  if (iso && iso.length >= 2) {
    const [y1, m1, d1] = iso[0].split('-').map(Number);
    const [y2, m2, d2] = clampToToday(...(iso[1].split('-').map(Number) as [number, number, number]));
    return {
      label: `${pad2(d1)}/${pad2(m1)}/${y1} a ${pad2(d2)}/${pad2(m2)}/${y2}`,
      filePart: `${pad2(d1)}-${pad2(m1)}-a-${pad2(d2)}-${pad2(m2)}-${y2}`,
    };
  }
  const br = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/g);
  if (br && br.length >= 2) {
    const [d1, m1, y1] = br[0].split('/').map(Number);
    const [rawD2, rawM2, rawY2] = br[1].split('/').map(Number);
    const [y2, m2, d2] = clampToToday(rawY2, rawM2, rawD2);
    return {
      label: `${pad2(d1)}/${pad2(m1)}/${y1} a ${pad2(d2)}/${pad2(m2)}/${y2}`,
      filePart: `${pad2(d1)}-${pad2(m1)}-a-${pad2(d2)}-${pad2(m2)}-${y2}`,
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
    /* fallback */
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

function pickUniqueNoahSentence(
  tips: NoahTip[],
  tab: NoahTip['tab'],
  usedIds: Set<string>,
  fallback: string,
): string {
  const pool = tips.filter((t) => t.tab === tab && !usedIds.has(t.id));
  const hit = pool.find((t) => !t.suspectData) ?? pool[0];
  if (!hit) return fallback;
  usedIds.add(hit.id);
  return hit.suspectData ? `[Atenção à base] ${hit.title}` : hit.title;
}

function computeSlideContext(inp: PresentationInput) {
  const k = inp.data.kpis;
  const used = new Set<string>();
  const isSocios = inp.audience === 'socios';
  const hasSuspectBase = Boolean(inp.reconciliation?.hasLegacyOrPlaceholder);
  const hasPlaceholderStock = Boolean(inp.hasPlaceholderStock);

  const hasFixed = typeof inp.fixedCostMonth === 'number' && inp.fixedCostMonth > 0;
  const hasTax = typeof inp.taxRatePct === 'number' && inp.taxRatePct >= 0;
  const taxRate = hasTax ? inp.taxRatePct! : null;
  const fixedCost = hasFixed ? inp.fixedCostMonth! : null;
  const estTaxes = taxRate != null ? Number(((k.revenue * taxRate) / 100).toFixed(2)) : 0;
  const estOpResult = fixedCost != null && taxRate != null
    ? Number((k.net_profit - estTaxes - (fixedCost / 30) * Math.max(1, k.period_days || 30)).toFixed(2))
    : null;

  const revDelta =
    k.has_comparison && k.prev_revenue > 0 && k.orders_count >= 5 && k.prev_orders_count >= 5
      ? `${k.revenue >= k.prev_revenue ? '+' : ''}${(((k.revenue - k.prev_revenue) / k.prev_revenue) * 100).toFixed(1)}% vs ant.`
      : 'base pequena p/ comparação';

  const chTop = inp.data.channels.slice(0, 6);
  const pmTop = inp.data.payment_methods.filter((p) => Number(p.total || 0) > 0).slice(0, 6);
  const inst = inp.data.installments_dist.filter((i) => i.orders > 0);
  const regTop = inp.data.by_region.filter((r) => r.orders > 0).slice(0, 6);
  const cm = inp.data.customers_metrics;
  const ss = inp.data.stock_summary;
  const fm = inp.data.finance.monthly.slice(-6);
  const decTips = (isSocios ? inp.tips.filter((t) => !t.suspectData) : inp.tips).slice(0, 5);

  return {
    k,
    isSocios,
    hasSuspectBase,
    hasPlaceholderStock,
    hasFixed,
    hasTax,
    taxRate,
    fixedCost,
    estTaxes,
    estOpResult,
    revDelta,
    chTop,
    pmTop,
    inst,
    regTop,
    cm,
    ss,
    fm,
    decTips,
    noah: {
      resumo: pickUniqueNoahSentence(inp.tips, 'geral', used, `Foram ${k.orders_count} pedido(s) válidos com ticket médio de ${brl(k.avg_ticket)}.`),
      canais: pickUniqueNoahSentence(inp.tips, 'geral', used, chTop[0] ? `${chTop[0].channel} concentra a maior receita (${brl(chTop[0].total)}).` : 'Sem vendas por canal no período.'),
      pagamentos: pickUniqueNoahSentence(inp.tips, 'pagamentos', used, `Conversão de boletos: ${inp.data.boleto_funnel.paid}/${inp.data.boleto_funnel.issued}.`),
      fretes: pickUniqueNoahSentence(inp.tips, 'fretes', used, `Frete representou ${pct(k.shipping_pct)} da receita no período.`),
      produtos: pickUniqueNoahSentence(inp.tips, 'produtos', used, hasPlaceholderStock ? '[Base a conferir] Valor de estoque acima do padrão — revise saldos antes de decidir.' : `${inp.data.abc_curve.length} SKU(s) movimentados na Curva ABC.`),
      clientes: pickUniqueNoahSentence(inp.tips, 'clientes', used, `${inp.data.rfv.length} cliente(s) na base histórica de 12 meses.`),
      dre: pickUniqueNoahSentence(inp.tips, 'financeiro', used, hasSuspectBase ? 'Inadimplência legada separada do resultado do período.' : 'Resultado considerando as premissas salvas em Custos e Orçamento.'),
      decisoes: isSocios && hasSuspectBase ? 'Itens com base suspeita ou migrada foram omitidos desta lista para sócios.' : 'Defina responsável e prazo para cada recomendação abaixo.',
      proximos: 'Feche a reunião com dono, prazo e meta para a próxima revisão em 15 dias.',
    },
  };
}

const TOTAL_SLIDES = 10;

export async function generateRelatoriosPptx(inp: PresentationInput): Promise<void> {
  const period = normalizePeriodBr(inp.periodLabel);
  const branding = await fetchStoreBranding(inp.storeId, inp.storeName);
  const [storeLogo, gestorLogo] = await Promise.all([
    loadCompressedImage(branding.logoUrl, 360, 120, false),
    loadCompressedImage('/assets/gestor-logo-wide-transp.png', 280, 90, false),
  ]);
  const ctx = computeSlideContext(inp);
  const k = ctx.k;
  const baseFooter = `Período: ${period.label} · n=${k.orders_count} ped. · ${inp.includeLegacy ? 'Base atual + migrado' : 'Base atual'}`;

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.author = 'SLL Gestor';
  pptx.title = `Apresentação ${branding.name} (${period.label})`;

  const addShell = (title: string, heroLabel: string, heroValue: string, noahLine: string, slideNum: number, notes: string) => {
    const s = pptx.addSlide();
    s.background = { color: 'FFFFFF' };
    s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 10, h: 0.09, fill: { color: BRAND_BLUE } });
    s.addShape(pptx.ShapeType.rect, { x: 7.5, y: 0, w: 2.5, h: 0.09, fill: { color: BRAND_ORANGE } });
    s.addText(title.toUpperCase(), { x: 0.55, y: 0.25, w: 6.1, h: 0.42, fontSize: 15.5, bold: true, color: DARK_NAVY });

    s.addShape(pptx.ShapeType.roundRect, { x: 6.8, y: 0.2, w: 2.65, h: 0.72, rectRadius: 0.08, fill: { color: 'F0F9FF' }, line: { color: BRAND_BLUE, width: 1 } });
    s.addText(heroLabel.toUpperCase(), { x: 6.9, y: 0.26, w: 2.45, h: 0.2, fontSize: 7.2, bold: true, color: BRAND_BLUE, align: 'right' });
    s.addText(heroValue, { x: 6.9, y: 0.46, w: 2.45, h: 0.36, fontSize: 16.5, bold: true, color: DARK_NAVY, align: 'right' });

    s.addShape(pptx.ShapeType.rect, { x: 0.55, y: 0.74, w: 0.07, h: 0.32, fill: { color: BRAND_ORANGE } });
    s.addText(`Noah: ${noahLine}`, { x: 0.7, y: 0.72, w: 5.95, h: 0.36, fontSize: 9.8, italic: true, color: SLATE_TEXT });

    s.addShape(pptx.ShapeType.line, { x: 0.55, y: 5.12, w: 8.9, h: 0, line: { color: BORDER, width: 0.75 } });
    if (gestorLogo) {
      const dim = fitSize(gestorLogo.w, gestorLogo.h, 1.15, 0.28);
      s.addImage({ data: gestorLogo.dataUrl, x: 0.55, y: 5.18, w: dim.w, h: dim.h });
    } else {
      s.addText('SLL GESTOR', { x: 0.55, y: 5.2, w: 1.4, h: 0.25, fontSize: 8.5, bold: true, color: BRAND_BLUE });
    }
    s.addText(baseFooter, { x: 2.0, y: 5.2, w: 6.2, h: 0.25, fontSize: 8, color: MUTED, align: 'center' });
    s.addText(`Slide ${slideNum} de ${TOTAL_SLIDES}`, { x: 8.2, y: 5.2, w: 1.25, h: 0.25, fontSize: 8, bold: true, color: MUTED, align: 'right' });
    s.addNotes(notes);
    return s;
  };

  // 1. Capa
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
  s1.addText(`Público: ${AUDIENCE_LABEL[inp.audience]} · n = ${k.orders_count} pedidos (${inp.includeLegacy ? 'Base atual + migrado' : 'Base atual'})`, {
    x: 0.65, y: 3.5, w: 8.6, h: 0.35, fontSize: 11.5, color: '94A3B8',
  });
  if (ctx.isSocios && ctx.hasSuspectBase) {
    s1.addShape(pptx.ShapeType.roundRect, { x: 0.65, y: 4.1, w: 8.7, h: 0.48, rectRadius: 0.06, fill: { color: '450A0A' }, line: { color: 'F87171', width: 1 } });
    s1.addText('AVISO DE BASE: existem registros migrados ou saldo-placeholder não conferidos. Eles estão sinalizados e não entram como fato nos destaques.', {
      x: 0.8, y: 4.19, w: 8.4, h: 0.3, fontSize: 9.2, bold: true, color: 'FECACA',
    });
  }
  s1.addText(`Emitido em ${new Date().toLocaleDateString('pt-BR')} · SLL Hub`, { x: 0.65, y: 5.1, w: 8.6, h: 0.25, fontSize: 9, color: '64748B' });
  s1.addNotes(`Abertura: apresentar os resultados de ${branding.name} no período de ${period.label} com foco em ${AUDIENCE_LABEL[inp.audience]}.`);

  // 2. Resumo
  const s2 = addShell('1. Resumo do Período', 'Receita do período', brl(k.revenue), ctx.noah.resumo, 2, `Destaque o faturamento de ${brl(k.revenue)} (${ctx.revDelta}) e o lucro operacional parcial de ${brl(k.net_profit)}.`);
  [
    { lbl: 'Pedidos válidos', val: String(k.orders_count), sub: `Cancel.: ${k.canceled_count} (${pct(k.cancel_rate)})` },
    { lbl: 'Ticket médio', val: brl(k.avg_ticket), sub: ctx.revDelta },
    { lbl: 'Lucro bruto parcial', val: k.no_cost_lines > 0 && k.cost_total <= 0 ? 'Sem custo' : brl(k.gross_profit), sub: k.no_cost_lines > 0 ? `${k.no_cost_lines} item(ns) s/ custo` : 'Receita − CMV' },
    { lbl: 'Lucro oper. parcial', val: brl(k.net_profit), sub: 'Antes de fixos/imposto' },
  ].forEach((c, i) => {
    const x = 0.55 + i * 2.28;
    s2.addShape(pptx.ShapeType.roundRect, { x, y: 1.35, w: 2.12, h: 1.25, rectRadius: 0.08, fill: { color: 'F8FAFC' }, line: { color: BORDER, width: 1 } });
    s2.addText(c.lbl.toUpperCase(), { x: x + 0.14, y: 1.5, w: 1.84, h: 0.25, fontSize: 8.2, bold: true, color: MUTED });
    s2.addText(c.val, { x: x + 0.14, y: 1.8, w: 1.84, h: 0.42, fontSize: 17.5, bold: true, color: i === 3 ? EMERALD : DARK_NAVY });
    s2.addText(c.sub, { x: x + 0.14, y: 2.25, w: 1.84, h: 0.24, fontSize: 8.2, color: MUTED });
  });
  s2.addChart(pptx.ChartType.bar, [{ name: 'Valor (R$)', labels: ['Receita', 'CMV', 'Frete', 'Taxas', 'Lucro Op. Parcial'], values: [k.revenue, k.cost_total, k.shipping_total, k.fees_total, k.net_profit] }], { x: 0.55, y: 2.85, w: 8.9, h: 2.05, barDir: 'col', chartColors: [BRAND_BLUE], showValue: true, valAxisNumFmt: 'R$ #,##0', showLegend: false });

  // 3. Canais
  const s3 = addShell('2. Desempenho por Canal', 'Canais ativos', String(inp.data.channels.length), ctx.noah.canais, 3, 'Mostre qual canal concentrou a receita e avalie diferenças de ticket médio.');
  if (ctx.chTop.length > 0) {
    s3.addChart(pptx.ChartType.bar, [{ name: 'Receita (R$)', labels: ctx.chTop.map((c) => c.channel), values: ctx.chTop.map((c) => Number(c.total || 0)) }], { x: 0.55, y: 1.35, w: 5.0, h: 3.45, barDir: 'bar', chartColors: [BRAND_BLUE], showValue: true, valAxisNumFmt: 'R$ #,##0', showLegend: false });
  }
  s3.addTable([
    [{ text: 'Canal', options: { bold: true, fill: { color: 'F1F5F9' } } }, { text: 'Ped.', options: { bold: true, fill: { color: 'F1F5F9' } } }, { text: 'Receita', options: { bold: true, fill: { color: 'F1F5F9' } } }],
    ...ctx.chTop.map((c) => [c.channel, String(c.orders), brl(c.total)]),
  ] as any, { x: 5.75, y: 1.35, w: 3.7, fontSize: 10, border: { pt: 0.5, color: BORDER } });

  // 4. Pagamentos
  const s4 = addShell('3. Pagamentos e Parcelas', 'Taxas totais', brl(k.fees_total), ctx.noah.pagamentos, 4, 'Compare Pix vs Cartão e avalie incentivo à vista.');
  if (ctx.pmTop.length > 0) {
    s4.addChart(pptx.ChartType.doughnut, [{ name: 'Receita', labels: ctx.pmTop.map((p) => p.method), values: ctx.pmTop.map((p) => Number(p.total || 0)) }], { x: 0.55, y: 1.35, w: 4.1, h: 3.45, chartColors: [BRAND_BLUE, EMERALD, BRAND_ORANGE, '8B5CF6', '06B6D4', '94A3B8'], showPercent: true, showLegend: true, legendPos: 'b' });
  }
  if (ctx.inst.length > 0) {
    s4.addChart(pptx.ChartType.bar, [{ name: 'Valor (R$)', labels: ctx.inst.map((i) => `${i.installments}×`), values: ctx.inst.map((i) => Number(i.total || 0)) }], { x: 4.9, y: 1.35, w: 4.55, h: 3.45, barDir: 'col', chartColors: [BRAND_ORANGE], showValue: false, valAxisNumFmt: 'R$ #,##0', showLegend: false, title: 'Parcelamento Cartão', showTitle: true, titleFontSize: 10 });
  }

  // 5. Frete
  const s5 = addShell('4. Frete e Distribuição Regional', 'Frete médio', k.avg_shipping != null ? brl(k.avg_shipping) : '—', ctx.noah.fretes, 5, 'Destaque regiões de maior volume e onde o frete médio pesa mais.');
  if (ctx.regTop.length > 0) {
    s5.addChart(pptx.ChartType.bar, [{ name: 'Receita (R$)', labels: ctx.regTop.map((r) => r.label), values: ctx.regTop.map((r) => Number(r.revenue || 0)) }], { x: 0.55, y: 1.35, w: 5.0, h: 3.45, barDir: 'bar', chartColors: [BRAND_BLUE], showValue: true, valAxisNumFmt: 'R$ #,##0', showLegend: false });
  }
  s5.addText([
    { text: `Frete cobrado: ${brl(k.shipping_total)}\n`, options: { fontSize: 12, bold: true } },
    { text: `Cobertura de UF: ${pct(k.uf_coverage_pct)}\n`, options: { fontSize: 11.5 } },
    { text: `Subsídio real: ${inp.data.shipping_subsidy.subsidy_total != null ? brl(inp.data.shipping_subsidy.subsidy_total) : 'Sem etiqueta real ainda'}\n`, options: { fontSize: 11.5 } },
    { text: `Pedidos com frete grátis: ${k.free_shipping_count}`, options: { fontSize: 11.5 } },
  ], { x: 5.85, y: 1.55, w: 3.6, h: 2.5, lineSpacingMultiple: 1.6, color: SLATE_TEXT });

  // 6. Produtos e Estoque (com aviso de placeholder se houver)
  const s6 = addShell('5. Produtos e Saúde do Estoque', 'SKUs ativos (ABC)', String(inp.data.abc_curve.length), ctx.noah.produtos, 6, 'Sinalize se o valor de estoque inclui saldo-placeholder antes de decidir compras ou liquidações.');
  s6.addTable([
    [{ text: 'Indicador de Estoque', options: { bold: true, fill: { color: 'F1F5F9' } } }, { text: 'Valor', options: { bold: true, fill: { color: 'F1F5F9' } } }],
    ['Valor em estoque (cadastro)', ctx.hasPlaceholderStock ? `${brl(ctx.ss.total_stock_value)} (CONFERIR PLACEHOLDER)` : brl(ctx.ss.total_stock_value)],
    ['SKUs com saldo positivo', String(ctx.ss.positive_skus)],
    ['SKUs com saldo negativo', String(ctx.ss.negative_skus)],
    ['Itens vendidos sem custo', String(k.no_cost_lines)],
    ['Encalhados (60+ dias s/ venda)', String(inp.data.dead_stock.length)],
  ] as any, { x: 0.55, y: 1.4, w: 5.2, fontSize: 10.5, border: { pt: 0.5, color: BORDER } });
  const topProds = inp.data.abc_curve.slice(0, 5);
  if (topProds.length > 0) {
    s6.addChart(pptx.ChartType.bar, [{ name: 'Receita (R$)', labels: topProds.map((p) => p.name.slice(0, 18)), values: topProds.map((p) => Number(p.revenue || 0)) }], { x: 5.95, y: 1.4, w: 3.5, h: 3.3, barDir: 'bar', chartColors: [BRAND_ORANGE], showValue: false, valAxisNumFmt: 'R$ #,##0', showLegend: false, title: 'Top 5 Produtos', showTitle: true, titleFontSize: 10 });
  }
  if (ctx.hasPlaceholderStock) {
    s6.addShape(pptx.ShapeType.roundRect, { x: 0.55, y: 4.18, w: 5.2, h: 0.55, rectRadius: 0.06, fill: { color: 'FFF7ED' }, line: { color: BRAND_ORANGE, width: 1 } });
    s6.addText('AVISO: saldo de estoque desproporcional ao faturamento — confirme quantidades/custos antes de queimar estoque.', { x: 0.7, y: 4.26, w: 4.9, h: 0.38, fontSize: 8.8, bold: true, color: '9A3412' });
  }

  // 7. Clientes e RFV
  const s7 = addShell('6. Clientes e Retenção (RFV)', 'Valor por cliente (LTV)', brl(ctx.cm.ltv_avg), ctx.noah.clientes, 7, 'Comente a taxa de retorno em 30, 60 e 90 dias (base RFV usa histórico de 12 meses).');
  s7.addChart(pptx.ChartType.bar, [{ name: 'Recompra (%)', labels: ['30 dias', '60 dias', '90 dias'], values: [ctx.cm.repurchase_30_pct, ctx.cm.repurchase_60_pct, ctx.cm.repurchase_90_pct] }], { x: 0.55, y: 1.35, w: 4.8, h: 3.35, barDir: 'col', chartColors: [EMERALD], showValue: true, valAxisNumFmt: '0.0"%"', showLegend: false });
  s7.addText([
    { text: `Base RFV (12 meses): ${inp.data.rfv.length} cliente(s)\n`, options: { fontSize: 12, bold: true } },
    { text: `Intervalo médio entre pedidos: ${ctx.cm.avg_days_between != null ? `${ctx.cm.avg_days_between} dias` : '—'}\n`, options: { fontSize: 11.5 } },
    { text: `Retorno 30d: ${ctx.cm.repurchase_30_count}/${ctx.cm.repurchase_base} (${pct(ctx.cm.repurchase_30_pct)})\n`, options: { fontSize: 11.5 } },
    { text: `Retorno 60d: ${ctx.cm.repurchase_60_count}/${ctx.cm.repurchase_base} (${pct(ctx.cm.repurchase_60_pct)})\n`, options: { fontSize: 11.5 } },
    { text: `Retorno 90d: ${ctx.cm.repurchase_90_count}/${ctx.cm.repurchase_base} (${pct(ctx.cm.repurchase_90_pct)})`, options: { fontSize: 11.5 } },
  ], { x: 5.65, y: 1.6, w: 3.8, h: 2.8, lineSpacingMultiple: 1.5, color: SLATE_TEXT });

  // 8. DRE e Caixa — herói = resultado do período (nunca inadimplência legada!)
  const heroDreVal = ctx.estOpResult != null ? brl(ctx.estOpResult) : brl(k.net_profit);
  const heroDreLbl = ctx.estOpResult != null ? 'Resultado oper. est.' : 'Lucro oper. parcial';
  const s8 = addShell('7. Resultado (DRE) e Caixa', heroDreLbl, heroDreVal, ctx.noah.dre, 8, 'O destaque do slide é o resultado do período. Valores antigos de inadimplência aparecem apenas sinalizados como base a conferir.');
  const overdueTxt = ctx.hasSuspectBase
    ? `${brl(inp.data.finance.summary.overdue_receivable)} (BASE A CONFERIR)`
    : brl(inp.data.finance.summary.overdue_receivable);
  s8.addTable([
    [{ text: 'Indicador', options: { bold: true, fill: { color: 'F1F5F9' } } }, { text: 'Valor', options: { bold: true, fill: { color: 'F1F5F9' } } }],
    ['Receita líquida', brl(k.revenue)],
    ['(−) CMV', `${brl(k.cost_total)}${k.no_cost_lines > 0 ? ' (parcial)' : ''}`],
    ['(−) Fretes + Taxas', brl(k.shipping_total + k.fees_total)],
    ['(=) Lucro oper. parcial', brl(k.net_profit)],
    ['Impostos (%)', ctx.hasTax ? `${pct(ctx.taxRate!)} (~${brl(ctx.estTaxes)})` : 'Premissa não informada'],
    ['Custo fixo mensal', ctx.hasFixed ? brl(ctx.fixedCost!) : 'Premissa não informada'],
    ['Inadimplência a receber*', overdueTxt],
  ] as any, { x: 0.55, y: 1.38, w: 4.75, fontSize: 9.8, border: { pt: 0.5, color: BORDER } });
  if (ctx.fm.length > 0) {
    s8.addChart(pptx.ChartType.bar, [
      { name: 'Entradas', labels: ctx.fm.map((m) => m.month), values: ctx.fm.map((m) => Number(m.inflows || 0)) },
      { name: 'Saídas', labels: ctx.fm.map((m) => m.month), values: ctx.fm.map((m) => Number(m.outflows || 0)) },
    ], { x: 5.5, y: 1.38, w: 3.95, h: 3.25, barDir: 'col', chartColors: [EMERALD, 'EF4444'], showLegend: true, legendPos: 'b', valAxisNumFmt: 'R$ #,##0' });
  }
  s8.addText('* Inadimplência legada não entra no resultado do período nem como destaque para sócios.', { x: 0.55, y: 4.72, w: 8.9, h: 0.25, fontSize: 8.2, italic: true, color: MUTED });

  // 9. Decisões do Noah
  const s9 = addShell('8. Decisões Sugeridas pelo Noah', 'Ações priorizadas', String(ctx.decTips.length), ctx.noah.decisoes, 9, 'Leia em ordem de prioridade e defina responsável na reunião.');
  if (ctx.decTips.length === 0) {
    s9.addText('Nenhuma recomendação com base conferida atingiu o limiar mínimo neste período.', { x: 0.65, y: 2.0, w: 8.6, h: 0.6, fontSize: 13.5, color: MUTED, align: 'center' });
  } else {
    ctx.decTips.forEach((t, idx) => {
      const y = 1.38 + idx * 0.7;
      s9.addShape(pptx.ShapeType.roundRect, { x: 0.55, y, w: 8.9, h: 0.58, rectRadius: 0.06, fill: { color: idx % 2 === 0 ? 'F8FAFC' : 'FFFFFF' }, line: { color: BORDER, width: 0.75 } });
      s9.addText(`${idx + 1}`, { x: 0.7, y: y + 0.12, w: 0.35, h: 0.35, fontSize: 13, bold: true, color: BRAND_ORANGE });
      s9.addText(t.title, { x: 1.05, y: y + 0.08, w: 6.3, h: 0.24, fontSize: 10.8, bold: true, color: DARK_NAVY });
      s9.addText(t.summary, { x: 1.05, y: y + 0.31, w: 6.3, h: 0.22, fontSize: 8.4, color: MUTED });
      const impTxt = !t.suppressImpact && t.impactMonthly > 0 ? `~${brl(t.impactMonthly)}/mês` : 'Qualidade / Base';
      s9.addText(impTxt, { x: 7.45, y: y + 0.17, w: 1.85, h: 0.25, fontSize: 9.2, bold: true, color: BRAND_BLUE, align: 'right' });
    });
  }

  // 10. Próximos Passos
  const s10 = addShell('9. Próximos Passos', 'Revisão em', '15 dias', ctx.noah.proximos, 10, 'Encerre definindo responsável e data para cada ação.');
  [
    'Conferir base e pendências de dados (estoque negativo, placeholder e itens sem custo).',
    'Validar e atualizar custos fixos, variáveis e imposto em Financeiro > Custos e orçamento.',
    'Executar as 3 principais recomendações priorizadas pelo Noah nesta apresentação.',
    'Reabrir o relatório em 15 dias para comparar evolução de margem, frete e ticket médio.',
  ].forEach((step, idx) => {
    const y = 1.55 + idx * 0.78;
    s10.addShape(pptx.ShapeType.roundRect, { x: 0.55, y, w: 8.9, h: 0.62, rectRadius: 0.07, fill: { color: 'F8FAFC' }, line: { color: BORDER, width: 0.75 } });
    s10.addText(`${idx + 1}`, { x: 0.75, y: y + 0.16, w: 0.4, h: 0.3, fontSize: 13, bold: true, color: BRAND_BLUE });
    s10.addText(step, { x: 1.2, y: y + 0.16, w: 8.0, h: 0.3, fontSize: 12, color: DARK_NAVY });
  });

  await pptx.writeFile({ fileName: `Apresentacao-${inp.audience}-${period.filePart}.pptx` });
}

/**
 * PDF Widescreen 16:9 com EXATAMENTE os mesmos 10 slides do PowerPoint.
 */
export async function generateRelatoriosSlidesPdf(inp: PresentationInput): Promise<void> {
  const period = normalizePeriodBr(inp.periodLabel);
  const branding = await fetchStoreBranding(inp.storeId, inp.storeName);
  const [storeLogo, gestorLogo] = await Promise.all([
    loadCompressedImage(branding.logoUrl, 360, 120, true),
    loadCompressedImage('/assets/gestor-logo-wide-transp.png', 280, 90, true),
  ]);
  const ctx = computeSlideContext(inp);
  const k = ctx.k;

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
  const emerald: [number, number, number] = [16, 185, 129];
  const W = 297;
  const H = 167;

  const drawFooter = (n: number) => {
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
    doc.text(`Período: ${period.label} · n=${k.orders_count} ped. · ${inp.includeLegacy ? 'Base atual + migrado' : 'Base atual'}`, W / 2, H - 7, { align: 'center' });
    doc.text(`Slide ${n} de ${TOTAL_SLIDES}`, W - 14, H - 7, { align: 'right' });
  };

  const drawHeader = (title: string, heroLabel: string, heroValue: string, noah: string) => {
    doc.setFillColor(...blue);
    doc.rect(0, 0, W * 0.75, 2.5, 'F');
    doc.setFillColor(...orange);
    doc.rect(W * 0.75, 0, W * 0.25, 2.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14.5);
    doc.setTextColor(...navy);
    doc.text(title.toUpperCase(), 14, 15);
    doc.setFillColor(240, 249, 255);
    doc.setDrawColor(...blue);
    doc.roundedRect(W - 84, 7, 70, 17, 2, 2, 'FD');
    doc.setFontSize(7);
    doc.setTextColor(...blue);
    doc.text(heroLabel.toUpperCase(), W - 17, 12.5, { align: 'right' });
    doc.setFontSize(13);
    doc.setTextColor(...navy);
    doc.text(heroValue, W - 17, 20.5, { align: 'right' });
    doc.setFillColor(...orange);
    doc.rect(14, 19.5, 1.5, 7, 'F');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.8);
    doc.setTextColor(51, 65, 85);
    doc.text(doc.splitTextToSize(`Noah: ${noah}`, W - 106)[0] || '', 18, 24.5);
  };

  const drawBars = (x: number, y: number, w: number, items: { label: string; value: number }[], color: [number, number, number], fmt: (v: number) => string) => {
    if (items.length === 0) return;
    const maxV = Math.max(...items.map((i) => Math.abs(i.value)), 1);
    const rowH = 11;
    items.forEach((it, idx) => {
      const ry = y + idx * rowH;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(30, 41, 59);
      doc.text(it.label.slice(0, 24), x, ry + 5);
      const bx = x + 48;
      const bwMax = Math.max(10, w - 84);
      const bw = Math.max(it.value !== 0 ? 2 : 0, (Math.abs(it.value) / maxV) * bwMax);
      doc.setFillColor(241, 245, 249);
      doc.roundedRect(bx, ry + 1, bwMax, 5.5, 1, 1, 'F');
      if (bw > 0) {
        doc.setFillColor(...color);
        doc.roundedRect(bx, ry + 1, bw, 5.5, 1, 1, 'F');
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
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
  doc.text(`Público: ${AUDIENCE_LABEL[inp.audience]} · n=${k.orders_count} pedido(s) (${inp.includeLegacy ? 'Base atual + migrado' : 'Base atual'})`, 22, 100);
  if (ctx.isSocios && ctx.hasSuspectBase) {
    doc.setFillColor(69, 10, 10);
    doc.roundedRect(14, 118, W - 28, 14, 2, 2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(254, 202, 202);
    doc.text('AVISO: base contém dados migrados ou placeholder não conferidos — itens suspeitos não entram como fato.', 20, 126.5);
  }

  // Slide 2 — Resumo
  doc.addPage();
  drawHeader('1. Resumo do Período', 'Receita', brl(k.revenue), ctx.noah.resumo);
  drawBars(14, 42, 268, [
    { label: 'Receita', value: k.revenue },
    { label: 'CMV', value: k.cost_total },
    { label: 'Frete', value: k.shipping_total },
    { label: 'Taxas', value: k.fees_total },
    { label: 'Lucro oper. parcial', value: k.net_profit },
  ], blue, brl);
  drawFooter(2);

  // Slide 3 — Canais
  doc.addPage();
  drawHeader('2. Desempenho por Canal', 'Canais ativos', String(inp.data.channels.length), ctx.noah.canais);
  drawBars(14, 42, 268, ctx.chTop.map((c) => ({ label: c.channel, value: Number(c.total || 0) })), blue, brl);
  drawFooter(3);

  // Slide 4 — Pagamentos
  doc.addPage();
  drawHeader('3. Pagamentos e Parcelas', 'Taxas totais', brl(k.fees_total), ctx.noah.pagamentos);
  drawBars(14, 42, 128, ctx.pmTop.map((p) => ({ label: p.method, value: Number(p.total || 0) })), blue, brl);
  drawBars(154, 42, 128, ctx.inst.slice(0, 8).map((i) => ({ label: `${i.installments}×`, value: Number(i.total || 0) })), orange, brl);
  drawFooter(4);

  // Slide 5 — Frete
  doc.addPage();
  drawHeader('4. Frete e Distribuição Regional', 'Frete médio', k.avg_shipping != null ? brl(k.avg_shipping) : '—', ctx.noah.fretes);
  drawBars(14, 42, 268, ctx.regTop.map((r) => ({ label: r.label, value: Number(r.revenue || 0) })), blue, brl);
  drawFooter(5);

  // Slide 6 — Produtos e Estoque
  doc.addPage();
  drawHeader('5. Produtos e Saúde do Estoque', 'SKUs ativos (ABC)', String(inp.data.abc_curve.length), ctx.noah.produtos);
  drawBars(14, 42, 268, inp.data.abc_curve.slice(0, 8).map((p) => ({ label: p.name, value: Number(p.revenue || 0) })), orange, brl);
  if (ctx.hasPlaceholderStock) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(154, 52, 18);
    doc.text('AVISO: valor em estoque desproporcional ao faturamento — conferir saldo-placeholder antes de decidir.', 14, 142);
  }
  drawFooter(6);

  // Slide 7 — Clientes e RFV
  doc.addPage();
  drawHeader('6. Clientes e Retenção (RFV)', 'Valor por cliente (LTV)', brl(ctx.cm.ltv_avg), ctx.noah.clientes);
  drawBars(14, 42, 268, [
    { label: 'Recompra 30 dias', value: ctx.cm.repurchase_30_pct },
    { label: 'Recompra 60 dias', value: ctx.cm.repurchase_60_pct },
    { label: 'Recompra 90 dias', value: ctx.cm.repurchase_90_pct },
  ], emerald, pct);
  drawFooter(7);

  // Slide 8 — DRE e Caixa (herói = resultado do período)
  doc.addPage();
  const heroDreValPdf = ctx.estOpResult != null ? brl(ctx.estOpResult) : brl(k.net_profit);
  const heroDreLblPdf = ctx.estOpResult != null ? 'Resultado oper. est.' : 'Lucro oper. parcial';
  drawHeader('7. Resultado (DRE) e Caixa', heroDreLblPdf, heroDreValPdf, ctx.noah.dre);
  const lines: [string, string][] = [
    ['Receita líquida', brl(k.revenue)],
    ['(−) CMV', `${brl(k.cost_total)}${k.no_cost_lines > 0 ? ' (parcial)' : ''}`],
    ['(−) Fretes + Taxas', brl(k.shipping_total + k.fees_total)],
    ['(=) Lucro operacional parcial', brl(k.net_profit)],
    ['Impostos (%)', ctx.hasTax ? `${pct(ctx.taxRate!)} (~${brl(ctx.estTaxes)})` : 'Premissa não informada'],
    ['Custo fixo mensal', ctx.hasFixed ? brl(ctx.fixedCost!) : 'Premissa não informada'],
    ['Inadimplência a receber*', ctx.hasSuspectBase ? `${brl(inp.data.finance.summary.overdue_receivable)} (BASE A CONFERIR)` : brl(inp.data.finance.summary.overdue_receivable)],
  ];
  lines.forEach(([l, v], i) => {
    const ry = 42 + i * 12;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);
    doc.text(l, 16, ry);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...navy);
    doc.text(v, 145, ry, { align: 'right' });
  });
  drawBars(160, 42, 122, ctx.fm.map((m) => ({ label: m.month, value: Number(m.inflows || 0) - Number(m.outflows || 0) })), emerald, brl);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.8);
  doc.setTextColor(...muted);
  doc.text('* Inadimplência legada não entra no resultado do período nem como destaque para sócios.', 16, 138);
  drawFooter(8);

  // Slide 9 — Decisões
  doc.addPage();
  drawHeader('8. Decisões Sugeridas pelo Noah', 'Ações priorizadas', String(ctx.decTips.length), ctx.noah.decisoes);
  ctx.decTips.forEach((t, idx) => {
    const ry = 38 + idx * 20;
    doc.setFillColor(idx % 2 === 0 ? 248 : 255, idx % 2 === 0 ? 250 : 255, idx % 2 === 0 ? 252 : 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(14, ry, W - 28, 15, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...orange);
    doc.text(`${idx + 1}.`, 18, ry + 6.5);
    doc.setTextColor(...navy);
    doc.text(doc.splitTextToSize(t.title, 190)[0] || '', 26, ry + 6.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...muted);
    doc.text(doc.splitTextToSize(t.summary, 190)[0] || '', 26, ry + 11.5);
    const imp = !t.suppressImpact && t.impactMonthly > 0 ? `~${brl(t.impactMonthly)}/mês` : 'Qualidade de dado';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...blue);
    doc.text(imp, W - 18, ry + 8.5, { align: 'right' });
  });
  drawFooter(9);

  // Slide 10 — Próximos Passos
  doc.addPage();
  drawHeader('9. Próximos Passos', 'Revisão em', '15 dias', ctx.noah.proximos);
  [
    'Conferir base e pendências de dados (estoque negativo, placeholder e itens sem custo).',
    'Validar custos fixos, variáveis e imposto em Financeiro > Custos e orçamento.',
    'Executar as 3 principais recomendações priorizadas pelo Noah nesta apresentação.',
    'Reabrir o relatório em 15 dias para comparar evolução de margem, frete e ticket médio.',
  ].forEach((st, idx) => {
    const ry = 42 + idx * 21;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(14, ry, W - 28, 15, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...blue);
    doc.text(`${idx + 1}.`, 19, ry + 9.2);
    doc.setTextColor(...navy);
    doc.text(st, 28, ry + 9.2);
  });
  drawFooter(10);

  doc.save(`Apresentacao-${inp.audience}-${period.filePart}.pdf`);
}
