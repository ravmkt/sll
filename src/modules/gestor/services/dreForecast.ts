import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export const MONTH_LABELS = [
  'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
  'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez',
];

export interface DreForecastMonthRow {
  month: number;
  label: string;
  prev_receita: number;
  prev_impostos_pct: number;
  prev_cmv_pct: number;
  prev_frete_taxas_pct: number;
  prev_despesas_fixas: number;
  real_receita: number;
  real_orders: number;
  real_saidas: number;
}

export async function loadAnnualDreForecast(
  storeId: string,
  year: number,
  includeLegacy: boolean,
  defaults: {
    receitaBase: number;
    impostosPct: number;
    cmvPct: number;
    freteTaxasPct: number;
    despesasFixas: number;
  },
): Promise<{ rows: DreForecastMonthRow[]; hasSavedRows: boolean }> {
  const startIso = `${year}-01-01T00:00:00-03:00`;
  const endIso = `${year + 1}-01-01T00:00:00-03:00`;
  const startDate = `${year}-01-01`;
  const endDate = `${year + 1}-01-01`;

  const [fcRes, ordRes, payRes] = await Promise.all([
    sb
      .from('gestor_fin_dre_forecast')
      .select('*')
      .eq('store_id', storeId)
      .eq('year', year),
    sb
      .from('orders')
      .select('total, channel, canceled_at, status, created_at')
      .eq('store_id', storeId)
      .gte('created_at', startIso)
      .lt('created_at', endIso),
    sb
      .from('gestor_fin_lancamentos')
      .select('tipo, valor_documento, valor_pago, situacao, data_vencimento')
      .eq('store_id', storeId)
      .in('tipo', ['pagar', 'saida', 'debito', 'd'])
      .gte('data_vencimento', startDate)
      .lt('data_vencimento', endDate),
  ]);

  if (fcRes.error) throw new Error(fcRes.error.message);
  if (ordRes.error) throw new Error(ordRes.error.message);
  if (payRes.error) throw new Error(payRes.error.message);

  const savedByMonth = new Map<number, any>();
  for (const r of fcRes.data ?? []) {
    savedByMonth.set(Number(r.month), r);
  }

  const realRevByMonth = new Array(13).fill(0);
  const realOrdByMonth = new Array(13).fill(0);
  for (const o of ordRes.data ?? []) {
    if (o.canceled_at) continue;
    const st = String(o.status || '').toLowerCase();
    if (st === 'canceled' || st === 'cancelled') continue;
    const ch = String(o.channel || '').trim().toLowerCase();
    if (!includeLegacy && (ch === 'bling' || ch === 'legado')) continue;
    const d = new Date(o.created_at);
    if (Number.isNaN(d.getTime())) continue;
    const m = d.getMonth() + 1;
    if (m >= 1 && m <= 12) {
      realRevByMonth[m] += Number(o.total || 0);
      realOrdByMonth[m] += 1;
    }
  }

  const realOutByMonth = new Array(13).fill(0);
  for (const p of payRes.data ?? []) {
    const sit = String(p.situacao || '').toLowerCase();
    if (['cancelado', 'cancelada', 'canceled', 'excluido'].includes(sit)) continue;
    const parts = String(p.data_vencimento || '').split('-');
    const m = Number(parts[1] || 0);
    if (m >= 1 && m <= 12) {
      const val = Number(p.valor_pago || 0) > 0 ? Number(p.valor_pago) : Number(p.valor_documento || 0);
      realOutByMonth[m] += val;
    }
  }

  const rows: DreForecastMonthRow[] = MONTH_LABELS.map((label, idx) => {
    const month = idx + 1;
    const saved = savedByMonth.get(month);
    return {
      month,
      label,
      prev_receita: saved ? Number(saved.prev_receita || 0) : Math.round(defaults.receitaBase * 100) / 100,
      prev_impostos_pct: saved ? Number(saved.prev_impostos_pct || 0) : Math.round(defaults.impostosPct * 10) / 10,
      prev_cmv_pct: saved ? Number(saved.prev_cmv_pct || 0) : Math.round(defaults.cmvPct * 10) / 10,
      prev_frete_taxas_pct: saved ? Number(saved.prev_frete_taxas_pct || 0) : Math.round(defaults.freteTaxasPct * 10) / 10,
      prev_despesas_fixas: saved ? Number(saved.prev_despesas_fixas || 0) : Math.round(defaults.despesasFixas * 100) / 100,
      real_receita: realRevByMonth[month],
      real_orders: realOrdByMonth[month],
      real_saidas: realOutByMonth[month],
    };
  });

  return { rows, hasSavedRows: savedByMonth.size > 0 };
}

export async function saveAnnualDreForecast(
  storeId: string,
  year: number,
  rows: DreForecastMonthRow[],
): Promise<void> {
  const payload = rows.map((r) => ({
    store_id: storeId,
    year,
    month: r.month,
    prev_receita: Math.max(0, Number(r.prev_receita || 0)),
    prev_impostos_pct: Math.max(0, Number(r.prev_impostos_pct || 0)),
    prev_cmv_pct: Math.max(0, Number(r.prev_cmv_pct || 0)),
    prev_frete_taxas_pct: Math.max(0, Number(r.prev_frete_taxas_pct || 0)),
    prev_despesas_fixas: Math.max(0, Number(r.prev_despesas_fixas || 0)),
    updated_at: new Date().toISOString(),
  }));

  const { error } = await sb
    .from('gestor_fin_dre_forecast')
    .upsert(payload, { onConflict: 'store_id,year,month' });

  if (error) throw new Error(error.message);
}
