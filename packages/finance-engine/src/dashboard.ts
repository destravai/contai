import { addMonths, daysInMonth, monthOf } from '@contai/shared';
import type {
  Cents,
  CategoryKind,
  LocalDate,
  Month,
  PaymentMethod,
  TransactionSource,
} from '@contai/shared';
import { computeMonthSummary, isCountable } from './month-summary';
import type {
  CategorySummary,
  EngineHistoryEntry,
  EngineInput,
  EnginePlannedItem,
  MonthSummary,
} from './types';

// ---------------------------------------------------------------------------
// Filtros (doc 04 §4.3): uma única função recorta a entrada; todos os números
// do painel saem do mesmo motor a partir da entrada recortada.
// ---------------------------------------------------------------------------

/** `'none'` em categoria significa "sem categoria". */
export interface DashboardFilters {
  category?: string;
  type?: 'income' | 'expense';
  paymentMethod?: PaymentMethod;
  personId?: string;
  institutionId?: string;
  source?: TransactionSource;
}

export const NO_CATEGORY = 'none';

export function hasFilters(f: DashboardFilters): boolean {
  return Object.values(f).some((v) => v !== undefined && v !== '');
}

/**
 * Filtros que orçamentos e itens previstos não carregam. Quando algum deles está
 * ativo, o painel mostra só o que corresponde ao filtro: orçamentos saem da conta
 * e itens previstos só ficam se tiverem a dimensão (pessoa/forma de pagamento).
 */
function onlyTransactionDims(f: DashboardFilters): boolean {
  return Boolean(f.institutionId || f.source);
}

function categoryMatches(categoryId: string | null | undefined, wanted: string): boolean {
  return wanted === NO_CATEGORY ? !categoryId : categoryId === wanted;
}

export function applyFilters(input: EngineInput, f: DashboardFilters): EngineInput {
  if (!hasFilters(f)) return input;

  const transactions = input.transactions.filter(
    (t) =>
      (!f.category || categoryMatches(t.categoryId, f.category)) &&
      (!f.type || t.type === f.type) &&
      (!f.paymentMethod || t.paymentMethod === f.paymentMethod) &&
      (!f.personId || t.personId === f.personId) &&
      (!f.institutionId || t.institutionId === f.institutionId) &&
      (!f.source || t.source === f.source),
  );

  const planned = onlyTransactionDims(f)
    ? []
    : input.planned.filter(
        (p) =>
          (!f.category || categoryMatches(p.categoryId, f.category)) &&
          (!f.type || (f.type === 'income') === (p.kind === 'income')) &&
          (!f.paymentMethod || p.paymentMethod === f.paymentMethod) &&
          (!f.personId || p.personId === f.personId),
      );

  // Orçamentos só têm categoria: valem sem filtro, com filtro de categoria ou de "despesas".
  const budgetsApply =
    !f.paymentMethod && !f.personId && !onlyTransactionDims(f) && f.type !== 'income';
  const budgets = budgetsApply
    ? input.budgets.filter((b) => !f.category || b.categoryId === f.category)
    : [];
  const history: EngineHistoryEntry[] | undefined = budgetsApply
    ? input.history?.filter((h) => !f.category || h.categoryId === f.category)
    : [];

  return { ...input, transactions, planned, budgets, history };
}

// ---------------------------------------------------------------------------
// Eventos realizados: exatamente o que o resumo do mês soma como realizado.
// ---------------------------------------------------------------------------

export interface RealizedEvent {
  date: LocalDate;
  type: 'income' | 'expense';
  amountCents: Cents;
  categoryId: string | null;
}

