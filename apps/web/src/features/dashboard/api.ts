import { useMemo, useRef } from 'react';
import {
  applyFilters,
  computeMonthSummary,
  dailySeries,
  hasFilters,
  monthlyComparison,
  spendingByCategory,
  type CategorySpend,
  type DailyPoint,
  type DashboardFilters,
  type MonthComparison,
  type MonthSummary,
} from '@contai/finance-engine';
import type { Month } from '@contai/shared';
import {
  buildEngineInput,
  historyForProjection,
  useCategories,
  useFixedExpenses,
  useIncomeSources,
  useMonthData,
  usePastMonths,
} from '../planning/api';

export interface DashboardData {
  month: Month;
  summary: MonthSummary;
  daily: DailyPoint[];
  spending: CategorySpend[];
  comparison: MonthComparison[];
  filtered: boolean;
}

/**
 * Todos os números do painel: uma entrada (dados reais do mês + meses anteriores),
 * um recorte (`applyFilters`) e as funções do finance-engine. Nada é calculado
 * por outro caminho, nem por IA.
 */
export function useDashboard(month: Month, filters: DashboardFilters) {
  const categories = useCategories();
  const incomes = useIncomeSources();
  const fixed = useFixedExpenses();
  const current = useMonthData(month);
  const past = usePastMonths(month);
  const queries = [categories, incomes, fixed, current, past];
  const filterKey = JSON.stringify(filters);

  const fresh = useMemo<DashboardData | undefined>(() => {
    if (!categories.data || !incomes.data || !fixed.data || !current.data || !past.data) {
      return undefined;
    }
    const cats = categories.data;
    const build = (m: Month, d: NonNullable<typeof current.data>) =>
      buildEngineInput(m, cats, d, incomes.data, fixed.data);
    const f = JSON.parse(filterKey) as DashboardFilters;
    const input = applyFilters(
      {
        ...build(month, current.data),
        history: historyForProjection(past.data, cats, incomes.data, fixed.data),
      },
      f,
    );
    const summary = computeMonthSummary(input);
    return {
      month,
      summary,
      daily: dailySeries(input, summary),
      spending: spendingByCategory(input),
      comparison: monthlyComparison([
        ...past.data.map((p) => applyFilters(build(p.month, p.data), f)),
        input,
      ]),
      filtered: hasFilters(f),
    };
  }, [categories.data, incomes.data, fixed.data, current.data, past.data, filterKey, month]);

  // Ao trocar de mês, o quadro anterior fica na tela (esmaecido) até os novos dados chegarem.
  const last = useRef<DashboardData | undefined>(undefined);
  if (fresh) last.current = fresh;
  const data = fresh ?? last.current;

  return {
    data,
    isLoading: !data && queries.some((q) => q.isLoading),
    isStale: !fresh && Boolean(data),
    error: queries.find((q) => q.error)?.error ?? null,
  };
}
