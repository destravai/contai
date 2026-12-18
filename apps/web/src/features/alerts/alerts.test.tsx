import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { addMonths, formatMonthBR, monthOf, today } from '@contai/shared';
import type { Alert } from '@contai/finance-engine';

/** Supabase falso: devolve `db[tabela]` e registra cada chamada encadeada. */
const fake = vi.hoisted(() => ({
  session: null as unknown,
  db: {} as Record<string, unknown[]>,
  calls: [] as { table: string; method: string; args: unknown[] }[],
  rpc: vi.fn(),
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
        if (prop === 'single' || prop === 'maybeSingle')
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
const { alertLink } = await import('./model');
const { splitAlerts } = await import('./api');

const M = monthOf(today());
const P = addMonths(M, -1);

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
    occurred_on: `${M}-01`,
    confirmation_status: 'confirmed',
    deleted_at: null,
    planned_item_id: null,
    payment_method: null,
    person_id: null,
    institution_id: null,
    source: 'manual',
    merchant_normalized: null,
    possible_duplicate_of: null,
    created_at: new Date().toISOString(),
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

const calls = (table: string, method: string) =>
  fake.calls.filter((c) => c.table === table && c.method === method);

beforeEach(() => {
  fake.session = { user: { id: 'u1', email: 'ana@exemplo.com' } };
  fake.calls = [];
  fake.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  fake.db = {
    profiles: [
      { id: 'u1', display_name: 'Ana', theme: 'system', onboarding_completed_at: '2026-01-01' },
    ],
    household_members: [{ household_id: 'h1' }],
    categories: [
      cat('c-mer', 'mercado', 'variable', 'Mercado'),
      cat('c-sal', 'salario', 'income', 'Salário'),
    ],
    people: [],
    institutions: [],
    income_sources: [],
    fixed_expenses: [],
    planned_items: [],
    budgets: [
      { id: 'b1', category_id: 'c-mer', competence_month: `${M}-01`, limit_cents: 100_000 },
      { id: 'b0', category_id: 'c-mer', competence_month: `${P}-01`, limit_cents: 100_000 },
    ],
    transactions: [tx({ id: 'mer', amount_cents: 95_000, category_id: 'c-mer' })],
    alerts: [],
    alert_settings: [],
    monthly_closings: [],
    push_subscriptions: [],
  };
});

describe('tela de alertas', () => {
  it('mostra o alerta calculado pelo motor e registra no banco para o histórico', async () => {
    renderAt('/alertas');
    expect(await screen.findByText('Mercado chegou a 90% do orçamento')).toBeInTheDocument();
    await waitFor(() => expect(calls('alerts', 'upsert')).not.toHaveLength(0));
    const rows = calls('alerts', 'upsert')[0]!.args[0] as { dedupe_key: string }[];
    expect(rows.map((r) => r.dedupe_key)).toContain(`budget:90:c-mer:${M}`);
    expect(calls('alerts', 'upsert')[0]!.args[1]).toMatchObject({ ignoreDuplicates: true });
    expect(screen.getAllByRole('link', { name: 'Ver lançamentos' })[0]).toHaveAttribute(
      'href',
      `/lancamentos?mes=${M}&cat=c-mer`,
    );
  });

  it('dispensar marca o alerta e abrir a tela marca os novos como lidos', async () => {
    fake.db.alerts = [
      {
        id: 'a1',
        kind: 'budget_threshold',
        dedupe_key: `budget:90:c-mer:${M}`,
        severity: 'warning',
        competence_month: `${M}-01`,
        impact_cents: 95_000,
        payload: {},
        created_at: new Date().toISOString(),
        read_at: null,
        dismissed_at: null,
      },
    ];
    renderAt('/alertas');
    const card = (await screen.findByText('Mercado chegou a 90% do orçamento')).closest('li')!;
    await waitFor(() =>
      expect(calls('alerts', 'update').some((c) => 'read_at' in (c.args[0] as object))).toBe(true),
    );
    await userEvent.click(within(card).getByRole('button', { name: 'Dispensar' }));
    await waitFor(() =>
      expect(calls('alerts', 'update').some((c) => 'dismissed_at' in (c.args[0] as object))).toBe(
        true,
      ),
    );
  });

  it('sem dados que acionem regras, não inventa alertas', async () => {
    fake.db.transactions = [
      tx({ id: 'sal', type: 'income', amount_cents: 500_000, category_id: 'c-sal' }),
      tx({ id: 'mer', amount_cents: 1_000, category_id: 'c-mer' }),
    ];
    renderAt('/alertas');
    expect(await screen.findByText('Nenhum alerta no momento')).toBeInTheDocument();
  });

  it('o início mostra os principais alertas e o sino tem selo', async () => {
    renderAt('/');
    expect(
      await screen.findByRole('heading', { name: 'O que merece atenção' }),
    ).toBeInTheDocument();
    const bells = await screen.findAllByRole('link', { name: /^Alertas: \d+ novos?$/ });
    expect(bells.length).toBeGreaterThan(0);
  });
});

describe('configuração de alertas', () => {
  it('salva limiares e tipos desativados', async () => {
    renderAt('/configuracoes');
    const box = await screen.findByRole('checkbox', { name: 'Gasto fora do padrão' });
    await userEvent.click(box);
    await userEvent.click(screen.getByRole('button', { name: '60%' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alertas' }));
    await waitFor(() => expect(calls('alert_settings', 'upsert')).toHaveLength(1));
    expect(calls('alert_settings', 'upsert')[0]!.args[0]).toMatchObject({
      household_id: 'h1',
      budget_thresholds: [50, 60, 75, 90, 100],
      disabled_kinds: ['outlier'],
    });
    expect(await screen.findByText('Preferências de alerta salvas.')).toBeInTheDocument();
  });

  it('sem Push API, explica em vez de oferecer o botão', async () => {
    renderAt('/configuracoes');
    expect(
      await screen.findByText(/não oferece notificações push|só funcionam com o ContAI instalado/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ativar notificações' })).toBeNull();
  });
});

describe('fechamento', () => {
  beforeEach(() => {
    fake.db.transactions = [
      tx({ id: 'sal', type: 'income', amount_cents: 500_000, occurred_on: `${P}-05` }),
      tx({ id: 'm1', amount_cents: 120_000, category_id: 'c-mer', occurred_on: `${P}-10` }),
    ];
    fake.db.income_sources = [
      { id: 's1', name: 'Salário', category_id: 'c-sal', person_id: null, amount_cents: 500_000 },
    ];
    fake.db.planned_items = [
      {
        id: 'pn',
        source_type: 'income',
        income_source_id: 's1',
        fixed_expense_id: null,
        competence_month: `${M}-01`,
        due_date: `${M}-05`,
        amount_cents: 500_000,
        status: 'pending',
      },
    ];
  });

  it('mostra a prévia, fecha o mês e confirma a proposta editada', async () => {
    renderAt(`/fechamento?mes=${P}`);
    expect(await screen.findByText('Resultado do mês')).toBeInTheDocument();
    expect(screen.getByText(/Prévia com os dados de hoje/)).toBeInTheDocument();
    // acima do orçamento: 1.200 de 1.000
    const over = screen.getByRole('heading', { name: 'Acima do orçamento' }).parentElement!;
    expect(over.textContent).toContain('Mercado');

    const input = screen.getByLabelText('Mercado') as HTMLInputElement;
    // proposta = média ponderada dos meses com dados = 1.200 → R$ 1.200,00
    expect(input.value.replace(/\u00a0/g, ' ')).toBe('R$ 1.200,00');
    await userEvent.clear(input);
    await userEvent.type(input, '110000');

    const next = formatMonthBR(addMonths(P, 1));
    await userEvent.click(screen.getByRole('button', { name: `Confirmar orçamento de ${next}` }));
    await waitFor(() =>
      expect(fake.rpc).toHaveBeenCalledWith('confirm_closing_proposal', {
        p_month: `${P}-01`,
        p_lines: [{ category_id: 'c-mer', limit_cents: 110_000, suggested_cents: 120_000 }],
      }),
    );
    const saved = calls('monthly_closings', 'upsert')[0]!;
    expect(saved.args[0]).toMatchObject({
      household_id: 'h1',
      competence_month: `${P}-01`,
      source: 'user',
    });
  });

  it('mês futuro na URL cai no último mês fechável', async () => {
    renderAt(`/fechamento?mes=${addMonths(M, 3)}`);
    expect(await screen.findByText(formatMonthBR(P))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Próximo mês' })).toBeDisabled();
  });
});

describe('modelo', () => {
  const a = (kind: Alert['kind'], payload: Alert['payload'] = {}): Alert => ({
    kind,
    payload,
    month: '2026-12',
    dedupeKey: kind,
    severity: 'info',
    impactCents: 0,
  });

  it('cada alerta leva à tela onde se resolve', () => {
    expect(alertLink(a('bill_overdue')).to).toBe('/planejamento');
    expect(alertLink(a('cash_risk')).to).toBe('/painel?mes=2026-12');
    expect(alertLink(a('possible_duplicate')).to).toBe('/revisao');
    expect(alertLink(a('outlier', { categoryId: 'x' })).to).toBe('/lancamentos?mes=2026-12&cat=x');
  });

  it('ativos excluem dispensados; histórico guarda o que deixou de valer', () => {
    const stored = (key: string, dismissed: boolean) => ({
      id: key,
      kind: 'pace' as const,
      dedupe_key: key,
      severity: 'info' as const,
      competence_month: '2026-12-01',
      impact_cents: 0,
      payload: {},
      created_at: '',
      read_at: null,
      dismissed_at: dismissed ? 'x' : null,
    });
    const { active, history } = splitAlerts(
      [a('pace'), a('outlier'), a('cash_risk')],
      [stored('pace', false), stored('outlier', true), stored('antigo', false)],
    );
    expect(active.map((x) => x.dedupeKey)).toEqual(['pace', 'cash_risk']);
    expect(active[0]!.stored?.id).toBe('pace');
    expect(history.map((h) => h.dedupe_key)).toEqual(['outlier', 'antigo']);
  });
});
