// Regras puras da revisão de capturas (testáveis sem plugin nem servidor).
import type { PaymentMethod } from '@contai/shared';
import { normalizeMerchant } from '@contai/categorization';
import { suggestFromCapture, type CaptureSuggestion } from '@contai/capture-parser';
import type { NativeCapture } from '../../native/notificationCapture';
import type { ReviewedCapture } from './api';

export interface ReviewForm {
  type: 'expense' | 'income' | '';
  amountCents: number;
  merchant: string;
  paymentMethod: PaymentMethod | '';
  categoryId: string;
}

/** Sugestão do parser local; nada além do que está escrito na notificação. */
export function suggestionFor(c: NativeCapture): CaptureSuggestion {
  return suggestFromCapture({ packageName: c.packageName, title: c.title, text: c.text });
}

/** Formulário inicial: só preenche o que o parser achou; o resto fica em branco para o usuário. */
export function initialForm(s: CaptureSuggestion): ReviewForm {
  return {
    type: s.type ?? '',
    amountCents: s.amountCents ?? 0,
    merchant: s.merchant ?? '',
    paymentMethod: s.paymentMethod ?? '',
    categoryId: '',
  };
}

export interface ReviewErrors {
  type?: string;
  amount?: string;
}

export function validateReview(f: ReviewForm): ReviewErrors {
  const e: ReviewErrors = {};
  if (!f.type) e.type = 'Escolha se é gasto ou entrada.';
  if (!(f.amountCents > 0)) e.amount = 'Informe o valor que aparece na notificação.';
  return e;
}

/**
 * Situação gravada em `captures.parse_status`: `parsed` só quando o padrão calibrado reconheceu
 * e o usuário não mudou valor nem tipo; `partial` quando o valor sugerido foi mantido; senão
 * `unparsed` (o usuário digitou).
 */
export function parseStatusFor(
  s: CaptureSuggestion,
  f: ReviewForm,
): ReviewedCapture['parseStatus'] {
  const keptAmount = s.amountCents !== null && s.amountCents === f.amountCents;
  if (s.status === 'parsed' && keptAmount && s.type === f.type) return 'parsed';
  if (keptAmount) return 'partial';
  return 'unparsed';
}

export function toReviewed(
  capture: NativeCapture,
  s: CaptureSuggestion,
  f: ReviewForm,
): ReviewedCapture {
  if (Object.keys(validateReview(f)).length > 0) throw new Error('Revisão incompleta.');
  const merchant = f.merchant.trim();
  return {
    capture,
    type: f.type as 'expense' | 'income',
    amountCents: f.amountCents,
    merchant,
    merchantNormalized: normalizeMerchant(merchant),
    paymentMethod: f.paymentMethod || null,
    categoryId: f.categoryId || null,
    parseStatus: parseStatusFor(s, f),
    parserVersion: s.parserVersion,
  };
}

export const DISCARD_REASON: Record<NonNullable<CaptureSuggestion['discard']>, string> = {
  declined: 'Parece uma compra negada ou recusada: não gera lançamento.',
  not_financial: 'Não parece uma movimentação financeira.',
  unknown_app: 'App fora da lista autorizada.',
};

export function appName(
  packageName: string,
  catalog: { package_name: string; display_name: string }[] | undefined,
): string {
  return catalog?.find((a) => a.package_name === packageName)?.display_name ?? packageName;
}
