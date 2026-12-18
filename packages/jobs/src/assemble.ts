import {
  buildClosing,
  historyFrom,
  HISTORY_WINDOW_MONTHS,
  type Alert,
  type AlertInput,
  type AlertKind,
  type AlertLabels,
  type AlertReviewState,
  type AlertSettings,
  type ClosingInput,
  type EngineInput,
  type MonthlyClosing,
} from '@contai/finance-engine';
import {
  addMonths,
  type CategoryKind,
  type LocalDate,
  type Month,
  type PaymentMethod,
  type PlannedItemStatus,
} from '@contai/shared';

// ---------------------------------------------------------------------------
// Linhas do banco → entradas do motor. Funções puras, usadas pelo PWA e pelo job
// diário: os dois calculam pelo mesmo caminho.
// ---------------------------------------------------------------------------

export interface CategoryLite {
  id: string;
  name: string;
  kind: CategoryKind;
}
export interface IncomeLite {
  id: string;
  name: string;
  category_id: string | null;
  person_id: string | null;
}
export interface FixedLite {
  id: string;
  name: string;
  category_id: string;
  person_id: string | null;
  payment_method: PaymentMethod | null;
}
export interface PlannedLite {
  id: string;
  source_type: 'income' | 'fixed_expense';
  income_source_id: string | null;
  fixed_expense_id: string | null;
  competence_month: string;
  due_date: string;
  amount_cents: number;
  status: PlannedItemStatus;
}
export interface BudgetLite {
  category_id: string;
  competence_month: string;
  limit_cents: number;
}
export interface TransactionLite {
  id: string;
  type: 'income' | 'expense' | 'transfer';
  amount_cents: number | null;
  category_id: string | null;
  occurred_on: string;
  confirmation_status: 'pending_review' | 'confirmed' | 'ignored';
  deleted_at: string | null;
  planned_item_id: string | null;
  payment_method?: PaymentMethod | null;
  person_id?: string | null;
  institution_id?: string | null;
  source?: 'manual' | 'import' | 'capture' | 'planned';
  merchant_normalized?: string | null;
}
export interface PendingReviewLite {
  id: string;
  amount_cents: number | null;
  created_at: string;
  possible_duplicate_of: string | null;
}
export interface AlertSettingsRow {
  budget_thresholds: number[];
  pace_margin_pp: number;
  due_soon_days: number;
  income_late_days: number;
  disabled_kinds: string[];
}

export interface MonthRows {
  planned: PlannedLite[];
  budgets: BudgetLite[];
  transactions: TransactionLite[];
}

export const monthStart = (month: Month): LocalDate => `${month}-01`;

export function toEngineInput(
  month: Month,
  todayDate: LocalDate,
  categories: Pick<CategoryLite, 'id' | 'kind'>[],
  data: MonthRows,
  incomes: Omit<IncomeLite, 'name'>[] = [],
  fixed: Omit<FixedLite, 'name'>[] = [],
): EngineInput {
  const fixedById = new Map(fixed.map((f) => [f.id, f]));
  const incomeById = new Map(incomes.map((i) => [i.id, i]));
  return {
    month,
    today: todayDate,
    categories: categories.map((c) => ({ id: c.id, kind: c.kind })),
    planned: data.planned.map((p) => {
      const f = p.fixed_expense_id ? fixedById.get(p.fixed_expense_id) : undefined;
      const i = p.income_source_id ? incomeById.get(p.income_source_id) : undefined;
      return {
        id: p.id,
        kind: p.source_type,
        amountCents: p.amount_cents,
        dueDate: p.due_date,
        status: p.status,
        categoryId: (p.fixed_expense_id ? f?.category_id : i?.category_id) ?? null,
        personId: (p.fixed_expense_id ? f?.person_id : i?.person_id) ?? null,
        paymentMethod: p.fixed_expense_id ? (f?.payment_method ?? null) : null,
      };
    }),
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
      ...(t.source ? { source: t.source } : {}),
      merchant: t.merchant_normalized ?? null,
    })),
  };
}

/** Separa linhas de vários meses (já buscadas num intervalo) por mês. */
export function rowsOfMonth(rows: MonthRows, month: Month): MonthRows {
  const start = monthStart(month);
  return {
    planned: rows.planned.filter((p) => p.competence_month === start),
    budgets: rows.budgets.filter((b) => b.competence_month === start),
    transactions: rows.transactions.filter((t) => t.occurred_on.startsWith(month)),
  };
}

export interface HouseholdData {
  categories: CategoryLite[];
  incomes: IncomeLite[];
  fixed: FixedLite[];
  /** Linhas do intervalo [from, to] (meses inclusive). */
  rows: MonthRows;
  pendingReview: PendingReviewLite[];
  settings: AlertSettingsRow | null;
}

/** Entradas do motor de `from` a `to`, em ordem cronológica, com histórico para a projeção. */
export function monthInputs(
  data: HouseholdData,
  months: Month[],
  todayDate: LocalDate,
): EngineInput[] {
  const plain = months.map((m) =>
    toEngineInput(
      m,
      todayDate,
      data.categories,
      rowsOfMonth(data.rows, m),
      data.incomes,
      data.fixed,
    ),
  );
  return plain.map((input, i) => ({
    ...input,
    history: historyFrom(plain.slice(Math.max(0, i - HISTORY_WINDOW_MONTHS), i)),
  }));
}

