import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const fake = vi.hoisted(() => ({
  consent: [] as unknown[],
  rpc: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => fake.rpc(...a),
    functions: { invoke: (...a: unknown[]) => fake.invoke(...a) },
  },
}));

const { ToastProvider } = await import('../../design-system');
const { AssistantPage } = await import('./AssistantPage');

function renderPage() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ToastProvider>
        <MemoryRouter>
          <AssistantPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const granted = [{ granted: true, version: 'ia-v1', decided_at: '2026-12-18T10:00:00Z' }];
const httpError = (status: number, error: string) => ({
  data: null,
  error: Object.assign(new Error('http'), {
    context: new Response(JSON.stringify({ error }), { status }),
  }),
});

beforeEach(() => {
  fake.consent = [];
  fake.rpc
    .mockReset()
    .mockImplementation((name: string) =>
      Promise.resolve({ data: name === 'ai_consent_status' ? fake.consent : null, error: null }),
    );
  fake.invoke.mockReset();
});

describe('Converse com seu dinheiro', () => {
  it('pede consentimento antes de qualquer uso de IA', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText('Antes de começar')).toBeInTheDocument();
    expect(screen.getByText(/Não vão nome, e-mail/)).toBeInTheDocument();
    expect(fake.invoke).not.toHaveBeenCalled();
    fake.consent = granted;
    fake.invoke.mockResolvedValue({ data: { configured: true }, error: null });
    await user.click(screen.getByRole('button', { name: 'Ativar o assistente com IA' }));
    expect(fake.rpc).toHaveBeenCalledWith('set_ai_consent', {
      p_enabled: true,
      p_version: 'ia-v1',
    });
    expect(await screen.findByLabelText('Sua pergunta')).toBeInTheDocument();
  });

  it('sem chave da IA no servidor: integração pendente, sem simular respostas', async () => {
    fake.consent = granted;
    fake.invoke.mockResolvedValue({ data: { configured: false }, error: null });
    renderPage();
    expect(await screen.findByText(/Integração pendente/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Sua pergunta')).not.toBeInTheDocument();
    expect(fake.invoke).toHaveBeenCalledTimes(1);
  });

  it('pergunta, mostra a resposta e os dados consultados', async () => {
    fake.consent = granted;
    fake.invoke.mockImplementation((_f: string, o: { body: { action: string } }) =>
      Promise.resolve({
        data:
          o.body.action === 'status'
            ? { configured: true }
            : {
                status: 'answered',
                answer: 'Você gastou R$ 123,45 no mercado.',
                sources: ['Lançamentos de 12/2026'],
                remaining: 48,
              },
        error: null,
      }),
    );
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText('Sua pergunta'), 'Quanto gastei no mercado?');
    await user.click(screen.getByRole('button', { name: 'Perguntar' }));
    expect(await screen.findByText('Você gastou R$ 123,45 no mercado.')).toBeInTheDocument();
    expect(screen.getByText('Dados consultados: Lançamentos de 12/2026')).toBeInTheDocument();
    expect(screen.getByText('48 pedidos restantes hoje')).toBeInTheDocument();
    expect(fake.invoke).toHaveBeenLastCalledWith('agent', {
      body: { action: 'chat', question: 'Quanto gastei no mercado?', history: [] },
    });
  });

  it('limite do dia: avisa e devolve a pergunta para a caixa', async () => {
    fake.consent = granted;
    fake.invoke.mockImplementation((_f: string, o: { body: { action: string } }) =>
      Promise.resolve(
        o.body.action === 'status'
          ? { data: { configured: true }, error: null }
          : httpError(429, 'quota_exceeded'),
      ),
    );
    const user = userEvent.setup();
    renderPage();
    const box = await screen.findByLabelText('Sua pergunta');
    await user.click(screen.getByRole('button', { name: 'Quais contas estão pendentes?' }));
    expect(await screen.findByText(/limite de pedidos à IA de hoje/)).toBeInTheDocument();
    await waitFor(() => expect(box).toHaveValue('Quais contas estão pendentes?'));
  });

  it('desliga a IA', async () => {
    fake.consent = granted;
    fake.invoke.mockResolvedValue({ data: { configured: true }, error: null });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Desligar IA' }));
    expect(fake.rpc).toHaveBeenCalledWith('set_ai_consent', {
      p_enabled: false,
      p_version: 'ia-v1',
    });
  });
});
