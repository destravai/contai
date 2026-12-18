import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const fake = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => fake.rpc(...a),
    from: () => {
      throw new Error('não usado');
    },
  },
}));

const { syncEngine } = await import('../../sync/SyncProvider');
const { ToastProvider } = await import('../../design-system');
const { SyncCenterPage } = await import('./SyncCenterPage');

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <MemoryRouter>
          <SyncCenterPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  fake.rpc.mockReset();
  await syncEngine.setUser('u1');
  await syncEngine.discardAll();
});
afterEach(async () => {
  await syncEngine.discardAll();
});

describe('Central de sincronização', () => {
  it('mostra pendências, recusas com motivo, tentar de novo e descartar', async () => {
    fake.rpc.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'Item marcado como pulado' },
    });
    await syncEngine.enqueue(
      { kind: 'planned.settle', id: 'p1', settled: true },
      {
        title: 'Conta prevista',
        detail: 'Marcada como paga · vence 10/12/2026',
        amountCents: -68000,
      },
    );
    await syncEngine.flush();

    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText('Item marcado como pulado')).toBeInTheDocument();
    expect(screen.getByText(/Não aceitas \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/−R\$\s680,00|-R\$\s680,00/)).toBeInTheDocument();

    fake.rpc.mockResolvedValue({ data: null, error: null });
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(syncEngine.getSnapshot().entries).toEqual([]));
    expect(await screen.findByText(/Nada pendente/)).toBeInTheDocument();
    expect(fake.rpc).toHaveBeenLastCalledWith('settle_planned_item', {
      p_item: 'p1',
      p_settled: true,
    });
  });

  it('descartar pede confirmação e não envia nada', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    try {
      await syncEngine.enqueue(
        { kind: 'tx.delete', id: 't1', deleted: true },
        { title: 'Padaria', detail: 'Exclusão · 10/12/2026' },
      );
      const user = userEvent.setup();
      renderPage();
      expect(await screen.findByText('Padaria')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sincronizar agora' })).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Descartar' }));
      await user.click(screen.getByRole('button', { name: 'Descartar mesmo' }));
      await waitFor(() => expect(syncEngine.getSnapshot().entries).toEqual([]));
      expect(fake.rpc).not.toHaveBeenCalledWith('settle_planned_item', expect.anything());
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    }
  });

  it('apresenta a captura Android como integração pendente, sem simular capturas', async () => {
    renderPage();
    expect(await screen.findByText(/Integração pendente/)).toBeInTheDocument();
    expect(screen.getByText(/Nenhuma captura é feita nem simulada/)).toBeInTheDocument();
  });
});
