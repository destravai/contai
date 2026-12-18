// Interpretação determinística de notificações financeiras capturadas no Android.
// Regras são dados (rules/capture-rules.json), não código. Nada é inventado: o que não for
// encontrado no texto fica nulo e o usuário completa na revisão. Sem IA.
import { normalizeMerchant } from '@contai/categorization';
import { parseBRL, type PaymentMethod, type TransactionType } from '@contai/shared';
import rulesJson from '../rules/capture-rules.json';

export type AppStatus = 'calibrating' | 'active' | 'disabled';

export interface CapturePattern {
  id: string;
  /** Expressão com grupos nomeados `amount` e, opcionalmente, `merchant`. */
  regex: string;
  type: 'expense' | 'income';
  paymentMethod?: PaymentMethod;
}

export interface AppRules {
  package: string;
  displayName: string;
  status: AppStatus;
  parserVersion: number;
  patterns: CapturePattern[];
}

export interface CaptureRules {
  version: number;
  financialKeywords: string[];
  declinedKeywords: string[];
  apps: AppRules[];
}

export const CAPTURE_RULES = rulesJson as CaptureRules;

export interface RawCapture {
  packageName: string;
  title: string | null;
  text: string | null;
}

export type ParseStatus = 'parsed' | 'partial' | 'unparsed' | 'not_financial';

export interface CaptureSuggestion {
  status: ParseStatus;
  /** Motivo para descartar sem perguntar (ex.: compra negada). */
  discard: 'declined' | 'not_financial' | 'unknown_app' | null;
  type: Extract<TransactionType, 'expense' | 'income'> | null;
  /** Valor só quando há exatamente um valor em R$ no texto (ou a regra calibrada o indica). */
  amountCents: number | null;
  /** Todos os valores em R$ encontrados, para o usuário escolher. */
  amountOptions: number[];
  merchant: string | null;
  merchantNormalized: string | null;
  paymentMethod: PaymentMethod | null;
  /** Padrão calibrado que reconheceu a notificação, se houver. */
  patternId: string | null;
  parserVersion: number;
}

/** Minúsculas, sem acentos e com espaços simples, para comparar palavras-chave. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function joined(c: RawCapture): string {
  return [c.title, c.text].filter(Boolean).join(' · ');
}

function hasAny(text: string, words: string[]): boolean {
  const t = fold(text);
  return words.some((w) => t.includes(fold(w)));
}

/** Mesma decisão que o serviço Android toma antes de guardar a notificação. */
export function looksFinancial(text: string, rules: CaptureRules = CAPTURE_RULES): boolean {
  return hasAny(text, rules.financialKeywords);
}

const AMOUNT_RE = /R\$\s?(\d{1,3}(?:\.\d{3})*(?:,\d{2})|\d+(?:,\d{2}))/gi;

/** Valores em R$ presentes no texto, em centavos, sem repetir, na ordem em que aparecem. */
export function amountsIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(AMOUNT_RE)) {
    const cents = parseBRL(m[1]!);
    if (cents !== null && cents > 0 && !out.includes(cents)) out.push(cents);
  }
  return out;
}

const INCOME_HINTS = [
  'voce recebeu',
  'recebeu um pix',
  'pix recebido',
  'deposito recebido',
  'caiu na sua conta',
];
const EXPENSE_HINTS = [
  'compra',
  'voce pagou',
  'pagamento de',
  'pagamento realizado',
  'pix enviado',
  'voce enviou',
  'transferencia enviada',
  'saque',
];

/** Dica de tipo só quando o texto é explícito; senão nulo (o usuário escolhe). */
export function typeHint(text: string): 'expense' | 'income' | null {
  const t = fold(text);
  const income = INCOME_HINTS.some((h) => t.includes(h));
  const expense = EXPENSE_HINTS.some((h) => t.includes(h));
  if (income === expense) return null;
  return income ? 'income' : 'expense';
}

/** Dica de forma de pagamento por palavra explícita; mais de uma ou nenhuma → nulo. */
export function paymentHint(text: string): PaymentMethod | null {
  const t = fold(text);
  const found = new Set<PaymentMethod>();
  if (/\bpix\b/.test(t)) found.add('pix');
  if (/\bcredito\b/.test(t)) found.add('credit');
  if (/\bdebito\b/.test(t)) found.add('debit');
  if (/\bboleto\b/.test(t)) found.add('boleto');
  return found.size === 1 ? [...found][0]! : null;
}

function matchPattern(p: CapturePattern, text: string) {
  let re: RegExp;
  try {
    re = new RegExp(p.regex, 'iu');
  } catch {
    return null;
  }
  const m = re.exec(text);
  if (!m?.groups?.amount) return null;
  const amountCents = parseBRL(m.groups.amount);
  if (amountCents === null || amountCents <= 0) return null;
  const merchant = m.groups.merchant?.trim() || null;
  return { amountCents, merchant };
}

export function rulesFor(
  packageName: string,
  rules: CaptureRules = CAPTURE_RULES,
): AppRules | null {
  return rules.apps.find((a) => a.package === packageName) ?? null;
}

/**
 * Sugestão para a revisão de uma captura.
 * - App fora do catálogo ou desativado → descartar.
 * - Sem palavra financeira → descartar (o serviço Android já não guardaria).
 * - Negada/recusada → descartar.
 * - Padrão calibrado reconheceu → `parsed` com valor, tipo e (se houver) estabelecimento.
 * - Senão → `partial` se há um único valor em R$, `unparsed` caso contrário.
 */
export function suggestFromCapture(
  capture: RawCapture,
  rules: CaptureRules = CAPTURE_RULES,
): CaptureSuggestion {
  const app = rulesFor(capture.packageName, rules);
  const text = joined(capture);
  const base: CaptureSuggestion = {
    status: 'unparsed',
    discard: null,
    type: null,
    amountCents: null,
    amountOptions: [],
    merchant: null,
    merchantNormalized: null,
    paymentMethod: null,
    patternId: null,
    parserVersion: app?.parserVersion ?? 0,
  };
  if (!app || app.status === 'disabled') {
    return { ...base, status: 'not_financial', discard: 'unknown_app' };
  }
  if (!looksFinancial(text, rules))
    return { ...base, status: 'not_financial', discard: 'not_financial' };
  if (hasAny(text, rules.declinedKeywords)) {
    return { ...base, status: 'not_financial', discard: 'declined' };
  }

  const options = amountsIn(text);
  const hints = { type: typeHint(text), paymentMethod: paymentHint(text) };

  for (const p of app.patterns) {
    const m = matchPattern(p, text);
    if (!m) continue;
    return {
      ...base,
      status: 'parsed',
      type: p.type,
      amountCents: m.amountCents,
      amountOptions: options.includes(m.amountCents) ? options : [m.amountCents, ...options],
      merchant: m.merchant,
      merchantNormalized: normalizeMerchant(m.merchant ?? ''),
      paymentMethod: p.paymentMethod ?? hints.paymentMethod,
      patternId: p.id,
    };
  }

  return {
    ...base,
    status: options.length === 1 ? 'partial' : 'unparsed',
    type: hints.type,
    amountCents: options.length === 1 ? options[0]! : null,
    amountOptions: options,
    paymentMethod: hints.paymentMethod,
  };
}
