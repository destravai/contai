import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  goalProgress,
  suggestRecurringFixed,
  type EngineInput,
  type GoalProgress,
  type RecurringSuggestion,
} from '@contai/finance-engine';
import { monthOf, today } from '@contai/shared';
import { supabase } from '../../lib/supabase';
import {
  buildEngineInput,
  historyForProjection,
  useCategories,
  useFixedExpenses,
  useHouseholdId,
  useIncomeSources,
  useMonthData,
  usePastMonths,
} from '../planning/api';

async function must<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

export const projectionKeys = {
  goals: ['savings-goals'] as const,
  dismissals: ['recurrence-dismissals'] as const,
};

// ---------------------------------------------------------------------------
// Metas de economia
// ---------------------------------------------------------------------------
export interface GoalRow {
  id: string;
  name: string;
  target_cents: number;
  target_date: string | null;
  started_on: string;
  archived_at: string | null;
}

export interface ContributionRow {
  id: string;
  goal_id: string;
  amount_cents: number;
  occurred_on: string;
  note: string | null;
}

export interface GoalWithProgress extends GoalRow {
  contributions: ContributionRow[];
  progress: GoalProgress;
}

export function withProgress(
  goals: GoalRow[],
  contributions: ContributionRow[],
  todayDate: string = today(),
): GoalWithProgress[] {
  return goals.map((g) => {
    const own = contributions
      .filter((c) => c.goal_id === g.id)
      .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || b.id.localeCompare(a.id));
    return {
      ...g,
      contributions: own,
      progress: goalProgress(
        {
          targetCents: g.target_cents,
          targetDate: g.target_date,
          startedOn: g.started_on,
          contributions: own.map((c) => ({
            amountCents: c.amount_cents,
            occurredOn: c.occurred_on,
          })),
        },
        todayDate,
      ),
    };
  });
}

export function useGoals() {
  return useQuery({
    queryKey: projectionKeys.goals,
    queryFn: async () => {
      const [goals, contributions] = await Promise.all([
        must<GoalRow[]>(
          supabase
            .from('savings_goals')
            .select('id, name, target_cents, target_date, started_on, archived_at')
            .is('archived_at', null)
            .order('created_at'),
        ),
        must<ContributionRow[]>(
          supabase
            .from('goal_contributions')
            .select('id, goal_id, amount_cents, occurred_on, note')
            .order('occurred_on', { ascending: false }),
        ),
      ]);
      return withProgress(goals, contributions);
    },
  });
}

export interface GoalInput {
  id?: string;
  name: string;
  target_cents: number;
  target_date: string | null;
}

export function useSaveGoal() {
  const household = useHouseholdId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...row }: GoalInput) => {
      if (id) await must(supabase.from('savings_goals').update(row).eq('id', id).select('id'));
      else
        await must(
          supabase
            .from('savings_goals')
            .insert({ ...row, household_id: household.data })
            .select('id'),
        );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: projectionKeys.goals }),
  });
}

export function useDeleteGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await must(supabase.from('savings_goals').delete().eq('id', id).select('id'));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: projectionKeys.goals }),
  });
}

export function useAddContribution() {
  const household = useHouseholdId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (row: { goal_id: string; amount_cents: number; occurred_on: string }) => {
      await must(
        supabase
          .from('goal_contributions')
          .insert({ ...row, household_id: household.data })
          .select('id'),
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: projectionKeys.goals }),
  });
}

export function useDeleteContribution() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await must(supabase.from('goal_contributions').delete().eq('id', id).select('id'));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: projectionKeys.goals }),
  });
}

// ---------------------------------------------------------------------------
// Recorrências → sugestões de despesa fixa
// ---------------------------------------------------------------------------
export function useDismissals() {
  return useQuery({
    queryKey: projectionKeys.dismissals,
    queryFn: async () =>
      (
        await must<{ merchant: string }[]>(
          supabase.from('recurrence_dismissals').select('merchant'),
        )
      ).map((r) => r.merchant),
  });
}

export function useDismissRecurrence() {
  const household = useHouseholdId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (merchant: string) => {
      await must(
        supabase
          .from('recurrence_dismissals')
          .upsert(
            { household_id: household.data, merchant },
            { onConflict: 'household_id,merchant', ignoreDuplicates: true },
          )
          .select('merchant'),
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: projectionKeys.dismissals }),
  });
}

/** Gastos recorrentes dos últimos 6 meses que ainda não são despesa fixa. */
export function useRecurringSuggestions(): {
  suggestions: RecurringSuggestion[] | undefined;
  error: unknown;
} {
  const month = monthOf(today());
  const categories = useCategories();
  const current = useMonthData(month);
  const past = usePastMonths(month);
  const incomes = useIncomeSources();
  const fixed = useFixedExpenses();
  const dismissed = useDismissals();
  const queries = [categories, current, past, incomes, fixed, dismissed];
  const ready = queries.every((q) => q.data);
  if (!ready) return { suggestions: undefined, error: queries.find((q) => q.error)?.error ?? null };
  const months = [
    ...past.data!.map((p) =>
      buildEngineInput(p.month, categories.data!, p.data, incomes.data!, fixed.data!),
    ),
    buildEngineInput(month, categories.data!, current.data!, incomes.data!, fixed.data!),
  ];
  return {
    suggestions: suggestRecurringFixed(months, {
      currentMonth: month,
      fixedNames: fixed.data!.map((f) => f.name),
      dismissed: dismissed.data!,
    }),
    error: null,
  };
}

/** Entrada do motor para o mês atual (com histórico), base da simulação de compra. */
export function useCurrentMonthInput(): { input: EngineInput | undefined; error: unknown } {
  const month = monthOf(today());
  const categories = useCategories();
  const current = useMonthData(month);
  const past = usePastMonths(month);
  const incomes = useIncomeSources();
  const fixed = useFixedExpenses();
  const queries = [categories, current, past, incomes, fixed];
  if (!queries.every((q) => q.data)) {
    return { input: undefined, error: queries.find((q) => q.error)?.error ?? null };
  }
  return {
    input: {
      ...buildEngineInput(month, categories.data!, current.data!, incomes.data!, fixed.data!),
      history: historyForProjection(past.data!, categories.data!, incomes.data!, fixed.data!),
    },
    error: null,
  };
}
