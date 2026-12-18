import { describe, expect, it } from 'vitest';
import { computeMonthSummary, dailySeries, type EngineInput } from '@contai/finance-engine';
import { monthOf, today } from '@contai/shared';
import {
  buildKpis,
  formatPercent,
  hasMovement,
  monthShort,
  paceGap,
  parseDashboardParams,
  projectionLine,
  transactionsLink,
} from './model';

const input: EngineInput = {
  month: '2026-12',
  today: '2026-12-18',
  categories: [
    { id: 'mercado', kind: 'variable' },
    { id: 'moradia', kind: 'fixed' },
  ],
  planned: [
    { id: 'sal', kind: 'income', amountCents: 500_000, dueDate: '2026-12-05', status: 'received' },
    {
      id: 'alu',
      kind: 'fixed_expense',
      amountCents: 200_000,
      dueDate: '2026-12-10',
      status: 'pending',
      categoryId: 'moradia',
    },
  ],
  budgets: [{ categoryId: 'mercado', limitCents: 93_000 }],
  transactions: [
    {
      id: 't1',
      type: 'expense',
      amountCents: 36_000,
      categoryId: 'mercado',
      occurredOn: '2026-12-09',
      confirmationStatus: 'confirmed',
      deleted: false,
      plannedItemId: null,
    },
  ],
};

describe('parâmetros da URL do painel', () => {
  it('lê mês e filtros válidos', () => {
    const r = parseDashboardParams(
      new URLSearchParams(
        'mes=2026-11&cat=c1&tipo=expense&pag=pix&pessoa=p1&inst=i1&origem=import',
      ),
    );
    expect(r.month).toBe('2026-11');
    expect(r.filters).toEqual({
      category: 'c1',
      type: 'expense',
      paymentMethod: 'pix',
      personId: 'p1',
      institutionId: 'i1',
      source: 'import',
    });
  });

  it('ignora valores inválidos e usa o mês atual', () => {
    const r = parseDashboardParams(
      new URLSearchParams('mes=2026-13&tipo=transfer&pag=cheque&origem=x'),
    );
    expect(r.month).toBe(monthOf(today()));
    expect(r.filters).toEqual({});
  });

  it('link para lançamentos com o mesmo recorte', () => {
    expect(transactionsLink('2026-12', { category: 'none', institutionId: 'i1' })).toBe(
      '/lancamentos?mes=2026-12&cat=none&inst=i1',
    );
  });
});

describe('indicadores', () => {
  const s = computeMonthSummary(input);
  const plain = (t: string) => t.replace(/\u00a0/g, ' ');
  const kpis = Object.fromEntries(
    buildKpis(s).map((k) => [k.key, { ...k, value: plain(k.value), detail: plain(k.detail) }]),
  );

  it('vêm do resumo do motor, formatados em R$', () => {
    expect(kpis.income!.value).toBe('R$ 5.000,00');
    expect(kpis.income!.detail).toBe('R$ 5.000,00 recebidos');
    expect(kpis.fixed!.value).toBe('R$ 2.000,00');
    expect(kpis.expenses!.value).toBe('R$ 360,00');
    expect(kpis.planned!.value).toBe('R$ 2.070,00');
    expect(kpis.committed!.value).toBe('R$ 2.570,00');
    expect(kpis.incomeCommitted!.value).toBe('40%');
    expect(kpis.budgetUsed!.value).toBe('39%');
  });

  it('percentual sem base vira traço, com explicação', () => {
    const empty = buildKpis(
      computeMonthSummary({ ...input, planned: [], budgets: [], transactions: [] }),
    );
    const byKey = Object.fromEntries(empty.map((k) => [k.key, k]));
    expect(byKey.incomeCommitted).toMatchObject({ value: '—', detail: 'sem renda prevista' });
    expect(byKey.budgetUsed).toMatchObject({ value: '—', detail: 'sem orçamento definido' });
    expect(formatPercent(0.255)).toBe('26%');
  });

  it('saldo previsto negativo é marcado', () => {
    const neg = buildKpis(
      computeMonthSummary({
        ...input,
        budgets: [{ categoryId: 'mercado', limitCents: 400_000 }],
      }),
    );
    expect(neg.find((k) => k.key === 'planned')!.negative).toBe(true);
  });
});

describe('séries derivadas', () => {
  const s = computeMonthSummary(input);
  const days = dailySeries(input, s);

  it('projeção sai de hoje e chega na projeção de despesas do motor', () => {
    const p = projectionLine(days, s);
    expect(p[16]).toBeNull();
    expect(p[17]).toBe(days[17]!.cumulativeExpenseCents);
    expect(p.at(-1)).toBe(s.projection.expensesCents);
  });

  it('mês passado não tem projeção', () => {
    const past = { ...input, today: '2027-01-05' };
    const ps = computeMonthSummary(past);
    expect(projectionLine(dailySeries(past, ps), ps).every((v) => v === null)).toBe(true);
  });

  it('diferença para o planejado no último dia com dado', () => {
    const g = paceGap(days)!;
    expect(g.day).toBe(18);
    expect(g.gapCents).toBe(
      days[17]!.cumulativeExpenseCents! - days[17]!.plannedCumulativeExpenseCents,
    );
  });

  it('sem movimento → gráficos mostram estado vazio', () => {
    expect(hasMovement(days)).toBe(true);
    expect(hasMovement(dailySeries({ ...input, planned: [], transactions: [] }))).toBe(false);
  });

  it('nome curto do mês', () => {
    const y = monthOf(today()).slice(0, 4);
    expect(monthShort(`${y}-03`)).toBe('mar');
    expect(monthShort('2019-03')).toBe('mar/19');
  });
});
