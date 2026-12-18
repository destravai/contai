import { describe, expect, it } from 'vitest';
import {
  NO_CATEGORY,
  OTHER_GROUP,
  applyFilters,
  budgetRows,
  comparisonMonths,
  dailySeries,
  foldTop,
  hasFilters,
  historyFrom,
  incomeVsExpenses,
  monthlyComparison,
  realizedEvents,
  spendingByCategory,
  spendingByKind,
} from './dashboard';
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
    source: 'manual',
    ...p,
  };
}

const base: EngineInput = {
  month: '2026-12',
  today: '2026-12-18',
  categories: [
    { id: 'salario', kind: 'income' },
    { id: 'moradia', kind: 'fixed' },
    { id: 'escola', kind: 'fixed' },
    { id: 'mercado', kind: 'variable' },
    { id: 'lazer', kind: 'variable' },
  ],
  planned: [
    {
      id: 'inc1',
      kind: 'income',
      amountCents: 600_000,
      dueDate: '2026-12-05',
      status: 'received',
      personId: 'ana',
    },
    {
      id: 'inc2',
      kind: 'income',
      amountCents: 200_000,
      dueDate: '2026-12-20',
      status: 'pending',
      personId: 'bia',
    },
    {
      id: 'aluguel',
      kind: 'fixed_expense',
      amountCents: 240_000,
      dueDate: '2026-12-10',
      status: 'paid',
      categoryId: 'moradia',
      paymentMethod: 'boleto',
    },
    {
      id: 'escola',
      kind: 'fixed_expense',
      amountCents: 100_000,
      dueDate: '2026-12-15',
      status: 'paid',
      categoryId: 'escola',
      paymentMethod: 'pix',
    },
    {
      id: 'luz',
      kind: 'fixed_expense',
      amountCents: 30_000,
      dueDate: '2026-12-22',
      status: 'pending',
      categoryId: 'moradia',
      paymentMethod: 'boleto',
    },
  ],
  budgets: [
    { categoryId: 'mercado', limitCents: 124_000 },
    { categoryId: 'lazer', limitCents: 31_000 },
  ],
  transactions: [
    // Receita recebida pelo vínculo com o previsto.
    tx({
      id: 't1',
      type: 'income',
      amountCents: 600_000,
      occurredOn: '2026-12-05',
      plannedItemId: 'inc1',
      categoryId: 'salario',
      personId: 'ana',
      source: 'planned',
    }),
    // Aluguel pago com lançamento vinculado (valor diferente do previsto).
    tx({
      id: 't2',
      amountCents: 245_000,
      occurredOn: '2026-12-11',
      plannedItemId: 'aluguel',
      categoryId: 'moradia',
      paymentMethod: 'boleto',
      source: 'planned',
    }),
    tx({
      id: 't3',
      amountCents: 40_000,
      occurredOn: '2026-12-03',
      categoryId: 'mercado',
      paymentMethod: 'debit',
      personId: 'ana',
      institutionId: 'bradesco',
      source: 'import',
    }),
    tx({
      id: 't4',
      amountCents: 12_000,
      occurredOn: '2026-12-11',
      categoryId: 'lazer',
      paymentMethod: 'credit',
      personId: 'bia',
    }),
    tx({ id: 't5', amountCents: 3_000, occurredOn: '2026-12-17', paymentMethod: 'pix' }),
    // Não contam: revisão, excluída, transferência e outro mês.
    tx({
      id: 'r1',
      amountCents: 99_000,
      confirmationStatus: 'pending_review',
      categoryId: 'mercado',
    }),
    tx({ id: 'd1', amountCents: 50_000, deleted: true, categoryId: 'mercado' }),
    tx({ id: 'tr', type: 'transfer', amountCents: 150_000, occurredOn: '2026-12-16' }),
    tx({ id: 'old', amountCents: 7_000, occurredOn: '2026-11-30', categoryId: 'mercado' }),
  ],
};

