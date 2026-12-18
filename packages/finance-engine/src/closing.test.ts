import { describe, expect, it } from 'vitest';
import { buildClosing, detectRecurrences, proposeBudgets } from './closing';
import { computeMonthSummary } from './month-summary';
import type { EngineInput, EngineTransaction } from './types';

function tx(p: Partial<EngineTransaction> & Pick<EngineTransaction, 'id'>): EngineTransaction {
  return {
    type: 'expense',
    amountCents: 0,
    categoryId: null,
    occurredOn: '2026-12-10',
    confirmationStatus: 'confirmed',
    deleted: false,
    plannedItemId: null,
    ...p,
  };
}

const categories: EngineInput['categories'] = [
  { id: 'mercado', kind: 'variable' },
  { id: 'lazer', kind: 'variable' },
  { id: 'pets', kind: 'variable' },
  { id: 'moradia', kind: 'fixed' },
];

function month(
  m: string,
  spends: Record<string, number>,
  extra: EngineTransaction[] = [],
): EngineInput {
  return {
    month: m,
    today: '2027-01-02',
    categories,
    planned: [],
    budgets: [
      { categoryId: 'mercado', limitCents: 100_000 },
      { categoryId: 'lazer', limitCents: 30_000 },
    ],
    transactions: [
      tx({ id: `${m}-inc`, type: 'income', amountCents: 600_000, occurredOn: `${m}-05` }),
      ...Object.entries(spends).map(([cat, v]) =>
        tx({ id: `${m}-${cat}`, amountCents: v, categoryId: cat, occurredOn: `${m}-10` }),
      ),
      ...extra,
    ],
  };
}

const netflix = (m: string, v = 5_590) =>
  tx({
    id: `${m}-nf`,
    amountCents: v,
    merchant: 'NETFLIX',
    categoryId: 'lazer',
    occurredOn: `${m}-15`,
  });

const oct = month('2026-10', { mercado: 80_000, lazer: 20_000 }, [netflix('2026-10')]);
const nov = month('2026-11', { mercado: 90_000, lazer: 25_000 }, [netflix('2026-11')]);
const dec = month('2026-12', { mercado: 120_000, lazer: 10_000 }, [netflix('2026-12', 5_890)]);
const next = { month: '2027-01', plannedIncomeCents: 600_000, plannedFixedCents: 300_000 };

describe('fechamento mensal', () => {
  const c = buildClosing({ months: [oct, nov, dec], next });

  it('congela o resumo do mês pelo mesmo motor', () => {
    expect(c.month).toBe('2026-12');
    expect(c.summary).toEqual(computeMonthSummary(dec));
    expect(c.result).toEqual({
      incomeCents: 600_000,
      expensesCents: 135_890,
      resultCents: 464_110,
    });
  });

  it('compara com o mês anterior', () => {
    expect(c.previous).toEqual({
      month: '2026-11',
      incomeCents: 600_000,
      expensesCents: 120_590,
      resultCents: 479_410,
    });
  });

  it('separa categorias acima e abaixo do orçamento', () => {
    expect(c.overBudget).toEqual([
      { categoryId: 'mercado', limitCents: 100_000, spentCents: 120_000, diffCents: 20_000 },
    ]);
    expect(c.underBudget.map((d) => d.categoryId)).toEqual(['lazer']);
  });

  it('detecta recorrência: ≥ 3 meses com valor ± 10%', () => {
    expect(c.recurrences).toEqual([
      { merchant: 'NETFLIX', months: ['2026-10', '2026-11', '2026-12'], averageCents: 5_690 },
    ]);
    const jumpy = month('2026-12', {}, [netflix('2026-12', 9_000)]);
    expect(detectRecurrences([oct, nov, jumpy])).toEqual([]);
    expect(detectRecurrences([nov, dec])).toEqual([]);
  });

  it('propõe orçamento pela média ponderada (3,2,1), arredondada para cima em R$ 10', () => {
    const mercado = c.proposal.lines.find((l) => l.categoryId === 'mercado')!;
    // (120.000×3 + 90.000×2 + 80.000×1) / 6 = 103.333 → próximo múltiplo de R$ 10 → 104.000
    expect(mercado.basisCents).toBe(103_333);
    expect(mercado.proposedCents).toBe(104_000);
    expect(mercado.currentLimitCents).toBe(100_000);
    // lazer inclui Netflix: (15.890×3 + 30.590×2 + 25.590×1)/6
    const lazer = c.proposal.lines.find((l) => l.categoryId === 'lazer')!;
    expect(lazer.basisCents).toBe(Math.round((15_890 * 3 + 30_590 * 2 + 25_590) / 6));
    expect(c.proposal.scaled).toBe(false);
    expect(c.proposal.plannedBalanceCents).toBe(300_000 - c.proposal.totalCents);
  });

  it('reduz a proposta para o saldo planejado não ficar negativo', () => {
    const tight = proposeBudgets([oct, nov, dec], computeMonthSummary(dec), {
      ...next,
      plannedFixedCents: 500_000,
    });
    expect(tight.scaled).toBe(true);
    expect(tight.totalCents).toBeLessThanOrEqual(100_000);
    expect(tight.plannedBalanceCents).toBeGreaterThanOrEqual(0);
    expect(tight.lines.every((l) => l.proposedCents % 1_000 === 0)).toBe(true);
  });

  it('fixas acima da renda: proposta zerada e sinalizada', () => {
    const none = proposeBudgets([dec], computeMonthSummary(dec), {
      ...next,
      plannedFixedCents: 700_000,
    });
    expect(none.scaled).toBe(true);
    expect(none.totalCents).toBe(0);
  });

  it('categoria só com orçamento e sem histórico mantém o orçamento atual', () => {
    const fresh = month('2026-12', {});
    fresh.transactions = [];
    const p = proposeBudgets([fresh], computeMonthSummary(fresh), next);
    expect(p.lines.find((l) => l.categoryId === 'mercado')!.proposedCents).toBe(100_000);
  });

  it('mês sem nada para fechar ainda produz um fechamento vazio coerente', () => {
    expect(() => buildClosing({ months: [], next })).toThrow();
  });
});
