import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  computeMonthSummary,
  historyFrom,
  HISTORY_WINDOW_MONTHS,
  type EngineInput,
  type MonthSummary,
} from '@contai/finance-engine';
import { addMonths, today, type Month } from '@contai/shared';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import type {
  BudgetRow,
  CategoryRow,
  FixedExpenseRow,
  IncomeSourceRow,
  InstitutionRow,
  PersonRow,
  PlannedItemRow,
  TransactionLiteRow,
} from '../../lib/db-types';

export const monthStart = (month: Month) => `${month}-01`;

async function must<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

// ---------------------------------------------------------------------------
// Leituras
// ---------------------------------------------------------------------------
export const keys = {
  categories: ['categories'] as const,
  household: ['household'] as const,
  people: ['people'] as const,
  incomes: ['income_sources'] as const,
  fixed: ['fixed_expenses'] as const,
  institutions: ['institutions'] as const,
  month: (m: Month) => ['month', m] as const,
  pastMonths: (m: Month, count: number) => ['month', 'past', m, count] as const,
};

/** Meses anteriores buscados para histórico (projeção) e comparação mensal. */
export const PAST_MONTHS = 5;

const PLANNED_COLUMNS =
  'id, source_type, income_source_id, fixed_expense_id, competence_month, due_date, amount_cents, status';
const BUDGET_COLUMNS = 'id, category_id, competence_month, limit_cents, suggested_cents';
const TX_LITE_COLUMNS =
  'id, type, amount_cents, category_id, occurred_on, confirmation_status, deleted_at, planned_item_id, payment_method, person_id, institution_id, source';

export function useHouseholdId() {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...keys.household, user?.id],
    enabled: Boolean(user),
    staleTime: Infinity,
    queryFn: async () => {
      const rows = await must<{ household_id: string }[]>(
        supabase.from('household_members').select('household_id').eq('user_id', user!.id).limit(1),
      );
      if (!rows[0]) throw new Error('Domicílio não encontrado');
      return rows[0].household_id;
    },
  });
}

/** Catálogo de instituições financeiras (público, muda raramente). */
export function useInstitutions() {
  return useQuery({
    queryKey: keys.institutions,
    staleTime: Infinity,
    queryFn: () =>
      must<InstitutionRow[]>(supabase.from('institutions').select('id, code, name').order('name')),
  });
}

export function useCategories() {
  return useQuery({
    queryKey: keys.categories,
    staleTime: 5 * 60_000,
    queryFn: () =>
      must<CategoryRow[]>(
        supabase
          .from('categories')
          .select('id, household_id, slug, name, kind, icon, color, sort_order')
          .is('archived_at', null)
          .order('sort_order')
          .order('name'),
      ),
  });
}

export function usePeople() {
  return useQuery({
    queryKey: keys.people,
    queryFn: () =>
      must<PersonRow[]>(
        supabase.from('people').select('id, name, is_earner, sort_order').order('sort_order'),
      ),
  });
}

export function useIncomeSources() {
  return useQuery({
    queryKey: keys.incomes,
    queryFn: () =>
      must<IncomeSourceRow[]>(
        supabase
          .from('income_sources')
          .select(
            'id, person_id, category_id, name, origin, amount_cents, recurrence, expected_day, starts_on, active',
          )
          .order('created_at'),
      ),
  });
}

export function useFixedExpenses() {
  return useQuery({
    queryKey: keys.fixed,
    queryFn: () =>
      must<FixedExpenseRow[]>(
        supabase
          .from('fixed_expenses')
          .select(
            'id, category_id, person_id, name, amount_cents, due_day, recurrence, installments_total, payment_method, starts_on, active',
          )
          .order('due_day'),
      ),
  });
}

export interface MonthData {
  planned: PlannedItemRow[];
  budgets: BudgetRow[];
  transactions: TransactionLiteRow[];
}

/** Garante o previsto do mês no banco e busca o que o motor precisa. */
export function useMonthData(month: Month) {
  return useQuery({
    queryKey: keys.month(month),
    queryFn: async (): Promise<MonthData> => {
      const { error } = await supabase.rpc('ensure_month', { p_month: monthStart(month) });
      if (error) throw error;
      const [planned, budgets, transactions] = await Promise.all([
        must<PlannedItemRow[]>(
          supabase
            .from('planned_items')
            .select(PLANNED_COLUMNS)
            .eq('competence_month', monthStart(month))
            .order('due_date'),
        ),
        must<BudgetRow[]>(
          supabase.from('budgets').select(BUDGET_COLUMNS).eq('competence_month', monthStart(month)),
        ),
        must<TransactionLiteRow[]>(
          supabase
            .from('transactions')
            .select(TX_LITE_COLUMNS)
            .eq('competence_month', monthStart(month)),
        ),
      ]);
      return { planned, budgets, transactions };
    },
  });
}