describe('realizedEvents / dailySeries — conciliam com o resumo do mês', () => {
  const s = computeMonthSummary(base);
  const days = dailySeries(base, s);

  it('soma das despesas do dia = despesas realizadas do resumo', () => {
    const total = days.reduce((a, d) => a + d.expenseCents, 0);
    expect(total).toBe(s.expenses.realizedCents);
    // 245.000 (aluguel) + 100.000 (escola sem lançamento) + 40.000 + 12.000 + 3.000
    expect(total).toBe(400_000);
  });

  it('soma das receitas do dia = receita realizada do resumo', () => {
    expect(days.reduce((a, d) => a + d.incomeCents, 0)).toBe(s.income.realizedCents);
  });

  it('item pago sem lançamento entra no vencimento (ou hoje, se pago antes)', () => {
    const ev = realizedEvents(base).find((e) => e.amountCents === 100_000);
    expect(ev?.date).toBe('2026-12-15');
    const early = realizedEvents({
      ...base,
      today: '2026-12-08',
      transactions: [],
    }).find((e) => e.amountCents === 100_000);
    expect(early?.date).toBe('2026-12-08');
  });

  it('um ponto por dia do mês; dias futuros sem valores realizados', () => {
    expect(days).toHaveLength(31);
    expect(days[17]).toMatchObject({ date: '2026-12-18', future: false });
    expect(days[18]).toMatchObject({
      date: '2026-12-19',
      future: true,
      cumulativeExpenseCents: null,
      availableCents: null,
    });
  });

  it('acumulado realizado é monotônico e termina no total', () => {
    const real = days.filter((d) => !d.future).map((d) => d.cumulativeExpenseCents!);
    for (let i = 1; i < real.length; i++) expect(real[i]).toBeGreaterThanOrEqual(real[i - 1]!);
    expect(real.at(-1)).toBe(400_000);
    expect(days[2]!.cumulativeExpenseCents).toBe(40_000);
  });

  it('curva planejada: fixas no vencimento + variável distribuído; fecha no previsto', () => {
    expect(days[0]!.plannedCumulativeExpenseCents).toBe(Math.round(155_000 / 31));
    // dia 10: aluguel entra
    expect(days[9]!.plannedCumulativeExpenseCents).toBe(240_000 + Math.round((155_000 * 10) / 31));
    expect(days.at(-1)!.plannedCumulativeExpenseCents).toBe(
      s.fixed.plannedCents + s.variable.budgetCents,
    );
  });

  it('saldo disponível de hoje = saldo disponível do resumo', () => {
    expect(days[17]!.availableCents).toBe(s.balances.availableCents);
  });

  it('saldo disponível no dia reflete só o que já tinha acontecido', () => {
    // Dia 1: nada recebido nem pago; comprometido = fixas (370.000) + orçamento (155.000)
    expect(days[0]!.availableCents).toBe(-(370_000 + 155_000));
    // Dia 5: salário recebido
    expect(days[4]!.availableCents).toBe(600_000 - 40_000 - (370_000 + 115_000));
  });

  it('mês passado: todos os dias realizados', () => {
    const past = dailySeries({ ...base, today: '2027-01-10' });
    expect(past.every((d) => !d.future)).toBe(true);
  });
});

describe('applyFilters', () => {
  it('sem filtros devolve a mesma entrada', () => {
    expect(hasFilters({})).toBe(false);
    expect(hasFilters({ category: '' })).toBe(false);
    expect(applyFilters(base, {})).toBe(base);
  });

  it('categoria: lançamentos, previstos e orçamento da categoria', () => {
    const f = applyFilters(base, { category: 'mercado' });
    expect(f.transactions.map((t) => t.id).sort()).toEqual(['d1', 'old', 'r1', 't3']);
    expect(f.planned).toHaveLength(0);
    expect(f.budgets).toEqual([{ categoryId: 'mercado', limitCents: 124_000 }]);
    const s = computeMonthSummary(f);
    expect(s.expenses.realizedCents).toBe(40_000);
    expect(s.variable.budgetCents).toBe(124_000);
  });

  it('sem categoria', () => {
    const f = applyFilters(base, { category: NO_CATEGORY });
    expect(computeMonthSummary(f).expenses.realizedCents).toBe(3_000);
  });

  it('tipo receita: tira despesas, fixas e orçamentos', () => {
    const s = computeMonthSummary(applyFilters(base, { type: 'income' }));
    expect(s.expenses.realizedCents).toBe(0);
    expect(s.variable.budgetCents).toBe(0);
    expect(s.income.plannedCents).toBe(800_000);
  });

  it('pessoa: só lançamentos e previstos daquela pessoa; orçamentos não têm pessoa', () => {
    const f = applyFilters(base, { personId: 'bia' });
    expect(f.transactions.map((t) => t.id)).toEqual(['t4']);
    expect(f.planned.map((p) => p.id)).toEqual(['inc2']);
    expect(f.budgets).toEqual([]);
  });

  it('forma de pagamento mantém previstos com a mesma forma', () => {
    const f = applyFilters(base, { paymentMethod: 'boleto' });
    expect(f.planned.map((p) => p.id)).toEqual(['aluguel', 'luz']);
    expect(computeMonthSummary(f).fixed.plannedCents).toBe(270_000);
  });

  it('instituição e origem: só lançamentos', () => {
    const inst = applyFilters(base, { institutionId: 'bradesco' });
    expect(inst.transactions.map((t) => t.id)).toEqual(['t3']);
    expect(inst.planned).toEqual([]);
    expect(inst.budgets).toEqual([]);
    const src = applyFilters(base, { source: 'import' });
    expect(computeMonthSummary(src).expenses.realizedCents).toBe(40_000);
  });

  it('filtros combinados são cumulativos (E)', () => {
    const f = applyFilters(base, { personId: 'ana', type: 'expense' });
    expect(f.transactions.map((t) => t.id)).toEqual(['t3']);
  });

  it('a série diária filtrada concilia com o resumo filtrado', () => {
    const f = applyFilters(base, { paymentMethod: 'boleto' });
    const s = computeMonthSummary(f);
    const total = dailySeries(f, s).reduce((a, d) => a + d.expenseCents, 0);
    expect(total).toBe(s.expenses.realizedCents);
  });
});

