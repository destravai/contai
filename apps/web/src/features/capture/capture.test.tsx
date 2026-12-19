import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const ID = 'a'.repeat(64);

const fake = vi.hoisted(() => ({
  native: false,
  rpc: vi.fn(),
  tables: {} as Record<string, unknown[]>,
  plugin: {
    getStatus: vi.fn(),
    setDeviceId: vi.fn(),
    setAppEnabled: vi.fn(),
    revokeAll: vi.fn(),
    listCaptures: vi.fn(),
    removeCaptures: vi.fn(),
    openListenerSettings: vi.fn(),
    openAppDetails: vi.fn(),
    addListener: vi.fn(),
  },
}));

vi.mock('../../native/notificationCapture', () => ({
  isCaptureAvailable: () => fake.native,
  NotificationCapture: fake.plugin,
}));

function chain(table: string) {
  const result = Promise.resolve({ data: fake.tables[table] ?? [], error: null });
  const q: Record<string, unknown> = {
    then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => result.then(ok, ko),
  };
  for (const m of ['select', 'order', 'is', 'eq']) q[m] = () => q;
  return q;
}

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => fake.rpc(...a),
    from: (t: string) => chain(t),
  },
}));

const { ToastProvider } = await import('../../design-system');
const { ConnectedAppsPage } = await import('./ConnectedAppsPage');
const { CaptureReviewPage } = await import('./CaptureReviewPage');

function renderPage(page: React.ReactNode) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ToastProvider>
        <MemoryRouter>{page}</MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const status = (over: Record<string, unknown> = {}) => ({
  supported: true,
  listenerEnabled: false,
  installId: '11111111-1111-4111-8111-111111111111',
  deviceId: null,
  model: 'Pixel 9',
  appVersion: '0.7.0',
  androidVersion: 35,
  rulesVersion: 1,
  pendingCount: 0,
  apps: [{ packageName: 'com.bradesco', displayName: 'Bradesco', installed: true, enabled: false }],
  ...over,
});

beforeEach(() => {
  fake.native = false;
  fake.rpc.mockReset();
  for (const f of Object.values(fake.plugin)) f.mockReset();
  fake.plugin.addListener.mockResolvedValue({ remove: () => Promise.resolve() });
  fake.tables = {
    supported_apps: [
      { package_name: 'com.bradesco', display_name: 'Bradesco', status: 'calibrating' },
    ],
    devices: [],
    categories: [
      { id: 'cat-food', name: 'Alimentação', kind: 'variable', sort_order: 1 },
      { id: 'cat-salary', name: 'Salário', kind: 'income', sort_order: 2 },
    ],
  };
});

