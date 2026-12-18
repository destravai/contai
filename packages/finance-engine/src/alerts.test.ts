import { describe, expect, it } from 'vitest';
import {
  alertText,
  discreetText,
  evaluateAlerts,
  rankAlerts,
  topInsights,
  type Alert,
  type AlertInput,
  type AlertLabels,
} from './alerts';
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

/** 18/12: 18 de 31 dias decorridos (58%). */
const base: EngineInput = {
  month: '2026-12',
  today: '2026-12-18',
  categories: [
    { id: 'mercado', kind: 'variable' },
    { id: 'lazer', kind: 'variable' },
    { id: 'pets', kind: 'variable' },
    { id: 'moradia', kind: 'fixed' },
  ],
  planned: [],
  budgets: [
    { categoryId: 'mercado', limitCents: 100_000 },
    { categoryId: 'lazer', limitCents: 40_000 },
    { categoryId: 'pets', limitCents: 4_000 },
  ],
  transactions: [],
};

const run = (patch: Partial<EngineInput>, extra: Partial<AlertInput> = {}) =>
  evaluateAlerts({ current: { ...base, ...patch }, now: '2026-12-18T12:00:00Z', ...extra });
const keys = (list: Alert[]) => list.map((a) => a.dedupeKey);

describe('orçamento por categoria', () => {
  it('emite só o maior limiar cruzado, com chave por limiar e mês', () => {
    const list = run({
      transactions: [tx({ id: 'a', amountCents: 92_000, categoryId: 'mercado' })],
    });
    const b = list.filter((a) => a.kind === 'budget_threshold');
    expect(keys(b)).toEqual(['budget:90:mercado:2026-12']);
    expect(b[0]!.severity).toBe('warning');
  });

  it('100% é crítico; abaixo de 50% nada', () => {
    const list = run({
      transactions: [
        tx({ id: 'a', amountCents: 110_000, categoryId: 'mercado' }),
        tx({ id: 'b', amountCents: 10_000, categoryId: 'lazer' }),
      ],
    });
    const b = list.filter((a) => a.kind === 'budget_threshold');
    expect(keys(b)).toEqual(['budget:100:mercado:2026-12']);
    expect(b[0]!.severity).toBe('critical');
  });

  it('orçamentos abaixo de R$ 50 ficam silenciosos', () => {
    const list = run({ transactions: [tx({ id: 'a', amountCents: 9_000, categoryId: 'pets' })] });
    expect(list.some((a) => a.payload.categoryId === 'pets')).toBe(false);
  });

  it('lançamento em revisão não conta', () => {
    const list = run({
      transactions: [
        tx({
          id: 'a',
          amountCents: 99_000,
          categoryId: 'mercado',
          confirmationStatus: 'pending_review',
        }),
      ],
    });
    expect(list).toEqual([]);
  });
});

describe('ritmo', () => {
  it('consumo > % do mês + 15 p.p. a partir do 5º dia', () => {
    // lazer: 32.000/40.000 = 80% com 58% do mês → +22 p.p.
    const list = run({ transactions: [tx({ id: 'a', amountCents: 32_000, categoryId: 'lazer' })] });
    expect(keys(list)).toContain('pace:lazer:2026-12');
  });

  it('dentro da margem não alerta', () => {
    const list = run({ transactions: [tx({ id: 'a', amountCents: 28_000, categoryId: 'lazer' })] });
    expect(keys(list)).not.toContain('pace:lazer:2026-12');
  });

  it('antes do 5º dia não alerta', () => {
    const list = run({
      today: '2026-12-03',
      transactions: [
        tx({ id: 'a', amountCents: 30_000, categoryId: 'lazer', occurredOn: '2026-12-02' }),
      ],
    });
    expect(list.some((a) => a.kind === 'pace')).toBe(false);
  });
});