/**
 * Dados já registrados dos `count` meses anteriores a `month` (sem criar o previsto
 * de meses passados). Devolve um `MonthData` por mês, do mais antigo ao mais recente.
 */
export function usePastMonths(month: Month, count: number = PAST_MONTHS) {
  return useQuery({
    queryKey: keys.pastMonths(month, count),
    queryFn: async (): Promise<{ month: Month; data: MonthData }[]> => {
      const from = monthStart(addMonths(month, -count));
      const to = monthStart(month);
      const [planned, budgets, transactions] = await Promise.all([
        must<PlannedItemRow[]>(
          supabase
            .from('planned_items')
            .select(PLANNED_COLUMNS)
            .gte('competence_month', from)
            .lt('competence_month', to),
        ),
        must<BudgetRow[]>(
          supabase
            .from('budgets')
            .select(BUDGET_COLUMNS)
            .gte('competence_month', from)
            .lt('competence_month', to),
        ),
        must<TransactionLiteRow[]>(
          supabase
            .from('transactions')
            .select(TX_LITE_COLUMNS)
            .gte('competence_month', from)
            .lt('competence_month', to)
            .is('deleted_at', null)
            .eq('confirmation_status', 'confirmed'),
        ),
      ]);
      return Array.from({ length: count }, (_, i) => {
        const m = addMonths(month, i - count);
        const start = monthStart(m);
        return {
          month: m,
          data: {
            planned: planned.filter((p) => p.competence_month === start),
            budgets: budgets.filter((b) => b.competence_month === start),
            transactions: transactions.filter((t) => t.occurred_on.startsWith(m)),
          },
        };
      });
    },
  });
}

export function buildEngineInput(
  month: Month,
  categories: CategoryRow[],
  data: MonthData,
  incomes: IncomeSourceRow[] = [],
  fixed: FixedExpenseRow[] = [],
): EngineInput {
  const fixedById = new Map(fixed.map((f) => [f.id, f]));
  const incomeById = new Map(incomes.map((i) => [i.id, i]));
  return {
    month,
    today: today(),
    categories: categories.map((c) => ({ id: c.id, kind: c.kind })),
    planned: data.planned.map((p) => ({
      id: p.id,
      kind: p.source_type,
      amountCents: p.amount_cents,
      dueDate: p.due_date,
      status: p.status,
      ...(p.fixed_expense_id
        ? {
            categoryId: fixedById.get(p.fixed_expense_id)?.category_id ?? null,
            personId: fixedById.get(p.fixed_expense_id)?.person_id ?? null,
            paymentMethod: fixedById.get(p.fixed_expense_id)?.payment_method ?? null,
          }
        : {
            categoryId: incomeById.get(p.income_source_id ?? '')?.category_id ?? null,
            personId: incomeById.get(p.income_source_id ?? '')?.person_id ?? null,
            paymentMethod: null,
          }),
    })),
    budgets: data.budgets.map((b) => ({ categoryId: b.category_id, limitCents: b.limit_cents })),
    transactions: data.transactions.map((t) => ({
      id: t.id,
      type: t.type,
      amountCents: t.amount_cents,
      categoryId: t.category_id,
      occurredOn: t.occurred_on,
      confirmationStatus: t.confirmation_status,
      deleted: t.deleted_at !== null,
      plannedItemId: t.planned_item_id,
      paymentMethod: t.payment_method ?? null,
      personId: t.person_id ?? null,
      institutionId: t.institution_id ?? null,
      source: t.source,
    })),
  };
}

/** Histórico de gasto (últimos meses) para a projeção, calculado pelo mesmo motor. */
export function historyForProjection(
  past: { month: Month; data: MonthData }[],
  categories: CategoryRow[],
  incomes: IncomeSourceRow[],
  fixed: FixedExpenseRow[],
) {
  return historyFrom(
    past
      .slice(-HISTORY_WINDOW_MONTHS)
      .map((p) => buildEngineInput(p.month, categories, p.data, incomes, fixed)),
  );
}

