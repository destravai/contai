import type { EngineInput } from '@contai/finance-engine';
import { daysInMonth, type Month, type PaymentMethod } from '@contai/shared';
import type { CategoryRow, FixedRecurrence } from '../../lib/db-types';

export interface DraftPerson {
  key: string;
  name: string;
}

export interface DraftIncome {
  key: string;
  /** Receita principal de uma pessoa que contribui; `null` para outras receitas. */
  personKey: string | null;
  kind: 'salary' | 'recurring' | 'eventual';
  name: string;
  amountCents: number;
  expectedDay: number | null;
  /** Só para receitas eventuais (`YYYY-MM-DD`). */
  date: string | null;
}

export interface DraftFixed {
  key: string;
  categoryId: string;
  name: string;
  amountCents: number;
  dueDay: number;
  recurrence: FixedRecurrence;
  installmentsTotal: number | null;
  paymentMethod: PaymentMethod | null;
}

export interface DraftBudget {
  enabled: boolean;
  limitCents: number;
  suggestedCents: number | null;
}

export interface Draft {
  version: 1;
  step: number;
  displayName: string;
  age: number | null;
  membersCount: number;
  earnersCount: number;
  /** Pessoas que contribuem com renda, na ordem (Pessoa 1, Pessoa 2…). */
  earners: DraftPerson[];
  incomes: DraftIncome[];
  segments: string[];
  fixed: DraftFixed[];
  budgets: Record<string, DraftBudget>;
  budgetsEdited: boolean;
}

export const STEPS = [
  'Você',
  'Família',
  'Receitas',
  'Gastos fixos',
  'Orçamento',
  'Revisão',
] as const;

let counter = 0;
export const newKey = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function emptyDraft(): Draft {
  return {
    version: 1,
    step: 0,
    displayName: '',
    age: null,
    membersCount: 1,
    earnersCount: 1,
    earners: [{ key: 'p1', name: '' }],
    incomes: [
      {
        key: 'inc-p1',
        personKey: 'p1',
        kind: 'salary',
        name: '',
        amountCents: 0,
        expectedDay: 5,
        date: null,
      },
    ],
    segments: [],
    fixed: [],
    budgets: {},
    budgetsEdited: false,
  };
}

/** Ajusta a lista de pessoas que contribuem e suas receitas principais ao novo total. */
export function setEarnersCount(d: Draft, count: number): Draft {
  const n = Math.max(1, Math.min(6, count));
  const earners = Array.from(
    { length: n },
    (_, i) => d.earners[i] ?? { key: `p${i + 1}`, name: '' },
  );
  const keep = new Set(earners.map((e) => e.key));
  const incomes = d.incomes.filter((inc) => inc.personKey === null || keep.has(inc.personKey));
  for (const e of earners) {
    if (!incomes.some((inc) => inc.personKey === e.key)) {
      incomes.push({
        key: `inc-${e.key}`,
        personKey: e.key,
        kind: 'salary',
        name: '',
        amountCents: 0,
        expectedDay: 5,
        date: null,
      });
    }
  }
  return { ...d, earnersCount: n, membersCount: Math.max(d.membersCount, n), earners, incomes };
}

export function personName(d: Draft, key: string | null, index?: number): string {
  if (key === null) return '';
  const i = index ?? d.earners.findIndex((e) => e.key === key);
  const e = d.earners[i];
  if (i === 0) return (e?.name || d.displayName || 'Você').trim();
  return (e?.name || `Pessoa ${i + 1}`).trim();
}

/** Renda mensal recorrente (salários + outras recorrentes). Eventuais ficam fora. */
export function monthlyIncome(d: Draft): number {
  return d.incomes.filter((i) => i.kind !== 'eventual').reduce((s, i) => s + i.amountCents, 0);
}

/** Valor mensal equivalente das fixas que valem no mês de início. */
export function monthlyFixed(d: Draft): number {
  return d.fixed.reduce((s, f) => s + f.amountCents, 0);
}

export function enabledBudgetTotal(d: Draft): number {
  return Object.values(d.budgets).reduce((s, b) => s + (b.enabled ? b.limitCents : 0), 0);
}

