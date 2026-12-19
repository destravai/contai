import { describe, expect, it } from 'vitest';
import { goalProgress, goalsFitPlan } from './goals';
import { PurchaseInputError, simulatePurchase, splitInstallments } from './purchase';
import { normalizeName, suggestRecurringFixed } from './recurring';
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

// ---------------------------------------------------------------------------
// Recorrências → sugestão de despesa fixa
// ---------------------------------------------------------------------------
describe('sugestões de despesa fixa', () => {
  const m = (month: string, transactions: EngineTransaction[]): EngineInput => ({
    month,
    today: '2026-12-18',
    categories: [{ id: 'lazer', kind: 'variable' }],
    planned: [],
    budgets: [],
    transactions,
  });
  const months = [
    m('2026-08', [
      tx({ id: 'sp8', amountCents: 2_190, merchant: 'SPOTIFY', occurredOn: '2026-08-03' }),
    ]),
    m('2026-09', [
      tx({ id: 'sp9', amountCents: 2_190, merchant: 'SPOTIFY', occurredOn: '2026-09-03' }),
    ]),
    m('2026-10', [
      tx({ id: 'sp10', amountCents: 2_190, merchant: 'SPOTIFY', occurredOn: '2026-10-03' }),
      tx({
        id: 'nf10',
        amountCents: 5_590,
        merchant: 'NETFLIX',
        categoryId: 'lazer',
        occurredOn: '2026-10-15',
      }),
      tx({
        id: 'al10',
        amountCents: 240_000,
        merchant: 'ALUGUEL',
        occurredOn: '2026-10-10',
        plannedItemId: 'p10',
      }),
      tx({ id: 'mk10', amountCents: 10_000, merchant: 'MERCADO X', occurredOn: '2026-10-08' }),
      tx({ id: 'gy10', amountCents: 9_990, merchant: 'ACADEMIA FIT', occurredOn: '2026-10-05' }),
    ]),
    m('2026-11', [
      tx({
        id: 'nf11',
        amountCents: 5_590,
        merchant: 'NETFLIX',
        categoryId: 'lazer',
        occurredOn: '2026-11-14',
      }),
      tx({
        id: 'al11',
        amountCents: 240_000,
        merchant: 'ALUGUEL',
        occurredOn: '2026-11-10',
        plannedItemId: 'p11',
      }),
      tx({ id: 'mk11', amountCents: 30_000, merchant: 'MERCADO X', occurredOn: '2026-11-08' }),
      tx({ id: 'gy11', amountCents: 9_990, merchant: 'ACADEMIA FIT', occurredOn: '2026-11-06' }),
    ]),
    m('2026-12', [
      tx({
        id: 'nf12',
        amountCents: 5_890,
        merchant: 'NETFLIX',
        categoryId: 'lazer',
        occurredOn: '2026-12-16',
      }),
      tx({
        id: 'al12',
        amountCents: 240_000,
        merchant: 'ALUGUEL',
        occurredOn: '2026-12-10',
        plannedItemId: 'p12',
      }),
      tx({ id: 'mk12', amountCents: 12_000, merchant: 'MERCADO X', occurredOn: '2026-12-08' }),
      tx({ id: 'gy12', amountCents: 9_990, merchant: 'ACADEMIA FIT', occurredOn: '2026-12-04' }),
      tx({
        id: 'gy12b',
        amountCents: 0,
        merchant: 'ACADEMIA FIT',
        occurredOn: '2026-12-20',
        confirmationStatus: 'pending_review',
      }),
    ]),
  ];
  const base = { currentMonth: '2026-12', fixedNames: [], dismissed: [] };

  it('sugere só recorrências ativas, estáveis e que ainda não são fixas', () => {
    const s = suggestRecurringFixed(months, base);
    expect(s.map((r) => r.merchant)).toEqual(['ACADEMIA FIT', 'NETFLIX']);
    expect(s[1]).toEqual({
      merchant: 'NETFLIX',
      months: ['2026-10', '2026-11', '2026-12'],
      averageCents: 5_690,
      typicalDay: 15,
      categoryId: 'lazer',
      lastOn: '2026-12-16',
    });
    expect(s[0]!.categoryId).toBeNull();
    expect(s[0]!.typicalDay).toBe(5);
  });

  it('respeita estabelecimentos ignorados e despesas fixas com nome parecido', () => {
    const s = suggestRecurringFixed(months, {
      ...base,
      dismissed: ['academia fit'],
      fixedNames: ['Netflix Premium'],
    });
    expect(s).toEqual([]);
  });

  it('normaliza nomes sem acento e pontuação', () => {
    expect(normalizeName('  Pão-de-Açúcar  ')).toBe('PAO DE ACUCAR');
  });
});

