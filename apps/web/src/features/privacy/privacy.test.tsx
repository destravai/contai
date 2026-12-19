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

const exportData = {
  formato: 'contai-exportacao-v1',
  gerado_em: '2026-12-19T12:00:00Z',
  lancamentos: [
    {
      id: 't1',
      occurred_at: '2026-12-18T15:00:00Z',
      type: 'expense',
      amount_cents: 4590,
      merchant_raw: null,
      merchant_normalized: 'Padaria',
      description: null,
      category_id: 'c1',
      subcategory_id: null,
      payment_method: 'pix',
      account_id: null,
      person_id: null,
      source: 'manual',
      confirmation_status: 'confirmed',
      notes: null,
      notes_enc: null,
      deleted_at: null,
    },
  ],
  categorias: [{ id: 'c1', name: 'Alimentação' }],
  subcategorias: [],
  contas: [],
  pessoas: [],
};

let rpcError: Record<string, { message: string }> = {};
function rpcResult(name: string): unknown {
  switch (name) {
    case 'household_members_list':
      return members;
    case 'export_my_data':
      return exportData;
    case 'purge_capture_data':
      return { capturas: 3, lancamentos: 1 };
    default:
      return null;
  }
}

const blobs: Blob[] = [];
beforeEach(() => {
  fake.session = { user: { id: 'u1', email: 'ana@exemplo.com' } };
  fake.calls = [];
  rpcError = {};
  nav.to = [];
  blobs.length = 0;
  fake.rpc
    .mockReset()
    .mockImplementation((name: string) =>
      Promise.resolve(
        rpcError[name]
          ? { data: null, error: rpcError[name] }
          : { data: rpcResult(name), error: null },
      ),
    );
  URL.createObjectURL = vi.fn((b: Blob) => {
    blobs.push(b);
    return 'blob:x';
  });
  URL.revokeObjectURL = vi.fn();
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
    supported_apps: [
      { package_name: 'com.bradesco', display_name: 'Bradesco', status: 'calibrating' },
      { package_name: 'com.nu.production', display_name: 'Nubank', status: 'calibrating' },
    ],
    devices: [
      {
        id: 'd1',
        user_id: 'u1',
        model: 'Pixel',
        app_version: '0.1',
        registered_at: '2026-12-01T10:00:00Z',
        last_seen_at: null,
        revoked_at: null,
        connected_apps: [],
      },
    ],
  };
});

const rpcCalls = (name: string) => fake.rpc.mock.calls.filter((c) => c[0] === name);

describe('Exportar dados', () => {
  it('gera a planilha no aparelho a partir do banco', async () => {
    const user = userEvent.setup();
    renderAt('/privacidade');
    await user.click(await screen.findByRole('button', { name: 'Baixar lançamentos (CSV)' }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    const text = await blobs[0]!.text();
    expect(text).toContain('18/12/2026;Despesa;45,90;Padaria;;Alimentação;;Pix');
    expect(await screen.findByText('Arquivo gerado com 1 lançamento.')).toBeInTheDocument();
  });

  it('o JSON traz a exportação completa', async () => {
    const user = userEvent.setup();
    renderAt('/privacidade');
    await user.click(await screen.findByRole('button', { name: 'Baixar tudo (JSON)' }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    const json = JSON.parse(await blobs[0]!.text());
    expect(json.formato).toBe('contai-exportacao-v1');
    expect(json.lancamentos).toHaveLength(1);
  });
});

describe('Excluir conta', () => {
  it('só exclui depois da frase de confirmação e então limpa o aparelho', async () => {
    const user = userEvent.setup();
    members[1]!.role = 'owner';
    try {
      renderAt('/privacidade');
      await user.click(await screen.findByRole('button', { name: 'Quero excluir minha conta' }));
      const confirm = screen.getByRole('button', { name: 'Excluir conta para sempre' });
      expect(confirm).toBeDisabled();
      expect(screen.getByText(/ficam lá sem o seu nome/)).toBeInTheDocument();
      await user.type(screen.getByLabelText(/Para confirmar, digite/), 'excluir minha conta');
      expect(confirm).toBeEnabled();
      await user.click(confirm);
      await waitFor(() => expect(nav.to).toEqual(['/entrar?conta=excluida']));
      expect(rpcCalls('delete_my_account')).toHaveLength(1);
    } finally {
      members[1]!.role = 'member';
    }
  });

  it('última dona de domicílio compartilhado precisa passar a posse antes', async () => {
    members[1]!.role = 'member';
    renderAt('/privacidade');
    expect(await screen.findByText(/Você é a única pessoa dona/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Quero excluir minha conta' }),
    ).not.toBeInTheDocument();
  });

  it('sozinha no domicílio, avisa que tudo é apagado', async () => {
    const saved = members.splice(1, 1);
    try {
      renderAt('/privacidade');
      expect(
        await screen.findByText(/todos os dados financeiros dele também são apagados/),
      ).toBeInTheDocument();
    } finally {
      members.push(...saved);
    }
  });
});

describe('Apagar dados da captura', () => {
  it('apaga por app, mantendo confirmados, depois de confirmar', async () => {
    const user = userEvent.setup();
    renderAt('/captura');
    await user.selectOptions(await screen.findByLabelText('Origem'), 'com.bradesco');
    await user.click(screen.getByRole('button', { name: 'Apagar…' }));
    expect(rpcCalls('purge_capture_data')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Apagar de Bradesco' }));
    await waitFor(() => expect(rpcCalls('purge_capture_data')).toHaveLength(1));
    expect(rpcCalls('purge_capture_data')[0]![1]).toEqual({
      p_package: 'com.bradesco',
      p_keep_confirmed: true,
    });
    expect(
      await screen.findByText('Apagados: 3 registros de captura, 1 lançamento.'),
    ).toBeInTheDocument();
  });

  it('sem aparelho registrado, não oferece a limpeza', async () => {
    fake.db.devices = [];
    renderAt('/captura');
    expect(await screen.findByText('Apps de banco previstos')).toBeInTheDocument();
    expect(screen.queryByText('Apagar dados da captura')).not.toBeInTheDocument();
  });
});
