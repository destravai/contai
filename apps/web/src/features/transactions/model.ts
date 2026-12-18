/**
 * Lógica pura das telas de lançamentos (sem React, sem rede) — testada em model.test.ts.
 */
import {
  categorize,
  decideConfirmation,
  looksLikeTransfer,
  normalizeMerchant,
  type CategorizationResult,
  type CategorizationRule,
  type CategorizeContext,
  type ConfirmationDecision,
  type ConfirmationPolicy,
  type HistoryEntry,
} from '@contai/categorization';
import { statementRowIds } from '@contai/dedup';
import type { StatementRow } from '@contai/statement-import';
import {
  sumCents,
  type Cents,
  type LocalDate,
  type PaymentMethod,
  type TransactionType,
} from '@contai/shared';
import type {
  CategoryRow,
  CategoryRuleRow,
  HouseholdPolicyRow,
  TransactionRow,
} from '../../lib/db-types';

// ---------------------------------------------------------------------------
// Contexto de categorização a partir das linhas do banco
// ---------------------------------------------------------------------------
export function buildCategorizeContext(
  categories: readonly CategoryRow[],
  rules: readonly CategoryRuleRow[],
  history: readonly { merchant_normalized: string; category_id: string; confirmations: number }[],
): CategorizeContext {
  return {
    categories: categories.map((c) => ({ id: c.id, kind: c.kind, slug: c.slug })),
    rules: rules.map((r): CategorizationRule => ({
      id: r.id,
      matchType: r.match_type,
      pattern: r.pattern,
      sourceApp: r.source_app,
      categoryId: r.category_id,
      active: r.active,
    })),
    history: history.map((h): HistoryEntry => ({
      merchantNormalized: h.merchant_normalized,
      categoryId: h.category_id,
      count: h.confirmations,
    })),
  };
}

export function policyFromRow(row: HouseholdPolicyRow | null | undefined): ConfirmationPolicy {
  return {
    autoConfirmMinConfidence: Number(row?.auto_confirm_min_confidence ?? 0.85),
    reviewAll: row?.review_all ?? false,
    reviewAboveCents: row?.review_above_cents ?? null,
  };
}

// ---------------------------------------------------------------------------
// Lista agrupada por dia
// ---------------------------------------------------------------------------
export interface DayGroup {
  date: LocalDate;
  items: TransactionRow[];
  /** Entradas − saídas confirmadas do dia (transferências não entram). */
  netCents: Cents;
}

export function signedAmount(t: Pick<TransactionRow, 'type' | 'amount_cents'>): Cents {
  if (t.amount_cents === null || t.type === 'transfer') return 0;
  return t.type === 'income' ? t.amount_cents : -t.amount_cents;
}

export function groupByDay(rows: readonly TransactionRow[]): DayGroup[] {
  const map = new Map<LocalDate, TransactionRow[]>();
  for (const r of rows) {
    const list = map.get(r.occurred_on) ?? [];
    list.push(r);
    map.set(r.occurred_on, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, items]) => ({
      date,
      items: [...items].sort((x, y) => (x.occurred_at < y.occurred_at ? 1 : -1)),
      netCents: sumCents(
        items.filter((i) => i.confirmation_status === 'confirmed').map(signedAmount),
      ),
    }));
}

export interface ListTotals {
  incomeCents: Cents;
  expenseCents: Cents;
  pending: number;
}

/** Totais da lista filtrada: só confirmados entram nos valores. */
export function listTotals(rows: readonly TransactionRow[]): ListTotals {
  const confirmed = rows.filter((r) => r.confirmation_status === 'confirmed');
  return {
    incomeCents: sumCents(
      confirmed.filter((r) => r.type === 'income').map((r) => r.amount_cents ?? 0),
    ),
    expenseCents: sumCents(
      confirmed.filter((r) => r.type === 'expense').map((r) => r.amount_cents ?? 0),
    ),
    pending: rows.filter((r) => r.confirmation_status === 'pending_review').length,
  };
}

/** Texto principal de um lançamento: estabelecimento, descrição ou o tipo. */
export function transactionTitle(
  t: Pick<TransactionRow, 'merchant_raw' | 'description' | 'type'>,
): string {
  return (
    t.merchant_raw?.trim() ||
    t.description?.trim() ||
    (t.type === 'income' ? 'Receita' : t.type === 'transfer' ? 'Transferência' : 'Despesa')
  );
}

