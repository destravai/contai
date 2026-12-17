import { assertCents, type Cents } from '@contai/shared';

/**
 * Pesos relativos para sugerir orçamento variável. É um ponto de partida
 * determinístico — o usuário sempre confirma ou edita.
 * "Cartão de crédito" fica em zero: compras no cartão já entram nas
 * categorias de consumo, e o usuário decide se quer um teto separado.
 */
export const DEFAULT_BUDGET_WEIGHTS: Record<string, number> & { _custom: number } = {
  mercado: 30,
  'alimentacao-fora': 12,
  'cartao-de-credito': 0,
  lazer: 10,
  beleza: 4,
  imprevistos: 10,
  'compras-pessoais': 8,
  pets: 5,
  assinaturas: 5,
  'outros-variaveis': 4,
  _custom: 4,
};

export const DEFAULT_SAVINGS_RATE = 0.15;
const ROUND_TO: Cents = 1000; // R$ 10

export interface SuggestBudgetsInput {
  incomeCents: Cents;
  fixedCents: Cents;
  categories: { id: string; slug: string | null }[];
  savingsRate?: number;
}

export interface BudgetSuggestion {
  status: 'ok' | 'no_room';
  /** Renda − despesas fixas. */
  freeCents: Cents;
  /** Parte sugerida para guardar antes de distribuir. */
  reserveCents: Cents;
  suggestions: { categoryId: string; suggestedCents: Cents }[];
}

const floorTo = (value: number, step: number) => Math.floor(value / step) * step;

export function suggestBudgets(input: SuggestBudgetsInput): BudgetSuggestion {
  assertCents(input.incomeCents);
  assertCents(input.fixedCents);
  const rate = Math.min(0.9, Math.max(0, input.savingsRate ?? DEFAULT_SAVINGS_RATE));
  const free = input.incomeCents - input.fixedCents;

  if (free <= 0) {
    return {
      status: 'no_room',
      freeCents: free,
      reserveCents: 0,
      suggestions: input.categories.map((c) => ({ categoryId: c.id, suggestedCents: 0 })),
    };
  }

  const reserve = floorTo(free * rate, ROUND_TO);
  const distributable = free - reserve;
  const weightOf = (slug: string | null) =>
    slug !== null && slug in DEFAULT_BUDGET_WEIGHTS
      ? DEFAULT_BUDGET_WEIGHTS[slug]!
      : DEFAULT_BUDGET_WEIGHTS._custom;
  const totalWeight = input.categories.reduce((sum, c) => sum + weightOf(c.slug), 0);

  return {
    status: 'ok',
    freeCents: free,
    reserveCents: reserve,
    suggestions: input.categories.map((c) => ({
      categoryId: c.id,
      suggestedCents:
        totalWeight > 0 ? floorTo((distributable * weightOf(c.slug)) / totalWeight, ROUND_TO) : 0,
    })),
  };
}
