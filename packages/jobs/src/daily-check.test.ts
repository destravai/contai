import { describe, expect, it } from 'vitest';
import {
  alertInputFor,
  closingInputFor,
  labelsFrom,
  reviewFromRows,
  settingsFromRow,
  toEngineInput,
  type HouseholdData,
  type TransactionLite,
} from './assemble';
import {
  MAX_PUSH_FAILURES,
  pushMessage,
  runDailyCheck,
  type DailyCheckStore,
  type StoredAlert,
  type SubscriptionRow,
} from './daily-check';
import type { PushResult } from './webpush';

const H = 'h1';
// 18/12/2026 08:00 em Brasília
const NOW = new Date('2026-12-18T11:00:00Z');

function tx(p: Partial<TransactionLite> & Pick<TransactionLite, 'id'>): TransactionLite {
  return {
    type: 'expense',
    amount_cents: 0,
    category_id: 'mercado',
    occurred_on: '2026-12-10',
    confirmation_status: 'confirmed',
    deleted_at: null,
    planned_item_id: null,
    merchant_normalized: null,
    ...p,
  };
}

function household(): HouseholdData {
  return {
    categories: [
      { id: 'mercado', name: 'Mercado', kind: 'variable' },
      { id: 'moradia', name: 'Moradia', kind: 'fixed' },
      { id: 'salario', name: 'Salário', kind: 'income' },
    ],
    incomes: [{ id: 'sal', name: 'Salário Ana', category_id: 'salario', person_id: null }],
    fixed: [
      {
        id: 'alu',
        name: 'Aluguel',
        category_id: 'moradia',
        person_id: null,
        payment_method: 'pix',
      },
    ],
    rows: {
      planned: [
        {
          id: 'p-alu-nov',
          source_type: 'fixed_expense',
          income_source_id: null,
          fixed_expense_id: 'alu',
          competence_month: '2026-11-01',
          due_date: '2026-11-10',
          amount_cents: 200_000,
          status: 'paid',
        },
        {
          id: 'p-alu-dez',
          source_type: 'fixed_expense',
          income_source_id: null,
          fixed_expense_id: 'alu',
          competence_month: '2026-12-01',
          due_date: '2026-12-19',
          amount_cents: 200_000,
          status: 'pending',
        },
        {
          id: 'p-sal-dez',
          source_type: 'income',
          income_source_id: 'sal',
          fixed_expense_id: null,
          competence_month: '2026-12-01',
          due_date: '2026-12-05',
          amount_cents: 600_000,
          status: 'received',
        },
      ],
      budgets: [
        { category_id: 'mercado', competence_month: '2026-11-01', limit_cents: 100_000 },
        { category_id: 'mercado', competence_month: '2026-12-01', limit_cents: 100_000 },
      ],
      transactions: [
        tx({
          id: 'n1',
          occurred_on: '2026-11-08',
          amount_cents: 80_000,
          merchant_normalized: 'ATACADÃO',
        }),
        tx({
          id: 'd1',
          occurred_on: '2026-12-09',
          amount_cents: 95_000,
          merchant_normalized: 'ATACADÃO',
        }),
      ],
    },
    pendingReview: [],
    settings: null,
  };
}

class MemoryStore implements DailyCheckStore {
  alerts = new Map<string, StoredAlert & { dedupe_key: string; notified: boolean }>();
  closings: { household_id: string; competence_month: string; source: string }[] = [];
  subs: SubscriptionRow[] = [
    {
      id: 's1',
      endpoint: 'https://push.test/1',
      p256dh: 'k',
      auth: 'a',
      show_details: false,
      failure_count: 0,
    },
  ];
  deliveries: [string, PushResult][] = [];
  ensured: string[] = [];
  data: HouseholdData = household();
  households = [H];

