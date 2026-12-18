import { addMonths, assertCents, monthOf, ratio, timeContext } from '@contai/shared';
import type { Cents } from '@contai/shared';
import type {
  BudgetStatus,
  CategorySummary,
  EngineInput,
  EnginePlannedItem,
  EngineTransaction,
  MonthSummary,
  ProjectionMethod,
} from './types';

/** Até este dia do mês o ritmo é considerado ruidoso demais para projetar. */
export const EARLY_MONTH_DAYS = 5;
/** Quantos meses anteriores entram na média histórica. */
export const HISTORY_WINDOW_MONTHS = 3;

export const BUDGET_WARNING_RATIO = 0.75;
export const BUDGET_DANGER_RATIO = 0.9;

export function budgetStatus(spent: Cents, limit: Cents): BudgetStatus {
  if (limit <= 0) return spent > 0 ? 'over' : 'no_budget';
  const r = spent / limit;
  if (r > 1) return 'over';
  if (r >= BUDGET_DANGER_RATIO) return 'danger';
  if (r >= BUDGET_WARNING_RATIO) return 'warning';
  return 'ok';
}

/** Transação que conta como realizada: confirmada, não excluída, com valor, no mês. */
export function isCountable(
  t: EngineTransaction,
  month: string,
): t is EngineTransaction & { amountCents: Cents } {
  return (
    t.confirmationStatus === 'confirmed' &&
    !t.deleted &&
    t.amountCents !== null &&
    monthOf(t.occurredOn) === month
  );
}