describe('gastos por categoria', () => {
  const list = spendingByCategory(base);

  it('ordena do maior para o menor; soma = despesas realizadas', () => {
    expect(list.map((c) => c.categoryId)).toEqual(['moradia', 'escola', 'mercado', 'lazer', null]);
    expect(list.reduce((a, c) => a + c.spentCents, 0)).toBe(400_000);
    expect(list.reduce((a, c) => a + c.share, 0)).toBeCloseTo(1, 10);
  });

  it('agrupa por natureza', () => {
    expect(spendingByKind(list)).toEqual({
      fixedCents: 345_000,
      variableCents: 52_000,
      otherCents: 3_000,
    });
  });

  it('foldTop agrupa o excedente em "outras" sem perder valor', () => {
    const folded = foldTop(list, 3);
    expect(folded).toHaveLength(3);
    expect(folded[2]).toMatchObject({ categoryId: OTHER_GROUP, spentCents: 55_000 });
    expect(foldTop(list, 10)).toBe(list);
  });

  it('mês sem gastos: lista vazia (nunca barras zeradas)', () => {
    expect(spendingByCategory({ ...base, transactions: [], planned: [] })).toEqual([]);
  });
});

describe('receita × despesas e orçamento × realizado', () => {
  const s = computeMonthSummary(base);

  it('previsto, realizado e projetado vêm do resumo', () => {
    const r = incomeVsExpenses(s);
    expect(r.income).toEqual({
      plannedCents: 800_000,
      realizedCents: 600_000,
      projectedCents: s.projection.incomeCents,
    });
    expect(r.expenses.plannedCents).toBe(370_000 + 155_000);
    expect(r.expenses.realizedCents).toBe(400_000);
    expect(r.resultCents).toBe(200_000);
  });

  it('linhas de orçamento ordenadas pelo consumo, sem categorias vazias', () => {
    const rows = budgetRows(s);
    expect(rows.map((r) => r.categoryId)).toEqual(['lazer', 'mercado']);
    const withoutBudget = budgetRows(
      computeMonthSummary({
        ...base,
        budgets: [{ categoryId: 'mercado', limitCents: 124_000 }],
      }),
    );
    // lazer sem orçamento e com gasto vem primeiro (consumo indefinido)
    expect(withoutBudget[0]).toMatchObject({ categoryId: 'lazer', consumedRatio: null });
  });
});

describe('comparação mensal', () => {
  it('meses da janela terminam no mês atual', () => {
    expect(comparisonMonths('2027-02', 3)).toEqual(['2026-12', '2027-01', '2027-02']);
  });

  it('um resultado por mês, em ordem, marcando meses sem dados', () => {
    const nov: EngineInput = {
      ...base,
      month: '2026-11',
      planned: [],
      budgets: [],
      transactions: [
        tx({ id: 'n1', type: 'income', amountCents: 500_000, occurredOn: '2026-11-05' }),
        tx({ id: 'n2', amountCents: 80_000, occurredOn: '2026-11-08', categoryId: 'mercado' }),
      ],
    };
    const oct: EngineInput = {
      ...base,
      month: '2026-10',
      planned: [],
      budgets: [],
      transactions: [],
    };
    const out = monthlyComparison([base, nov, oct]);
    expect(out.map((m) => m.month)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(out[0]!.empty).toBe(true);
    expect(out[1]).toMatchObject({
      incomeCents: 500_000,
      expensesCents: 80_000,
      resultCents: 420_000,
      empty: false,
    });
    expect(out[2]!.expensesCents).toBe(computeMonthSummary(base).expenses.realizedCents);

    expect(historyFrom([nov])).toEqual([
      { categoryId: 'mercado', month: '2026-11', spentCents: 80_000 },
    ]);
  });
});