// ---------------------------------------------------------------------------
// Metas de economia
// ---------------------------------------------------------------------------
describe('metas de economia', () => {
  const goal = {
    targetCents: 1_200_000,
    targetDate: '2026-12-31',
    startedOn: '2026-01-01',
    contributions: [
      { amountCents: 500_000, occurredOn: '2026-02-01' },
      { amountCents: 200_000, occurredOn: '2026-05-01' },
      { amountCents: -100_000, occurredOn: '2026-06-01' },
      { amountCents: 300_000, occurredOn: '2026-08-01' }, // futuro: não conta
    ],
  };

  it('soma depósitos e retiradas até hoje e calcula o ritmo', () => {
    expect(goalProgress(goal, '2026-07-01')).toEqual({
      savedCents: 600_000,
      remainingCents: 600_000,
      ratio: 0.5,
      status: 'on_track',
      monthsLeft: 6,
      monthlyNeededCents: 100_000,
      expectedByNowCents: 596_703,
    });
  });

  it('fica atrasada abaixo do ritmo linear e arredonda a parcela para cima', () => {
    const p = goalProgress(
      { ...goal, contributions: [{ amountCents: 500_001, occurredOn: '2026-02-01' }] },
      '2026-07-01',
    );
    expect(p.status).toBe('behind');
    expect(p.monthlyNeededCents).toBe(116_667);
  });

  it('trata concluída, sem prazo e vencida', () => {
    expect(goalProgress({ ...goal, targetCents: 500_000 }, '2026-07-01').status).toBe('done');
    const free = goalProgress({ ...goal, targetDate: null }, '2026-07-01');
    expect(free).toMatchObject({
      status: 'no_deadline',
      monthlyNeededCents: null,
      monthsLeft: null,
    });
    expect(goalProgress(goal, '2027-01-02')).toMatchObject({
      status: 'overdue',
      monthsLeft: 0,
      savedCents: 900_000,
      monthlyNeededCents: 300_000,
    });
  });

  it('nunca mostra saldo guardado negativo', () => {
    const p = goalProgress(
      { ...goal, contributions: [{ amountCents: -10_000, occurredOn: '2026-02-01' }] },
      '2026-07-01',
    );
    expect(p.savedCents).toBe(0);
  });

  it('compara o que as metas pedem com a sobra planejada', () => {
    const a = goalProgress(goal, '2026-07-01');
    const b = goalProgress({ ...goal, targetDate: null }, '2026-07-01');
    expect(goalsFitPlan([a, b], 150_000)).toEqual({
      monthlyNeededCents: 100_000,
      plannedBalanceCents: 150_000,
      fits: true,
      shortfallCents: 0,
    });
    expect(goalsFitPlan([a], 40_000)).toMatchObject({ fits: false, shortfallCents: 60_000 });
    expect(goalsFitPlan([a], -5_000)).toMatchObject({ fits: false, shortfallCents: 100_000 });
  });
});

