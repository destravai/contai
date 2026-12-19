import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';

const fake = vi.hoisted(() => ({ session: null as unknown, rpc: vi.fn() }));
vi.mock('./supabase', () => ({
  supabase: {
    auth: { getSession: () => Promise.resolve({ data: { session: fake.session } }) },
    rpc: (...a: unknown[]) => fake.rpc(...a),
  },
}));

const { browserLabel, reportError, resetErrorReporting, scrubErrorText, scrubRoute } =
  await import('./errorReporting');
const { RouteErrorPage } = await import('../app/RouteErrorPage');

beforeEach(() => {
  resetErrorReporting();
  fake.session = { user: { id: 'u1' } };
  fake.rpc.mockReset().mockResolvedValue({ data: true, error: null });
});

describe('saneamento', () => {
  it('tira números, e-mails e texto digitado da mensagem', () => {
    expect(
      scrubErrorText(
        'TypeError: falha ao salvar R$ 1.234,56 de ana@exemplo.com em "Padaria do Zé"',
      ),
    ).toBe('TypeError: falha ao salvar R$ #.#,# de [e-mail] em "…"');
    expect(scrubErrorText("não achei 'mercado' \n\n  na lista")).toBe('não achei "…" na lista');
    expect(scrubErrorText('x'.repeat(400))).toHaveLength(300);
  });

  it('rota sem identificadores, consulta nem fragmento do convite', () => {
    expect(scrubRoute('/lancamentos/123')).toBe('/lancamentos/#');
    expect(scrubRoute('/convite#token.segredo')).toBe('/convite');
    expect(scrubRoute('/importar?arquivo=extrato')).toBe('/importar');
  });

  it('navegador só com família, versão principal e sistema', () => {
    expect(
      browserLabel(
        'Mozilla/5.0 (Linux; Android 15; Pixel 8a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36',
      ),
    ).toBe('Chrome 131 Android');
    expect(
      browserLabel(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari 18 iOS');
    expect(
      browserLabel(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      ),
    ).toBe('Edge 131 Windows');
  });
});

describe('envio', () => {
  it('envia a mensagem saneada, uma vez por mensagem', async () => {
    expect(await reportError('error', new Error('Falhou para 42 itens'))).toBe(true);
    expect(await reportError('error', new Error('Falhou para 7 itens'))).toBe(false);
    expect(fake.rpc).toHaveBeenCalledTimes(1);
    expect(fake.rpc.mock.calls[0]![0]).toBe('report_client_error');
    expect(fake.rpc.mock.calls[0]![1]).toMatchObject({
      p_kind: 'error',
      p_message: 'Error: Falhou para # itens',
      p_app_version: 'test+abc1234',
    });
  });

  it('no máximo dez por sessão', async () => {
    for (let i = 0; i < 15; i++) await reportError('error', `erro ${'x'.repeat(i)}`);
    expect(fake.rpc).toHaveBeenCalledTimes(10);
  });

  it('sem login, nada é enviado; falha no envio não lança', async () => {
    fake.session = null;
    expect(await reportError('error', 'a')).toBe(false);
    fake.session = { user: { id: 'u1' } };
    fake.rpc.mockRejectedValue(new Error('rede'));
    expect(await reportError('error', 'b')).toBe(false);
  });
});

describe('tela de erro', () => {
  it('mostra mensagem em pt-BR e registra o erro', async () => {
    function Boom(): never {
      throw new Error('quebrou em 3 lugares');
    }
    const router = createMemoryRouter(
      [{ errorElement: <RouteErrorPage />, children: [{ path: '/', element: <Boom /> }] }],
      { initialEntries: ['/'] },
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole('heading', { name: 'Algo deu errado' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recarregar' })).toBeInTheDocument();
    await vi.waitFor(() => expect(fake.rpc).toHaveBeenCalledTimes(1));
    expect(fake.rpc.mock.calls[0]![1]).toMatchObject({
      p_kind: 'render',
      p_message: 'Error: quebrou em # lugares',
    });
  });
});
