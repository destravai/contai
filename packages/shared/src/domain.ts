/** Tipos de domínio compartilhados entre PWA, Edge Functions e motores. */

export type TransactionType = 'income' | 'expense' | 'transfer';
export type CategoryKind = 'income' | 'fixed' | 'variable';
export type ConfirmationStatus = 'pending_review' | 'confirmed' | 'ignored';
export type PlannedItemKind = 'income' | 'fixed_expense';
export type PlannedItemStatus = 'pending' | 'paid' | 'received' | 'skipped';
export type TransactionSource = 'manual' | 'import' | 'capture' | 'planned';
export type PaymentMethod = 'pix' | 'debit' | 'credit' | 'boleto' | 'ted' | 'cash' | 'other';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pix: 'Pix',
  debit: 'Débito',
  credit: 'Crédito',
  boleto: 'Boleto',
  ted: 'TED/DOC',
  cash: 'Dinheiro',
  other: 'Outro',
};
