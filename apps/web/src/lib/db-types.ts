/**
 * Linhas do banco usadas pelo PWA (subconjunto das colunas).
 * bigint de centavos chega como number (seguro até 2^53).
 */
import type { CategoryKind, PaymentMethod, PlannedItemStatus } from '@contai/shared';

export interface CategoryRow {
  id: string;
  household_id: string | null;
  slug: string | null;
  name: string;
  kind: CategoryKind;
  icon: string;
  color: string;
  sort_order: number;
}

export interface PersonRow {
  id: string;
  name: string;
  is_earner: boolean;
  sort_order: number;
}

export type IncomeRecurrence = 'monthly' | 'none';
export type FixedRecurrence = 'monthly' | 'yearly' | 'installments';

export interface IncomeSourceRow {
  id: string;
  person_id: string | null;
  category_id: string | null;
  name: string;
  origin: string | null;
  amount_cents: number;
  recurrence: IncomeRecurrence;
  expected_day: number | null;
  starts_on: string;
  active: boolean;
}

export interface FixedExpenseRow {
  id: string;
  category_id: string;
  person_id: string | null;
  name: string;
  amount_cents: number;
  due_day: number;
  recurrence: FixedRecurrence;
  installments_total: number | null;
  payment_method: PaymentMethod | null;
  starts_on: string;
  active: boolean;
}

export interface PlannedItemRow {
  id: string;
  source_type: 'income' | 'fixed_expense';
  income_source_id: string | null;
  fixed_expense_id: string | null;
  competence_month: string;
  due_date: string;
  amount_cents: number;
  status: PlannedItemStatus;
}

export interface BudgetRow {
  id: string;
  category_id: string;
  competence_month: string;
  limit_cents: number;
  suggested_cents: number | null;
}

export interface TransactionLiteRow {
  id: string;
  type: 'income' | 'expense' | 'transfer';
  amount_cents: number | null;
  category_id: string | null;
  occurred_on: string;
  confirmation_status: 'pending_review' | 'confirmed' | 'ignored';
  deleted_at: string | null;
  planned_item_id: string | null;
}
