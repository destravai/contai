import { describe, expect, it } from 'vitest';
import { computeMonthSummary } from './month-summary';
import type { EngineCategory, EngineInput, EnginePlannedItem, EngineTransaction } from './types';

const categories: EngineCategory[] = [
  { id: 'salario', kind: 'income' },
  { id: 'moradia', kind: 'fixed' },
  { id: 'educacao', kind: 'fixed' },
  { id: 'mercado', kind: 'variable' },
  { id: 'lazer', kind: 'variable' },
  { id: 'pets', kind: 'variable' },
];

const planned: EnginePlannedItem[] = [
  { id: 'inc1', kind: 'income', amountCents: 800_000, dueDate: '2026-12-05', status: 'received' },
  { id: 'inc2', kind: 'income', amountCents: 300_000, dueDate: '2026-12-20', status: 'pending' },
  {
    id: 'fx1',
    kind: 'fixed_expense',
    amountCents: 200_000,
    dueDate: '2026-12-10',
    status: 'paid',
    categoryId: 'moradia',
  },
  {
    id: 'fx2',
    kind: 'fixed_expense',
    amountCents: 100_000,
    dueDate: '2026-12-25',
    status: 'pending',
    categoryId: 'educacao',
  },
  {
    id: 'fx3',
    kind: 'fixed_expense',
    amountCents: 10_000,
    dueDate: '2026-12-12',
    status: 'skipped',
    categoryId: 'moradia',
  },
];

function tx(
  partial: Partial<EngineTransaction> & Pick<EngineTransaction, 'id'>,
): EngineTransaction {
  return {
    type: 'expense',
    amountCents: 0,
    categoryId: null,
    occurredOn: '2026-12-15',
    confirmationStatus: 'confirmed',
    deleted: false,
    plannedItemId: null,
    ...partial,
  };
}

const transactions: EngineTransaction[] = [
  tx({
    id: 't_inc1',
    type: 'income',
    amountCents: 800_000,
    categoryId: 'salario',
    occurredOn: '2026-12-05',
    plannedItemId: 'inc1',
  }),
  tx({
    id: 't_fx1',
    amountCents: 200_000,
    categoryId: 'moradia',
    occurredOn: '2026-12-10',
    plannedItemId: 'fx1',
  }),
  tx({ id: 't_m1', amountCents: 60_000, categoryId: 'mercado' }),
  tx({ id: 't_m2', amountCents: 52_500, categoryId: 'mercado' }),
  tx({ id: 't_l1', amountCents: 10_000, categoryId: 'lazer' }),
  tx({ id: 't_unc', amountCents: 3_000, categoryId: null }),
  // Não entram nos cálculos:
  tx({
    id: 't_pending',
    amountCents: 99_999,
    categoryId: 'mercado',
    confirmationStatus: 'pending_review',
  }),
  tx({
    id: 't_ignored',
    amountCents: 88_888,
    categoryId: 'mercado',
    confirmationStatus: 'ignored',
  }),
  tx({ id: 't_del', amountCents: 5_000, categoryId: 'lazer', deleted: true }),
  tx({ id: 't_tr', type: 'transfer', amountCents: 50_000 }),
  tx({ id: 't_nov', amountCents: 7_000, categoryId: 'mercado', occurredOn: '2026-11-30' }),
  tx({
    id: 't_null',
    amountCents: null,
    categoryId: 'mercado',
    confirmationStatus: 'pending_review',
  }),
];

const base: EngineInput = {
  month: '2026-12',
  today: '2026-12-19',
  categories,
  planned,
  budgets: [
    { categoryId: 'mercado', limitCents: 150_000 },
    { categoryId: 'lazer', limitCents: 50_000 },
    { categoryId: 'pets', limitCents: 0 },
  ],
  transactions,
};