function sum(values: Iterable<Cents>): Cents {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/**
 * Calcula a fotografia financeira de um mês. Função pura e determinística:
 * mesma entrada, mesma saída. Nenhuma estimativa por IA entra aqui.
 */
export function computeMonthSummary(input: EngineInput): MonthSummary {
  const { month, today } = input;
  const time = timeContext(month, today);

  for (const t of input.transactions) if (t.amountCents !== null) assertCents(t.amountCents);
  for (const p of input.planned) assertCents(p.amountCents);
  for (const b of input.budgets) assertCents(b.limitCents);

  const kindOf = new Map(input.categories.map((c) => [c.id, c.kind]));
  const countable = input.transactions.filter((t) => isCountable(t, month));

  // --- Previsto × realizado (vínculo entre planned_items e transactions) ---
  const settledBy = new Map<string, Cents>();
  for (const t of countable) {
    if (t.plannedItemId)
      settledBy.set(t.plannedItemId, (settledBy.get(t.plannedItemId) ?? 0) + t.amountCents);
  }

  const activePlanned = input.planned.filter(
    (p) => p.status !== 'skipped' && monthOf(p.dueDate) === month,
  );
  const isSettled = (p: EnginePlannedItem) =>
    settledBy.has(p.id) || p.status === 'paid' || p.status === 'received';
  /** Itens marcados como liquidados sem transação vinculada contam pelo valor previsto. */
  const settledWithoutTx = (p: EnginePlannedItem) => isSettled(p) && !settledBy.has(p.id);

  const plannedIncome = activePlanned.filter((p) => p.kind === 'income');
  const plannedFixed = activePlanned.filter((p) => p.kind === 'fixed_expense');

  // --- Receitas ---
  const incomeTx = countable.filter((t) => t.type === 'income');
  const incomeRealized =
    sum(incomeTx.map((t) => t.amountCents)) +
    sum(plannedIncome.filter(settledWithoutTx).map((p) => p.amountCents));
  const incomePlanned = sum(plannedIncome.map((p) => p.amountCents));
  const incomePending = sum(plannedIncome.filter((p) => !isSettled(p)).map((p) => p.amountCents));

  // --- Despesas ---
  const expenseTx = countable.filter((t) => t.type === 'expense');
  const fixedIds = new Set(plannedFixed.map((p) => p.id));
  const fixedPlanned = sum(plannedFixed.map((p) => p.amountCents));
  const fixedPaidWithoutTx = sum(plannedFixed.filter(settledWithoutTx).map((p) => p.amountCents));
  const fixedPaid =
    sum(
      expenseTx
        .filter((t) => t.plannedItemId && fixedIds.has(t.plannedItemId))
        .map((t) => t.amountCents),
    ) + fixedPaidWithoutTx;
  const fixedPending = sum(plannedFixed.filter((p) => !isSettled(p)).map((p) => p.amountCents));

  const expensesRealized = sum(expenseTx.map((t) => t.amountCents)) + fixedPaidWithoutTx;
  const uncategorized = sum(
    expenseTx.filter((t) => t.categoryId === null).map((t) => t.amountCents),
  );

  // --- Orçamento variável por categoria ---
  const variableIds = new Set<string>();
  for (const c of input.categories) if (c.kind === 'variable') variableIds.add(c.id);
  const limits = new Map<string, Cents>();
  for (const b of input.budgets) {
    if (kindOf.get(b.categoryId) === 'variable') {
      limits.set(b.categoryId, (limits.get(b.categoryId) ?? 0) + b.limitCents);
    }
  }
  const spentBy = new Map<string, Cents>();
  for (const t of expenseTx) {
    if (t.categoryId && variableIds.has(t.categoryId)) {
      spentBy.set(t.categoryId, (spentBy.get(t.categoryId) ?? 0) + t.amountCents);
    }
  }

  const historyWindow = new Set(
    Array.from({ length: HISTORY_WINDOW_MONTHS }, (_, i) => addMonths(month, -(i + 1))),
  );
  const historyBy = new Map<string, Cents[]>();
  for (const h of input.history ?? []) {
    if (!historyWindow.has(h.month)) continue;
    const list = historyBy.get(h.categoryId) ?? [];
    list.push(assertCents(h.spentCents));
    historyBy.set(h.categoryId, list);
  }

  const early =
    time.phase === 'future' || (time.phase === 'current' && time.daysElapsed <= EARLY_MONTH_DAYS);
  let usedHistory = false;

  const categories: CategorySummary[] = [...variableIds].map((categoryId) => {
    const limitCents = limits.get(categoryId) ?? 0;
    const spentCents = spentBy.get(categoryId) ?? 0;

    let projectedCents: Cents;
    if (time.phase === 'past') {
      projectedCents = spentCents;
    } else if (early) {
      const hist = historyBy.get(categoryId);
      if (hist && hist.length > 0) {
        usedHistory = true;
        projectedCents = Math.max(spentCents, Math.round(sum(hist) / hist.length));
      } else {
        projectedCents = Math.max(spentCents, limitCents);
      }
    } else {
      projectedCents = Math.round((spentCents / time.daysElapsed) * time.daysInMonth);
    }

    return {
      categoryId,
      limitCents,
      spentCents,
      remainingCents: limitCents - spentCents,
      consumedRatio: limitCents > 0 ? spentCents / limitCents : null,
      status: budgetStatus(spentCents, limitCents),
      expectedByNowCents: Math.round((limitCents * time.daysElapsed) / time.daysInMonth),
      projectedCents,
    };
  });

  const variableBudget = sum(categories.map((c) => c.limitCents));
  const variableSpent = sum(categories.map((c) => c.spentCents));
  const variableRemainingPositive = sum(categories.map((c) => Math.max(0, c.remainingCents)));
  const variableProjected = sum(categories.map((c) => c.projectedCents));

  // --- Saldos ---
  const cash = incomeRealized - expensesRealized;
  const committed = fixedPending + variableRemainingPositive;

  const method: ProjectionMethod =
    time.phase === 'past' ? 'closed' : early ? (usedHistory ? 'history' : 'budget') : 'pace';
  const projectedIncome = incomeRealized + incomePending;
  const projectedExpenses = expensesRealized - variableSpent + variableProjected + fixedPending;

  return {
    month,
    time,
    income: {
      plannedCents: incomePlanned,
      realizedCents: incomeRealized,
      pendingCents: incomePending,
      committedByFixedRatio: ratio(fixedPlanned, incomePlanned),
    },
    fixed: { plannedCents: fixedPlanned, paidCents: fixedPaid, pendingCents: fixedPending },
    variable: {
      budgetCents: variableBudget,
      spentCents: variableSpent,
      remainingPositiveCents: variableRemainingPositive,
      consumedRatio: ratio(variableSpent, variableBudget),
    },
    expenses: { realizedCents: expensesRealized, uncategorizedCents: uncategorized },
    balances: {
      plannedCents: incomePlanned - fixedPlanned - variableBudget,
      cashCents: cash,
      committedCents: committed,
      availableCents: cash - committed,
    },
    dailyLimitCents:
      time.daysRemaining > 0 ? Math.floor(variableRemainingPositive / time.daysRemaining) : 0,
    projection: {
      method,
      incomeCents: projectedIncome,
      variableCents: variableProjected,
      expensesCents: projectedExpenses,
      closingBalanceCents: projectedIncome - projectedExpenses,
    },
    categories,
  };
}
