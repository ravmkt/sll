import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CashFiltersState, CashPeriodPreset, CashTabKey } from '../../../types/cashControl';

const VALID_TABS: CashTabKey[] = ['resumo', 'movimentos', 'fechamentos', 'fluxo'];
const VALID_PERIODS: CashPeriodPreset[] = ['hoje', '7d', '30d', 'mes', 'personalizado'];

export function useCashUrlState() {
  const [searchParams, setSearchParams] = useSearchParams();

  const filters = useMemo<CashFiltersState>(() => {
    const rawTab = searchParams.get('aba') as CashTabKey | null;
    const rawPeriod = searchParams.get('periodo') as CashPeriodPreset | null;
    const rawPage = Number(searchParams.get('page') ?? '1');
    const rawMin = searchParams.get('min');
    const rawMax = searchParams.get('max');
    const rawSortBy = searchParams.get('sortBy');
    const rawSortDir = searchParams.get('sortDir');

    return {
      aba: rawTab && VALID_TABS.includes(rawTab) ? rawTab : 'resumo',
      caixa: searchParams.get('caixa') ?? 'all',
      periodo: rawPeriod && VALID_PERIODS.includes(rawPeriod) ? rawPeriod : 'hoje',
      dataInicio: searchParams.get('de') ?? undefined,
      dataFim: searchParams.get('ate') ?? undefined,
      sessao: searchParams.get('sessao') ?? 'all',
      operador: searchParams.get('operador') ?? 'all',
      tipo: searchParams.get('tipo') ?? 'all',
      forma: searchParams.get('forma') ?? 'all',
      valorMinCents: rawMin ? Number(rawMin) : undefined,
      valorMaxCents: rawMax ? Number(rawMax) : undefined,
      statusSessao: searchParams.get('status') ?? 'all',
      q: searchParams.get('q') ?? '',
      page: Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1,
      sortBy:
        rawSortBy === 'amount_cents' || rawSortBy === 'type' || rawSortBy === 'payment_method'
          ? rawSortBy
          : 'created_at',
      sortDir: rawSortDir === 'asc' ? 'asc' : 'desc',
    };
  }, [searchParams]);

  const setFilters = useCallback(
    (patch: Partial<CashFiltersState>) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        const merged: CashFiltersState = { ...filters, ...patch };

        next.set('aba', merged.aba);
        if (merged.caixa && merged.caixa !== 'all') next.set('caixa', merged.caixa);
        else next.delete('caixa');

        next.set('periodo', merged.periodo);
        if (merged.dataInicio) next.set('de', merged.dataInicio);
        else next.delete('de');

        if (merged.dataFim) next.set('ate', merged.dataFim);
        else next.delete('ate');

        if (merged.sessao && merged.sessao !== 'all') next.set('sessao', merged.sessao);
        else next.delete('sessao');

        if (merged.operador && merged.operador !== 'all') next.set('operador', merged.operador);
        else next.delete('operador');

        if (merged.tipo && merged.tipo !== 'all') next.set('tipo', merged.tipo);
        else next.delete('tipo');

        if (merged.forma && merged.forma !== 'all') next.set('forma', merged.forma);
        else next.delete('forma');

        if (typeof merged.valorMinCents === 'number') next.set('min', String(merged.valorMinCents));
        else next.delete('min');

        if (typeof merged.valorMaxCents === 'number') next.set('max', String(merged.valorMaxCents));
        else next.delete('max');

        if (merged.statusSessao && merged.statusSessao !== 'all') next.set('status', merged.statusSessao);
        else next.delete('status');

        if (merged.q && merged.q.trim().length > 0) next.set('q', merged.q.trim());
        else next.delete('q');

        next.set('page', String(merged.page > 0 ? merged.page : 1));
        next.set('sortBy', merged.sortBy);
        next.set('sortDir', merged.sortDir);

        return next;
      });
    },
    [filters, setSearchParams]
  );

  const resetFilters = useCallback(() => {
    setSearchParams({ aba: filters.aba, periodo: 'hoje', page: '1' });
  }, [filters.aba, setSearchParams]);

  return { filters, setFilters, resetFilters };
}