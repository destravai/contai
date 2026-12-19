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

export interface InstitutionRow {
  id: string;
  code: string;
  name: string;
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
  payment_method: PaymentMethod | null;
  person_id: string | null;
  institution_id: string | null;
  source: TransactionSourceRow;
  merchant_normalized?: string | null;
}

export type TransactionSourceRow = 'manual' | 'import' | 'capture' | 'planned';
export type CategorizationStatusRow = 'uncategorized' | 'auto' | 'suggested' | 'user_confirmed';

export interface TransactionRow extends TransactionLiteRow {
  occurred_at: string;
  occurred_at_precision: 'exact' | 'date_only' | 'capture_time';
  merchant_raw: string | null;
  merchant_normalized: string | null;
  description: string | null;
  payment_method: PaymentMethod | null;
  person_id: string | null;
  source: TransactionSourceRow;
  source_app: string | null;
  categorization_status: CategorizationStatusRow;
  categorization_confidence: number | null;
  possible_duplicate_of: string | null;
  notes: string | null;
  /** Observação cifrada no aparelho (proteção das observações ligada). */
  notes_enc?: string | null;
  import_batch_id: string | null;
  created_at: string;
  /** Versão vista pelo usuário (para avisar edição concorrente ao sincronizar). */
  updated_at?: string;
}

export const TRANSACTION_COLUMNS =
  'id, type, amount_cents, category_id, occurred_on, occurred_at, occurred_at_precision, confirmation_status, ' +
  'deleted_at, planned_item_id, merchant_raw, merchant_normalized, description, payment_method, person_id, ' +
  'institution_id, ' +
  'source, source_app, categorization_status, categorization_confidence, possible_duplicate_of, notes, notes_enc, ' +
  'import_batch_id, created_at, updated_at';

export interface CategoryRuleRow {
  id: string;
  match_type: 'merchant_exact' | 'merchant_contains' | 'description_contains';
  pattern: string;
  source_app: string | null;
  category_id: string;
  hits: number;
  active: boolean;
  created_at: string;
}

export interface HouseholdPolicyRow {
  id: string;
  auto_confirm_min_confidence: number;
  review_all: boolean;
  review_above_cents: number | null;
}

export interface ImportBatchRow {
  id: string;
  format: 'csv' | 'ofx';
  rows_total: number;
  inserted: number;
  duplicates: number;
  flagged: number;
  pending_review: number;
  period_start: string | null;
  period_end: string | null;
  undone_at: string | null;
  created_at: string;
}