describe('contas e receitas previstas', () => {
  const planned: EngineInput['planned'] = [
    {
      id: 'luz',
      kind: 'fixed_expense',
      amountCents: 20_000,
      dueDate: '2026-12-20',
      status: 'pending',
    },
    {
      id: 'agua',
      kind: 'fixed_expense',
      amountCents: 9_000,
      dueDate: '2026-12-25',
      status: 'pending',
    },
    {
      id: 'net',
      kind: 'fixed_expense',
      amountCents: 12_000,
      dueDate: '2026-12-15',
      status: 'pending',
    },
    {
      id: 'aluguel',
      kind: 'fixed_expense',
      amountCents: 200_000,
      dueDate: '2026-12-10',
      status: 'pending',
    },
    { id: 'sal', kind: 'income', amountCents: 500_000, dueDate: '2026-12-15', status: 'pending' },
    { id: 'extra', kind: 'income', amountCents: 50_000, dueDate: '2026-12-17', status: 'pending' },
  ];

  it('vencimento em até 3 dias, vencidas e receitas atrasadas há ≥ 2 dias', () => {
    const list = run({
      planned,
      transactions: [
        // aluguel pago com lançamento vinculado: não alerta
        tx({ id: 'p', amountCents: 200_000, plannedItemId: 'aluguel', occurredOn: '2026-12-10' }),
      ],
    });
    expect(keys(list)).toEqual(
      expect.arrayContaining(['due:luz', 'overdue:net', 'income-late:sal']),
    );
    expect(keys(list)).not.toContain('due:agua'); // 7 dias
    expect(keys(list)).not.toContain('overdue:aluguel');
    expect(keys(list)).not.toContain('income-late:extra'); // só 1 dia
    expect(list.find((a) => a.kind === 'bill_due')!.payload.inDays).toBe(2);
  });

  it('mês passado não gera alertas de vencimento', () => {
    const list = run({ planned, today: '2027-01-05' });
    expect(list.some((a) => a.kind === 'bill_overdue' || a.kind === 'bill_due')).toBe(false);
  });
});

describe('fechamento negativo e risco de caixa', () => {
  it('projeção negativa é crítica', () => {
    const list = run({
      planned: [
        {
          id: 'sal',
          kind: 'income',
          amountCents: 100_000,
          dueDate: '2026-12-05',
          status: 'received',
        },
        {
          id: 'alu',
          kind: 'fixed_expense',
          amountCents: 150_000,
          dueDate: '2026-12-28',
          status: 'pending',
        },
      ],
    });
    const a = list.find((x) => x.kind === 'closing_negative')!;
    expect(a.severity).toBe('critical');
    expect(a.dedupeKey).toBe('closing-negative:2026-12');
  });

  it('risco de caixa antes da próxima receita', () => {
    const list = run({
      planned: [
        {
          id: 'sal1',
          kind: 'income',
          amountCents: 300_000,
          dueDate: '2026-12-05',
          status: 'received',
        },
        {
          id: 'sal2',
          kind: 'income',
          amountCents: 300_000,
          dueDate: '2026-12-22',
          status: 'pending',
        },
        {
          id: 'alu',
          kind: 'fixed_expense',
          amountCents: 250_000,
          dueDate: '2026-12-20',
          status: 'pending',
        },
      ],
      transactions: [
        tx({ id: 'm', amountCents: 90_000, categoryId: 'mercado', occurredOn: '2026-12-09' }),
      ],
    });
    // caixa 300.000 − 90.000 = 210.000; aluguel 250.000 antes do dia 22 → negativo
    const a = list.find((x) => x.kind === 'cash_risk')!;
    expect(a.dedupeKey).toBe('cash-risk:2026-12:sal2');
    expect(a.payload.beforeDate).toBe('2026-12-22');
    expect(Number(a.payload.projectedCents)).toBeLessThan(0);
  });

  it('sem receita no mês ainda, não avalia risco de caixa (falta saldo de abertura)', () => {
    const list = run({
      planned: [
        {
          id: 'alu',
          kind: 'fixed_expense',
          amountCents: 250_000,
          dueDate: '2026-12-20',
          status: 'pending',
        },
      ],
    });
    expect(list.some((a) => a.kind === 'cash_risk')).toBe(false);
  });
});