function monthDates(month: Month): LocalDate[] {
  return Array.from(
    { length: daysInMonth(month) },
    (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`,
  );
}

/**
 * Item previsto liquidado sem lançamento não tem data de pagamento registrada:
 * conta no vencimento, ou hoje se foi marcado antes do vencimento.
 */
function settlementDate(p: EnginePlannedItem, today: LocalDate): LocalDate {
  return monthOf(today) === monthOf(p.dueDate) && today < p.dueDate ? today : p.dueDate;
}

export function realizedEvents(input: EngineInput): RealizedEvent[] {
  const countable = input.transactions.filter((t) => isCountable(t, input.month));
  const settledByTx = new Set(countable.map((t) => t.plannedItemId).filter(Boolean));
  const events: RealizedEvent[] = [];

  for (const t of countable) {
    if (t.type === 'transfer') continue;
    events.push({
      date: t.occurredOn,
      type: t.type,
      amountCents: t.amountCents,
      categoryId: t.categoryId,
    });
  }
  for (const p of input.planned) {
    if (monthOf(p.dueDate) !== input.month || p.status === 'skipped') continue;
    if (settledByTx.has(p.id)) continue;
    if (p.status !== 'paid' && p.status !== 'received') continue;
    events.push({
      date: settlementDate(p, input.today),
      type: p.kind === 'income' ? 'income' : 'expense',
      amountCents: p.amountCents,
      categoryId: p.categoryId ?? null,
    });
  }
  return events.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------------------------------------------------------------------------
// Séries diárias (gráficos 3, 4, 6 e 8)
// ---------------------------------------------------------------------------

export interface DailyPoint {
  date: LocalDate;
  day: number;
  /** Dia ainda não aconteceu: séries realizadas ficam `null`. */
  future: boolean;
  incomeCents: Cents;
  expenseCents: Cents;
  cumulativeExpenseCents: Cents | null;
  /** Fixas previstas até o vencimento + orçamento variável distribuído por igual. */
  plannedCumulativeExpenseCents: Cents;
  availableCents: Cents | null;
}

/** Recorte da entrada "como estava" ao fim do dia `d`. */
function asOf(input: EngineInput, d: LocalDate): EngineInput {
  return {
    ...input,
    today: d,
    transactions: input.transactions.filter((t) => t.occurredOn <= d),
    planned: input.planned.map((p) =>
      (p.status === 'paid' || p.status === 'received') && settlementDate(p, input.today) > d
        ? { ...p, status: 'pending' as const }
        : p,
    ),
  };
}

export function dailySeries(input: EngineInput, summary?: MonthSummary): DailyPoint[] {
  const s = summary ?? computeMonthSummary(input);
  const dates = monthDates(input.month);
  const total = dates.length;
  const events = realizedEvents(input);

  const fixedByDay = new Map<LocalDate, Cents>();
  for (const p of input.planned) {
    if (p.kind !== 'fixed_expense' || p.status === 'skipped') continue;
    if (monthOf(p.dueDate) !== input.month) continue;
    fixedByDay.set(p.dueDate, (fixedByDay.get(p.dueDate) ?? 0) + p.amountCents);
  }

  let fixedCum = 0;
  let realizedCum = 0;
  return dates.map((date, i) => {
    const future = date > input.today;
    let incomeCents = 0;
    let expenseCents = 0;
    for (const e of events) {
      if (e.date !== date) continue;
      if (e.type === 'income') incomeCents += e.amountCents;
      else expenseCents += e.amountCents;
    }
    realizedCum += expenseCents;
    fixedCum += fixedByDay.get(date) ?? 0;
    return {
      date,
      day: i + 1,
      future,
      incomeCents,
      expenseCents,
      cumulativeExpenseCents: future ? null : realizedCum,
      plannedCumulativeExpenseCents:
        fixedCum + Math.round((s.variable.budgetCents * (i + 1)) / total),
      availableCents: future
        ? null
        : computeMonthSummary(asOf(input, date)).balances.availableCents,
    };
  });
}

// ---------------------------------------------------------------------------
// Gastos por categoria/segmento (gráfico 5)
// ---------------------------------------------------------------------------

export interface CategorySpend {
  /** `null` = sem categoria; `'other'` = demais categorias agrupadas. */
  categoryId: string | null;
  kind: CategoryKind | null;
  spentCents: Cents;
  share: number;
}

export const OTHER_GROUP = 'other';

export function spendingByCategory(input: EngineInput): CategorySpend[] {
  const kindOf = new Map(input.categories.map((c) => [c.id, c.kind]));
  const by = new Map<string | null, Cents>();
  let total = 0;
  for (const e of realizedEvents(input)) {
    if (e.type !== 'expense') continue;
    by.set(e.categoryId, (by.get(e.categoryId) ?? 0) + e.amountCents);
    total += e.amountCents;
  }
  return [...by.entries()]
    .filter(([, v]) => v > 0)
    .map(([categoryId, spentCents]) => ({
      categoryId,
      kind: categoryId ? (kindOf.get(categoryId) ?? null) : null,
      spentCents,
      share: total > 0 ? spentCents / total : 0,
    }))
    .sort((a, b) => b.spentCents - a.spentCents);
}

/** Mantém as `n` maiores e agrupa o restante em "Outras" (nunca gera cor nova). */
export function foldTop(list: CategorySpend[], n: number): CategorySpend[] {
  if (list.length <= n) return list;
  const head = list.slice(0, n - 1);
  const rest = list.slice(n - 1);
  const spentCents = rest.reduce((acc, c) => acc + c.spentCents, 0);
  const share = rest.reduce((acc, c) => acc + c.share, 0);
  return [...head, { categoryId: OTHER_GROUP, kind: null, spentCents, share }];
}

/** Total gasto por natureza: fixas, variáveis e sem categoria. */
export function spendingByKind(list: CategorySpend[]): {
  fixedCents: Cents;
  variableCents: Cents;
  otherCents: Cents;
} {
  let fixedCents = 0;
  let variableCents = 0;
  let otherCents = 0;
  for (const c of list) {
    if (c.kind === 'fixed') fixedCents += c.spentCents;
    else if (c.kind === 'variable') variableCents += c.spentCents;
    else otherCents += c.spentCents;
  }
  return { fixedCents, variableCents, otherCents };
}

// ---------------------------------------------------------------------------
// Receita × despesas (gráfico 1) e orçamento × realizado (gráfico 2)
// ---------------------------------------------------------------------------

export interface IncomeVsExpenses {
  income: { plannedCents: Cents; realizedCents: Cents; projectedCents: Cents };
  expenses: { plannedCents: Cents; realizedCents: Cents; projectedCents: Cents };
  /** Receita realizada − despesa realizada. */
  resultCents: Cents;
}

export function incomeVsExpenses(s: MonthSummary): IncomeVsExpenses {
  return {
    income: {
      plannedCents: s.income.plannedCents,
      realizedCents: s.income.realizedCents,
      projectedCents: s.projection.incomeCents,
    },
    expenses: {
      plannedCents: s.fixed.plannedCents + s.variable.budgetCents,
      realizedCents: s.expenses.realizedCents,
      projectedCents: s.projection.expensesCents,
    },
    resultCents: s.income.realizedCents - s.expenses.realizedCents,
  };
}

/** Categorias variáveis com orçamento ou gasto, da mais consumida para a menos. */
export function budgetRows(s: MonthSummary): CategorySummary[] {
  return s.categories
    .filter((c) => c.limitCents > 0 || c.spentCents > 0)
    .sort((a, b) => {
      const ra = a.consumedRatio ?? Number.POSITIVE_INFINITY;
      const rb = b.consumedRatio ?? Number.POSITIVE_INFINITY;
      return rb - ra || b.spentCents - a.spentCents;
    });
}

// ---------------------------------------------------------------------------
// Comparação mensal (gráfico 7)
// ---------------------------------------------------------------------------

export interface MonthComparison {
  month: Month;
  incomeCents: Cents;
  expensesCents: Cents;
  resultCents: Cents;
  /** Mês sem nenhum dado registrado (nem previsto, nem realizado). */
  empty: boolean;
}

export function monthlyComparison(inputs: EngineInput[]): MonthComparison[] {
  return inputs
    .map((input) => {
      const s = computeMonthSummary(input);
      const empty =
        input.transactions.every((t) => !isCountable(t, input.month)) &&
        input.planned.every((p) => monthOf(p.dueDate) !== input.month) &&
        input.budgets.length === 0;
      return {
        month: input.month,
        incomeCents: s.income.realizedCents,
        expensesCents: s.expenses.realizedCents,
        resultCents: s.income.realizedCents - s.expenses.realizedCents,
        empty,
      };
    })
    .sort((a, b) => a.month.localeCompare(b.month));
}

/** Meses da janela de comparação, do mais antigo para `month`. */
export function comparisonMonths(month: Month, count: number): Month[] {
  return Array.from({ length: count }, (_, i) => addMonths(month, i - count + 1));
}

/**
 * Histórico de gasto por categoria (entrada da projeção) a partir de meses
 * anteriores já calculados pelo mesmo motor.
 */
export function historyFrom(inputs: EngineInput[]): EngineHistoryEntry[] {
  const out: EngineHistoryEntry[] = [];
  for (const input of inputs) {
    for (const c of spendingByCategory(input)) {
      if (c.categoryId && c.kind === 'variable') {
        out.push({ categoryId: c.categoryId, month: input.month, spentCents: c.spentCents });
      }
    }
  }
  return out;
}
