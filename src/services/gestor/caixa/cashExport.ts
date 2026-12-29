import type { CashMovement, CashSession, CashSessionSummary } from '../../../types/cashControl';
import { formatBRLFromCents, formatDateTimeSP, MOVEMENT_TYPE_LABELS, PAYMENT_METHOD_LABELS } from './cashFormat';

export function buildMovementsCsv(movements: CashMovement[]): string {
  const header = [
    'Data/Hora',
    'Tipo',
    'Direcao',
    'Descricao',
    'Forma de Pagamento',
    'Valor (R$)',
    'Pedido',
    'Operador',
    'ID Movimento',
  ];

  const escape = (val: unknown) => {
    const str = String(val ?? '');
    if (/[;"\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = movements.map((m) => {
    const signedCents = m.direction === 'out' ? -Math.abs(m.amount_cents) : Math.abs(m.amount_cents);
    return [
      formatDateTimeSP(m.created_at),
      MOVEMENT_TYPE_LABELS[m.type] ?? m.type,
      m.direction === 'in' ? 'Entrada' : 'Saída',
      m.description,
      PAYMENT_METHOD_LABELS[m.payment_method] ?? m.payment_method,
      (signedCents / 100).toFixed(2).replace('.', ','),
      m.order_id ?? '',
      m.created_by,
      m.id,
    ]
      .map(escape)
      .join(';');
  });

  return '\uFEFF' + [header.map(escape).join(';'), ...rows].join('\n');
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function openSessionClosingPrintWindow(params: {
  storeName: string;
  registerName: string;
  session: CashSession;
  summary: CashSessionSummary;
}): void {
  const { storeName, registerName, session, summary } = params;
  const settlementRows = summary.settlements
    .map(
      (st) => `
      <tr>
        <td style="padding:8px;border:1px solid rgb(203, 213, 225);">${PAYMENT_METHOD_LABELS[st.payment_method] ?? st.payment_method}</td>
        <td style="padding:8px;border:1px solid rgb(203, 213, 225);text-align:right;">${formatBRLFromCents(st.expected_cents)}</td>
        <td style="padding:8px;border:1px solid rgb(203, 213, 225);text-align:right;">${formatBRLFromCents(st.counted_cents)}</td>
        <td style="padding:8px;border:1px solid rgb(203, 213, 225);text-align:right;">${formatBRLFromCents(st.difference_cents)}</td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
  <html lang="pt-BR">
    <head>
      <meta charset="utf-8" />
      <title>Fechamento de Caixa — ${storeName}</title>
      <style>
        body { font-family: system-ui, -apple-system, sans-serif; color: rgb(15, 23, 42); padding: 28px; }
        h1 { font-size: 20px; margin: 0 0 6px; }
        .meta { color: rgb(71, 85, 105); font-size: 13px; margin-bottom: 20px; }
        .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 20px; }
        .box { border: 1px solid rgb(203, 213, 225); border-radius: 8px; padding: 12px; }
        .box-label { font-size: 12px; color: rgb(100, 116, 139); }
        .box-val { font-size: 16px; font-weight: 700; margin-top: 4px; }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
        th { background: rgb(241, 245, 249); text-align: left; padding: 8px; border: 1px solid rgb(203, 213, 225); }
        .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 36px; margin-top: 48px; }
        .sig-line { border-top: 1px solid rgb(51, 65, 85); padding-top: 6px; font-size: 12px; color: rgb(51, 65, 85); text-align: center; }
      </style>
    </head>
    <body>
      <h1>Comprovante de Fechamento de Caixa</h1>
      <div class="meta">
        Loja: <strong>${storeName}</strong> · Caixa: <strong>${registerName}</strong> · Sessão: <code>${session.id}</code><br/>
        Abertura: ${formatDateTimeSP(session.opened_at)} · Fechamento: ${formatDateTimeSP(session.closed_at)}
      </div>
      <div class="grid">
        <div class="box"><div class="box-label">Fundo de abertura</div><div class="box-val">${formatBRLFromCents(session.opening_cents)}</div></div>
        <div class="box"><div class="box-label">Entradas / Saídas</div><div class="box-val">${formatBRLFromCents(summary.total_in_cents)} / ${formatBRLFromCents(summary.total_out_cents)}</div></div>
        <div class="box"><div class="box-label">Divergência total</div><div class="box-val">${formatBRLFromCents(session.difference_cents ?? 0)}</div></div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Forma de pagamento</th>
            <th style="text-align:right;">Esperado</th>
            <th style="text-align:right;">Contado</th>
            <th style="text-align:right;">Divergência</th>
          </tr>
        </thead>
        <tbody>${settlementRows || '<tr><td colspan="4" style="padding:8px;border:1px solid rgb(203, 213, 225);">Sem conferências registradas.</td></tr>'}</tbody>
      </table>
      ${session.difference_reason ? `<p style="margin-top:16px;font-size:13px;"><strong>Justificativa:</strong> ${session.difference_reason}</p>` : ''}
      <div class="sigs">
        <div class="sig-line">Assinatura do Operador</div>
        <div class="sig-line">Assinatura do Supervisor / Conferente</div>
      </div>
    </body>
  </html>`;

  const win = window.open('', '_blank', 'width=840,height=680');
  if (win) {
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
  }
}