// ---------------------------------------------------------------------------
// Busca: o PostgREST usa vírgulas e parênteses como sintaxe em `or=`
// ---------------------------------------------------------------------------
export function searchTerm(raw: string): string | null {
  const cleaned = raw
    .replace(/[,()*%\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 2 ? cleaned : null;
}

// ---------------------------------------------------------------------------
// Importação: linha de extrato → linha do lote (categorizada no aparelho)
// ---------------------------------------------------------------------------
export interface ImportRowPayload {
  external_id: string;
  occurred_on: LocalDate;
  type: TransactionType;
  amount_cents: Cents;
  merchant_raw: string | null;
  merchant_normalized: string | null;
  description: string | null;
  category_id: string | null;
  categorization_status: ConfirmationDecision['categorizationStatus'];
  categorization_confidence: number | null;
  categorization_rule_id: string | null;
  confirmation_status: ConfirmationDecision['confirmationStatus'];
  payment_method: PaymentMethod | null;
  person_id: string | null;
  institution_id: string | null;
}

export interface ImportPreviewRow extends ImportRowPayload {
  line: number;
  reason: string;
  reviewReason: ConfirmationDecision['reviewReason'];
}

export interface ImportOptions {
  /** Identifica a conta/arquivo de origem nas chaves (evita colisão entre bancos). */
  accountKey: string;
  paymentMethod: PaymentMethod | null;
  personId: string | null;
  institutionId?: string | null;
}

export async function buildImportRows(
  rows: readonly StatementRow[],
  ctx: CategorizeContext,
  policy: ConfirmationPolicy,
  options: ImportOptions,
): Promise<ImportPreviewRow[]> {
  const csvIds = await statementRowIds(
    rows.map((r) => ({
      occurredOn: r.occurredOn,
      signedAmountCents: r.signedAmountCents,
      description: r.description,
    })),
    options.accountKey,
  );

  return rows.map((r, i) => {
    const type: TransactionType = looksLikeTransfer(r.description)
      ? 'transfer'
      : r.signedAmountCents < 0
        ? 'expense'
        : 'income';
    const amountCents = Math.abs(r.signedAmountCents);
    const merchantNormalized = normalizeMerchant(r.description);
    const result: CategorizationResult = categorize(
      { type, merchantNormalized, description: r.description },
      ctx,
    );
    const decision = decideConfirmation(result, { type, amountCents }, policy);
    const externalId = r.bankId
      ? `ofx:${options.accountKey}:${r.bankId}`.slice(0, 200)
      : csvIds[i]!;
    return {
      line: r.line,
      external_id: externalId,
      occurred_on: r.occurredOn,
      type,
      amount_cents: amountCents,
      merchant_raw: r.description ? r.description.slice(0, 120) : null,
      merchant_normalized: merchantNormalized,
      description: null,
      category_id: decision.categoryId,
      categorization_status: decision.categorizationStatus,
      categorization_confidence: decision.confidence,
      categorization_rule_id: decision.categoryId ? result.ruleId : null,
      confirmation_status: decision.confirmationStatus,
      payment_method: options.paymentMethod,
      person_id: options.personId,
      institution_id: options.institutionId ?? null,
      reason: decision.categoryId ? result.reason : '',
      reviewReason: decision.reviewReason,
    };
  });
}

export interface ImportSummary {
  count: number;
  incomeCents: Cents;
  expenseCents: Cents;
  transfers: number;
  autoConfirmed: number;
  toReview: number;
  periodStart: LocalDate | null;
  periodEnd: LocalDate | null;
}

export function summarizeImport(rows: readonly ImportPreviewRow[]): ImportSummary {
  const dates = rows.map((r) => r.occurred_on).sort();
  return {
    count: rows.length,
    incomeCents: sumCents(rows.filter((r) => r.type === 'income').map((r) => r.amount_cents)),
    expenseCents: sumCents(rows.filter((r) => r.type === 'expense').map((r) => r.amount_cents)),
    transfers: rows.filter((r) => r.type === 'transfer').length,
    autoConfirmed: rows.filter((r) => r.confirmation_status === 'confirmed').length,
    toReview: rows.filter((r) => r.confirmation_status === 'pending_review').length,
    periodStart: dates[0] ?? null,
    periodEnd: dates[dates.length - 1] ?? null,
  };
}

/** Remove os campos só da prévia antes de enviar ao banco. */
export function toPayload(rows: readonly ImportPreviewRow[]): ImportRowPayload[] {
  return rows.map(({ line: _l, reason: _r, reviewReason: _rr, ...payload }) => payload);
}

// ---------------------------------------------------------------------------
// Frase da revisão ("Identifiquei uma despesa de R$ … em …")
// ---------------------------------------------------------------------------
const TYPE_WORD: Record<TransactionType, string> = {
  expense: 'uma despesa',
  income: 'uma receita',
  transfer: 'uma transferência',
};

export function reviewSentence(
  t: Pick<TransactionRow, 'type' | 'merchant_raw' | 'description'>,
  amountText: string | null,
  dateText: string,
): string {
  const where = t.merchant_raw?.trim() || t.description?.trim();
  const value = amountText ? ` de ${amountText}` : ' sem valor informado';
  return `Identifiquei ${TYPE_WORD[t.type]}${value}${where ? ` em ${where}` : ''} em ${dateText}.`;
}

/** Para escolher categoria: gastos do dia a dia antes das contas fixas (ordem estável). */
export function sortForPicking<T extends Pick<CategoryRow, 'kind' | 'sort_order'>>(
  cats: readonly T[],
): T[] {
  const rank = (k: CategoryRow['kind']) => (k === 'variable' ? 0 : k === 'fixed' ? 1 : 2);
  return [...cats].sort((a, b) => rank(a.kind) - rank(b.kind) || a.sort_order - b.sort_order);
}