/** Fotografia do mês calculada pelo motor determinístico a partir dos dados reais. */
export function useMonthSummary(month: Month): {
  summary: MonthSummary | undefined;
  isLoading: boolean;
  error: unknown;
} {
  const categories = useCategories();
  const data = useMonthData(month);
  const past = usePastMonths(month);
  const incomes = useIncomeSources();
  const fixed = useFixedExpenses();
  const ready = categories.data && data.data && past.data && incomes.data && fixed.data;
  const queries = [categories, data, past, incomes, fixed];
  return {
    summary: ready
      ? computeMonthSummary({
          ...buildEngineInput(month, categories.data!, data.data!, incomes.data!, fixed.data!),
          history: historyForProjection(past.data!, categories.data!, incomes.data!, fixed.data!),
        })
      : undefined,
    isLoading: queries.some((q) => q.isLoading),
    error: queries.find((q) => q.error)?.error ?? null,
  };
}

// ---------------------------------------------------------------------------
// Escritas
// ---------------------------------------------------------------------------
function useInvalidatePlanning() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['month'] }),
      qc.invalidateQueries({ queryKey: keys.incomes }),
      qc.invalidateQueries({ queryKey: keys.fixed }),
      qc.invalidateQueries({ queryKey: keys.categories }),
    ]);
}

export type IncomeInput = Omit<IncomeSourceRow, 'id' | 'active'> & { id?: string };
export type FixedInput = Omit<FixedExpenseRow, 'id' | 'active'> & { id?: string };

export function useSaveIncome() {
  const household = useHouseholdId();
  const invalidate = useInvalidatePlanning();
  return useMutation({
    mutationFn: async ({ id, ...row }: IncomeInput) => {
      if (id) await must(supabase.from('income_sources').update(row).eq('id', id).select('id'));
      else
        await must(
          supabase
            .from('income_sources')
            .insert({ ...row, household_id: household.data })
            .select('id'),
        );
    },
    onSuccess: invalidate,
  });
}

export function useSaveFixed() {
  const household = useHouseholdId();
  const invalidate = useInvalidatePlanning();
  return useMutation({
    mutationFn: async ({ id, ...row }: FixedInput) => {
      if (id) await must(supabase.from('fixed_expenses').update(row).eq('id', id).select('id'));
      else
        await must(
          supabase
            .from('fixed_expenses')
            .insert({ ...row, household_id: household.data })
            .select('id'),
        );
    },
    onSuccess: invalidate,
  });
}

export function useDeleteSource(table: 'income_sources' | 'fixed_expenses') {
  const invalidate = useInvalidatePlanning();
  return useMutation({
    mutationFn: async (id: string) => {
      await must(supabase.from(table).delete().eq('id', id).select('id'));
    },
    onSuccess: invalidate,
  });
}

export function useSaveBudget(month: Month) {
  const household = useHouseholdId();
  const invalidate = useInvalidatePlanning();
  return useMutation({
    mutationFn: async ({ categoryId, limitCents }: { categoryId: string; limitCents: number }) => {
      await must(
        supabase
          .from('budgets')
          .upsert(
            {
              household_id: household.data,
              category_id: categoryId,
              competence_month: monthStart(month),
              limit_cents: limitCents,
              confirmed_at: new Date().toISOString(),
            },
            { onConflict: 'household_id,category_id,competence_month' },
          )
          .select('id'),
      );
    },
    onSuccess: invalidate,
  });
}

export function useCreateCategory() {
  const household = useHouseholdId();
  const invalidate = useInvalidatePlanning();
  return useMutation({
    mutationFn: async (input: { name: string; kind: CategoryRow['kind'] }) => {
      const rows = await must<{ id: string }[]>(
        supabase
          .from('categories')
          .insert({
            household_id: household.data,
            name: input.name.trim(),
            kind: input.kind,
            icon: 'tag',
          })
          .select('id'),
      );
      return rows[0]!.id;
    },
    onSuccess: invalidate,
  });
}

export function useSettlePlanned() {
  const invalidate = useInvalidatePlanning();
  return useMutation({
    mutationFn: async ({ id, settled }: { id: string; settled: boolean }) => {
      const { error } = await supabase.rpc('settle_planned_item', {
        p_item: id,
        p_settled: settled,
      });
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}