export function monthsBetween(from: Month, to: Month): Month[] {
  const out: Month[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}

export function settingsFromRow(row: AlertSettingsRow | null): Partial<AlertSettings> {
  if (!row) return {};
  return {
    budgetThresholds: row.budget_thresholds,
    paceMarginPp: row.pace_margin_pp,
    dueSoonDays: row.due_soon_days,
    incomeLateDays: row.income_late_days,
    disabledKinds: row.disabled_kinds as AlertKind[],
  };
}

export function reviewFromRows(rows: PendingReviewLite[]): AlertReviewState {
  const oldest = rows.reduce<string | null>(
    (min, r) => (min === null || r.created_at < min ? r.created_at : min),
    null,
  );
  return {
    pendingCount: rows.length,
    oldestPendingAt: oldest,
    duplicates: rows
      .filter((r) => Boolean(r.possible_duplicate_of))
      .map((r) => ({ id: r.id, amountCents: r.amount_cents })),
  };
}

/** Nomes para os textos dos alertas; nada é inventado quando falta o nome. */
export function labelsFrom(
  categories: Pick<CategoryLite, 'id' | 'name'>[],
  incomes: Pick<IncomeLite, 'id' | 'name'>[],
  fixed: Pick<FixedLite, 'id' | 'name'>[],
  planned: Pick<PlannedLite, 'id' | 'income_source_id' | 'fixed_expense_id'>[],
  transactions: Pick<TransactionLite, 'id' | 'merchant_normalized'>[],
): AlertLabels {
  const cat = new Map(categories.map((c) => [c.id, c.name]));
  const src = new Map<string, string>([
    ...incomes.map((i) => [i.id, i.name] as const),
    ...fixed.map((f) => [f.id, f.name] as const),
  ]);
  const plannedName = new Map(
    planned.map((p) => [p.id, src.get(p.income_source_id ?? p.fixed_expense_id ?? '')]),
  );
  const merchant = new Map(transactions.map((t) => [t.id, t.merchant_normalized]));
  return {
    category: (id) => cat.get(id) ?? 'Categoria',
    planned: (id) => plannedName.get(id) ?? 'Conta prevista',
    transaction: (id) => merchant.get(id) || 'lançamento sem estabelecimento',
  };
}

/** Janela de meses que o job (e a tela de fechamento) precisam ler. */
export const LOOKBACK_MONTHS = 6;

export function alertInputFor(
  data: HouseholdData,
  current: Month,
  todayDate: LocalDate,
  now: Date,
): AlertInput {
  const months = monthsBetween(addMonths(current, -LOOKBACK_MONTHS), current);
  const inputs = monthInputs(data, months, todayDate);
  const cur = inputs.at(-1)!;
  const previous = inputs.at(-2);
  return {
    current: cur,
    ...(previous ? { previous } : {}),
    pastTransactions: inputs.slice(0, -1).flatMap((i) => i.transactions),
    review: reviewFromRows(data.pendingReview),
    now: now.toISOString(),
    settings: settingsFromRow(data.settings),
  };
}

/** Há algo a fechar no mês? (sem nenhum dado, o fechamento seria só zeros) */
export function hasMonthData(rows: MonthRows): boolean {
  return (
    rows.planned.length > 0 ||
    rows.transactions.some((t) => t.deleted_at === null && t.confirmation_status === 'confirmed')
  );
}

export function closingInputFor(
  data: HouseholdData,
  month: Month,
  todayDate: LocalDate,
): ClosingInput {
  const months = monthsBetween(addMonths(month, -(LOOKBACK_MONTHS - 1)), month);
  const next = addMonths(month, 1);
  const nextPlanned = rowsOfMonth(data.rows, next).planned;
  const sum = (kind: PlannedLite['source_type']) =>
    nextPlanned
      .filter((p) => p.source_type === kind && p.status !== 'skipped')
      .reduce((s, p) => s + p.amount_cents, 0);
  return {
    months: monthInputs(data, months, todayDate),
    next: {
      month: next,
      plannedIncomeCents: sum('income'),
      plannedFixedCents: sum('fixed_expense'),
    },
  };
}

export function closingFor(
  data: HouseholdData,
  month: Month,
  todayDate: LocalDate,
): MonthlyClosing {
  return buildClosing(closingInputFor(data, month, todayDate));
}

// ---------------------------------------------------------------------------
// Resultado → linhas do banco
// ---------------------------------------------------------------------------
export function alertRow(householdId: string, a: Alert) {
  return {
    household_id: householdId,
    kind: a.kind,
    dedupe_key: a.dedupeKey,
    severity: a.severity,
    competence_month: monthStart(a.month),
    impact_cents: Math.max(0, Math.round(a.impactCents)),
    payload: a.payload,
  };
}

/** A fotografia guarda o resumo do motor; a proposta vai à parte para edição. */
export function closingRow(householdId: string, c: MonthlyClosing, source: 'user' | 'job') {
  const { proposal, ...snapshot } = c;
  return {
    household_id: householdId,
    competence_month: monthStart(c.month),
    snapshot,
    proposal,
    source,
  };
}