/** Mensagem de bloqueio do passo atual, ou `null` se pode avançar. */
export function stepError(d: Draft, step: number = d.step): string | null {
  switch (step) {
    case 0:
      if (!d.displayName.trim()) return 'Diga como podemos te chamar.';
      if (d.age !== null && (d.age < 14 || d.age > 120))
        return 'Informe uma idade entre 14 e 120 anos.';
      return null;
    case 1:
      if (d.earnersCount > d.membersCount) return 'Quem contribui com a renda também mora na casa.';
      return null;
    case 2: {
      if (monthlyIncome(d) <= 0) return 'Informe pelo menos uma receita mensal.';
      const incomplete = d.incomes.find(
        (i) =>
          i.kind !== 'salary' &&
          (!i.name.trim() || i.amountCents <= 0 || (i.kind === 'eventual' && !i.date)),
      );
      if (incomplete) return 'Complete nome, valor e data das receitas adicionadas (ou remova-as).';
      return null;
    }
    case 3: {
      const bad = d.fixed.find(
        (f) =>
          !f.name.trim() ||
          f.amountCents <= 0 ||
          (f.recurrence === 'installments' && !f.installmentsTotal),
      );
      if (bad) return 'Complete nome e valor de cada despesa fixa (ou remova-a).';
      return null;
    }
    default:
      return null;
  }
}

export interface OnboardingPayload {
  month: string;
  display_name: string;
  age: number | null;
  members_count: number;
  earners_count: number;
  people: { key: string; name: string; is_earner: boolean; sort_order: number }[];
  incomes: {
    person_key: string | null;
    name: string;
    amount_cents: number;
    recurrence: 'monthly' | 'none';
    expected_day: number | null;
    date: string | null;
    category_id: string | null;
  }[];
  fixed: {
    category_id: string;
    name: string;
    amount_cents: number;
    due_day: number;
    recurrence: FixedRecurrence;
    installments_total: number | null;
    payment_method: PaymentMethod | null;
  }[];
  budgets: { category_id: string; limit_cents: number; suggested_cents: number | null }[];
}

const bySlug = (cats: CategoryRow[], slug: string) => cats.find((c) => c.slug === slug)?.id ?? null;

/** Converte o rascunho no payload de `complete_onboarding`. Receitas zeradas são descartadas. */
export function toPayload(d: Draft, month: Month, categories: CategoryRow[]): OnboardingPayload {
  const salary = bySlug(categories, 'salario');
  const other = bySlug(categories, 'outras-receitas');
  const extra = bySlug(categories, 'renda-extra');
  return {
    month: `${month}-01`,
    display_name: d.displayName.trim(),
    age: d.age,
    members_count: d.membersCount,
    earners_count: d.earnersCount,
    people: d.earners.map((e, i) => ({
      key: e.key,
      name: personName(d, e.key, i),
      is_earner: true,
      sort_order: i,
    })),
    incomes: d.incomes
      .filter((i) => i.amountCents > 0)
      .map((i) => ({
        person_key: i.personKey,
        name: i.kind === 'salary' ? `Renda de ${personName(d, i.personKey)}` : i.name.trim(),
        amount_cents: i.amountCents,
        recurrence: i.kind === 'eventual' ? 'none' : 'monthly',
        expected_day: i.kind === 'eventual' ? null : i.expectedDay,
        date: i.kind === 'eventual' ? i.date : null,
        category_id: i.kind === 'salary' ? salary : i.kind === 'eventual' ? extra : other,
      })),
    fixed: d.fixed.map((f) => ({
      category_id: f.categoryId,
      name: f.name.trim(),
      amount_cents: f.amountCents,
      due_day: f.dueDay,
      recurrence: f.recurrence,
      installments_total: f.recurrence === 'installments' ? f.installmentsTotal : null,
      payment_method: f.paymentMethod,
    })),
    budgets: Object.entries(d.budgets)
      .filter(([, b]) => b.enabled)
      .map(([categoryId, b]) => ({
        category_id: categoryId,
        limit_cents: b.limitCents,
        suggested_cents: b.suggestedCents,
      })),
  };
}

/** Prévia da fotografia a partir do rascunho, usando o mesmo motor do app. */
export function toEngineInput(
  d: Draft,
  month: Month,
  today: string,
  categories: CategoryRow[],
): EngineInput {
  const day = (n: number | null) =>
    `${month}-${String(Math.min(n ?? 1, daysInMonth(month))).padStart(2, '0')}`;
  return {
    month,
    today,
    categories: categories.map((c) => ({ id: c.id, kind: c.kind })),
    planned: [
      ...d.incomes
        .filter((i) => i.amountCents > 0 && (i.kind !== 'eventual' || i.date?.startsWith(month)))
        .map((i) => ({
          id: i.key,
          kind: 'income' as const,
          amountCents: i.amountCents,
          dueDate: i.kind === 'eventual' ? i.date! : day(i.expectedDay),
          status: 'pending' as const,
        })),
      ...d.fixed.map((f) => ({
        id: f.key,
        kind: 'fixed_expense' as const,
        amountCents: f.amountCents,
        dueDate: day(f.dueDay),
        status: 'pending' as const,
        categoryId: f.categoryId,
      })),
    ],
    budgets: Object.entries(d.budgets)
      .filter(([, b]) => b.enabled)
      .map(([categoryId, b]) => ({ categoryId, limitCents: b.limitCents })),
    transactions: [],
  };
}
