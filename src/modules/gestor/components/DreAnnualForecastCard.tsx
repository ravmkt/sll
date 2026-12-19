import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, FileSpreadsheet, Loader2, Printer, Save } from 'lucide-react';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { BaseBadge } from './BaseBadge';
import {
  exportWorkbookWithScope,
  formatScopeLine,
  printElementPdf,
  type ExportScopeMeta,
} from '../services/relatoriosExport';
import {
  loadAnnualDreForecast,
  saveAnnualDreForecast,
  type DreForecastMonthRow,
} from '../services/dreForecast';

const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (v: number) => `${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

export function DreAnnualForecastCard({
  storeId,
  includeLegacy,
  scopeBase,
  defaults,
  cardCls,
}: {
  storeId: string;
  includeLegacy: boolean;
  scopeBase: Omit<ExportScopeMeta, 'tabela' | 'totalRegistros'>;
  defaults: {
    receitaBase: number;
    impostosPct: number;
    cmvPct: number;
    freteTaxasPct: number;
    despesasFixas: number;
  };
  cardCls: string;
}) {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState<number>(currentYear);
  const [rows, setRows] = useState<DreForecastMonthRow[]>([]);
  const [hasSaved, setHasSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) return;
    setLoading(true);
    try {
      const res = await loadAnnualDreForecast(storeId, year, includeLegacy, defaults);
      const nextRows =
        includeLegacy && !res.hasSavedRows
          ? res.rows.map((r) => ({
              ...r,
              prev_receita: 0,
              prev_despesas_fixas: 0,
            }))
          : res.rows;
      setRows(nextRows);
      setHasSaved(res.hasSavedRows);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar previsibilidade anual.');
    } finally {
      setLoading(false);
    }
  }, [storeId, year, includeLegacy, defaults]);

  useEffect(() => {
    void load();
  }, [load]);

  const updateCell = (
    month: number,
    field: 'prev_receita' | 'prev_impostos_pct' | 'prev_cmv_pct' | 'prev_frete_taxas_pct' | 'prev_despesas_fixas',
    raw: string,
  ) => {
    const val = Math.max(0, Number(raw.replace(',', '.')) || 0);
    setRows((prev) => prev.map((r) => (r.month === month ? { ...r, [field]: val } : r)));
  };

  const replicateJanToDec = () => {
    if (rows.length === 0) return;
    const jan = rows[0];
    setRows((prev) =>
      prev.map((r, idx) =>
        idx === 0
          ? r
          : {
              ...r,
              prev_receita: jan.prev_receita,
              prev_impostos_pct: jan.prev_impostos_pct,
              prev_cmv_pct: jan.prev_cmv_pct,
              prev_frete_taxas_pct: jan.prev_frete_taxas_pct,
              prev_despesas_fixas: jan.prev_despesas_fixas,
            },
      ),
    );
    showSuccess('Valores de Janeiro replicados para Fevereiro a Dezembro. Clique em "Salvar projeção" para gravar.');
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveAnnualDreForecast(storeId, year, rows);
      setHasSaved(true);
      showSuccess(`Projeção anual ${year} salva com sucesso.`);
    } catch (e) {
      showError((e as Error).message || 'Erro ao salvar projeção anual.');
    } finally {
      setSaving(false);
    }
  };

  const computed = useMemo(() => {
    const enriched = rows.map((r) => {
      const prevImpostos = r.prev_receita * (r.prev_impostos_pct / 100);
      const prevCmv = r.prev_receita * (r.prev_cmv_pct / 100);
      const prevFreteTaxas = r.prev_receita * (r.prev_frete_taxas_pct / 100);
      const prevLucro = r.prev_receita - prevImpostos - prevCmv - prevFreteTaxas - r.prev_despesas_fixas;
      const diffReceita = r.real_receita - r.prev_receita;
      const atingimentoPct = r.prev_receita > 0 ? (r.real_receita / r.prev_receita) * 100 : 0;
      const realSaldoOp = r.real_receita - r.real_saidas;
      return {
        ...r,
        prevImpostos,
        prevCmv,
        prevFreteTaxas,
        prevLucro,
        diffReceita,
        atingimentoPct,
        realSaldoOp,
      };
    });

    const totals = enriched.reduce(
      (acc, r) => ({
        prev_receita: acc.prev_receita + r.prev_receita,
        prevLucro: acc.prevLucro + r.prevLucro,
        prev_despesas_fixas: acc.prev_despesas_fixas + r.prev_despesas_fixas,
        real_receita: acc.real_receita + r.real_receita,
        real_orders: acc.real_orders + r.real_orders,
        real_saidas: acc.real_saidas + r.real_saidas,
        realSaldoOp: acc.realSaldoOp + r.realSaldoOp,
      }),
      {
        prev_receita: 0,
        prevLucro: 0,
        prev_despesas_fixas: 0,
        real_receita: 0,
        real_orders: 0,
        real_saidas: 0,
        realSaldoOp: 0,
      },
    );

    return { enriched, totals };
  }, [rows]);

  const scopeMeta: ExportScopeMeta = {
    ...scopeBase,
    aba: 'Decisão — Previsibilidade Anual DRE',
    tabela: `Projeção Jan–Dez ${year} (Previsto x Real)`,
    totalRegistros: 12,
  };

  const handleExportExcel = () => {
    const tableRows = computed.enriched.map((r) => ({
      Mes: `${r.label}/${year}`,
      Receita_Prevista: r.prev_receita,
      Receita_Real: r.real_receita,
      Desvio_Receita_RS: r.diffReceita,
      Atingimento_Pct: Number(r.atingimentoPct.toFixed(1)),
      Pedidos_Reais: r.real_orders,
      Impostos_Prev_Pct: r.prev_impostos_pct,
      CMV_Prev_Pct: r.prev_cmv_pct,
      Frete_Taxas_Prev_Pct: r.prev_frete_taxas_pct,
      Despesas_Fixas_Prev: r.prev_despesas_fixas,
      Lucro_Liquido_Previsto: Number(r.prevLucro.toFixed(2)),
      Saidas_Contas_Pagar_Real: r.real_saidas,
      Saldo_Real_Operacional: Number(r.realSaldoOp.toFixed(2)),
    }));
    tableRows.push({
      Mes: `TOTAL ${year}`,
      Receita_Prevista: computed.totals.prev_receita,
      Receita_Real: computed.totals.real_receita,
      Desvio_Receita_RS: computed.totals.real_receita - computed.totals.prev_receita,
      Atingimento_Pct:
        computed.totals.prev_receita > 0
          ? Number(((computed.totals.real_receita / computed.totals.prev_receita) * 100).toFixed(1))
          : 0,
      Pedidos_Reais: computed.totals.real_orders,
      Impostos_Prev_Pct: 0,
      CMV_Prev_Pct: 0,
      Frete_Taxas_Prev_Pct: 0,
      Despesas_Fixas_Prev: computed.totals.prev_despesas_fixas,
      Lucro_Liquido_Previsto: Number(computed.totals.prevLucro.toFixed(2)),
      Saidas_Contas_Pagar_Real: computed.totals.real_saidas,
      Saldo_Real_Operacional: Number(computed.totals.realSaldoOp.toFixed(2)),
    });
    exportWorkbookWithScope(
      `previsibilidade-dre-${year}`,
      [{ name: `DRE_Anual_${year}`, rows: tableRows }],
      scopeMeta,
    );
    showSuccess(`Planilha de previsibilidade ${year} exportada.`);
  };

  const handleExportPdf = () => {
    printElementPdf(
      'card-dre-anual-forecast',
      `Previsibilidade Anual do DRE (${year}) — Previsto × Real`,
      formatScopeLine(scopeMeta),
    );
  };

  return (
    <div id="card-dre-anual-forecast" className={cardCls}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">
            5. Previsibilidade Anual do DRE (Janeiro a Dezembro — Previsto × Real)
          </h3>
          <p className="text-[11px] text-[color:var(--sll-text-muted)]">
            Projete em Janeiro o que espera até Dezembro e acompanhe mês a mês o realizado pela loja.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <BaseBadge
            source={
              hasSaved
                ? `Ano ${year} (salvo)`
                : includeLegacy
                  ? 'Histórico acumulado (prévia suspensa)'
                  : `Ano ${year} (prévia inicial)`
            }
            n={computed.totals.real_orders}
            includeLegacy={includeLegacy}
            tone={!hasSaved && includeLegacy ? 'warn' : undefined}
          />
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className={sllFieldCls + ' !w-24 !py-1.5 !text-xs'}
          >
            {[currentYear - 1, currentYear, currentYear + 1].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <button type="button" onClick={replicateJanToDec} className={sllBtnGhost + ' !py-1.5 !text-xs'}>
            <Copy size={13} /> Replicar Jan → Dez
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className={sllBtnPrimary + ' !py-1.5 !text-xs'}
          >
            <Save size={13} /> {saving ? 'Salvando...' : 'Salvar projeção'}
          </button>
          <button type="button" onClick={handleExportExcel} className={sllBtnGhost + ' !py-1.5 !text-xs'}>
            <FileSpreadsheet size={13} /> Excel
          </button>
          <button type="button" onClick={handleExportPdf} className={sllBtnGhost + ' !py-1.5 !text-xs'}>
            <Printer size={13} /> PDF
          </button>
        </div>
      </div>

      {includeLegacy && !hasSaved && (
        <div className="mb-3 rounded-xl border border-amber-300/70 bg-amber-50/70 px-3.5 py-2.5 text-[11px] font-medium text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-300">
          Pré-preenchimento automático suspenso com histórico migrado ativo. Os campos de Receita Prevista ficaram zerados para você digitar sua meta mensal manualmente — desligue &quot;Histórico migrado&quot; para gerar uma prévia inicial pela base recente.
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1160px] text-xs">
            <thead>
              <tr className="border-b border-[color:var(--sll-b-card-bd)] text-right text-[11px] font-bold uppercase text-[color:var(--sll-text-muted)]">
                <th className="sticky left-0 z-10 bg-[color:var(--sll-b-bg-0)] py-2 pr-3 text-left">Indicador</th>
                {computed.enriched.map((r) => (
                  <th key={r.month} className="min-w-[82px] px-1.5 py-2">
                    {r.label}
                  </th>
                ))}
                <th className="min-w-[96px] pl-2 py-2 text-[color:var(--sll-text)]">Total {year}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--sll-b-card-bd)]/60">
              {/* Receita Prevista */}
              <tr className="bg-[color:var(--sll-b-bg-1)]/40">
                <td className="sticky left-0 z-10 bg-[color:var(--sll-b-bg-0)] py-2 pr-3 font-bold text-[color:var(--sll-text)]">
                  Receita Prevista (R$)
                </td>
                {computed.enriched.map((r) => (
                  <td key={r.month} className="px-1 py-1.5 text-right">
                    <input
                      type="number"
                      step="100"
                      value={r.prev_receita}
                      onChange={(e) => updateCell(r.month, 'prev_receita', e.target.value)}
                      className="w-20 rounded border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-1.5 py-1 text-right text-[11px] font-semibold text-[color:var(--sll-text)]"
                    />
                  </td>
                ))}
                <td className="pl-2 py-2 text-right font-black text-[color:var(--sll-b-brand)]">
                  {brl(computed.totals.prev_receita)}
                </td>
              </tr>

              {/* Receita Real */}
              <tr>
                <td className="sticky left-0 z-10 bg-[color:var(--sll-b-bg-0)] py-2 pr-3 font-bold text-emerald-700 dark:text-emerald-400">
                  Receita Real (R$)
                </td>
                {computed.enriched.map((r) => (
                  <td key={r.month} className="px-1.5 py-2 text-right font-bold tabular-nums">
                    {r.real_receita > 0 ? brl(r.real_receita) : '—'}
                  </td>
                ))}
                <td className="pl-2 py-2 text-right font-black text-emerald-700 dark:text-emerald-400">
                  {brl(computed.totals.real_receita)}
                </td>
              </tr>

              {/* Desvio Receita */}
              <tr>
                <td className="sticky left-0 z-10 bg-[color:var(--sll-b-bg-0)] py-1.5 pr-3 text-[color:var(--sll-text-muted)]">
                  Desvio (Real − Previsto)
                </td>
                {computed.enriched.map((r) => {
                  const hasComparison = r.real_receita > 0 && r.prev_receita > 0;
                  return (
                    <td
                      key={r.month}
                      className={cn(
                        'px-1.5 py-1.5 text-right text-[11px] font-semibold tabular-nums',
                        !hasComparison
                          ? 'text-[color:var(--sll-text-muted)]'
                          : r.diffReceita >= 0
                            ? 'text-emerald-600'
                            : 'text-rose-600',
                      )}
                    >
                      {hasComparison ? `${r.diffReceita >= 0 ? '+' : ''}${brl(r.diffReceita)}` : '—'}
                    </td>
                  );
                })}
                <td
                  className={cn(
                    'pl-2 py-1.5 text-right font-bold tabular-nums',
                    computed.totals.prev_receita <= 0
                      ? 'text-[color:var(--sll-text-muted)]'
                      : computed.totals.real_receita - computed.totals.prev_receita >= 0
                        ? 'text-emerald-600'
                        : 'text-rose-600',
                  )}
                >
                  {computed.totals.prev_receita > 0
                    ? brl(computed.totals.real_receita - computed.totals.prev_receita)
                    : '—'}
                </td>
              </tr>

              {/* Impostos % */}
              <tr>
                <td className="sticky left-0 z-10 bg-[color:var(--sll-b-bg-0)] py-1.5 pr-3 text-[color:var(--sll-text-muted)]">
                  (−) Impostos Previstos (%)
                </td>
                {computed.enriched.map((r) => (
                  <td key={r.month} className="px-1 py-1 text-right">
                    <input
                      type="number"
                      step="0.5"
                      value={r.prev_impostos_pct}
                      onChange={(e) => updateCell(r.month, 'prev_impostos_pct', e.target.value)}
                      className="w-16 rounded border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-1.5 py-0.5 text-right text-[11px]"
                    />
                  </td>
                ))}
                <td className="pl-2 py-1.5 text-right text-[color:var(--sll-text-muted)]">—</td>
              </tr>

              {/* CMV % */}
              <tr>
                <td className="sticky left-0 z-10 bg-[color:var(--sll-b-bg-0)] py-1.5 pr-3 text-[color:var(--sll-text-muted)]">
                  (−) CMV Produto Previsto (%)
                </td>
                {computed.enriched.map((r) => (
                  <td key={r.month} className="px-1 py-1 text-right">
                    <input
                      type="number"
                      step="0.5"
                      value={r.prev_cmv_pct}
                      onChange={(e) => updateCell(r.month, 'prev_cmv_pct', e.target.value)}
                      className="w-16 rounded border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-1.5 py-0.5 text-right text-[11px]"
                    />
                  </td>
                ))}
                <td className="pl-2 py-1.5 text-right text-[color:var(--sll-text-muted)]">—</td>
              </tr>

              {/* Frete + Taxas % */}
              <tr>
                <td className="sticky left-0 z-10 bg-[color:var(--sll-b-bg-0)] py-1.5 pr-3 text-[color:var(--sll-text-muted)]">
                  (−) Frete + Taxas Prev. (%)
                </td>
                {computed.enriched.map((r) => (
                  <td key={r.month} className="px-1 py-1 text-right">
                    <input
                      type="number"
                      step="0.5"
                      value={r.prev_frete_taxas_pct}
                      onChange={(e) => updateCell(r.month, 'prev_frete_taxas_pct', e.target.value)}
                      className="w-16 rounded border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-1.5 py-0.5 text-right text-[11px]"
                    />
                  </td>
                ))}
                <td className="pl-2 py-1.5 text-right text-[color:var(--sll-text-muted)]">—</td>
              </tr>

              {/* Despesas Fixas Previstas */}
              <tr>
                <td className="sticky left-0 z-10 bg-[color:var(--sll-b-bg-0)] py-1.5 pr-3 text-[color:var(--sll-text-muted)]">
                  (−) Despesas Fixas Prev. (R$)
                </td>
                {computed.enriched.map((r) => (
                  <td key={r.month} className="px-1 py-1 text-right">
                    <input
                      type="number"
                      step="100"
                      value={r.prev_despesas_fixas}
                      onChange={(e) => updateCell(r.month, 'prev_despesas_fixas', e.target.value)}
                      className="w-20 rounded border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-1.5 py-0.5 text-right text-[11px]"
                    />
                  </td>
                ))}
                <td className="pl-2 py-1.5 text-right font-semibold text-rose-600">
                  − {brl(computed.totals.prev_despesas_fixas)}
                </td>
              </tr>

              {/* Lucro Líquido Previsto */}
              <tr className="bg-[color:var(--sll-b-bg-1)]/60 font-bold">
                <td className="sticky left-0 z-10 bg-[color:var(--sll-b-bg-0)] py-2 pr-3 text-[color:var(--sll-text)]">
                  (=) Lucro Líquido Previsto
                </td>
                {computed.enriched.map((r) => (
                  <td
                    key={r.month}
                    className={cn(
                      'px-1.5 py-2 text-right tabular-nums',
                      r.prevLucro >= 0 ? 'text-[color:var(--sll-b-brand)]' : 'text-rose-600',
                    )}
                  >
                    {brl(r.prevLucro)}
                  </td>
                ))}
                <td
                  className={cn(
                    'pl-2 py-2 text-right font-black tabular-nums',
                    computed.totals.prevLucro >= 0 ? 'text-[color:var(--sll-b-brand)]' : 'text-rose-600',
                  )}
                >
                  {brl(computed.totals.prevLucro)}
                </td>
              </tr>

              {/* Saídas Contas a Pagar Real */}
              <tr>
                <td className="sticky left-0 z-10 bg-[color:var(--sll-b-bg-0)] py-1.5 pr-3 text-[color:var(--sll-text-muted)]">
                  (−) Saídas Contas a Pagar (Real)
                </td>
                {computed.enriched.map((r) => (
                  <td key={r.month} className="px-1.5 py-1.5 text-right text-rose-600 tabular-nums">
                    {r.real_saidas > 0 ? `− ${brl(r.real_saidas)}` : '—'}
                  </td>
                ))}
                <td className="pl-2 py-1.5 text-right font-semibold text-rose-600">
                  − {brl(computed.totals.real_saidas)}
                </td>
              </tr>

              {/* Saldo Operacional Real */}
              <tr className="font-bold">
                <td className="sticky left-0 z-10 bg-[color:var(--sll-b-bg-0)] py-2 pr-3 text-[color:var(--sll-text)]">
                  (=) Saldo Real (Entradas − Saídas)
                </td>
                {computed.enriched.map((r) => {
                  const hasMov = r.real_receita > 0 || r.real_saidas > 0;
                  return (
                    <td
                      key={r.month}
                      className={cn(
                        'px-1.5 py-2 text-right tabular-nums',
                        !hasMov ? 'text-[color:var(--sll-text-muted)]' : r.realSaldoOp >= 0 ? 'text-emerald-600' : 'text-rose-600',
                      )}
                    >
                      {hasMov ? brl(r.realSaldoOp) : '—'}
                    </td>
                  );
                })}
                <td
                  className={cn(
                    'pl-2 py-2 text-right font-black tabular-nums',
                    computed.totals.realSaldoOp >= 0 ? 'text-emerald-600' : 'text-rose-600',
                  )}
                >
                  {brl(computed.totals.realSaldoOp)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}



