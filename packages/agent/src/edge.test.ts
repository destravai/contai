import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { corsHeaders, handleAgent, requestErrorDetail, type AgentEdgeDeps } from './edge';
import type { Client } from './chat';

const ID = '11111111-1111-4111-8111-111111111111';

function fakeDb(
  opts: { user?: boolean; quota?: { data?: number; error?: { message: string } } } = {},
) {
  const rpc = vi.fn(async (name: string) =>
    name === 'consume_ai_quota'
      ? { data: opts.quota?.data ?? 49, error: opts.quota?.error ?? null }
      : { data: null, error: null },
  );
  const tables: Record<string, unknown[]> = {
    transactions: [{ id: ID, type: 'expense', merchant_normalized: 'PADARIA DO ZE' }],
    categories: [{ id: 'cat-pad', name: 'Padaria', kind: 'variable' }],
  };
  const from = (t: string) => {
    const q: Record<string, unknown> = {
      then: (ok: (v: unknown) => unknown) =>
        Promise.resolve({ data: tables[t] ?? [], error: null }).then(ok),
    };
    for (const m of ['select', 'in', 'is', 'eq', 'limit']) q[m] = () => q;
    return q;
  };
  const db = {
    auth: {
      getUser: async () =>
        opts.user === false
          ? { data: { user: null }, error: { message: 'bad' } }
          : { data: { user: { id: 'u1' } }, error: null },
    },
    rpc,
    from,
  } as unknown as SupabaseClient;
  return { db, rpc };
}

function deps(db: SupabaseClient, anthropic: Client | null): AgentEdgeDeps {
  return {
    createClient: () => db,
    env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon' },
    anthropic,
  };
}

