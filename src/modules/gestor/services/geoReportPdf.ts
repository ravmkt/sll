import { supabase } from '@/lib/supabase';
import type { GeoShippingRow } from './relatorios';
import { normalizeCityKey, type GeoPaymentsBundle } from './relatorios';

const sb: any = supabase;

const brl = (v: number) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const pct = (v: number) =>
  `${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const UF_NAMES: Record<string, string> = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia',
  CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás',
  MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais',
  PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí',
  RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul',
  RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo',
  SE: 'Sergipe', TO: 'Tocantins',
};

const FIVE_REGIONS = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'];

function renderHorizontalBarSvg(
  items: { label: string; value: number }[],
  color: string,
  formatVal: (v: number) => string,
): string {
  const sorted = [...items].sort((a, b) => b.value - a.value);
  if (sorted.length === 0) {
    return `<p style="font-size:11px;color:#64748b;margin:8px 0;">Sem dados no período.</p>`;
  }
  const maxVal = Math.max(...sorted.map((i) => i.value), 1);
  const rowH = 26;
  const height = sorted.length * rowH + 10;
  const labelW = 140;
  const barMaxW = 360;
  const valW = 100;
  const totalW = labelW + barMaxW + valW + 20;

  const bars = sorted
    .map((item, idx) => {
      const y = idx * rowH + 6;
      const w = Math.max(item.value > 0 ? 4 : 0, (item.value / maxVal) * barMaxW);
      const shortLbl = item.label.length > 22 ? `${item.label.slice(0, 21)}…` : item.label;
      return `
        <text x="${labelW - 8}" y="${y + 13}" text-anchor="end" font-size="10.5" fill="#1e293b" font-weight="600">${esc(shortLbl)}</text>
        <rect x="${labelW}" y="${y + 2}" width="${barMaxW}" height="15" rx="4" fill="#f1f5f9" />
        <rect x="${labelW}" y="${y + 2}" width="${w.toFixed(1)}" height="15" rx="4" fill="${color}" />
        <text x="${labelW + barMaxW + 8}" y="${y + 13}" text-anchor="start" font-size="10.5" fill="#0f172a" font-weight="700">${esc(formatVal(item.value))}</text>
      `;
    })
    .join('');

  return `<svg viewBox="0 0 ${totalW} ${height}" width="100%" style="max-height:${Math.min(height + 10, 320)}px;display:block;" xmlns="http://www.w3.org/2000/svg">${bars}</svg>`;
}

function buildSectionTable(
  title: string,
  unitLabel: string,
  rows: {
    displayName: string;
    orders: number;
    revenue: number;
    avg_ticket: number;
    shipping_total: number;
    avg_shipping: number | null;
    shipping_pct: number;
    paymentText: string;
  }[],
  totalAllRev: number,
): string {
  const sorted = [...rows].sort((a, b) => b.revenue - a.revenue);
  const trs = sorted
    .map((r, i) => {
      const share = totalAllRev > 0 ? (r.revenue / totalAllRev) * 100 : 0;
      return `
        <tr>
          <td class="idx">${i + 1}</td>
          <td class="name">${esc(r.displayName)}</td>
          <td class="num">${r.orders}</td>
          <td class="num muted">${esc(pct(share))}</td>
          <td class="num bold">${esc(brl(r.revenue))}</td>
          <td class="num">${esc(brl(r.avg_ticket))}</td>
          <td class="num">${esc(brl(r.shipping_total))}</td>
          <td class="num">${r.avg_shipping != null ? esc(brl(r.avg_shipping)) : '—'}</td>
          <td class="num">${esc(pct(r.shipping_pct))}</td>
          <td class="pay">${esc(r.paymentText || '—')}</td>
        </tr>`;
    })
    .join('');

  return `
    <section class="section">
      <h2>${esc(title)}</h2>
      <table>
        <thead>
          <tr>
            <th class="idx">#</th>
            <th>${esc(unitLabel)}</th>
            <th class="num">Pedidos</th>
            <th class="num">% Rec.</th>
            <th class="num">Receita</th>
            <th class="num">Ticket Méd.</th>
            <th class="num">Frete Tot.</th>
            <th class="num">Frete Méd.</th>
            <th class="num">% Frete</th>
            <th>Pagamentos</th>
          </tr>
        </thead>
        <tbody>
          ${trs || '<tr><td colspan="10" style="text-align:center;color:#64748b;padding:12px;">Sem registros.</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

export async function generateFullGeoReportPdf(params: {
  storeId: string;
  scopeLine: string;
  periodLabel: string;
  byRegion: GeoShippingRow[];
  byState: GeoShippingRow[];
  byCity: GeoShippingRow[];
  geoPayments: GeoPaymentsBundle;
  avgShippingFallback: number | null;
}): Promise<void> {
  const {
    storeId,
    scopeLine,
    periodLabel,
    byRegion,
    byState,
    byCity,
    geoPayments,
    avgShippingFallback,
  } = params;

  // Buscar nome e logotipo da loja do usuário
  let storeName = 'Minha Loja';
  let storeLogoUrl = '';
  try {
    const { data: storeRow } = await sb
      .from('stores')
      .select('name, logo_url, brand_logo_url, settings')
      .eq('id', storeId)
      .maybeSingle();
    if (storeRow) {
      storeName = String(storeRow.name || storeName);
      storeLogoUrl = String(
        storeRow.logo_url ||
          storeRow.brand_logo_url ||
          storeRow.settings?.logo_url ||
          '',
      ).trim();
    }
  } catch {
    // segue sem bloquear o PDF caso alguma coluna não exista
  }

  // Tentar capturar o logo do Gestor já carregado na tela (ex.: sidebar/header)
  let gestorLogoUrl = '';
  const domLogo = Array.from(document.querySelectorAll('img')).find((img) => {
    const src = (img.getAttribute('src') || '').toLowerCase();
    const alt = (img.getAttribute('alt') || '').toLowerCase();
    return src.includes('gestor') || alt.includes('gestor') || src.includes('sll-logo');
  });
  if (domLogo) {
    gestorLogoUrl = domLogo.src;
  }

  const totalRev = byState.reduce((a, b) => a + Number(b.revenue || 0), 0);
  const totalOrders = byState.reduce((a, b) => a + Number(b.orders || 0), 0);
  const totalShip = byState.reduce((a, b) => a + Number(b.shipping_total || 0), 0);
  const totalWithShip = byState.reduce((a, b) => a + Number(b.orders_with_shipping || 0), 0);
  const avgTicket = totalOrders > 0 ? totalRev / totalOrders : 0;
  const avgShip = totalWithShip > 0 ? totalShip / totalWithShip : avgShippingFallback ?? 0;

  // Garantir as 5 regiões
  const regionMap = new Map(byRegion.map((r) => [r.label, r]));
  const allRegions: GeoShippingRow[] = [
    ...FIVE_REGIONS.map(
      (name) =>
        regionMap.get(name) ?? {
          label: name,
          orders: 0,
          orders_with_shipping: 0,
          revenue: 0,
          shipping_total: 0,
          avg_shipping: 0,
          shipping_pct: 0,
          avg_ticket: 0,
        },
    ),
    ...byRegion.filter((r) => !FIVE_REGIONS.includes(r.label)),
  ];

  const regionRows = allRegions.map((r) => {
    const isNI = !r.label || r.label === 'NI' || r.label.toLowerCase() === 'não informado';
    const pay = geoPayments.by_region[isNI ? 'Não informado' : r.label];
    return {
      displayName: isNI ? 'Não informado' : r.label,
      orders: Number(r.orders || 0),
      revenue: Number(r.revenue || 0),
      avg_ticket: Number(r.avg_ticket || 0),
      shipping_total: Number(r.shipping_total || 0),
      avg_shipping: r.avg_shipping != null ? Number(r.avg_shipping) : null,
      shipping_pct: Number(r.shipping_pct || 0),
      paymentText: pay ? pay.breakdown || pay.top_method : '—',
    };
  });

  const stateRows = byState.map((s) => {
    const isNI = !s.label || s.label === 'NI';
    const pay = geoPayments.by_state[s.label];
    return {
      displayName: isNI ? 'Não informado' : `${s.label} — ${UF_NAMES[s.label] || s.label}`,
      orders: Number(s.orders || 0),
      revenue: Number(s.revenue || 0),
      avg_ticket: Number(s.avg_ticket || 0),
      shipping_total: Number(s.shipping_total || 0),
      avg_shipping: s.avg_shipping != null ? Number(s.avg_shipping) : null,
      shipping_pct: Number(s.shipping_pct || 0),
      paymentText: pay ? pay.breakdown || pay.top_method : '—',
    };
  });

  const cityRows = byCity.map((c) => {
    const isNI = !c.label || c.label === 'NI' || c.label.toLowerCase() === 'não informado';
    const pay = geoPayments.by_city[isNI ? 'nao informado' : normalizeCityKey(c.label)];
    return {
      displayName: isNI ? 'Não informado' : c.label,
      orders: Number(c.orders || 0),
      revenue: Number(c.revenue || 0),
      avg_ticket: Number(c.avg_ticket || 0),
      shipping_total: Number(c.shipping_total || 0),
      avg_shipping: c.avg_shipping != null ? Number(c.avg_shipping) : null,
      shipping_pct: Number(c.shipping_pct || 0),
      paymentText: pay ? pay.breakdown || pay.top_method : '—',
    };
  });

  const regionRevChart = renderHorizontalBarSvg(
    allRegions
      .filter((r) => FIVE_REGIONS.includes(r.label))
      .map((r) => ({ label: r.label, value: Number(r.revenue || 0) })),
    '#0284c7',
    brl,
  );

  const regionShipChart = renderHorizontalBarSvg(
    allRegions
      .filter((r) => FIVE_REGIONS.includes(r.label))
      .map((r) => ({ label: r.label, value: Number(r.avg_shipping || 0) })),
    '#10b981',
    brl,
  );

  const stateRevChart = renderHorizontalBarSvg(
    stateRows.slice(0, 10).map((r) => ({ label: r.displayName, value: r.revenue })),
    '#0284c7',
    brl,
  );

  const cityRevChart = renderHorizontalBarSvg(
    cityRows.slice(0, 10).map((r) => ({ label: r.displayName, value: r.revenue })),
    '#6366f1',
    brl,
  );

  const gestorBrandHtml = gestorLogoUrl
    ? `<img src="${esc(gestorLogoUrl)}" alt="Gestor" class="logo-img" />`
    : `<div class="brand-fallback">GESTOR <span style="color:#0284c7;">SLL</span></div>`;

  const storeBrandHtml = storeLogoUrl
    ? `<img src="${esc(storeLogoUrl)}" alt="${esc(storeName)}" class="logo-img" />`
    : `<div class="brand-fallback">${esc(storeName)}</div>`;

  const win = window.open('', '_blank', 'width=1100,height=850');
  if (!win) {
    throw new Error('Não foi possível abrir a janela do PDF. Verifique o bloqueador de pop-ups.');
  }

  const generatedAt = new Date().toLocaleString('pt-BR');

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Relatório Geográfico Completo — ${esc(storeName)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 16px;
      font-size: 11px;
      line-height: 1.4;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 2px solid #0284c7;
      padding-bottom: 12px;
      margin-bottom: 16px;
      gap: 16px;
    }
    .logo-img { max-height: 38px; max-width: 170px; object-fit: contain; }
    .brand-fallback { font-size: 16px; font-weight: 800; letter-spacing: 0.03em; color: #0f172a; }
    .header-center { text-align: center; flex: 1; }
    .header-center h1 { font-size: 15px; margin: 0 0 3px 0; font-weight: 800; text-transform: uppercase; }
    .header-center p { margin: 0; font-size: 10px; color: #475569; }
    .scope-bar {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 7px 10px;
      font-size: 9.5px;
      color: #475569;
      margin-bottom: 14px;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin-bottom: 16px;
    }
    .kpi-card {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 10px 12px;
      background: #ffffff;
    }
    .kpi-card .lbl { font-size: 9.5px; font-weight: 700; text-transform: uppercase; color: #64748b; }
    .kpi-card .val { font-size: 17px; font-weight: 800; color: #0f172a; margin-top: 3px; }
    .kpi-card .sub { font-size: 9.5px; color: #64748b; margin-top: 2px; }
    .charts-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 16px;
      break-inside: avoid;
    }
    .chart-box {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 10px 12px;
      break-inside: avoid;
    }
    .chart-box h3 {
      margin: 0 0 8px 0;
      font-size: 10.5px;
      font-weight: 800;
      text-transform: uppercase;
      color: #0f172a;
    }
    .section { margin-top: 16px; break-inside: avoid; }
    .section h2 {
      font-size: 12px;
      font-weight: 800;
      text-transform: uppercase;
      color: #0284c7;
      margin: 0 0 6px 0;
      border-left: 3px solid #0284c7;
      padding-left: 7px;
    }
    table { width: 100%; border-collapse: collapse; font-size: 9.5px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 5px 4px; text-align: left; vertical-align: top; }
    th {
      background: #f1f5f9;
      font-size: 8.5px;
      font-weight: 800;
      text-transform: uppercase;
      color: #475569;
    }
    .idx { width: 22px; color: #94a3b8; }
    .name { font-weight: 700; color: #0f172a; }
    .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .bold { font-weight: 800; }
    .muted { color: #64748b; }
    .pay { font-size: 8.5px; color: #334155; }
    .footer {
      margin-top: 18px;
      padding-top: 8px;
      border-top: 1px solid #e2e8f0;
      font-size: 9px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
    @media print {
      body { padding: 0; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="no-print" style="background:#e0f2fe;border:1px solid #7dd3fc;color:#0c4a6e;padding:8px 12px;border-radius:8px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;">
    <span>No diálogo abaixo, selecione <strong>"Salvar como PDF"</strong> para baixar o arquivo (ou escolha uma impressora para imprimir).</span>
    <button onclick="window.print()" style="background:#0284c7;color:#fff;border:none;border-radius:6px;padding:6px 12px;font-weight:700;cursor:pointer;">Salvar PDF / Imprimir</button>
  </div>

  <header class="header">
    <div>${gestorBrandHtml}</div>
    <div class="header-center">
      <h1>Relatório Geográfico Completo</h1>
      <p>${esc(storeName)} · Período: ${esc(periodLabel)}</p>
    </div>
    <div style="text-align:right;">${storeBrandHtml}</div>
  </header>

  <div class="scope-bar">${esc(scopeLine)}</div>

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="lbl">Pedidos Válidos</div>
      <div class="val">${totalOrders}</div>
      <div class="sub">${regionRows.filter((r) => r.orders > 0).length} regiões · ${stateRows.filter((s) => !s.displayName.startsWith('Não informado')).length} UFs · ${cityRows.filter((c) => c.displayName !== 'Não informado').length} cidades</div>
    </div>
    <div class="kpi-card">
      <div class="lbl">Receita Total</div>
      <div class="val">${esc(brl(totalRev))}</div>
      <div class="sub">Pagamento líder: ${esc(geoPayments.geral?.top_method || '—')}</div>
    </div>
    <div class="kpi-card">
      <div class="lbl">Ticket Médio</div>
      <div class="val">${esc(brl(avgTicket))}</div>
      <div class="sub">Por pedido válido</div>
    </div>
    <div class="kpi-card">
      <div class="lbl">Frete Cobrado</div>
      <div class="val">${esc(brl(totalShip))}</div>
      <div class="sub">Médio: ${esc(brl(avgShip))} · ${totalRev > 0 ? esc(pct((totalShip / totalRev) * 100)) : '0%'} da rec.</div>
    </div>
  </div>

  <div class="charts-grid">
    <div class="chart-box">
      <h3>Receita por Região (maior → menor)</h3>
      ${regionRevChart}
    </div>
    <div class="chart-box">
      <h3>Frete Médio por Região (maior → menor)</h3>
      ${regionShipChart}
    </div>
  </div>

  <div class="charts-grid">
    <div class="chart-box">
      <h3>Receita por Estado — UF (maiores)</h3>
      ${stateRevChart}
    </div>
    <div class="chart-box">
      <h3>Receita por Cidade (maiores)</h3>
      ${cityRevChart}
    </div>
  </div>

  ${buildSectionTable('1. Detalhamento por Região (5 Regiões)', 'Região', regionRows, totalRev)}
  ${buildSectionTable('2. Detalhamento por Estado (UF)', 'Estado (UF)', stateRows, totalRev)}
  ${buildSectionTable('3. Detalhamento por Cidade', 'Cidade', cityRows, totalRev)}

  <footer class="footer">
    <span>${esc(storeName)} · Gerado via Gestor SLL</span>
    <span>Gerado em ${esc(generatedAt)}</span>
  </footer>

  <script>
    window.onload = function () {
      setTimeout(function () { window.print(); }, 400);
    };
  </script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}