describe('computeMonthSummary — cenário de meio de mês', () => {
  const s = computeMonthSummary(base);

  it('separa previsto e realizado de receitas', () => {
    expect(s.income.plannedCents).toBe(1_100_000);
    expect(s.income.realizedCents).toBe(800_000);
    expect(s.income.pendingCents).toBe(300_000);
  });

  it('despesas fixas: previstas excluem puladas; pagas e pendentes separadas', () => {
    expect(s.fixed.plannedCents).toBe(300_000);
    expect(s.fixed.paidCents).toBe(200_000);
    expect(s.fixed.pendingCents).toBe(100_000);
  });

  it('orçamento variável e gasto variável só com confirmadas do mês', () => {
    expect(s.variable.budgetCents).toBe(200_000);
    expect(s.variable.spentCents).toBe(122_500);
    expect(s.variable.remainingPositiveCents).toBe(77_500);
    expect(s.variable.consumedRatio).toBeCloseTo(0.6125);
  });

  it('saldo planejado = renda − fixas − orçamento variável', () => {
    expect(s.balances.plannedCents).toBe(600_000);
  });

  it('despesas realizadas incluem fixas pagas, variáveis e sem categoria; excluem transferências', () => {
    expect(s.expenses.realizedCents).toBe(325_500);
    expect(s.expenses.uncategorizedCents).toBe(3_000);
  });

  it('saldo de caixa, comprometido e disponível', () => {
    expect(s.balances.cashCents).toBe(474_500);
    expect(s.balances.committedCents).toBe(177_500);
    expect(s.balances.availableCents).toBe(297_000);
  });

  it('renda comprometida com fixas', () => {
    expect(s.income.committedByFixedRatio).toBeCloseTo(300_000 / 1_100_000);
  });

  it('limite diário recomendado usa dias restantes incluindo hoje', () => {
    expect(s.time.daysRemaining).toBe(13);
    expect(s.dailyLimitCents).toBe(Math.floor(77_500 / 13));
  });

  it('projeção de fechamento pelo ritmo de gasto', () => {
    // mercado: 112.500 / 19 × 31 ≈ 183.553; lazer: 10.000 / 19 × 31 ≈ 16.316
    expect(s.projection.variableCents).toBe(183_553 + 16_316);
    expect(s.projection.incomeCents).toBe(1_100_000);
    expect(s.projection.expensesCents).toBe(325_500 - 122_500 + 199_869 + 100_000);
    expect(s.projection.closingBalanceCents).toBe(1_100_000 - 502_869);
    expect(s.projection.method).toBe('pace');
  });

  it('detalha cada categoria variável', () => {
    const mercado = s.categories.find((c) => c.categoryId === 'mercado');
    expect(mercado).toMatchObject({
      limitCents: 150_000,
      spentCents: 112_500,
      remainingCents: 37_500,
      consumedRatio: 0.75,
      status: 'warning',
      projectedCents: 183_553,
    });
    // Ritmo ideal até hoje: 150.000 × 19/31
    expect(mercado?.expectedByNowCents).toBe(Math.round((150_000 * 19) / 31));

    const pets = s.categories.find((c) => c.categoryId === 'pets');
    expect(pets).toMatchObject({ consumedRatio: null, status: 'no_budget' });
  });
});

describe('status de orçamento por categoria', () => {
  const statusFor = (spent: number, limit: number) =>
    computeMonthSummary({
      ...base,
      budgets: [{ categoryId: 'mercado', limitCents: limit }],
      transactions: [tx({ id: 'x', amountCents: spent, categoryId: 'mercado' })],
    }).categories.find((c) => c.categoryId === 'mercado')?.status;

  it.each([
    [0, 100, 'ok'],
    [74, 100, 'ok'],
    [75, 100, 'warning'],
    [90, 100, 'danger'],
    [100, 100, 'danger'],
    [101, 100, 'over'],
    [1, 0, 'over'],
    [0, 0, 'no_budget'],
  ])('gasto %i de limite %i → %s', (spent, limit, expected) => {
    expect(statusFor(spent, limit)).toBe(expected);
  });

  it('orçamento estourado não reduz o restante positivo de outras categorias', () => {
    const s = computeMonthSummary({
      ...base,
      budgets: [
        { categoryId: 'mercado', limitCents: 100 },
        { categoryId: 'lazer', limitCents: 1_000 },
      ],
      transactions: [tx({ id: 'x', amountCents: 500, categoryId: 'mercado' })],
    });
    expect(s.variable.remainingPositiveCents).toBe(1_000);
    expect(s.categories.find((c) => c.categoryId === 'mercado')?.remainingCents).toBe(-400);
  });
});

describe('vínculo entre previsto e realizado (sem dupla contagem)', () => {
  it('item marcado como pago sem transação vinculada conta pelo valor previsto', () => {
    const s = computeMonthSummary({
      ...base,
      planned: [
        {
          id: 'fx',
          kind: 'fixed_expense',
          amountCents: 40_000,
          dueDate: '2026-12-10',
          status: 'paid',
        },
      ],
      transactions: [],
      budgets: [],
    });
    expect(s.fixed.paidCents).toBe(40_000);
    expect(s.fixed.pendingCents).toBe(0);
    expect(s.expenses.realizedCents).toBe(40_000);
  });

  it('item pendente com transação confirmada vinculada é tratado como liquidado (valor da transação)', () => {
    const s = computeMonthSummary({
      ...base,
      planned: [
        {
          id: 'fx',
          kind: 'fixed_expense',
          amountCents: 40_000,
          dueDate: '2026-12-10',
          status: 'pending',
        },
      ],
      transactions: [
        tx({ id: 'p', amountCents: 41_250, plannedItemId: 'fx', categoryId: 'moradia' }),
      ],
      budgets: [],
    });
    expect(s.fixed.paidCents).toBe(41_250);
    expect(s.fixed.pendingCents).toBe(0);
    expect(s.expenses.realizedCents).toBe(41_250);
    expect(s.balances.committedCents).toBe(0);
  });

  it('transação de revisão pendente vinculada não liquida o item', () => {
    const s = computeMonthSummary({
      ...base,
      planned: [
        {
          id: 'fx',
          kind: 'fixed_expense',
          amountCents: 40_000,
          dueDate: '2026-12-10',
          status: 'pending',
        },
      ],
      transactions: [
        tx({
          id: 'p',
          amountCents: 40_000,
          plannedItemId: 'fx',
          confirmationStatus: 'pending_review',
        }),
      ],
      budgets: [],
    });
    expect(s.fixed.pendingCents).toBe(40_000);
    expect(s.expenses.realizedCents).toBe(0);
  });

  it('receita recebida sem transação conta pelo valor previsto', () => {
    const s = computeMonthSummary({
      ...base,
      planned: [
        {
          id: 'i',
          kind: 'income',
          amountCents: 500_000,
          dueDate: '2026-12-05',
          status: 'received',
        },
      ],
      transactions: [],
      budgets: [],
    });
    expect(s.income.realizedCents).toBe(500_000);
    expect(s.income.pendingCents).toBe(0);
  });
});