const req = (body: unknown, auth = 'Bearer token') =>
  new Request('https://x/functions/v1/agent', {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const ai = (text: string) =>
  ({
    beta: {
      messages: {
        create: vi.fn(async () => ({
          stop_reason: 'end_turn',
          content: [{ type: 'text', text }],
          usage: { input_tokens: 50, output_tokens: 10 },
        })),
      },
    },
  }) as unknown as Client;

describe('origens permitidas (CORS)', () => {
  it('sem lista configurada, libera qualquer origem', () => {
    expect(corsHeaders('https://qualquer.site', undefined)['Access-Control-Allow-Origin']).toBe(
      '*',
    );
  });

  it('com lista, só ecoa origens da lista', () => {
    const allowed = 'https://contaiapp.online, https://localhost/';
    expect(corsHeaders('https://contaiapp.online', allowed)['Access-Control-Allow-Origin']).toBe(
      'https://contaiapp.online',
    );
    expect(corsHeaders('https://localhost', allowed)['Access-Control-Allow-Origin']).toBe(
      'https://localhost',
    );
    const other = corsHeaders('https://malicioso.example', allowed);
    expect(other['Access-Control-Allow-Origin']).toBeUndefined();
    expect(other.Vary).toBe('Origin');
    expect(corsHeaders(null, allowed)['Access-Control-Allow-Origin']).toBeUndefined();
  });

  it('a resposta leva os cabeçalhos da origem de cada requisição', async () => {
    const { db } = fakeDb();
    const d = deps(db, null);
    d.env.ALLOWED_ORIGINS = 'https://contaiapp.online';
    const ok = await handleAgent(
      new Request('https://x', {
        method: 'GET',
        headers: { Origin: 'https://contaiapp.online' },
      }),
      d,
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://contaiapp.online');
    const blocked = await handleAgent(
      new Request('https://x', { method: 'GET', headers: { Origin: 'https://outro.example' } }),
      d,
    );
    expect(blocked.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});

describe('Edge Function agent', () => {
  it('responde ao preflight do navegador e exige login', async () => {
    const { db } = fakeDb();
    const pre = await handleAgent(new Request('https://x', { method: 'OPTIONS' }), deps(db, null));
    expect(pre.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect((await handleAgent(req({ action: 'status' }, ''), deps(db, null))).status).toBe(401);
    const bad = fakeDb({ user: false });
    expect((await handleAgent(req({ action: 'status' }), deps(bad.db, null))).status).toBe(401);
  });

  it('sem chave da IA: diz que não está configurada e não gasta cota', async () => {
    const { db, rpc } = fakeDb();
    const status = await handleAgent(req({ action: 'status' }), deps(db, null));
    expect(await status.json()).toEqual({ configured: false });
    const chat = await handleAgent(req({ action: 'chat', question: 'oi' }), deps(db, null));
    expect(chat.status).toBe(503);
    expect(await chat.json()).toEqual({ error: 'not_configured' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('pedido inválido é recusado antes de consumir cota', async () => {
    const { db, rpc } = fakeDb();
    const d = deps(db, ai('{}'));
    expect((await handleAgent(req({ action: 'chat', question: ' ' }), d)).status).toBe(400);
    expect((await handleAgent(req({ action: 'chat', question: 'x'.repeat(1001) }), d)).status).toBe(
      400,
    );
    expect((await handleAgent(req({ action: 'categorize', ids: ['1 or 1=1'] }), d)).status).toBe(
      400,
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it('sem consentimento ou acima do limite diário', async () => {
    const noConsent = fakeDb({ quota: { error: { message: 'ai_consent_required' } } });
    const r1 = await handleAgent(
      req({ action: 'chat', question: 'oi' }),
      deps(noConsent.db, ai('')),
    );
    expect([r1.status, await r1.json()]).toEqual([403, { error: 'consent_required' }]);
    const over = fakeDb({ quota: { error: { message: 'ai_quota_exceeded' } } });
    const r2 = await handleAgent(req({ action: 'chat', question: 'oi' }), deps(over.db, ai('')));
    expect([r2.status, await r2.json()]).toEqual([429, { error: 'quota_exceeded' }]);
  });

  it('sugere categorias e registra só a contagem de tokens', async () => {
    const { db, rpc } = fakeDb();
    const client = ai(JSON.stringify({ sugestoes: [{ item: 'i0', categoria: 'cat-pad' }] }));
    const r = await handleAgent(req({ action: 'categorize', ids: [ID] }), deps(db, client));
    expect(await r.json()).toEqual({
      suggestions: [{ id: ID, categoryId: 'cat-pad' }],
      remaining: 49,
    });
    expect(rpc).toHaveBeenCalledWith('record_ai_tokens', { p_input: 50, p_output: 10 });
  });

  it('falha da IA vira 502 sem detalhes', async () => {
    const { db } = fakeDb();
    const client = {
      beta: {
        messages: {
          create: vi.fn(async () => Promise.reject(Object.assign(new Error('x'), { status: 529 }))),
        },
      },
    } as unknown as Client;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await handleAgent(req({ action: 'categorize', ids: [ID] }), deps(db, client));
    expect([r.status, await r.json()]).toEqual([502, { error: 'ai_unavailable' }]);
    expect(spy).toHaveBeenCalledWith('agent_error', 529);
    spy.mockRestore();
  });

  it('erro da IA devolve o pedido ao limite diário, com a chave de serviço', async () => {
    const { db, rpc } = fakeDb();
    const admin = { rpc: vi.fn(async () => ({ data: null, error: null })) };
    const createClient = vi.fn((_url: string, key: string) =>
      key === 'service' ? (admin as unknown as SupabaseClient) : db,
    );
    const client = {
      beta: {
        messages: {
          create: vi.fn(async () => Promise.reject(Object.assign(new Error('x'), { status: 529 }))),
        },
      },
    } as unknown as Client;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await handleAgent(req({ action: 'categorize', ids: [ID] }), {
      createClient,
      env: {
        SUPABASE_URL: 'https://x.supabase.co',
        SUPABASE_ANON_KEY: 'anon',
        SUPABASE_SERVICE_ROLE_KEY: 'service',
      },
      anthropic: client,
    });
    expect(r.status).toBe(502);
    expect(rpc).toHaveBeenCalledWith('consume_ai_quota');
    expect(admin.rpc).toHaveBeenCalledWith('refund_ai_quota', { p_user: 'u1' });
    // A devolução nunca passa pelo cliente com o token da pessoa.
    expect(rpc).not.toHaveBeenCalledWith('refund_ai_quota', expect.anything());
    spy.mockRestore();
  });

  it('resposta da IA com sucesso não devolve o pedido', async () => {
    const { db } = fakeDb();
    const admin = { rpc: vi.fn(async () => ({ data: null, error: null })) };
    const client = {
      beta: {
        messages: {
          create: vi.fn(async () => ({
            stop_reason: 'end_turn',
            content: [
              { type: 'text', text: '{"sugestoes":[{"item":"i0","categoria":"cat-pad"}]}' },
            ],
            usage: { input_tokens: 50, output_tokens: 10 },
          })),
        },
      },
    } as unknown as Client;
    const r = await handleAgent(req({ action: 'categorize', ids: [ID] }), {
      createClient: (_u: string, key: string) =>
        key === 'service' ? (admin as unknown as SupabaseClient) : db,
      env: {
        SUPABASE_URL: 'https://x.supabase.co',
        SUPABASE_ANON_KEY: 'anon',
        SUPABASE_SERVICE_ROLE_KEY: 'service',
      },
      anthropic: client,
    });
    expect(r.status).toBe(200);
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it('pedido recusado pela API registra tipo e mensagem do erro, sem a conversa', async () => {
    const { db } = fakeDb();
    const apiError = Object.assign(new Error('400'), {
      status: 400,
      error: {
        type: 'error',
        error: { type: 'invalid_request_error', message: 'Your credit balance is too low.' },
      },
    });
    const client = {
      beta: { messages: { create: vi.fn(async () => Promise.reject(apiError)) } },
    } as unknown as Client;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await handleAgent(req({ action: 'categorize', ids: [ID] }), deps(db, client));
    expect(r.status).toBe(502);
    expect(spy).toHaveBeenCalledWith(
      'agent_error',
      400,
      'invalid_request_error: Your credit balance is too low.',
    );
    spy.mockRestore();
  });

  it('detalhe do erro: só 4xx, cortado e sem números longos', () => {
    const mk = (status: number, message: string) => ({
      status,
      error: { error: { type: 'invalid_request_error', message } },
    });
    expect(requestErrorDetail(mk(529, 'overloaded'))).toBeNull();
    expect(requestErrorDetail(new Error('x'))).toBeNull();
    expect(requestErrorDetail(mk(400, 'conta 1234567890'))).toBe('invalid_request_error: conta #');
    expect(requestErrorDetail(mk(400, 'a'.repeat(500)))!.length).toBe(200);
  });
});
