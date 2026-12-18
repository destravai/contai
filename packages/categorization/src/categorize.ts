import type { CategoryKind, TransactionType } from '@contai/shared';
import { normalizeText } from './normalize';
import { SYSTEM_PATTERNS, TRANSFER_PATTERNS, type SystemPattern } from './patterns';

/**
 * Categorização por regras (doc 04 §4.5). Funções puras, sem I/O e sem IA.
 * A categorização nunca altera valor, data, tipo ou estabelecimento: só propõe categoria.
 */

export type RuleMatchType = 'merchant_exact' | 'merchant_contains' | 'description_contains';

export interface CategorizationRule {
  id: string;
  matchType: RuleMatchType;
  /** Já normalizado (normalizeMerchant / normalizeText). */
  pattern: string;
  sourceApp?: string | null;
  categoryId: string;
  active: boolean;
}

/** Quantas vezes um estabelecimento foi confirmado pelo usuário em cada categoria. */
export interface HistoryEntry {
  merchantNormalized: string;
  categoryId: string;
  count: number;
}

export interface CategoryRef {
  id: string;
  kind: CategoryKind;
  /** Presente nas categorias padrão do sistema. */
  slug?: string | null;
  archived?: boolean;
}

export interface CategorizeInput {
  type: TransactionType;
  merchantNormalized: string | null;
  description?: string | null;
  sourceApp?: string | null;
}

export interface CategorizeContext {
  rules: readonly CategorizationRule[];
  history: readonly HistoryEntry[];
  categories: readonly CategoryRef[];
  patterns?: readonly SystemPattern[];
}

export type CategorizationSource =
  'rule_exact' | 'rule_contains' | 'history' | 'system_pattern' | 'none';

export interface CategorizationResult {
  categoryId: string | null;
  confidence: number;
  source: CategorizationSource;
  ruleId: string | null;
  /** Explicação curta em pt-BR para a interface ("Você sempre classifica IFOOD como…"). */
  reason: string;
}

export const CONFIDENCE = {
  ruleExact: 0.99,
  ruleContains: 0.9,
  history: 0.85,
  historyConflict: 0.7,
  historyMinCount: 2,
} as const;

const NONE: CategorizationResult = {
  categoryId: null,
  confidence: 0,
  source: 'none',
  ruleId: null,
  reason: 'Nenhuma regra ou histórico para este lançamento.',
};

/** Categoria é compatível com o tipo da transação? */
export function kindMatchesType(kind: CategoryKind, type: TransactionType): boolean {
  if (type === 'income') return kind === 'income';
  if (type === 'expense') return kind === 'fixed' || kind === 'variable';
  return false;
}

/** Contém o termo como palavra(s) inteira(s)? Ambos normalizados. */
export function containsWord(haystack: string, needle: string): boolean {
  if (!needle) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

export function categorize(input: CategorizeInput, ctx: CategorizeContext): CategorizationResult {
  if (input.type === 'transfer') return NONE;

  const usable = new Map<string, CategoryRef>();
  for (const c of ctx.categories) {
    if (!c.archived && kindMatchesType(c.kind, input.type)) usable.set(c.id, c);
  }
  const merchant = input.merchantNormalized ?? '';
  const description = normalizeText(input.description);
  const rules = ctx.rules.filter((r) => r.active && usable.has(r.categoryId) && r.pattern);

  // 1. Regra exata do usuário; a que exige o mesmo app de origem vence a genérica.
  if (merchant) {
    const exact = rules
      .filter((r) => r.matchType === 'merchant_exact' && r.pattern === merchant)
      .filter((r) => !r.sourceApp || r.sourceApp === input.sourceApp)
      .sort((a, b) => Number(Boolean(b.sourceApp)) - Number(Boolean(a.sourceApp)));
    if (exact[0]) {
      return {
        categoryId: exact[0].categoryId,
        confidence: CONFIDENCE.ruleExact,
        source: 'rule_exact',
        ruleId: exact[0].id,
        reason: `Regra sua para ${merchant}.`,
      };
    }
  }

  // 2. Regras "contém" (estabelecimento ou descrição); o padrão mais longo vence.
  const contains = rules
    .filter((r) => !r.sourceApp || r.sourceApp === input.sourceApp)
    .filter(
      (r) =>
        (r.matchType === 'merchant_contains' && merchant && containsWord(merchant, r.pattern)) ||
        (r.matchType === 'description_contains' &&
          description &&
          containsWord(description, r.pattern)),
    )
    .sort((a, b) => b.pattern.length - a.pattern.length);
  if (contains[0]) {
    return {
      categoryId: contains[0].categoryId,
      confidence: CONFIDENCE.ruleContains,
      source: 'rule_contains',
      ruleId: contains[0].id,
      reason: `Regra sua: contém "${contains[0].pattern}".`,
    };
  }

  // 3. Histórico de confirmações do usuário para o mesmo estabelecimento.
  if (merchant) {
    const entries = ctx.history
      .filter((h) => h.merchantNormalized === merchant && usable.has(h.categoryId) && h.count > 0)
      .sort((a, b) => b.count - a.count);
    const top = entries[0];
    if (top && top.count >= CONFIDENCE.historyMinCount) {
      const second = entries[1];
      if (!second) {
        return {
          categoryId: top.categoryId,
          confidence: CONFIDENCE.history,
          source: 'history',
          ruleId: null,
          reason: `Você já classificou ${merchant} assim ${top.count} vezes.`,
        };
      }
      if (top.count > second.count) {
        return {
          categoryId: top.categoryId,
          confidence: CONFIDENCE.historyConflict,
          source: 'history',
          ruleId: null,
          reason: `Na maioria das vezes (${top.count}) você classificou ${merchant} assim.`,
        };
      }
    }
  }

  // 4. Dicionário de padrões do sistema (só categorias padrão, por slug).
  if (merchant || description) {
    const bySlug = new Map<string, CategoryRef>();
    for (const c of usable.values()) if (c.slug) bySlug.set(c.slug, c);
    const text = merchant || description;
    const hit = (ctx.patterns ?? SYSTEM_PATTERNS)
      .filter(
        (pt) =>
          pt.type === input.type && bySlug.has(pt.categorySlug) && containsWord(text, pt.pattern),
      )
      .sort((a, b) => b.confidence - a.confidence || b.pattern.length - a.pattern.length)[0];
    if (hit) {
      return {
        categoryId: bySlug.get(hit.categorySlug)!.id,
        confidence: hit.confidence,
        source: 'system_pattern',
        ruleId: null,
        reason: `"${hit.pattern}" costuma ser desta categoria.`,
      };
    }
  }

  return NONE;
}

/** Sugere `transfer` quando o texto indica movimentação entre contas próprias. */
export function looksLikeTransfer(text: string | null | undefined): boolean {
  const t = normalizeText(text);
  return TRANSFER_PATTERNS.some((pt) => containsWord(t, pt));
}
