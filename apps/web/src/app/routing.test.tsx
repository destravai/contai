import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const auth = vi.hoisted(() => ({
  session: null as unknown,
  signUp: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: auth.session } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signUp: auth.signUp,
      signOut: vi.fn(),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: () =>
            Promise.resolve({
              data: {
                id: 'u1',
                display_name: 'Ana Souza',
                theme: 'system',
                onboarding_completed_at: null,
              },
              error: null,
            }),
        }),
      }),
    }),
  },
}));

const { AuthProvider } = await import('../features/auth/AuthProvider');
const { routes } = await import('./router');

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  auth.session = null;
  auth.signUp.mockReset();
});

describe('rotas protegidas', () => {
  it('visitante sem sessão é levado às boas-vindas', async () => {
    renderAt('/configuracoes');
    expect(await screen.findByText('Seu dinheiro, entendido.')).toBeInTheDocument();
  });

  it('usuário logado vê o início com o próprio nome', async () => {
    auth.session = { user: { id: 'u1', email: 'ana@exemplo.com' } };
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: /Ana$/ })).toBeInTheDocument();
    expect(
      screen.getAllByRole('navigation', { name: 'Navegação principal' }).length,
    ).toBeGreaterThan(0);
  });

  it('usuário logado que abre /entrar vai para o app', async () => {
    auth.session = { user: { id: 'u1', email: 'ana@exemplo.com' } };
    renderAt('/entrar');
    expect(await screen.findByText('Sua conta está pronta')).toBeInTheDocument();
  });
});

describe('cadastro', () => {
  it('valida campos antes de chamar o servidor', async () => {
    renderAt('/cadastro');
    await userEvent.click(await screen.findByRole('button', { name: 'Criar conta' }));
    expect(screen.getByText('Como podemos te chamar?')).toBeInTheDocument();
    expect(screen.getByText('Informe um e-mail válido.')).toBeInTheDocument();
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('pede confirmação de e-mail quando o servidor não devolve sessão', async () => {
    auth.signUp.mockResolvedValue({ data: { session: null, user: { id: 'n' } }, error: null });
    renderAt('/cadastro');
    await userEvent.type(await screen.findByLabelText('Seu nome'), 'Bruno');
    await userEvent.type(screen.getByLabelText('E-mail'), 'bruno@exemplo.com');
    await userEvent.type(screen.getByLabelText('Senha'), 'senhaforte1');
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(await screen.findByText('Confira seu e-mail')).toBeInTheDocument();
    expect(auth.signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'bruno@exemplo.com',
        options: expect.objectContaining({ data: { display_name: 'Bruno' } }),
      }),
    );
  });
});
