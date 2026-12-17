import { describe, expect, it } from 'vitest';
import { computeMonthSummary } from './month-summary';
import { planningInsights } from './planning-insights';
import type { EngineInput } from './types';

const base = (income: number, fixed: number, budget: number): EngineInput => ({
  month: '2026-12',
  today: '2026-12-01',
  categories: [{ id: 'mercado', kind: 'variable' }],
  planned: [
    ...(income
      ? [
          {
            id: 'i',
            kind: 'income' as const,
            amountCents: income,
            dueDate: '2026-12-05',
            status: 'pending' as const,
          },
        ]
      : []),
    ...(fixed
      ? [
          {
            id: 'f',
            kind: 'fixed_expense' as const,
            amountCents: fixed,
            dueDate: '2026-12-10',
            status: 'pending' as const,
          },
        ]
      : []),
  ],
  budgets: budget ? [{ categoryId: 'mercado', limitCents: budget }] : [],
  transactions: [],
});

const kinds = (input: EngineInput) =>
  planningInsights(computeMonthSummary(input)).map((i) => i.kind);

describe('planningInsights', () => {
  it('sem renda cadastrada, avisa e não calcula percentuais', () => {
    expect(kinds(base(0, 100_000, 0))).toEqual(['no_income']);
  });

  it('saldo planejado positivo sugere guardar a sobra', () => {
    const insights = planningInsights(computeMonthSummary(base(1_000_000, 300_000, 200_000)));
    expect(insights.map((i) => i.kind)).toContain('planned_surplus');
    const surplus = insights.find((i) => i.kind === 'planned_surplus');
    expect(surplus?.tone).toBe('positive');
    expect(surplus?.message).toContain('R$\u00a05.000,00');
  });

  it('saldo planejado negativo é prioridade máxima', () => {
    const insights = planningInsights(computeMonthSummary(base(500_000, 400_000, 200_000)));
    expect(insights[0]?.kind).toBe('planned_deficit');
    expect(insights[0]?.tone).toBe('negative');
    expect(insights[0]?.message).toContain('R$\u00a01.000,00');
  });

  it('fixas acima de 50% da renda geram alerta com o percentual', () => {
    const insights = planningInsights(computeMonthSummary(base(1_000_000, 600_000, 100_000)));
    const fixed = insights.find((i) => i.kind === 'fixed_heavy');
    expect(fixed?.tone).toBe('warning');
    expect(fixed?.message).toContain('60%');
  });

  it('fixas até 50% da renda aparecem como informação', () => {
    expect(kinds(base(1_000_000, 300_000, 100_000))).toContain('fixed_share');
  });

  it('saldo planejado zero não gera mensagem de sobra nem de falta', () => {
    const k = kinds(base(1_000_000, 500_000, 500_000));
    expect(k).not.toContain('planned_surplus');
    expect(k).not.toContain('planned_deficit');
  });
});
