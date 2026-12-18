import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { monthOf, today } from '@contai/shared';

/** Supabase falso: devolve `db[tabela]`, registra chamadas e guarda os ouvintes do Realtime. */
const fake = vi.hoisted(() => ({
  session: null as unknown,
  db: {} as Record<string, unknown[]>,
  calls: [] as { table: string; method: string; args: unknown[] }[],
  realtime: [] as { filter: Record<string, string>; cb: () => void }[],
  rpc: vi.fn(),
}));

vi.mock('../../lib/supabase', () => {
  const chain = (table: string): unknown => {
    const rows = () => fake.db[table] ?? [];
    const proxy: unknown = new Proxy(() => {}, {
      get(_t, prop) {
        if (prop === 'then') {
          fake.calls.push({ table, method: 'await', args: [] });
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
      channel: () => {
        const ch = {
          on: (_kind: string, filter: Record<string, string>, cb: () => void) => {
            fake.realtime.push({ filter, cb });
            return ch;
          },
          subscribe: () => ch,
        };
        return ch;
      },
      removeChannel: () => Promise.resolve('ok'),
    },
  };
});

const { AuthProvider } = await import('../auth/AuthProvider');
const { ToastProvider } = await import('../../design-system');
const { routes } = await import('../../app/router');

const M = monthOf(today());
const D1 = `${M}-01`;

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

function tx(p: Record<string, unknown>) {
  return {
    id: 't',
    type: 'expense',
    amount_cents: 0,
    category_id: null,
    occurred_on: D1,
    confirmation_status: 'confirmed',
    deleted_at: null,
    planned_item_id: null,
    payment_method: null,
    person_id: null,
    institution_id: null,
    source: 'manual',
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

const plain = (t: string | null) => (t ?? '').replace(/\u00a0/g, ' ');

beforeEach(() => {
  fake.session = { user: { id: 'u1', email: 'ana@exemplo.com' } };
  fake.calls = [];
  fake.realtime = [];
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
      cat('c-mor', 'habitacao', 'fixed', 'Habitação'),
      cat('c-sal', 'salario', 'income', 'Salário'),
    ],
    people: [],
    institutions: [{ id: 'i-bra', code: 'bradesco', name: 'Bradesco' }],
    income_sources: [],
    fixed_expenses: [
      {
        id: 'f1',
        category_id: 'c-mor',
        person_id: null,
        name: 'Aluguel',
        amount_cents: 200_000,
        due_day: 28,
        recurrence: 'monthly',
        installments_total: null,
        payment_method: 'boleto',
        starts_on: D1,
        active: true,
      },
    ],
    planned_items: [
      {
        id: 'p-alu',
        source_type: 'fixed_expense',
        income_source_id: null,
        fixed_expense_id: 'f1',
        competence_month: D1,
        due_date: `${M}-28`,
        amount_cents: 200_000,
        status: 'pending',
      },
    ],
    budgets: [
      {
        id: 'b1',
        category_id: 'c-mer',
        competence_month: D1,
        limit_cents: 100_000,
        suggested_cents: null,
      },
    ],
    transactions: [
      tx({ id: 'sal', type: 'income', amount_cents: 500_000, category_id: 'c-sal' }),
      tx({
        id: 'mer',
        amount_cents: 30_000,
        category_id: 'c-mer',
        institution_id: 'i-bra',
        source: 'import',
      }),
      tx({ id: 'rev', amount_cents: 99_900, confirmation_status: 'pending_review' }),
    ],
  };
});

describe('painel', () => {
  it('mostra os indicadores calculados pelo motor e os 8 gráficos', async () => {
    renderAt('/painel');
    expect(await screen.findByRole('heading', { name: 'Painel' })).toBeInTheDocument();
    const kpis = await screen.findByRole('region', { name: 'Indicadores do mês' });

    // caixa 5.000 − 300 = 4.700; comprometido = aluguel 2.000 + orçamento restante 700
    expect(plain(within(kpis).getByText('Saldo disponível').parentElement!.textContent)).toContain(
      'R$ 2.000,00',
    );
    const kpi = (label: string) => plain(within(kpis).getByText(label).closest('li')!.textContent);
    expect(kpi('Despesas realizadas')).toContain('R$ 300,00'); // revisão não entra
    expect(kpi('Despesas fixas')).toContain('R$ 2.000,00');
    expect(kpi('Orçamento consumido')).toContain('30%');
    expect(kpi('Comprometido')).toContain('R$ 2.700,00');

    for (const title of [
      'Receita × despesas',
      'Orçamento × realizado',
      'Gastos acumulados no mês',
      'Planejado × realizado',
      'Gastos por segmento',
      'Fluxo de caixa diário',
      'Comparação mensal',
      'Evolução do saldo disponível',
    ]) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    }
    expect(screen.getByRole('img', { name: /Gasto acumulado: R\$\s300,00/ })).toBeInTheDocument();
  });

  it('cada gráfico tem uma tabela com os mesmos valores', async () => {
    const user = userEvent.setup();
    renderAt('/painel');
    const heading = await screen.findByRole('heading', { name: 'Orçamento × realizado' });
    const card = heading.closest('div[class*="cardHeader"]')!.parentElement as HTMLElement;
    await user.click(within(card).getByRole('button', { name: 'Ver tabela' }));
    const table = within(card).getByRole('table');
    const row = within(table).getByRole('row', { name: /Mercado/ });
    expect(plain(row.textContent)).toContain('R$ 1.000,00');
    expect(plain(row.textContent)).toContain('R$ 300,00');
    expect(plain(row.textContent)).toContain('30%');
  });

  it('filtro de instituição recorta todos os números e avisa', async () => {
    renderAt(`/painel?inst=i-bra`);
    expect(await screen.findByText(/Visão filtrada/)).toBeInTheDocument();
    const kpis = screen.getByRole('region', { name: 'Indicadores do mês' });
    const kpi = (label: string) => plain(within(kpis).getByText(label).closest('li')!.textContent);
    expect(kpi('Despesas realizadas')).toContain('R$ 300,00');
    expect(kpi('Renda do mês')).toContain('R$ 0,00 recebidos');
    expect(kpi('Despesas fixas')).toContain('R$ 0,00');
    expect(screen.getByRole('button', { name: /Bradesco/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ver os lançamentos/ })).toHaveAttribute(
      'href',
      `/lancamentos?mes=${M}&inst=i-bra`,
    );
  });

  it('sem dados: estados vazios, nunca gráfico de zeros', async () => {
    fake.db.transactions = [];
    fake.db.planned_items = [];
    fake.db.budgets = [];
    renderAt('/painel');
    expect(
      await screen.findByText('Nenhum orçamento ou gasto variável neste mês.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Sem despesas registradas neste mês.').length).toBe(2);
    expect(screen.getByText('Ainda não há meses com dados para comparar.')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Entradas e saídas/ })).not.toBeInTheDocument();
  });

  it('aviso do Realtime refaz as consultas do mês', async () => {
    renderAt('/painel');
    await screen.findByRole('region', { name: 'Indicadores do mês' });
    await waitFor(() => expect(fake.realtime.length).toBe(3));
    expect(fake.realtime.map((r) => r.filter.table).sort()).toEqual([
      'budgets',
      'planned_items',
      'transactions',
    ]);
    expect(fake.realtime[0]!.filter.filter).toBe('household_id=eq.h1');

    fake.db.transactions = [
      ...fake.db.transactions!,
      tx({ id: 'novo', amount_cents: 20_000, category_id: 'c-mer' }),
    ];
    fake.realtime[0]!.cb();
    const kpis = screen.getByRole('region', { name: 'Indicadores do mês' });
    await waitFor(
      () =>
        expect(
          plain(within(kpis).getByText('Despesas realizadas').closest('li')!.textContent),
        ).toContain('R$ 500,00'),
      { timeout: 3000 },
    );
  });
});
