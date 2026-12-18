import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BudgetProposal, MonthlyClosing } from '@contai/finance-engine';
import { closingFor, closingRow, hasMonthData, monthStart, type HouseholdData } from '@contai/jobs';
import { addMonths, today, type Month } from '@contai/shared';
import { supabase } from '../../lib/supabase';
import {
  useCategories,
  useFixedExpenses,
  useHouseholdId,
  useIncomeSources,
  useMonthData,
  usePastMonths,
} from '../planning/api';

async function must<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

export type ClosingSnapshot = Omit<MonthlyClosing, 'proposal'>;

export interface StoredClosingRow {
  id: string;
  competence_month: string;
  snapshot: ClosingSnapshot;
  proposal: BudgetProposal;
  source: 'user' | 'job';
  created_at: string;
  updated_at: string;
  confirmed_at: string | null;
}

export const closingKeys = {
  one: (m: Month) => ['monthly_closings', m] as const,
};

export function useStoredClosing(month: Month) {
  return useQuery({
    queryKey: closingKeys.one(month),
    queryFn: async () =>
      (
        await must<StoredClosingRow[]>(
          supabase
            .from('monthly_closings')
            .select(
              'id, competence_month, snapshot, proposal, source, created_at, updated_at, confirmed_at',
            )
            .eq('competence_month', monthStart(month)),
        )
      )[0] ?? null,
  });
}

/**
 * Fechamento calculado agora, pelo mesmo motor do job diário, com os 6 meses até
 * `month` e o previsto já cadastrado do mês seguinte.
 */
export function useComputedClosing(month: Month) {
  const next = addMonths(month, 1);
  const categories = useCategories();
  const incomes = useIncomeSources();
  const fixed = useFixedExpenses();
  const past = usePastMonths(next, 6);
  const nextMonth = useMonthData(next);
  const queries = [categories, incomes, fixed, past, nextMonth];
  const ready = queries.every((q) => q.data !== undefined);

  const data = useMemo(() => {
    if (!ready) return undefined;
    const household: HouseholdData = {
      categories: categories.data!,
      incomes: incomes.data!,
      fixed: fixed.data!,
      rows: {
        planned: [...past.data!.flatMap((p) => p.data.planned), ...nextMonth.data!.planned],
        budgets: past.data!.flatMap((p) => p.data.budgets),
        transactions: past.data!.flatMap((p) => p.data.transactions),
      },
      pendingReview: [],
      settings: null,
    };
    const target = past.data!.at(-1)!.data;
    return {
      closing: closingFor(household, month, today()),
      hasData: hasMonthData(target),
    };
  }, [ready, month, categories.data, incomes.data, fixed.data, past.data, nextMonth.data]);

  return {
    data,
    isLoading: queries.some((q) => q.isLoading),
    error: queries.find((q) => q.error)?.error ?? null,
  };
}

function useInvalidateClosing(month: Month) {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: closingKeys.one(month) }),
      qc.invalidateQueries({ queryKey: ['month'] }),
    ]);
}

/** Grava (ou refaz) o fechamento com os números de agora. */
export function useSaveClosing(month: Month) {
  const household = useHouseholdId();
  const invalidate = useInvalidateClosing(month);
  return useMutation({
    mutationFn: async (closing: MonthlyClosing) => {
      await must(
        supabase.from('monthly_closings').upsert(closingRow(household.data!, closing, 'user'), {
          onConflict: 'household_id,competence_month',
        }),
      );
    },
    onSuccess: () => invalidate(),
  });
}

export interface ConfirmLine {
  categoryId: string;
  limitCents: number;
  suggestedCents: number;
}

/** Grava o orçamento do mês seguinte a partir da proposta (editada pela pessoa). */
export function useConfirmProposal(month: Month) {
  const invalidate = useInvalidateClosing(month);
  return useMutation({
    mutationFn: async (lines: ConfirmLine[]) => {
      await must(
        supabase.rpc('confirm_closing_proposal', {
          p_month: monthStart(month),
          p_lines: lines.map((l) => ({
            category_id: l.categoryId,
            limit_cents: l.limitCents,
            suggested_cents: l.suggestedCents,
          })),
        }),
      );
    },
    onSuccess: () => invalidate(),
  });
}
