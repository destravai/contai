import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { monthOf, today } from '@contai/shared';
import { POLICY_VERSION } from '../features/privacy/policy';

/** Supabase falso: cada tabela devolve as linhas de `db[tabela]`, independentemente dos filtros. */
const fake = vi.hoisted(() => ({
  session: null as unknown,
  db: {} as Record<string, unknown[]>,
  signUp: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('../lib/supabase', () => {
  const chain = (table: string): unknown => {
    const rows = () => fake.db[table] ?? [];
    const proxy: unknown = new Proxy(() => {}, {
      get(_t, prop) {
        if (prop === 'then') {
          return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
            Promise.resolve({ data: rows(), error: null }).then(res, rej);
        }
        if (prop === 'single')
          return () => Promise.resolve({ data: rows()[0] ?? null, error: null });
        return () => proxy;
      },
    });
    return proxy;
  };
  return {
    supabase: {
      auth: {
        getSession: () => Promise.resolve({ data: { session: fake.session } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
        signUp: fake.signUp,
        signOut: vi.fn(),
      },
      from: (table: string) => chain(table),
      rpc: (...args: unknown[]) => fake.rpc(...args),
      channel: () => {
        const ch = { on: () => ch, subscribe: () => ch };
        return ch;
      },
      removeChannel: () => Promise.resolve('ok'),
    },
  };
});

const { AuthProvider } = await import('../features/auth/AuthProvider');
const { routes } = await import('./router');

const month = monthOf(today());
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

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return router;
}

function loggedIn(onboarded: boolean) {
  fake.session = { user: { id: 'u1', email: 'ana@exemplo.com' } };
  fake.db.profiles = [
    {
      id: 'u1',
      display_name: 'Ana Souza',
      theme: 'system',
      onboarding_completed_at: onboarded ? '2026-12-01T10:00:00Z' : null,
    },
  ];
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  fake.session = null;
  fake.signUp.mockReset();
  fake.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  fake.db = {
    household_members: [{ household_id: 'h1' }],
    categories: [
      cat('c-sal', 'salario', 'income', 'Salário'),
      cat('c-out', 'outras-receitas', 'income', 'Outras receitas'),
      cat('c-ext', 'renda-extra', 'income', 'Renda extra'),
      cat('c-hab', 'habitacao', 'fixed', 'Habitação'),
      cat('c-mer', 'mercado', 'variable', 'Mercado'),
      cat('c-laz', 'lazer', 'variable', 'Lazer'),
    ],
  };
});

describe('rotas protegidas', () => {
  it('visitante sem sessão é levado às boas-vindas', async () => {
    renderAt('/configuracoes');
    expect(await screen.findByText('Seu dinheiro, entendido.')).toBeInTheDocument();
  });

  it('usuário logado que abre /entrar vai para o app', async () => {
    loggedIn(true);
    renderAt('/entrar');
    expect(await screen.findByRole('heading', { level: 1, name: /Ana$/ })).toBeInTheDocument();
  });
});

describe('início', () => {
  it('quem não fez o onboarding é levado a ele', async () => {
    loggedIn(false);
    renderAt('/');
    expect(await screen.findByText(/Eu sou o ContAI/)).toBeInTheDocument();
  });

  it('"Fazer depois" volta ao início com o convite para configurar', async () => {
    loggedIn(false);
    renderAt('/configurar');
    await userEvent.click(await screen.findByRole('button', { name: 'Fazer depois' }));
    expect(await screen.findByText('Vamos montar sua fotografia financeira')).toBeInTheDocument();
  });

  it('mostra o saldo planejado calculado com os dados reais do mês', async () => {
    loggedIn(true);
    fake.db.planned_items = [
      {
        id: 'pi',
        source_type: 'income',
        income_source_id: 'i1',
        fixed_expense_id: null,
        competence_month: `${month}-01`,
        due_date: `${month}-05`,
        amount_cents: 500_000,
        status: 'pending',
      },
      {
        id: 'pf',
        source_type: 'fixed_expense',
        income_source_id: null,
        fixed_expense_id: 'f1',
        competence_month: `${month}-01`,
        due_date: `${month}-28`,
        amount_cents: 200_000,
        status: 'pending',
      },
    ];
    fake.db.budgets = [
      {
        id: 'b1',
        category_id: 'c-mer',
        competence_month: `${month}-01`,
        limit_cents: 100_000,
        suggested_cents: null,
      },
    ];
    fake.db.fixed_expenses = [
      {
        id: 'f1',
        category_id: 'c-hab',
        name: 'Aluguel',
        amount_cents: 200_000,
        due_day: 28,
        recurrence: 'monthly',
      },
    ];
    fake.db.income_sources = [];
    fake.db.transactions = [];
    renderAt('/');
    expect(await screen.findByText('Saldo planejado do mês')).toBeInTheDocument();
    expect((await screen.findAllByText(/^R\$\s2\.000,00$/)).length).toBeGreaterThan(0);
    expect(screen.getByText('Aluguel')).toBeInTheDocument();
    expect(fake.rpc).toHaveBeenCalledWith('ensure_month', { p_month: `${month}-01` });
  });
});

describe('onboarding', () => {
  it('percorre os passos e envia tudo de uma vez', async () => {
    loggedIn(false);
    const router = renderAt('/configurar');
    const user = userEvent.setup();
    const next = () => user.click(screen.getByRole('button', { name: 'Continuar' }));

    // 1. Você — nome vem do cadastro
    await vi.waitFor(() => expect(screen.getByLabelText('Seu nome')).toHaveValue('Ana Souza'));
    await user.type(screen.getByLabelText('Sua idade (opcional)'), '34');
    await next();

    // 2. Família
    expect(await screen.findByText(/Prazer/)).toBeInTheDocument();
    await next();

    // 3. Receitas — bloqueia sem renda
    await next();
    expect(screen.getByText('Informe pelo menos uma receita mensal.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Valor mensal'), '500000');
    expect(screen.getByText('Renda familiar mensal').parentElement).toHaveTextContent(
      /R\$\s5\.000,00/,
    );
    await next();

    // 4. Fixas
    await user.click(screen.getByRole('button', { name: 'Habitação' }));
    await user.type(screen.getByLabelText('Nome'), 'Aluguel');
    await user.type(screen.getByLabelText('Valor'), '150000');
    await next();

    // 5. Orçamento — sugestão preenchida automaticamente
    expect(await screen.findByText(/sobram/)).toBeInTheDocument();
    const mercado = screen.getByLabelText('Limite para Mercado') as HTMLInputElement;
    expect(mercado.value).not.toBe('R$\u00a00,00');
    await next();

    // 6. Revisão
    const review = await screen.findByText('Saldo planejado');
    expect(within(review.parentElement!).getByText(/R\$/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Concluir e ver minha fotografia' }));

    expect(fake.rpc).toHaveBeenCalledWith(
      'complete_onboarding',
      expect.objectContaining({
        payload: expect.objectContaining({
          display_name: 'Ana Souza',
          age: 34,
          incomes: [expect.objectContaining({ amount_cents: 500_000, category_id: 'c-sal' })],
          fixed: [
            expect.objectContaining({
              name: 'Aluguel',
              amount_cents: 150_000,
              category_id: 'c-hab',
            }),
          ],
        }),
      }),
    );
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/fotografia'));
  });
});

describe('cadastro', () => {
  it('valida campos antes de chamar o servidor', async () => {
    renderAt('/cadastro');
    await userEvent.click(await screen.findByRole('button', { name: 'Criar conta' }));
    expect(screen.getByText('Como podemos te chamar?')).toBeInTheDocument();
    expect(screen.getByText('Informe um e-mail válido.')).toBeInTheDocument();
    expect(fake.signUp).not.toHaveBeenCalled();
  });

  it('pede confirmação de e-mail quando o servidor não devolve sessão', async () => {
    fake.signUp.mockResolvedValue({ data: { session: null, user: { id: 'n' } }, error: null });
    renderAt('/cadastro');
    await userEvent.type(await screen.findByLabelText('Seu nome'), 'Bruno');
    await userEvent.type(screen.getByLabelText('E-mail'), 'bruno@exemplo.com');
    await userEvent.type(screen.getByLabelText('Senha'), 'senhaforte1');
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    // Sem o aceite dos termos, a conta não é criada.
    expect(await screen.findByRole('alert')).toHaveTextContent(/aceite os Termos/);
    expect(fake.signUp).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('checkbox', { name: /Li e aceito/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(await screen.findByText('Confira seu e-mail')).toBeInTheDocument();
    expect(fake.signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'bruno@exemplo.com',
        options: expect.objectContaining({
          data: { display_name: 'Bruno', terms_version: POLICY_VERSION },
        }),
      }),
    );
  });

  it('Termos e Política abrem sem login', async () => {
    renderAt('/termos');
    expect(await screen.findByRole('heading', { name: 'Termos de uso' })).toBeInTheDocument();
    expect(screen.getByText(/não é banco, corretora/)).toBeInTheDocument();
    renderAt('/politica');
    expect(
      await screen.findByRole('heading', { name: 'Política de privacidade' }),
    ).toBeInTheDocument();
  });
});