// ---------------------------------------------------------------------------
// Simulação de compra
// ---------------------------------------------------------------------------
describe('simulação de compra', () => {
  const input: EngineInput = {
    month: '2026-12',
    today: '2026-12-16',
    categories: [
      { id: 'salario', kind: 'income' },
      { id: 'moradia', kind: 'fixed' },
      { id: 'mercado', kind: 'variable' },
    ],
    planned: [
      {
        id: 'inc',
        kind: 'income',
        amountCents: 1_000_000,
        dueDate: '2026-12-05',
        status: 'received',
      },
      {
        id: 'alu',
        kind: 'fixed_expense',
        amountCents: 400_000,
        dueDate: '2026-12-20',
        status: 'pending',
        categoryId: 'moradia',
      },
    ],
    budgets: [{ categoryId: 'mercado', limitCents: 150_000 }],
    transactions: [
      tx({ id: 'm1', amountCents: 50_000, categoryId: 'mercado', occurredOn: '2026-12-03' }),
    ],
  };
  const buy = (p: Partial<Parameters<typeof simulatePurchase>[1]>) =>
    simulatePurchase(input, {
      amountCents: 30_000,
      installments: 1,
      categoryId: null,
      firstInNextMonth: false,
      ...p,
    });

  it('compra dentro do orçamento da categoria não muda o disponível, só o limite diário', () => {
    const s = buy({ categoryId: 'mercado' });
    expect(s.current).toEqual({
      availableBeforeCents: 450_000,
      availableAfterCents: 450_000,
      dailyLimitBeforeCents: 6_250,
      dailyLimitAfterCents: 4_375,
      category: {
        categoryId: 'mercado',
        limitCents: 150_000,
        spentBeforeCents: 50_000,
        spentAfterCents: 80_000,
        remainingAfterCents: 70_000,
        statusBefore: 'ok',
        statusAfter: 'ok',
      },
    });
    expect(s.verdict).toBe('fits');
  });

  it('passar do orçamento reduz o disponível pelo excedente', () => {
    const s = buy({ categoryId: 'mercado', amountCents: 120_000 });
    expect(s.current.availableAfterCents).toBe(430_000);
    expect(s.current.dailyLimitAfterCents).toBe(0);
    expect(s.current.category).toMatchObject({ statusAfter: 'over', remainingAfterCents: -20_000 });
  });

  it('parcelado: primeira parcela no mês e as demais contra a sobra planejada', () => {
    const s = buy({ amountCents: 600_000, installments: 3 });
    expect(s.installments).toEqual([200_000, 200_000, 200_000]);
    expect(s.months).toEqual([
      { month: '2026-12', installmentCents: 200_000, beforeCents: 450_000, afterCents: 250_000 },
      { month: '2027-01', installmentCents: 200_000, beforeCents: 450_000, afterCents: 250_000 },
      { month: '2027-02', installmentCents: 200_000, beforeCents: 450_000, afterCents: 250_000 },
    ]);
    expect(s.verdict).toBe('fits');
  });

  it('não cabe quando algum mês fica negativo', () => {
    expect(buy({ amountCents: 1_200_000, installments: 2 }).verdict).toBe('does_not_fit');
  });

  it('fica apertado abaixo de 10% da renda prevista', () => {
    expect(buy({ amountCents: 400_000 }).verdict).toBe('tight');
  });

  it('primeira parcela no mês seguinte não mexe no mês atual', () => {
    const s = buy({ amountCents: 100_001, installments: 3, firstInNextMonth: true });
    expect(s.installments).toEqual([33_335, 33_333, 33_333]);
    expect(s.current.availableAfterCents).toBe(450_000);
    expect(s.months.map((m) => [m.month, m.installmentCents])).toEqual([
      ['2026-12', 0],
      ['2027-01', 33_335],
      ['2027-02', 33_333],
      ['2027-03', 33_333],
    ]);
  });

  it('divide parcelas sem perder centavos', () => {
    const parts = splitInstallments(99_999, 7);
    expect(parts.reduce((a, v) => a + v, 0)).toBe(99_999);
  });

  it('recusa entradas inválidas', () => {
    expect(() => buy({ amountCents: 0 })).toThrow(PurchaseInputError);
    expect(() => buy({ installments: 25 })).toThrow(PurchaseInputError);
    expect(() => buy({ categoryId: 'nao-existe' })).toThrow(PurchaseInputError);
    expect(() =>
      simulatePurchase(
        { ...input, today: '2027-01-02' },
        { amountCents: 1, installments: 1, categoryId: null, firstInNextMonth: false },
      ),
    ).toThrow(PurchaseInputError);
  });
});
