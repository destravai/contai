import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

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

const TOKEN = 'T'.repeat(43);
const SECRET = 'S'.repeat(43);

const members = [
  {
    user_id: 'u1',
    display_name: 'Ana',
    role: 'owner',
    joined_at: '2026-12-01T10:00:00Z',
    is_me: true,
    has_key: false,
  },
  {
    user_id: 'u2',
    display_name: 'Bia',
    role: 'member',
    joined_at: '2026-12-10T10:00:00Z',
    is_me: false,
    has_key: false,
  },
];

function rpcResult(name: string): unknown {
  switch (name) {
    case 'household_members_list':
      return members;
    case 'create_invite':
      return [{ id: 'i1', token: TOKEN, expires_at: '2026-12-26T12:00:00Z' }];
    default:
      return null;
  }
}

beforeEach(() => {
  fake.session = { user: { id: 'u1', email: 'ana@exemplo.com' } };
  fake.calls = [];
  fake.rpc
    .mockReset()
    .mockImplementation((name: string) => Promise.resolve({ data: rpcResult(name), error: null }));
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
    household_invites: [],
    household_crypto: [],
    transactions: [],
  };
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

const rpcCalls = (name: string) => fake.rpc.mock.calls.filter((c) => c[0] === name);

describe('Domicílio e pessoas', () => {
  it('lista as pessoas com papel e deixa o dono mudar papéis', async () => {
    const user = userEvent.setup();
    renderAt('/domicilio');
    expect(await screen.findByText('Ana (você)')).toBeInTheDocument();
    expect(screen.getByText('Bia')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tornar dono' }));
    await waitFor(() => expect(rpcCalls('set_member_role')).toHaveLength(1));
    expect(rpcCalls('set_member_role')[0]![1]).toEqual({ p_user: 'u2', p_role: 'owner' });
  });

  it('remover pede confirmação', async () => {
    const user = userEvent.setup();
    renderAt('/domicilio');
    await user.click(await screen.findByRole('button', { name: 'Remover' }));
    expect(screen.getByText(/Bia deixa de ver os dados/)).toBeInTheDocument();
    expect(rpcCalls('remove_member')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Confirmar remoção' }));
    await waitFor(() => expect(rpcCalls('remove_member')).toHaveLength(1));
  });

  it('gera link de convite com token e segredo no fragmento', async () => {
    const user = userEvent.setup();
    renderAt('/domicilio');
    await user.click(await screen.findByRole('button', { name: 'Gerar link de convite' }));
    const link = await screen.findByText(/\/convite#/);
    const [token, secret] = link.textContent!.split('#')[1]!.split('.');
    expect(token).toBe(TOKEN);
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Sem proteção, o convite não leva chave; o segredo nunca vai ao servidor.
    expect(rpcCalls('create_invite')[0]![1]).toEqual({ p_key_id: null, p_wrapped_key: null });
  });

  it('quem é membro não vê convites nem pode ligar a proteção', async () => {
    members[0]!.role = 'member';
    members[1]!.role = 'owner';
    try {
      renderAt('/domicilio');
      expect(await screen.findByText('Ana (você)')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Gerar link de convite' }),
      ).not.toBeInTheDocument();
      expect(
        await screen.findByText(/Só quem é dono do domicílio pode ligá-la/),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sair do domicílio' })).toBeInTheDocument();
    } finally {
      members[0]!.role = 'owner';
      members[1]!.role = 'member';
    }
  });

  it('ligar a proteção envia só a chave embrulhada e cifra observações antigas', async () => {
    const user = userEvent.setup();
    fake.db.transactions = [{ id: 't1', notes: 'texto antigo' }];
    renderAt('/domicilio');
    await user.type(await screen.findByLabelText('Frase de segurança'), 'minha casa azul');
    await user.type(screen.getByLabelText('Repita a frase'), 'minha casa azul');
    await user.click(screen.getByRole('button', { name: 'Ligar proteção' }));
    await waitFor(() => expect(rpcCalls('enable_notes_encryption')).toHaveLength(1), {
      timeout: 5000,
    });
    const args = rpcCalls('enable_notes_encryption')[0]![1] as Record<string, unknown>;
    expect(args.p_check).toMatch(/^v1\./);
    expect(args.p_wrapped_key).toMatch(/^v1\./);
    expect(args.p_iterations).toBe(600000);
    expect(JSON.stringify(args)).not.toContain('minha casa azul');
    await waitFor(() =>
      expect(fake.calls.some((c) => c.table === 'transactions' && c.method === 'update')).toBe(
        true,
      ),
    );
    const update = fake.calls.find((c) => c.table === 'transactions' && c.method === 'update')!
      .args[0] as Record<string, unknown>;
    expect(update.notes).toBeNull();
    expect(update.notes_enc).toMatch(/^v1\./);
    expect(await screen.findByText(/1 observações existentes foram cifradas/)).toBeInTheDocument();
  });

  it('frase curta ou diferente é recusada antes de enviar', async () => {
    const user = userEvent.setup();
    renderAt('/domicilio');
    await user.type(await screen.findByLabelText('Frase de segurança'), 'curta');
    await user.click(screen.getByRole('button', { name: 'Ligar proteção' }));
    expect(await screen.findByText(/ao menos 10 caracteres/)).toBeInTheDocument();
    expect(rpcCalls('enable_notes_encryption')).toHaveLength(0);
  });
});

describe('Convite', () => {
  it('sem login, guarda o convite e tira o segredo da barra de endereço', async () => {
    fake.session = null;
    window.history.replaceState(null, '', `/convite#${TOKEN}.${SECRET}`);
    renderAt('/convite');
    expect(await screen.findByText('Você recebeu um convite')).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(JSON.parse(localStorage.getItem('contai:convite')!)).toMatchObject({
      token: TOKEN,
      secret: SECRET,
    });
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it('logado: com convite guardado, o app leva para o convite', async () => {
    localStorage.setItem(
      'contai:convite',
      JSON.stringify({ token: TOKEN, secret: SECRET, at: Date.now() }),
    );
    fake.rpc.mockImplementation((name: string) =>
      Promise.resolve({
        data:
          name === 'invite_preview'
            ? {
                status: 'valid',
                household_name: 'Casa da Bia',
                invited_by: 'Bia',
                members: 1,
                expires_at: '2026-12-26T12:00:00Z',
                key: null,
                own: { alone: true, transactions: 3, last_owner: false },
              }
            : name === 'accept_invite'
              ? 'h2'
              : null,
        error: null,
      }),
    );
    const user = userEvent.setup();
    renderAt('/');
    expect(await screen.findByText('Casa da Bia')).toBeInTheDocument();
    // Só o token vai ao servidor; o segredo fica no aparelho.
    expect(rpcCalls('invite_preview')[0]![1]).toEqual({ p_token: TOKEN });
    expect(screen.getByText(/com 3 lançamentos,/)).toBeInTheDocument();
    const accept = screen.getByRole('button', { name: 'Entrar no domicílio' });
    expect(accept).toBeDisabled();
    await user.click(screen.getByLabelText(/serão apagados/));
    await user.click(accept);
    await waitFor(() => expect(rpcCalls('accept_invite')).toHaveLength(1));
    expect(rpcCalls('accept_invite')[0]![1]).toEqual({ p_token: TOKEN, p_discard_own: true });
    expect(localStorage.getItem('contai:convite')).toBeNull();
  });

  it('convite vencido mostra o motivo e é esquecido', async () => {
    localStorage.setItem(
      'contai:convite',
      JSON.stringify({ token: TOKEN, secret: SECRET, at: Date.now() }),
    );
    fake.rpc.mockResolvedValue({ data: { status: 'expired' }, error: null });
    renderAt('/convite');
    expect(await screen.findByText(/Este convite venceu/)).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem('contai:convite')).toBeNull());
  });
});