  async listHouseholds() {
    return this.households;
  }
  async ensureMonth(h: string, m: string) {
    this.ensured.push(`${h}:${m}`);
  }
  async loadHousehold(h: string) {
    if (h !== H) throw new Error('falha de leitura');
    return this.data;
  }
  async insertAlerts(rows: Parameters<DailyCheckStore['insertAlerts']>[0]) {
    const fresh: StoredAlert[] = [];
    for (const r of rows) {
      if (this.alerts.has(r.dedupe_key)) continue;
      const a = { id: `a${this.alerts.size + 1}`, ...r, notified: false };
      this.alerts.set(r.dedupe_key, a);
      fresh.push(a);
    }
    return fresh;
  }
  async closingExists(h: string, m: string) {
    return this.closings.some((c) => c.household_id === h && c.competence_month === `${m}-01`);
  }
  async insertClosing(row: Parameters<DailyCheckStore['insertClosing']>[0]) {
    this.closings.push(row);
  }
  async listSubscriptions() {
    return this.subs;
  }
  async markNotified(ids: string[]) {
    for (const a of this.alerts.values()) if (ids.includes(a.id)) a.notified = true;
  }
  async recordDelivery(sub: SubscriptionRow, result: PushResult) {
    this.deliveries.push([sub.id, result]);
  }
}

describe('verificação diária', () => {
  it('materializa o mês, grava alertas novos, avisa por push e fecha o mês anterior', async () => {
    const store = new MemoryStore();
    const sent: unknown[] = [];
    const report = await runDailyCheck({
      store,
      now: NOW,
      push: async (_s, msg) => {
        sent.push(msg);
        return 'ok';
      },
    });
    expect(store.ensured).toEqual(['h1:2026-12']);
    const keys = [...store.alerts.keys()];
    expect(keys).toEqual(expect.arrayContaining(['budget:90:mercado:2026-12', 'due:p-alu-dez']));
    expect(report.households[0]).toMatchObject({ householdId: H, closed: '2026-11', pushed: 1 });
    expect(report.households[0]!.newAlerts).toBe(keys.length);
    // discreto por padrão: sem valores nem nomes
    expect(sent).toEqual([
      expect.objectContaining({ title: 'ContAI', url: '/alertas', tag: 'contai-alertas' }),
    ]);
    expect(JSON.stringify(sent)).not.toMatch(/R\$|Mercado|Aluguel/);
    expect(
      [...store.alerts.values()].filter((a) => a.severity !== 'info').every((a) => a.notified),
    ).toBe(true);
    expect(store.closings).toEqual([
      expect.objectContaining({ household_id: H, competence_month: '2026-11-01', source: 'job' }),
    ]);
  });

  it('rodar de novo no mesmo dia não repete alertas, push nem fechamento', async () => {
    const store = new MemoryStore();
    const push = async () => 'ok' as const;
    await runDailyCheck({ store, now: NOW, push });
    const second = await runDailyCheck({ store, now: NOW, push });
    expect(second.households[0]).toMatchObject({ newAlerts: 0, pushed: 0, closed: null });
    expect(store.deliveries).toHaveLength(1);
    expect(store.closings).toHaveLength(1);
  });

  it('sem push configurado ainda grava alertas; push falho não marca como notificado', async () => {
    const store = new MemoryStore();
    await runDailyCheck({ store, now: NOW, push: null });
    expect(store.alerts.size).toBeGreaterThan(0);
    const other = new MemoryStore();
    await runDailyCheck({ store: other, now: NOW, push: async () => 'error' });
    expect([...other.alerts.values()].some((a) => a.notified)).toBe(false);
    expect(other.deliveries).toEqual([['s1', 'error']]);
  });

  it('um domicílio com erro não impede os outros', async () => {
    const store = new MemoryStore();
    store.households = ['quebrado', H];
    const report = await runDailyCheck({ store, now: NOW, push: null });
    expect(report.households[0]).toMatchObject({
      householdId: 'quebrado',
      error: 'falha de leitura',
    });
    expect(report.households[1]!.error).toBeUndefined();
  });

  it('não fecha mês sem nenhum dado', async () => {
    const store = new MemoryStore();
    store.data = { ...household(), rows: { planned: [], budgets: [], transactions: [] } };
    const report = await runDailyCheck({ store, now: NOW, push: null });
    expect(report.households[0]!.closed).toBeNull();
  });

  it('texto detalhado só quando o aparelho pediu', () => {
    const labels = labelsFrom(household().categories, [], [], [], []);
    const a: StoredAlert = {
      id: 'x',
      kind: 'budget_threshold',
      severity: 'warning',
      impact_cents: 0,
      payload: { categoryId: 'mercado', threshold: 90, spentCents: 95_000, limitCents: 100_000 },
    };
    expect(pushMessage([a, { ...a, id: 'y' }], true, labels).title).toBe(
      'Mercado chegou a 90% do orçamento',
    );
    expect(pushMessage([a, { ...a, id: 'y' }], true, labels).body).toMatch(/\(\+1 alertas\)$/);
    expect(pushMessage([a], false, labels).body).toBe('Você tem um novo alerta financeiro.');
    expect(MAX_PUSH_FAILURES).toBe(5);
  });
});

