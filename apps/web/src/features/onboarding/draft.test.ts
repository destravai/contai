import { describe, expect, it } from 'vitest';
import { computeMonthSummary } from '@contai/finance-engine';
import type { CategoryRow } from '../../lib/db-types';
import {
  emptyDraft,
  monthlyIncome,
  personName,
  setEarnersCount,
  stepError,
  toEngineInput,
  toPayload,
  type Draft,
} from './draft';

const cat = (id: string, slug: string, kind: CategoryRow['kind']): CategoryRow => ({
  id,
  household_id: null,
  slug,
  name: slug,
  kind,
  icon: 'tag',
  color: '#000000',
  sort_order: 0,
});
const categories = [
  cat('c-sal', 'salario', 'income'),
  cat('c-out', 'outras-receitas', 'income'),
  cat('c-ext', 'renda-extra', 'income'),
  cat('c-hab', 'habitacao', 'fixed'),
  cat('c-mer', 'mercado', 'variable'),
];

function filled(): Draft {
  let d = emptyDraft();
  d = { ...d, displayName: ' Bruno ', age: 35, membersCount: 3 };
  d = setEarnersCount(d, 2);
  d.earners[1]!.name = 'Ana';
  d.incomes[0]!.amountCents = 500_000;
  d.incomes[1]!.amountCents = 300_000;
  d.incomes.push(
    {
      key: 'r1',
      personKey: null,
      kind: 'recurring',
      name: 'Aluguel recebido',
      amountCents: 80_000,
      expectedDay: 10,
      date: null,
    },
    {
      key: 'e1',
      personKey: null,
      kind: 'eventual',
      name: '13º',
      amountCents: 400_000,
      expectedDay: null,
      date: '2027-01-20',
    },
  );
  d.fixed = [
    {
      key: 'f1',
      categoryId: 'c-hab',
      name: 'Aluguel',
      amountCents: 200_000,
      dueDay: 31,
      recurrence: 'monthly',
      installmentsTotal: null,
      paymentMethod: 'boleto',
    },
  ];
  d.budgets = { 'c-mer': { enabled: true, limitCents: 120_000, suggestedCents: 110_000 } };
  return d;
}

describe('pessoas que contribuem', () => {
  it('cria e remove receitas principais conforme o número de pessoas', () => {
    let d = setEarnersCount(emptyDraft(), 3);
    expect(d.earners.map((e) => e.key)).toEqual(['p1', 'p2', 'p3']);
    expect(d.incomes.filter((i) => i.kind === 'salary')).toHaveLength(3);
    expect(d.membersCount).toBe(3);
    d = setEarnersCount(d, 1);
    expect(d.incomes.filter((i) => i.kind === 'salary')).toHaveLength(1);
  });

  it('Pessoa 1 usa o nome do usuário; demais têm nome padrão', () => {
    const d = setEarnersCount({ ...emptyDraft(), displayName: 'Bruno' }, 2);
    expect(personName(d, 'p1')).toBe('Bruno');
    expect(personName(d, 'p2')).toBe('Pessoa 2');
  });
});

describe('validação dos passos', () => {
  it('exige nome e idade plausível', () => {
    expect(stepError(emptyDraft(), 0)).toMatch(/chamar/);
    expect(stepError({ ...emptyDraft(), displayName: 'A', age: 9 }, 0)).toMatch(/idade/);
    expect(stepError({ ...emptyDraft(), displayName: 'A', age: null }, 0)).toBeNull();
  });

  it('exige alguma receita mensal', () => {
    expect(stepError(emptyDraft(), 2)).toMatch(/receita/);
    expect(stepError(filled(), 2)).toBeNull();
  });

  it('receita eventual precisa de data', () => {
    const d = filled();
    d.incomes[3]!.date = null;
    expect(stepError(d, 2)).toMatch(/data/);
  });

  it('parcelamento precisa do número de parcelas', () => {
    const d = filled();
    d.fixed[0] = { ...d.fixed[0]!, recurrence: 'installments', installmentsTotal: null };
    expect(stepError(d, 3)).not.toBeNull();
  });
});

describe('totais', () => {
  it('renda mensal soma recorrentes e ignora eventuais', () => {
    expect(monthlyIncome(filled())).toBe(880_000);
  });
});

describe('toPayload', () => {
  const p = toPayload(filled(), '2027-01', categories);

  it('dados pessoais e família', () => {
    expect(p).toMatchObject({
      month: '2027-01-01',
      display_name: 'Bruno',
      age: 35,
      members_count: 3,
      earners_count: 2,
    });
    expect(p.people).toEqual([
      { key: 'p1', name: 'Bruno', is_earner: true, sort_order: 0 },
      { key: 'p2', name: 'Ana', is_earner: true, sort_order: 1 },
    ]);
  });

  it('receitas com categoria e recorrência corretas', () => {
    expect(p.incomes).toEqual([
      {
        person_key: 'p1',
        name: 'Renda de Bruno',
        amount_cents: 500_000,
        recurrence: 'monthly',
        expected_day: 5,
        date: null,
        category_id: 'c-sal',
      },
      {
        person_key: 'p2',
        name: 'Renda de Ana',
        amount_cents: 300_000,
        recurrence: 'monthly',
        expected_day: 5,
        date: null,
        category_id: 'c-sal',
      },
      {
        person_key: null,
        name: 'Aluguel recebido',
        amount_cents: 80_000,
        recurrence: 'monthly',
        expected_day: 10,
        date: null,
        category_id: 'c-out',
      },
      {
        person_key: null,
        name: '13º',
        amount_cents: 400_000,
        recurrence: 'none',
        expected_day: null,
        date: '2027-01-20',
        category_id: 'c-ext',
      },
    ]);
  });

  it('descarta receita principal zerada', () => {
    const d = filled();
    d.incomes[1]!.amountCents = 0;
    expect(toPayload(d, '2027-01', categories).incomes.map((i) => i.person_key)).not.toContain(
      'p2',
    );
  });

  it('só orçamentos habilitados', () => {
    const d = filled();
    d.budgets['c-x'] = { enabled: false, limitCents: 5_000, suggestedCents: null };
    expect(toPayload(d, '2027-01', categories).budgets).toEqual([
      { category_id: 'c-mer', limit_cents: 120_000, suggested_cents: 110_000 },
    ]);
  });
});

describe('prévia pelo motor', () => {
  it('calcula o saldo planejado do mês de início', () => {
    const s = computeMonthSummary(toEngineInput(filled(), '2027-01', '2027-01-03', categories));
    // 500k + 300k + 80k + 400k (13º em janeiro) − 200k − 120k
    expect(s.income.plannedCents).toBe(1_280_000);
    expect(s.fixed.plannedCents).toBe(200_000);
    expect(s.balances.plannedCents).toBe(960_000);
  });

  it('receita eventual de outro mês não entra', () => {
    const s = computeMonthSummary(toEngineInput(filled(), '2026-12', '2026-12-03', categories));
    expect(s.income.plannedCents).toBe(880_000);
  });
});
