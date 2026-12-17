import { describe, expect, it } from 'vitest';
import { DEFAULT_BUDGET_WEIGHTS, suggestBudgets } from './budget-suggestion';

const cats = [
  { id: 'm', slug: 'mercado' },
  { id: 'a', slug: 'alimentacao-fora' },
  { id: 'l', slug: 'lazer' },
  { id: 'x', slug: null },
];

describe('suggestBudgets', () => {
  const r = suggestBudgets({ incomeCents: 1_000_000, fixedCents: 400_000, categories: cats });

  it('reserva uma parte para poupança antes de distribuir', () => {
    expect(r.freeCents).toBe(600_000);
    expect(r.reserveCents).toBe(90_000); // 15%
    expect(r.status).toBe('ok');
  });

  it('distribui proporcionalmente aos pesos e arredonda para baixo em R$ 10', () => {
    const w = DEFAULT_BUDGET_WEIGHTS;
    const total = w['mercado']! + w['alimentacao-fora']! + w['lazer']! + w._custom;
    const expected = (weight: number) => Math.floor((510_000 * weight) / total / 1000) * 1000;
    expect(r.suggestions).toEqual([
      { categoryId: 'm', suggestedCents: expected(w['mercado']!) },
      { categoryId: 'a', suggestedCents: expected(w['alimentacao-fora']!) },
      { categoryId: 'l', suggestedCents: expected(w['lazer']!) },
      { categoryId: 'x', suggestedCents: expected(w._custom) },
    ]);
    for (const s of r.suggestions) expect(s.suggestedCents % 1000).toBe(0);
  });

  it('nunca sugere mais do que o disponível depois da reserva', () => {
    const sum = r.suggestions.reduce((a, s) => a + s.suggestedCents, 0);
    expect(sum).toBeLessThanOrEqual(r.freeCents - r.reserveCents);
  });

  it('sem sobra após as fixas, sugere zero e sinaliza', () => {
    const n = suggestBudgets({ incomeCents: 300_000, fixedCents: 300_000, categories: cats });
    expect(n.status).toBe('no_room');
    expect(n.reserveCents).toBe(0);
    expect(n.suggestions.every((s) => s.suggestedCents === 0)).toBe(true);
  });

  it('taxa de reserva configurável e limitada entre 0 e 90%', () => {
    expect(
      suggestBudgets({ incomeCents: 100_000, fixedCents: 0, categories: [], savingsRate: 0 })
        .reserveCents,
    ).toBe(0);
    expect(
      suggestBudgets({ incomeCents: 100_000, fixedCents: 0, categories: [], savingsRate: 5 })
        .reserveCents,
    ).toBe(90_000);
  });

  it('categoria com peso zero (ex.: cartão de crédito) recebe zero', () => {
    const c = suggestBudgets({
      incomeCents: 1_000_000,
      fixedCents: 0,
      categories: [
        { id: 'c', slug: 'cartao-de-credito' },
        { id: 'm', slug: 'mercado' },
      ],
    });
    expect(c.suggestions[0]!.suggestedCents).toBe(0);
    expect(c.suggestions[1]!.suggestedCents).toBeGreaterThan(0);
  });
});