describe('montagem das entradas', () => {
  it('previstos herdam categoria, pessoa e forma de pagamento da origem', () => {
    const d = household();
    const input = toEngineInput('2026-12', '2026-12-18', d.categories, d.rows, d.incomes, d.fixed);
    expect(input.planned.find((p) => p.id === 'p-alu-dez')).toMatchObject({
      kind: 'fixed_expense',
      categoryId: 'moradia',
      paymentMethod: 'pix',
    });
    expect(input.transactions.find((t) => t.id === 'd1')!.merchant).toBe('ATACADÃO');
  });

  it('mês corrente traz histórico, mês anterior e lançamentos passados', () => {
    const input = alertInputFor(household(), '2026-12', '2026-12-18', NOW);
    expect(input.current.month).toBe('2026-12');
    expect(input.current.transactions.map((t) => t.id)).toEqual(['d1']);
    expect(input.previous!.month).toBe('2026-11');
    expect(input.pastTransactions!.map((t) => t.id)).toEqual(['n1']);
    expect(input.current.history).toEqual([
      { categoryId: 'mercado', month: '2026-11', spentCents: 80_000 },
    ]);
  });

  it('fechamento usa o previsto já cadastrado do mês seguinte', () => {
    const c = closingInputFor(household(), '2026-11', '2026-12-18');
    expect(c.months.at(-1)!.month).toBe('2026-11');
    expect(c.next).toEqual({
      month: '2026-12',
      plannedIncomeCents: 600_000,
      plannedFixedCents: 200_000,
    });
  });

  it('fila de revisão e configuração', () => {
    expect(
      reviewFromRows([
        {
          id: 'r1',
          amount_cents: 100,
          created_at: '2026-12-17T10:00:00Z',
          possible_duplicate_of: null,
        },
        {
          id: 'r2',
          amount_cents: 200,
          created_at: '2026-12-16T10:00:00Z',
          possible_duplicate_of: 'z',
        },
      ]),
    ).toEqual({
      pendingCount: 2,
      oldestPendingAt: '2026-12-16T10:00:00Z',
      duplicates: [{ id: 'r2', amountCents: 200 }],
    });
    expect(settingsFromRow(null)).toEqual({});
    expect(
      settingsFromRow({
        budget_thresholds: [80],
        pace_margin_pp: 20,
        due_soon_days: 5,
        income_late_days: 3,
        disabled_kinds: ['outlier'],
      }),
    ).toEqual({
      budgetThresholds: [80],
      paceMarginPp: 20,
      dueSoonDays: 5,
      incomeLateDays: 3,
      disabledKinds: ['outlier'],
    });
  });

  it('nomes ausentes viram rótulos neutros, nunca inventados', () => {
    const labels = labelsFrom([], [], [], [], [{ id: 't', merchant_normalized: null }]);
    expect(labels.category('?')).toBe('Categoria');
    expect(labels.planned('?')).toBe('Conta prevista');
    expect(labels.transaction('t')).toBe('lançamento sem estabelecimento');
  });
});
