import { beforeEach, describe, expect, it, vi } from 'vitest';

// Aqui vale o aceite de verdade (o setup simula que todos já aceitaram).
vi.unmock('./acceptance');
import { render, screen } from '@testing-library/react';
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
        signOut: vi.fn(() => Promise.resolve({ error: null })),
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

const nav = vi.hoisted(() => ({ to: [] as string[] }));
vi.mock('../../lib/hardNavigate', () => ({ hardNavigate: (url: string) => nav.to.push(url) }));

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

let accepted: string | null = null;
let statusError = false;

beforeEach(() => {
  accepted = null;
  statusError = false;
  nav.to = [];
  fake.session = { user: { id: 'u1', email: 'ana@exemplo.com', user_metadata: {} } };
  fake.calls = [];
  fake.rpc.mockReset().mockImplementation((name: string, args?: { p_version?: string }) => {
    if (name === 'terms_accepted_version') {
      return Promise.resolve(
        statusError
          ? { data: null, error: { message: 'offline' } }
          : { data: accepted, error: null },
      );
    }
    if (name === 'accept_terms') {
      accepted = args!.p_version!;
      return Promise.resolve({ data: null, error: null });
    }
    if (name === 'household_members_list') return Promise.resolve({ data: [], error: null });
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
    household_crypto: [],
  };
});

const rpcCalls = (name: string) => fake.rpc.mock.calls.filter((c) => c[0] === name);
const { POLICY_VERSION } = await import('./policy');

describe('aceite dos Termos e da Política', () => {
  it('quem nunca aceitou só entra depois de aceitar', async () => {
    const user = userEvent.setup();
    renderAt('/privacidade');
    expect(await screen.findByRole('heading', { name: 'Antes de começar' })).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Aceitar e continuar' });
    expect(button).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /Li e aceito/ }));
    await user.click(button);
    expect(
      await screen.findByRole('heading', { name: /Privacidade e permissões/ }),
    ).toBeInTheDocument();
    expect(rpcCalls('accept_terms')[0]![1]).toEqual({ p_version: POLICY_VERSION });
  });

  it('versão nova dos textos pede novo aceite', async () => {
    accepted = '2026-11-antiga';
    renderAt('/privacidade');
    expect(await screen.findByRole('heading', { name: 'Os termos mudaram' })).toBeInTheDocument();
  });

  it('versão atual já aceita: entra direto', async () => {
    accepted = POLICY_VERSION;
    renderAt('/privacidade');
    expect(
      await screen.findByRole('heading', { name: /Privacidade e permissões/ }),
    ).toBeInTheDocument();
    expect(rpcCalls('accept_terms')).toHaveLength(0);
  });

  it('aceite marcado no cadastro é gravado no primeiro acesso, sem tela', async () => {
    fake.session = {
      user: {
        id: 'u1',
        email: 'ana@exemplo.com',
        user_metadata: { terms_version: POLICY_VERSION },
      },
    };
    renderAt('/privacidade');
    expect(
      await screen.findByRole('heading', { name: /Privacidade e permissões/ }),
    ).toBeInTheDocument();
    expect(rpcCalls('accept_terms')).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: 'Antes de começar' })).not.toBeInTheDocument();
  });

  it('sem conexão para conferir, não bloqueia o app', async () => {
    statusError = true;
    renderAt('/privacidade');
    expect(
      await screen.findByRole('heading', { name: /Privacidade e permissões/ }),
    ).toBeInTheDocument();
  });
});

describe('acceptTermsOnce', () => {
  it('pedidos repetidos enquanto o primeiro está a caminho gravam um aceite só', async () => {
    const { acceptTermsOnce } = await import('./acceptance');
    await Promise.all([
      acceptTermsOnce('u1', POLICY_VERSION),
      acceptTermsOnce('u1', POLICY_VERSION),
      acceptTermsOnce('u1', POLICY_VERSION),
    ]);
    expect(rpcCalls('accept_terms')).toHaveLength(1);
    // Terminado o pedido, um novo aceite (ex.: depois de um erro) volta a ser enviado.
    await acceptTermsOnce('u1', POLICY_VERSION);
    expect(rpcCalls('accept_terms')).toHaveLength(2);
  });
});