describe('captura no navegador', () => {
  it('mostra integração pendente, sem simular capturas nem chamar o plugin', async () => {
    renderPage(<ConnectedAppsPage />);
    expect(screen.getByText(/Integração pendente neste navegador/)).toBeInTheDocument();
    expect(await screen.findByText('em calibração')).toBeInTheDocument();
    expect(screen.getByText(/Nenhum aparelho Android registrado/)).toBeInTheDocument();
    expect(fake.plugin.getStatus).not.toHaveBeenCalled();
  });

  it('a revisão também fica pendente', () => {
    renderPage(<CaptureReviewPage />);
    expect(screen.getByText(/Integração pendente/)).toBeInTheDocument();
    expect(fake.plugin.listCaptures).not.toHaveBeenCalled();
  });

  it('revoga outro aparelho pelo servidor, com confirmação', async () => {
    fake.tables.devices = [
      {
        id: 'dev-1',
        user_id: 'u1',
        model: 'Galaxy A55',
        app_version: '0.7.0',
        registered_at: '2026-12-10T12:00:00Z',
        last_seen_at: null,
        revoked_at: null,
        connected_apps: [
          {
            package_name: 'com.bradesco',
            enabled: true,
            consented_at: '2026-12-10T12:00:00Z',
            last_capture_at: null,
          },
        ],
      },
    ];
    fake.rpc.mockResolvedValue({ data: null, error: null });
    const user = userEvent.setup();
    renderPage(<ConnectedAppsPage />);
    expect(await screen.findByText(/Lendo: Bradesco/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Revogar aparelho' }));
    await user.click(screen.getByRole('button', { name: 'Revogar mesmo' }));
    await waitFor(() =>
      expect(fake.rpc).toHaveBeenCalledWith('revoke_device', {
        p_device: 'dev-1',
        p_version: 'captura-v1',
      }),
    );
  });
});

describe('captura no app Android', () => {
  beforeEach(() => {
    fake.native = true;
    fake.rpc.mockImplementation((name: string) =>
      Promise.resolve({ data: name === 'register_device' ? 'dev-9' : null, error: null }),
    );
    fake.plugin.setDeviceId.mockResolvedValue(undefined);
  });

  it('registra o aparelho, orienta a permissão e grava o consentimento antes de ligar', async () => {
    fake.plugin.getStatus.mockResolvedValue(status());
    fake.plugin.setAppEnabled.mockResolvedValue({ allowlist: ['com.bradesco'] });
    const user = userEvent.setup();
    renderPage(<ConnectedAppsPage />);

    expect(await screen.findByText(/ainda não deu ao ContAI acesso/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Abrir configurações' }));
    expect(fake.plugin.openListenerSettings).toHaveBeenCalled();
    expect(screen.getByText(/Configuração restrita/)).toBeInTheDocument();

    await waitFor(() =>
      expect(fake.plugin.setDeviceId).toHaveBeenCalledWith({ deviceId: 'dev-9' }),
    );
    expect(fake.rpc).toHaveBeenCalledWith('register_device', {
      p_install_id: '11111111-1111-4111-8111-111111111111',
      p_model: 'Pixel 9',
      p_app_version: '0.7.0',
    });

    const toggle = screen.getByRole('checkbox', { name: 'Desligado' });
    expect(toggle).not.toBeChecked();
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    await waitFor(() =>
      expect(fake.plugin.setAppEnabled).toHaveBeenCalledWith({
        packageName: 'com.bradesco',
        enabled: true,
      }),
    );
    const consentCall =
      fake.rpc.mock.invocationCallOrder[
        fake.rpc.mock.calls.findIndex((c) => c[0] === 'set_app_consent')
      ]!;
    expect(consentCall).toBeLessThan(fake.plugin.setAppEnabled.mock.invocationCallOrder[0]!);
    expect(fake.rpc).toHaveBeenCalledWith('set_app_consent', {
      p_device: 'dev-9',
      p_package: 'com.bradesco',
      p_enabled: true,
      p_version: 'captura-v1',
    });
  });

  it('revisa uma captura e envia só campos estruturados', async () => {
    fake.plugin.getStatus.mockResolvedValue(status({ deviceId: 'dev-9', listenerEnabled: true }));
    fake.plugin.listCaptures.mockResolvedValue({
      captures: [
        {
          id: ID,
          packageName: 'com.bradesco',
          postedAt: Date.parse('2026-12-18T15:30:00Z'),
          title: 'Bradesco Cartões',
          text: 'Compra aprovada de R$ 45,90 no crédito final 1234',
          capturedAt: Date.parse('2026-12-18T15:30:01Z'),
        },
      ],
    });
    fake.plugin.removeCaptures.mockResolvedValue({ removed: 1 });
    fake.rpc.mockImplementation((name: string) =>
      Promise.resolve({
        data:
          name === 'ingest_captures'
            ? [{ external_id: ID, status: 'created', transaction_id: 'tx-1' }]
            : name === 'register_device'
              ? 'dev-9'
              : null,
        error: null,
      }),
    );
    const user = userEvent.setup();
    renderPage(<CaptureReviewPage />);

    const item = (await screen.findByLabelText('Texto da notificação')).closest('li')!;
    expect((within(item).getByLabelText('Valor') as HTMLInputElement).value).toMatch(/45,90/);
    await user.type(within(item).getByLabelText('Estabelecimento (opcional)'), 'Mercado Bom');
    await user.selectOptions(within(item).getByLabelText('Categoria'), 'cat-food');
    await user.click(within(item).getByRole('button', { name: 'Criar lançamento' }));

    await waitFor(() =>
      expect(fake.rpc).toHaveBeenCalledWith('ingest_captures', expect.anything()),
    );
    const [, args] = fake.rpc.mock.calls.find((c) => c[0] === 'ingest_captures')!;
    const [sent] = (args as { p_items: Record<string, unknown>[] }).p_items;
    expect(sent).toEqual({
      external_id: ID,
      package_name: 'com.bradesco',
      posted_at: '2026-12-18T15:30:00.000Z',
      type: 'expense',
      amount_cents: 4590,
      merchant_raw: 'Mercado Bom',
      merchant_normalized: 'MERCADO BOM',
      payment_method: 'credit',
      category_id: 'cat-food',
      parse_status: 'partial',
      parser_version: 0,
    });
    // O texto da notificação nunca sobe.
    expect(JSON.stringify(args)).not.toMatch(/Compra aprovada|Bradesco Cartões/);
    await waitFor(() => expect(fake.plugin.removeCaptures).toHaveBeenCalledWith({ ids: [ID] }));
    expect(await screen.findByText(/Lançamento criado/)).toBeInTheDocument();
  });

  it('sugere descartar compra negada sem pré-preencher nada', async () => {
    fake.plugin.getStatus.mockResolvedValue(status({ deviceId: 'dev-9' }));
    fake.plugin.listCaptures.mockResolvedValue({
      captures: [
        {
          id: ID,
          packageName: 'com.bradesco',
          postedAt: Date.now(),
          title: 'Bradesco',
          text: 'Compra de R$ 99,00 não autorizada',
          capturedAt: Date.now(),
        },
      ],
    });
    fake.plugin.removeCaptures.mockResolvedValue({ removed: 1 });
    const user = userEvent.setup();
    renderPage(<CaptureReviewPage />);
    expect(await screen.findByText(/compra negada ou recusada/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(fake.plugin.removeCaptures).toHaveBeenCalledWith({ ids: [ID] }));
    expect(fake.rpc).not.toHaveBeenCalledWith('ingest_captures', expect.anything());
  });
});
