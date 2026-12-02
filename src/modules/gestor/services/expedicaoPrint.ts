import { cityUf } from './expedicao';
import type { ExpRow } from './expedicao';

export type PrintDoc = 'consolidated' | 'orders';
export type PrintPaper = 'a4' | 'thermal';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v: unknown): string => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c] ?? c);

const shipLabel = (r: ExpRow): string => {
  if (r.kind === 'counter') return 'Balcão';
  if (r.kind === 'pickup') return 'Retirada na loja';
  return r.shipping_provider || r.shipping_service || 'Envio';
};

const css = (paper: PrintPaper): string => {
  const thermal = paper === 'thermal';
  return `
    @page { size: ${thermal ? '80mm auto' : 'A4'}; margin: ${thermal ? '3mm' : '12mm'}; }
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #000; font-size: ${thermal ? '11px' : '13px'}; ${thermal ? 'width: 72mm;' : ''} margin: 0; }
    h1 { font-size: ${thermal ? '14px' : '20px'}; margin: 0 0 4px; }
    h2 { font-size: ${thermal ? '13px' : '17px'}; margin: 0 0 4px; }
    p { margin: 2px 0; }
    .muted { color: #444; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th, td { text-align: left; padding: ${thermal ? '2px 2px' : '5px 6px'}; border-bottom: 1px solid #999; vertical-align: top; }
    th.q, td.q { width: ${thermal ? '10mm' : '18mm'}; text-align: right; font-weight: bold; }
    .o { page-break-after: always; padding-bottom: 6px; }
    .o:last-child { page-break-after: auto; }
    .note { margin-top: 6px; padding: 4px 6px; border: 1px dashed #000; }
  `;
};

const wrap = (title: string, paper: PrintPaper, body: string): string =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css(paper)}</style></head><body>${body}</body></html>`;

function consolidated(rows: ExpRow[], paper: PrintPaper): string {
  const map = new Map<string, { sku: string; name: string; qty: number; orders: Set<string> }>();
  for (const r of rows) {
    for (const i of r.items) {
      const key = String(i.sku || i.name || '').toLowerCase();
      const cur = map.get(key) ?? { sku: String(i.sku || ''), name: String(i.name || ''), qty: 0, orders: new Set<string>() };
      cur.qty += Number(i.qty || 0);
      cur.orders.add(String(r.number));
      map.set(key, cur);
    }
  }
  const list = [...map.values()].sort((a, b) => (a.sku || a.name).localeCompare(b.sku || b.name, 'pt-BR'));
  const units = list.reduce((s, x) => s + x.qty, 0);
  const lines = list
    .map((x) => `<tr><td class="q">${x.qty}x</td><td>${esc(x.sku)}</td><td>${esc(x.name)}</td><td>${[...x.orders].map((n) => '#' + esc(n)).join(', ')}</td></tr>`)
    .join('');
  const body = `
    <h1>Lista de separação</h1>
    <p class="muted">${rows.length} pedido(s) · ${units} unidade(s) · ${esc(new Date().toLocaleString('pt-BR'))}</p>
    <table><thead><tr><th class="q">Qtd</th><th>SKU</th><th>Produto</th><th>Pedidos</th></tr></thead><tbody>${lines}</tbody></table>`;
  return wrap('Lista de separação', paper, body);
}

function individual(rows: ExpRow[], paper: PrintPaper): string {
  const body = rows
    .map((r) => {
      const dest = r.kind === 'shipping' ? cityUf(r.address) : '';
      const items = r.items
        .map((i) => `<tr><td class="q">${Number(i.qty || 0)}x</td><td>${esc(i.sku)}</td><td>${esc(i.name)}</td></tr>`)
        .join('');
      return `<section class="o">
        <h2>Pedido #${esc(r.number)}</h2>
        <p><b>Cliente:</b> ${esc(r.customer_name || '-')}</p>
        ${dest ? `<p><b>Destino:</b> ${esc(dest)}</p>` : ''}
        <p><b>Entrega:</b> ${esc(shipLabel(r))}</p>
        <table><thead><tr><th class="q">Qtd</th><th>SKU</th><th>Produto</th></tr></thead><tbody>${items}</tbody></table>
        ${r.internal_note ? `<div class="note"><b>Obs.:</b> ${esc(r.internal_note)}</div>` : ''}
      </section>`;
    })
    .join('');
  return wrap('Pedidos', paper, body);
}

export function buildPrintHtml(rows: ExpRow[], doc: PrintDoc, paper: PrintPaper): string {
  return doc === 'consolidated' ? consolidated(rows, paper) : individual(rows, paper);
}