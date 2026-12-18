import type { Cents, ConfirmationStatus, TransactionType } from '@contai/shared';
import type { CategorizationResult } from './categorize';

/** Política de confirmação do domicílio (doc 04 §4.5). */
export interface ConfirmationPolicy {
  /** Confiança mínima para confirmar sem perguntar. Padrão 0,85. */
  autoConfirmMinConfidence: number;
  /** Exigir revisão de tudo que não foi lançado à mão. */
  reviewAll: boolean;
  /** Exigir revisão acima deste valor (null = sem limite). */
  reviewAboveCents: Cents | null;
}

export const DEFAULT_POLICY: ConfirmationPolicy = {
  autoConfirmMinConfidence: 0.85,
  reviewAll: false,
  reviewAboveCents: null,
};

/** Abaixo disto a sugestão não é mostrada: perguntamos sem sugerir. */
export const SUGGESTION_MIN_CONFIDENCE = 0.5;

export type CategorizationStatus = 'uncategorized' | 'auto' | 'suggested' | 'user_confirmed';

export interface ConfirmationDecision {
  categoryId: string | null;
  categorizationStatus: CategorizationStatus;
  confidence: number | null;
  confirmationStatus: ConfirmationStatus;
  /** Motivo da revisão, para a interface. */
  reviewReason:
    'none' | 'low_confidence' | 'no_category' | 'review_all' | 'above_limit' | 'missing_amount';
}

/**
 * Decide se um lançamento automático (importação/captura) entra confirmado ou vai para a fila de revisão.
 * Lançamentos manuais não passam por aqui: o próprio usuário escolheu a categoria.
 */
export function decideConfirmation(
  result: CategorizationResult,
  tx: { type: TransactionType; amountCents: Cents | null },
  policy: ConfirmationPolicy = DEFAULT_POLICY,
): ConfirmationDecision {
  const hasSuggestion =
    result.categoryId !== null && result.confidence >= SUGGESTION_MIN_CONFIDENCE;
  const categoryId = hasSuggestion ? result.categoryId : null;
  const confidence = hasSuggestion ? result.confidence : null;

  const forced: ConfirmationDecision['reviewReason'] | null =
    tx.amountCents === null
      ? 'missing_amount'
      : policy.reviewAll
        ? 'review_all'
        : policy.reviewAboveCents !== null && tx.amountCents > policy.reviewAboveCents
          ? 'above_limit'
          : null;

  // Transferência não tem categoria: só vai para revisão se a política exigir.
  if (tx.type === 'transfer') {
    return {
      categoryId: null,
      categorizationStatus: 'uncategorized',
      confidence: null,
      confirmationStatus: forced ? 'pending_review' : 'confirmed',
      reviewReason: forced ?? 'none',
    };
  }

  if (!hasSuggestion) {
    return {
      categoryId: null,
      categorizationStatus: 'uncategorized',
      confidence: null,
      confirmationStatus: 'pending_review',
      reviewReason: forced ?? 'no_category',
    };
  }

  if (!forced && result.confidence >= policy.autoConfirmMinConfidence) {
    return {
      categoryId,
      categorizationStatus: 'auto',
      confidence,
      confirmationStatus: 'confirmed',
      reviewReason: 'none',
    };
  }

  return {
    categoryId,
    categorizationStatus: 'suggested',
    confidence,
    confirmationStatus: 'pending_review',
    reviewReason: forced ?? 'low_confidence',
  };
}
