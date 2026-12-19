import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { addMonths, formatMonthBR, monthOf, today } from '@contai/shared';

/** Supabase falso que devolve `db[tabela]` e registra as chamadas encadeadas. */
const fake = vi.hoisted(() => ({
  session: null as unknown,
  db: {} as Record<string, unknown[]>,
  calls: [] as { table: string; method: string; args: unknown[] }[],
  rpc: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock('../../lib/supabase', () => {
  const chain = (table: string): unknown => {
    const rows = () => fake.db[table] ?? [];
    const proxy: unknown = new Proxy(() => {}, {
      get(_t, prop) {
        if (prop === 'then') {
          return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
            Promise.resolve({ data: rows(), error: null, count: rows().length }).then(res, rej);
        }
        if (prop === 'single')
          return () => Promise.resolve({ data: rows()[0] ?? null, error: null });
        return (...args: unknown[]) => {
          fake.calls.push({ table, method: String(prop), args });
          return proxy;
        };
      },
    });
    return proxy;
  };
  return {
    supabase: {
      auth: {
        getSession: () => Promise.resolve({ data: { session: fake.session } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
        signOut: vi.fn(),
      },
      from: (table: string) => chain(table),
      rpc: (...args: unknown[]) => fake.rpc(...args),
      functions: { invoke: (...args: unknown[]) => fake.invoke(...args) },
      channel: () => {
        const ch = { on: () => ch, subscribe: () => ch };
        return ch;
      },
      removeChannel: () => Promise.resolve('ok'),
    },
  };
});

const { AuthProvider } = await import('../auth/AuthProvider');
const { ToastProvider } = await import('../../design-system');
const { routes } = await import('../../app/router');

const cat = (id: string, slug: string, kind: string, name: string) => ({
  id,
  household_id: null,
  slug,
  name,
  kind,
  icon: 'tag',
  color: '#168A8B',
  sort_order: 0,
});

const T = today();
const M = monthOf(T);
const P1 = addMonths(M, -1);
const P2 = addMonths(M, -2);

function tx(p: Record<string, unknown>) {
  const on = (p.occurred_on as string) ?? T;
  return {
    id: 't',
    type: 'expense',
    amount_cents: 0,
    category_id: null,
    occurred_on: on,
    confirmation_status: 'confirmed',
    deleted_at: null,
    planned_item_id: null,
    payment_method: null,
    person_id: null,
    institution_id: null,
    source: 'import',
    merchant_normalized: null,
    ...p,
  };
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AuthProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return router;
}

const lastCall = (table: string, method: string) =>
  [...fake.calls].reverse().find((c) => c.table === table && c.method === method);

beforeEach(() => {
  fake.session = { user: { id: 'u1', email: 'ana@exemplo.com' } };
  fake.calls = [];
  fake.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  fake.db = {
    profiles: [
      {
        id: 'u1',
        display_name: 'Ana',
        theme: 'system',
        onboarding_completed_at: '2026-12-01T10:00:00Z',
      },
    ],
    household_members: [{ household_id: 'h1' }],
    categories: [
      cat('c-mer', 'mercado', 'variable', 'Mercado'),
      cat('c-laz', 'lazer', 'variable', 'Lazer'),
      cat('c-out', 'outros-fixos', 'fixed', 'Outros compromissos fixos'),
      cat('c-sal', 'salario', 'income', 'Salário'),
    ],
    people: [],
    income_sources: [],
    fixed_expenses: [],
    planned_items: [
      {
        id: 'p-inc',
        source_type: 'income',
        income_source_id: null,
        fixed_expense_id: null,
        competence_month: `${M}-01`,
        due_date: `${M}-01`,
        amount_cents: 1_000_000,
        status: 'received',
      },
      {
        id: 'p-fix',
        source_type: 'fixed_expense',
        income_source_id: null,
        fixed_expense_id: null,
        competence_month: `${M}-01`,
        due_date: `${M}-28`,
        amount_cents: 400_000,
        status: 'pending',
      },
    ],
    budgets: [
      {
        id: 'b1',
        category_id: 'c-mer',
        competence_month: `${M}-01`,
        limit_cents: 150_000,
        suggested_cents: null,
      },
    ],
    transactions: [
      tx({ id: 'm1', amount_cents: 50_000, category_id: 'c-mer', occurred_on: `${M}-01` }),
    ],
    savings_goals: [],
    goal_contributions: [],
    recurrence_dismissals: [],
  };
});

describe('sugestões de despesa fixa', () => {
  beforeEach(() => {
    fake.db.transactions = [
      ...fake.db.transactions!,
      ...[P2, P1, M].map((m, i) =>
        tx({
          id: `nf${i}`,
          amount_cents: 5_590,
          merchant_normalized: 'NETFLIX',
          category_id: 'c-laz',
          occurred_on: `${m}-01`,
        }),
      ),
    ];
  });

  it('preenche o formulário de despesa fixa e só grava depois de salvar', async () => {
    const user = userEvent.setup();
    renderAt('/planejamento?aba=fixas');
    expect(await screen.findByText('Parecem contas fixas')).toBeInTheDocument();
    expect(screen.getByText('NETFLIX')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Adicionar como fixa' }));

    expect(await screen.findByText(/Preenchido com base em NETFLIX/)).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`Começa em ${formatMonthBR(addMonths(M, 1))}`)),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Nome')).toHaveValue('Netflix');
    expect(fake.calls.some((c) => c.table === 'fixed_expenses' && c.method === 'insert')).toBe(
      false,
    );

    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(lastCall('fixed_expenses', 'insert')).toBeTruthy());
    expect(lastCall('fixed_expenses', 'insert')!.args[0]).toMatchObject({
      name: 'Netflix',
      amount_cents: 5_590,
      due_day: 1,
      recurrence: 'monthly',
      category_id: 'c-out',
      starts_on: `${addMonths(M, 1)}-01`,
      household_id: 'h1',
    });
    await waitFor(() => expect(lastCall('recurrence_dismissals', 'upsert')).toBeTruthy());
  });

  it('ignorar grava o estabelecimento para não sugerir de novo', async () => {
    const user = userEvent.setup();
    renderAt('/planejamento?aba=fixas');
    await user.click(await screen.findByRole('button', { name: 'Ignorar' }));
    await waitFor(() => expect(lastCall('recurrence_dismissals', 'upsert')).toBeTruthy());
    expect(lastCall('recurrence_dismissals', 'upsert')!.args[0]).toEqual({
      household_id: 'h1',
      merchant: 'NETFLIX',
    });
  });

  it('não sugere o que já foi ignorado', async () => {
    fake.db.recurrence_dismissals = [{ merchant: 'NETFLIX' }];
    renderAt('/planejamento?aba=fixas');
    expect(await screen.findByText('Despesas fixas')).toBeInTheDocument();
    await waitFor(() =>
      expect(fake.calls.some((c) => c.table === 'recurrence_dismissals')).toBe(true),
    );
    expect(screen.queryByText('Parecem contas fixas')).not.toBeInTheDocument();
  });
});

describe('metas de economia', () => {
  it('mostra progresso calculado pelos registros e o encaixe na sobra planejada', async () => {
    fake.db.savings_goals = [
      {
        id: 'g1',
        name: 'Viagem',
        target_cents: 600_000,
        target_date: null,
        started_on: T,
        archived_at: null,
      },
    ];
    fake.db.goal_contributions = [
      { id: 'c1', goal_id: 'g1', amount_cents: 200_000, occurred_on: T, note: null },
      { id: 'c2', goal_id: 'g1', amount_cents: -50_000, occurred_on: T, note: null },
    ];
    renderAt('/metas');
    expect(await screen.findByRole('heading', { name: /Viagem/ })).toBeInTheDocument();
    expect(screen.getByText('Sem prazo')).toBeInTheDocument();
    // guardado 1.500,00; falta 4.500,00
    expect(screen.getByText(/Guardado/)).toHaveTextContent(/R\$\s1\.500,00.*R\$\s6\.000,00/);
    expect(screen.getByText(/Falta/)).toHaveTextContent(/R\$\s4\.500,00/);
  });

  it('cria meta e registra depósito e retirada', async () => {
    const user = userEvent.setup();
    renderAt('/metas');
    expect(await screen.findByText('Nenhuma meta ainda')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Meta' }));
    await user.type(screen.getByLabelText('Nome'), 'Reserva');
    await user.type(screen.getByLabelText('Valor da meta'), '1000000');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(lastCall('savings_goals', 'insert')).toBeTruthy());
    expect(lastCall('savings_goals', 'insert')!.args[0]).toEqual({
      name: 'Reserva',
      target_cents: 1_000_000,
      target_date: null,
      household_id: 'h1',
    });
  });

  it('retirada vai negativa e não passa do guardado', async () => {
    const user = userEvent.setup();
    fake.db.savings_goals = [
      {
        id: 'g1',
        name: 'Viagem',
        target_cents: 600_000,
        target_date: null,
        started_on: T,
        archived_at: null,
      },
    ];
    fake.db.goal_contributions = [
      { id: 'c1', goal_id: 'g1', amount_cents: 20_000, occurred_on: T, note: null },
    ];
    renderAt('/metas');
    await user.click(await screen.findByRole('button', { name: 'Retirar' }));
    await user.type(screen.getByLabelText('Valor'), '30000');
    expect(screen.getByText(/Máximo R\$\s200,00/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registrar' })).toBeDisabled();
    await user.clear(screen.getByLabelText('Valor'));
    await user.type(screen.getByLabelText('Valor'), '5000');
    await user.click(screen.getByRole('button', { name: 'Registrar' }));
    await waitFor(() => expect(lastCall('goal_contributions', 'insert')).toBeTruthy());
    expect(lastCall('goal_contributions', 'insert')!.args[0]).toMatchObject({
      goal_id: 'g1',
      amount_cents: -5_000,
      household_id: 'h1',
    });
  });
});

describe('simulação de compra', () => {
  it('compra dentro do orçamento cabe e não muda o disponível', async () => {
    const user = userEvent.setup();
    renderAt('/simular');
    await user.type(await screen.findByLabelText('Valor total'), '30000');
    await user.selectOptions(screen.getByLabelText('Categoria'), 'c-mer');
    expect(await screen.findByText('Cabe no seu planejamento.')).toBeInTheDocument();
    const month = screen.getByRole('region', { name: 'Efeito neste mês' });
    // Disponível: 10.000 − 500 − 4.000 − 1.000 (orçamento restante) = 4.500 antes e depois
    expect(within(month).getAllByText(/R\$\s4\.500,00/)).toHaveLength(2);
    expect(within(month).getByText(/Gasto em Mercado/)).toBeInTheDocument();
  });

  it('parcelado que deixa saldo negativo não cabe e mostra os meses', async () => {
    const user = userEvent.setup();
    renderAt('/simular');
    await user.type(await screen.findByLabelText('Valor total'), '1200000');
    await user.selectOptions(screen.getByLabelText('Parcelas'), '2');
    expect(await screen.findByText(/Não cabe/)).toBeInTheDocument();
    const table = screen.getByRole('region', { name: 'Meses com parcelas' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    // o mês atual (disponível) e o seguinte ficam negativos em 1.500,00
    expect(within(table).getAllByText(/−R\$\s1\.500,00|-R\$\s1\.500,00/)).toHaveLength(2);
  });
});
