import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { today } from '@contai/shared';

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

const t0 = today();
function tx(p: Record<string, unknown>) {
  return {
    id: 't',
    type: 'expense',
    amount_cents: 5290,
    category_id: null,
    occurred_on: t0,
    occurred_at: `${t0}T15:00:00Z`,
    occurred_at_precision: 'date_only',
    confirmation_status: 'confirmed',
    deleted_at: null,
    planned_item_id: null,
    institution_id: null,
    merchant_raw: 'IFD*IFOOD',
    merchant_normalized: 'IFOOD',
    description: null,
    payment_method: null,
    person_id: null,
    source: 'import',
    source_app: null,
    categorization_status: 'user_confirmed',
    categorization_confidence: 1,
    possible_duplicate_of: null,
    notes: null,
    import_batch_id: null,
    created_at: `${t0}T15:00:00Z`,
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

beforeEach(() => {
  fake.session = { user: { id: 'u1', email: 'ana@exemplo.com' } };
  fake.calls = [];
  fake.rpc.mockReset().mockImplementation((name: string) => {
    if (name === 'categorization_history') return Promise.resolve({ data: [], error: null });
    if (name === 'confirm_transaction')
      return Promise.resolve({ data: { rule_id: 'r1', similar_pending: 2 }, error: null });
    if (name === 'apply_category_to_similar') return Promise.resolve({ data: 2, error: null });
    return Promise.resolve({ data: null, error: null });
  });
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
    households: [
      { id: 'h1', auto_confirm_min_confidence: 0.85, review_all: false, review_above_cents: null },
    ],
    categories: [
      cat('c-fora', 'alimentacao-fora', 'variable', 'Alimentação fora'),
      cat('c-mer', 'mercado', 'variable', 'Mercado'),
      cat('c-sal', 'salario', 'income', 'Salário'),
    ],
    category_rules: [],
    people: [],
    transactions: [],
  };
});

describe('lançamentos', () => {
  it('lista agrupada por dia com totais só dos confirmados', async () => {
    fake.db.transactions = [
      tx({ id: 'a', merchant_raw: 'Padaria', category_id: 'c-mer', source: 'manual' }),
      tx({
        id: 'b',
        type: 'income',
        amount_cents: 100000,
        merchant_raw: 'Salário',
        category_id: 'c-sal',
      }),
      tx({
        id: 'c',
        merchant_raw: 'Loja X',
        confirmation_status: 'pending_review',
        amount_cents: 99999,
      }),
    ];
    renderAt('/lancamentos');
    expect(await screen.findByText('Padaria')).toBeInTheDocument();
    expect(screen.getByText('Hoje')).toBeInTheDocument();
    expect(screen.getByText('Aguardando revisão')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /aguarda/ })).toHaveAttribute('href', '/revisao');
    // Entradas 1.000,00; saídas 52,90 (o pendente de 999,99 não entra)
    expect(screen.getByText(/R\$\s1\.000,00/, { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText(/R\$\s52,90/, { selector: 'strong' })).toBeInTheDocument();
  });

  it('novo lançamento sugere categoria pelas regras e grava com client_id', async () => {
    const user = userEvent.setup();
    renderAt('/lancamentos');
    await user.click(await screen.findByRole('button', { name: 'Novo lançamento' }));
    await user.type(screen.getByLabelText('Valor'), '3490');
    await user.type(screen.getByLabelText('Onde / o quê'), 'iFood');
    expect(await screen.findByText(/"IFOOD" costuma ser desta categoria/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Alimentação fora/, pressed: true }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(fake.calls.some((c) => c.table === 'transactions' && c.method === 'insert')).toBe(
        true,
      ),
    );
    const insert = fake.calls.find((c) => c.table === 'transactions' && c.method === 'insert')!
      .args[0] as Record<string, unknown>;
    expect(insert).toMatchObject({
      type: 'expense',
      amount_cents: 3490,
      merchant_raw: 'iFood',
      merchant_normalized: 'IFOOD',
      category_id: 'c-fora',
      source: 'manual',
      confirmation_status: 'confirmed',
      categorization_status: 'user_confirmed',
      household_id: 'h1',
      occurred_at_precision: 'exact',
    });
    expect(typeof insert.client_id).toBe('string');
  });

  it('sem conexão guarda o lançamento no aparelho e envia ao reconectar', async () => {
    const { syncEngine, QUEUED_MESSAGE } = await import('../../sync/SyncProvider');
    await syncEngine.setUser('u1');
    await syncEngine.discardAll();
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    try {
      const user = userEvent.setup();
      renderAt('/lancamentos');
      await user.click(await screen.findByRole('button', { name: 'Novo lançamento' }));
      await user.type(screen.getByLabelText('Valor'), '1250');
      await user.type(screen.getByLabelText('Onde / o quê'), 'Padaria');
      await user.click(screen.getByRole('button', { name: 'Salvar' }));

      expect(await screen.findByText(QUEUED_MESSAGE)).toBeInTheDocument();
      expect(fake.calls.some((c) => c.method === 'insert')).toBe(false);
      const [entry] = syncEngine.getSnapshot().entries;
      expect(entry).toMatchObject({
        userId: 'u1',
        status: 'pending',
        summary: { title: 'Padaria', amountCents: -1250 },
        op: {
          kind: 'tx.create',
          row: { amount_cents: 1250, household_id: 'h1', source: 'manual' },
        },
      });

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      const r = await syncEngine.flush();
      expect(r).toMatchObject({ sent: 1, stopped: null });
      const insert = fake.calls.find((c) => c.table === 'transactions' && c.method === 'insert')!;
      expect(insert.args[0]).toMatchObject({ amount_cents: 1250, merchant_raw: 'Padaria' });
      expect(syncEngine.getSnapshot().entries).toEqual([]);
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      await syncEngine.discardAll();
    }
  });

  it('com a proteção ligada e desbloqueada, a observação vai cifrada', async () => {
    const { generateHouseholdKey, decryptText } = await import('@contai/crypto');
    const { keystore } = await import('../household/keystore');
    const key = await generateHouseholdKey();
    fake.db.household_crypto = [{ key_id: 'k1', check_value: 'v1.x' }];
    await keystore.save('u1', 'h1', { keyId: 'k1', key });
    const user = userEvent.setup();
    renderAt('/lancamentos');
    await user.click(await screen.findByRole('button', { name: 'Novo lançamento' }));
    await user.type(screen.getByLabelText('Valor'), '1000');
    await user.type(await screen.findByLabelText('Observação (opcional)'), 'Presente da vó');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(fake.calls.some((c) => c.table === 'transactions' && c.method === 'insert')).toBe(
        true,
      ),
    );
    const insert = fake.calls.find((c) => c.table === 'transactions' && c.method === 'insert')!
      .args[0] as Record<string, unknown>;
    expect(insert.notes).toBeNull();
    expect(insert.notes_enc).toMatch(/^v1\./);
    expect(await decryptText(key, insert.notes_enc as string)).toBe('Presente da vó');
    await keystore.forget('u1', 'h1');
  });

  it('com a proteção ligada e trancada, o campo de observação fica bloqueado', async () => {
    fake.db.household_crypto = [{ key_id: 'k1', check_value: 'v1.x' }];
    const user = userEvent.setup();
    renderAt('/lancamentos');
    await user.click(await screen.findByRole('button', { name: 'Novo lançamento' }));
    expect(
      await screen.findByRole('link', { name: 'Desbloqueie neste aparelho' }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Observação (opcional)')).not.toBeInTheDocument();
  });

  it('sem valor não grava', async () => {
    const user = userEvent.setup();
    renderAt('/lancamentos');
    await user.click(await screen.findByRole('button', { name: 'Novo lançamento' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Informe o valor.')).toBeInTheDocument();
    expect(fake.calls.some((c) => c.method === 'insert')).toBe(false);
  });
});

describe('revisão', () => {
  it('pergunta a categoria, confirma aprendendo e oferece aplicar aos semelhantes', async () => {
    const user = userEvent.setup();
    fake.db.transactions = [
      tx({
        id: 'p1',
        confirmation_status: 'pending_review',
        categorization_status: 'suggested',
        category_id: 'c-fora',
      }),
    ];
    renderAt('/revisao');
    expect(
      await screen.findByText(/Identifiquei uma despesa de R\$\s52,90 em IFD\*IFOOD em/),
    ).toBeInTheDocument();
    expect(screen.getByText('Alimentação fora', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByLabelText(/sempre classificar IFOOD assim/)).toBeChecked();

    await user.click(screen.getByRole('button', { name: /Mercado/ }));
    await user.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(fake.rpc).toHaveBeenCalledWith('confirm_transaction', {
      p_tx: 'p1',
      p_category: 'c-mer',
      p_learn: true,
    });

    expect(await screen.findByText(/Há mais/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sim, aplicar' }));
    expect(fake.rpc).toHaveBeenCalledWith('apply_category_to_similar', { p_tx: 'p1' });
  });

  it('possível duplicidade: usuário decide, nada é apagado sozinho', async () => {
    const user = userEvent.setup();
    fake.db.transactions = [
      tx({ id: 'd1', confirmation_status: 'pending_review', possible_duplicate_of: 'o1' }),
    ];
    renderAt('/revisao');
    expect(await screen.findByText(/parecem ser/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'São diferentes' }));
    expect(fake.rpc).toHaveBeenCalledWith('resolve_duplicate', { p_tx: 'd1', p_same: false });
    expect(fake.rpc).not.toHaveBeenCalledWith('resolve_duplicate', { p_tx: 'd1', p_same: true });
  });

  it('com IA ativada, sugere categoria só como sugestão; o usuário confirma', async () => {
    const user = userEvent.setup();
    const base = fake.rpc.getMockImplementation()!;
    fake.rpc.mockImplementation((name: string, ...rest: unknown[]) =>
      name === 'ai_consent_status'
        ? Promise.resolve({
            data: [{ granted: true, version: 'ia-v1', decided_at: '2026-12-18T10:00:00Z' }],
            error: null,
          })
        : base(name, ...rest),
    );
    fake.invoke.mockReset().mockImplementation((_fn: string, opts: { body: { action: string } }) =>
      Promise.resolve({
        data:
          opts.body.action === 'status'
            ? { configured: true }
            : { suggestions: [{ id: 'u1x', categoryId: 'c-mer' }], remaining: 40 },
        error: null,
      }),
    );
    fake.db.transactions = [
      tx({
        id: 'u1x',
        confirmation_status: 'pending_review',
        categorization_status: 'uncategorized',
        merchant_normalized: 'SUPER XPTO',
      }),
    ];
    renderAt('/revisao');
    await user.click(await screen.findByRole('button', { name: 'Sugerir categorias com IA' }));
    expect(fake.invoke).toHaveBeenCalledWith('agent', {
      body: { action: 'categorize', ids: ['u1x'] },
    });
    expect(await screen.findByText('Mercado', { selector: 'strong' })).toBeInTheDocument();
    expect(fake.rpc).not.toHaveBeenCalledWith('confirm_transaction', expect.anything());
    await user.click(screen.getByRole('button', { name: 'Usar sugestão' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(fake.rpc).toHaveBeenCalledWith('confirm_transaction', {
      p_tx: 'u1x',
      p_category: 'c-mer',
      p_learn: true,
    });
  });

  it('fila vazia', async () => {
    renderAt('/revisao');
    expect(await screen.findByText('Tudo revisado')).toBeInTheDocument();
  });
});

describe('importação', () => {
  it('lê o CSV no aparelho, mostra a prévia e envia só as linhas interpretadas', async () => {
    const user = userEvent.setup();
    fake.rpc.mockImplementation((name: string) => {
      if (name === 'categorization_history') return Promise.resolve({ data: [], error: null });
      if (name === 'import_transactions')
        return Promise.resolve({
          data: { batch_id: 'b1', inserted: 3, duplicates: 0, flagged: 1, pending_review: 2 },
          error: null,
        });
      return Promise.resolve({ data: null, error: null });
    });
    renderAt('/importar');
    const csv = [
      'Data;Histórico;Valor',
      '01/12/2026;IFD*IFOOD;-52,90',
      '02/12/2026;SUPERMERCADO BOM;-120,00',
      '05/12/2026;SALARIO EMPRESA;6.200,00',
    ].join('\n');
    const file = new File([csv], 'extrato.csv', { type: 'text/csv' });
    await user.upload(await screen.findByLabelText(/Escolher arquivo/), file);

    expect(
      await screen.findByRole('button', { name: 'Importar 3 lançamentos' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/R\$\s6\.200,00/, { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText('IFD*IFOOD')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Importar 3 lançamentos' }));
    const call = fake.rpc.mock.calls.find((c) => c[0] === 'import_transactions')!;
    const batch = (call[1] as { p_batch: { format: string; rows: Record<string, unknown>[] } })
      .p_batch;
    expect(batch.format).toBe('csv');
    expect(batch.rows).toHaveLength(3);
    expect(batch.rows[0]).toMatchObject({
      occurred_on: '2026-12-01',
      type: 'expense',
      amount_cents: 5290,
    });
    expect(batch.rows[2]).toMatchObject({ type: 'income', amount_cents: 620000 });
    expect(JSON.stringify(batch)).not.toContain('Histórico');

    expect(await screen.findByText('Importação concluída')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Revisar agora' })).toHaveAttribute('href', '/revisao');
  });
});