describe('gasto fora do padrão e aumento de categoria', () => {
  const past = [1, 2, 3, 4, 5].map((i) =>
    tx({ id: `p${i}`, amountCents: 10_000, categoryId: 'mercado', occurredOn: `2026-11-0${i}` }),
  );

  it('acima de 3× a mediana com pelo menos 5 amostras', () => {
    const list = run(
      { transactions: [tx({ id: 'big', amountCents: 35_000, categoryId: 'mercado' })] },
      { pastTransactions: past },
    );
    expect(keys(list)).toContain('outlier:big');
    expect(list.find((a) => a.kind === 'outlier')!.payload.medianCents).toBe(10_000);
  });

  it('com poucas amostras não julga', () => {
    const list = run(
      { transactions: [tx({ id: 'big', amountCents: 35_000, categoryId: 'mercado' })] },
      { pastTransactions: past.slice(0, 3) },
    );
    expect(list.some((a) => a.kind === 'outlier')).toBe(false);
  });

  it('aumento ≥ 20% e ≥ R$ 50 no mesmo período do mês anterior', () => {
    const previous: EngineInput = {
      ...base,
      month: '2026-11',
      today: '2026-12-18',
      transactions: [
        tx({ id: 'n1', amountCents: 20_000, categoryId: 'lazer', occurredOn: '2026-11-10' }),
        tx({ id: 'n2', amountCents: 50_000, categoryId: 'lazer', occurredOn: '2026-11-25' }),
      ],
    };
    const list = run(
      { transactions: [tx({ id: 'a', amountCents: 26_000, categoryId: 'lazer' })] },
      { previous },
    );
    const a = list.find((x) => x.kind === 'category_increase')!;
    expect(a.payload).toMatchObject({ spentCents: 26_000, previousCents: 20_000, day: 18 });
    // diferença de R$ 40: abaixo do mínimo
    const small = run(
      { transactions: [tx({ id: 'a', amountCents: 24_000, categoryId: 'lazer' })] },
      { previous },
    );
    expect(small.some((x) => x.kind === 'category_increase')).toBe(false);
  });
});

describe('revisão, duplicidade, configuração e ordem', () => {
  it('fila de revisão parada há 24 h vira um resumo por dia', () => {
    const list = run(
      {},
      {
        review: { pendingCount: 4, oldestPendingAt: '2026-12-17T08:00:00Z', duplicates: [] },
      },
    );
    expect(keys(list)).toEqual(['review:2026-12-18']);
    const recent = run(
      {},
      { review: { pendingCount: 4, oldestPendingAt: '2026-12-18T08:00:00Z', duplicates: [] } },
    );
    expect(recent).toEqual([]);
  });

  it('duplicidade por lançamento', () => {
    const list = run(
      {},
      {
        review: {
          pendingCount: 1,
          oldestPendingAt: '2026-12-18T11:00:00Z',
          duplicates: [{ id: 'd1', amountCents: 5_290 }],
        },
      },
    );
    expect(keys(list)).toEqual(['duplicate:d1']);
  });

  it('tipos desativados e limiares próprios', () => {
    const t = [tx({ id: 'a', amountCents: 62_000, categoryId: 'mercado' })];
    expect(keys(run({ transactions: t }, { settings: { budgetThresholds: [60, 80] } }))).toContain(
      'budget:60:mercado:2026-12',
    );
    expect(
      run({ transactions: t }, { settings: { disabledKinds: ['budget_threshold'] } }).some(
        (a) => a.kind === 'budget_threshold',
      ),
    ).toBe(false);
  });

  it('ordena por severidade e depois impacto; no máximo 3 insights', () => {
    const mk = (severity: Alert['severity'], impactCents: number) =>
      ({ severity, impactCents }) as Alert;
    const list = [mk('info', 900), mk('critical', 10), mk('warning', 50), mk('critical', 70)];
    expect(rankAlerts(list).map((a) => `${a.severity}:${a.impactCents}`)).toEqual([
      'critical:70',
      'critical:10',
      'warning:50',
      'info:900',
    ]);
    expect(topInsights(list)).toHaveLength(3);
  });
});

describe('textos', () => {
  const labels: AlertLabels = {
    category: (id) => ({ mercado: 'Mercado' })[id] ?? 'Categoria',
    planned: (id) => ({ luz: 'Conta de luz', sal: 'Renda de Ana' })[id] ?? 'Item',
    transaction: () => 'SUPERMERCADO X',
  };
  const plain = (s: string) => s.replace(/\u00a0/g, ' ');

  it('frases em pt-BR com os números do motor', () => {
    const t = alertText(
      {
        kind: 'budget_threshold',
        payload: { categoryId: 'mercado', threshold: 75, spentCents: 75_000, limitCents: 100_000 },
      },
      labels,
    );
    expect(t.title).toBe('Mercado chegou a 75% do orçamento');
    expect(plain(t.body)).toBe('R$ 750,00 de R$ 1.000,00. Restam R$ 250,00 para o mês.');

    const due = alertText(
      {
        kind: 'bill_due',
        payload: { plannedItemId: 'luz', dueDate: '2026-12-19', amountCents: 20_000, inDays: 1 },
      },
      labels,
    );
    expect(due.title).toBe('Conta de luz vence amanhã');
  });

  it('notificação discreta não leva valores', () => {
    expect(discreetText(2)).toEqual({
      title: 'ContAI',
      body: 'Você tem 2 novos alertas financeiros.',
    });
  });
});