describe('projeção no início do mês', () => {
  const early: EngineInput = {
    ...base,
    today: '2026-12-03',
    planned: [],
    budgets: [
      { categoryId: 'mercado', limitCents: 150_000 },
      { categoryId: 'lazer', limitCents: 50_000 },
    ],
    transactions: [
      tx({ id: 'm', amountCents: 10_000, categoryId: 'mercado', occurredOn: '2026-12-02' }),
      tx({ id: 'l', amountCents: 45_000, categoryId: 'lazer', occurredOn: '2026-12-02' }),
    ],
  };

  it('sem histórico, projeta pelo orçamento (ou pelo gasto, se já maior)', () => {
    const s = computeMonthSummary(early);
    expect(s.projection.method).toBe('budget');
    expect(s.categories.find((c) => c.categoryId === 'mercado')?.projectedCents).toBe(150_000);
    expect(s.categories.find((c) => c.categoryId === 'lazer')?.projectedCents).toBe(50_000);
  });

  it('com histórico, usa a média dos meses anteriores', () => {
    const s = computeMonthSummary({
      ...early,
      history: [
        { categoryId: 'mercado', month: '2026-11', spentCents: 130_000 },
        { categoryId: 'mercado', month: '2026-10', spentCents: 150_000 },
        { categoryId: 'lazer', month: '2026-11', spentCents: 20_000 },
      ],
    });
    expect(s.projection.method).toBe('history');
    expect(s.categories.find((c) => c.categoryId === 'mercado')?.projectedCents).toBe(140_000);
    // Gasto atual (45.000) já supera a média (20.000)
    expect(s.categories.find((c) => c.categoryId === 'lazer')?.projectedCents).toBe(45_000);
  });

  it('ignora histórico de meses fora da janela de 3 meses anteriores', () => {
    const s = computeMonthSummary({
      ...early,
      history: [{ categoryId: 'mercado', month: '2026-08', spentCents: 999_999 }],
    });
    expect(s.categories.find((c) => c.categoryId === 'mercado')?.projectedCents).toBe(150_000);
  });
});

describe('meses passados e futuros', () => {
  it('mês encerrado: projeção = realizado + pendências ainda em aberto; limite diário zero', () => {
    const s = computeMonthSummary({ ...base, today: '2027-01-10' });
    expect(s.time.phase).toBe('past');
    expect(s.dailyLimitCents).toBe(0);
    expect(s.projection.variableCents).toBe(122_500);
    expect(s.projection.method).toBe('closed');
  });

  it('mês futuro: nada realizado, projeção pelo orçamento', () => {
    const s = computeMonthSummary({
      ...base,
      month: '2027-01',
      today: '2026-12-19',
      transactions: [],
      planned: [],
    });
    expect(s.time.phase).toBe('future');
    expect(s.expenses.realizedCents).toBe(0);
    expect(s.projection.variableCents).toBe(200_000);
    expect(s.dailyLimitCents).toBe(Math.floor(200_000 / 31));
  });
});

describe('sem dados', () => {
  it('retorna zeros e razões nulas, sem dividir por zero', () => {
    const s = computeMonthSummary({
      month: '2026-12',
      today: '2026-12-19',
      categories: [],
      planned: [],
      budgets: [],
      transactions: [],
    });
    expect(s.income.plannedCents).toBe(0);
    expect(s.income.committedByFixedRatio).toBeNull();
    expect(s.variable.consumedRatio).toBeNull();
    expect(s.balances.availableCents).toBe(0);
    expect(s.dailyLimitCents).toBe(0);
  });
});

describe('validação', () => {
  it('rejeita valores não inteiros', () => {
    expect(() =>
      computeMonthSummary({ ...base, transactions: [tx({ id: 'bad', amountCents: 10.5 })] }),
    ).toThrow();
  });
});
