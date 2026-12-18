import type {
  Cents,
  CategoryKind,
  ConfirmationStatus,
  LocalDate,
  Month,
  PaymentMethod,
  PlannedItemKind,
  PlannedItemStatus,
  TimeContext,
  TransactionSource,
  TransactionType,
} from '@contai/shared';

/**
 * Entradas do motor: projeções mínimas das tabelas, sem I/O.
 * O chamador (PWA ou Edge Function) busca os dados e entrega aqui.
 */
export interface EngineCategory {
  id: string;
  kind: CategoryKind;
}

export interface EnginePlannedItem {
  id: string;
  kind: PlannedItemKind;
  amountCents: Cents;
  dueDate: LocalDate;
  status: PlannedItemStatus;
  categoryId?: string | null;
  /** Dimensões herdadas da receita/despesa fixa de origem (para filtros). */
  personId?: string | null;
  paymentMethod?: PaymentMethod | null;
}

export interface EngineTransaction {
  id: string;
  type: TransactionType;
  /** `null` quando a origem não informou valor (só possível em revisão). */
  amountCents: Cents | null;
  categoryId: string | null;
  occurredOn: LocalDate;
  confirmationStatus: ConfirmationStatus;
  deleted: boolean;
  plannedItemId: string | null;
  /** Dimensões usadas apenas pelos filtros do painel. */
  paymentMethod?: PaymentMethod | null;
  personId?: string | null;
  institutionId?: string | null;
  source?: TransactionSource;
  /** Estabelecimento normalizado (recorrências no fechamento). */
  merchant?: string | null;
}

export interface EngineBudget {
  categoryId: string;
  limitCents: Cents;
}

/** Gasto realizado de meses anteriores, por categoria (para projeção). */
export interface EngineHistoryEntry {
  categoryId: string;
  month: Month;
  spentCents: Cents;
}

export interface EngineInput {
  month: Month;
  today: LocalDate;
  categories: EngineCategory[];
  planned: EnginePlannedItem[];
  budgets: EngineBudget[];
  transactions: EngineTransaction[];
  history?: EngineHistoryEntry[];
}

export type BudgetStatus = 'ok' | 'warning' | 'danger' | 'over' | 'no_budget';

export interface CategorySummary {
  categoryId: string;
  limitCents: Cents;
  spentCents: Cents;
  /** Pode ser negativo quando o orçamento foi ultrapassado. */
  remainingCents: Cents;
  /** `null` quando não há orçamento definido (limite zero). */
  consumedRatio: number | null;
  status: BudgetStatus;
  /** Quanto seria "normal" ter gasto até hoje num ritmo linear. */
  expectedByNowCents: Cents;
  projectedCents: Cents;
}

export type ProjectionMethod = 'pace' | 'history' | 'budget' | 'closed';

export interface MonthSummary {
  month: Month;
  time: TimeContext;
  income: {
    plannedCents: Cents;
    realizedCents: Cents;
    pendingCents: Cents;
    committedByFixedRatio: number | null;
  };
  fixed: {
    plannedCents: Cents;
    paidCents: Cents;
    pendingCents: Cents;
  };
  variable: {
    budgetCents: Cents;
    spentCents: Cents;
    remainingPositiveCents: Cents;
    consumedRatio: number | null;
  };
  expenses: {
    realizedCents: Cents;
    uncategorizedCents: Cents;
  };
  balances: {
    /** Renda prevista − fixas previstas − orçamento variável. */
    plannedCents: Cents;
    /** Recebido − pago no mês (saldo contábil do mês). */
    cashCents: Cents;
    /** Fixas pendentes + orçamento variável ainda não usado. */
    committedCents: Cents;
    /** Caixa − comprometido. */
    availableCents: Cents;
  };
  dailyLimitCents: Cents;
  projection: {
    method: ProjectionMethod;
    incomeCents: Cents;
    variableCents: Cents;
    expensesCents: Cents;
    closingBalanceCents: Cents;
  };
  categories: CategorySummary[];
}
