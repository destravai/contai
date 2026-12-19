import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { handleDailyCheck, parseVapid, safeEqual, type EdgeDeps } from './edge';

/** Cliente falso: responde às RPCs de segredo e a consultas com listas vazias. */
function fakeClient(secrets: Record<string, string | null>) {
  const calls: string[] = [];
  const query = (table: string) => {
    calls.push(table);
    const chain: Record<string, unknown> = {};
    const result = Promise.resolve({ data: [], error: null });
    for (const m of ['select', 'eq', 'gte', 'lt', 'is', 'or', 'order', 'range', 'in', 'limit'])
      chain[m] = () => chain;
    chain.then = result.then.bind(result);
    return chain;
  };
  const client = {
    rpc: async (fn: string, args: { p_name: string }) =>
      fn === 'job_secret'
        ? { data: secrets[args.p_name] ?? null, error: null }
        : { data: null, error: null },
    from: query,
  } as unknown as SupabaseClient;
  return { client, calls };
}

function deps(secrets: Record<string, string | null>, env: EdgeDeps['env'] = {}) {
  const fake = fakeClient(secrets);
  return {
    fake,
    deps: {
      createClient: () => fake.client,
      env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', ...env },
    } satisfies EdgeDeps,
  };
}

const post = (headers: Record<string, string> = {}) =>
  new Request('https://x.supabase.co/functions/v1/daily-check', { method: 'POST', headers });

describe('Edge Function daily-check', () => {
  it('GET responde saúde sem tocar no banco; outros métodos são recusados', async () => {
    const { deps: d } = deps({});
    const health = await handleDailyCheck(new Request('https://x/'), d);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true });
    const res = await handleDailyCheck(new Request('https://x/', { method: 'PUT' }), d);
    expect(res.status).toBe(405);
  });

  it('recusa sem o segredo do cron, com segredo errado ou sem segredo configurado', async () => {
    const { deps: d, fake } = deps({ contai_cron_secret: 's3cr3t' });
    expect((await handleDailyCheck(post(), d)).status).toBe(401);
    expect((await handleDailyCheck(post({ 'x-cron-secret': 's3cr3' }), d)).status).toBe(401);
    expect(fake.calls).toEqual([]); // nada foi lido do banco
    const { deps: none } = deps({ contai_cron_secret: null });
    expect((await handleDailyCheck(post({ 'x-cron-secret': '' }), none)).status).toBe(401);
  });

  it('com o segredo certo roda e devolve só contagens; push desligado sem chave VAPID', async () => {
    const { deps: d, fake } = deps({ contai_cron_secret: 's3cr3t' });
    const res = await handleDailyCheck(post({ 'x-cron-secret': 's3cr3t' }), d);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ households: 0, newAlerts: 0, pushed: 0, errors: 0, push: 'off' });
    expect(fake.calls).toEqual(['households']);
  });

  it('falta de variáveis do runtime é erro explícito', async () => {
    const { deps: d } = deps({}, { SUPABASE_SERVICE_ROLE_KEY: undefined });
    expect((await handleDailyCheck(post(), d)).status).toBe(500);
  });

  it('comparação e leitura da chave VAPID', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(parseVapid(null)).toBeNull();
    expect(parseVapid('{')).toBeNull();
    expect(parseVapid('{"publicKey":"p","subject":"s","privateJwk":{}}')).toBeNull();
    expect(parseVapid('{"publicKey":"p","subject":"s","privateJwk":{"d":"x"}}')).not.toBeNull();
  });
});
