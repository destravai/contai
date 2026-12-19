import type { SupabaseClient } from '@supabase/supabase-js';
import { runDailyCheck } from './daily-check';
import { supabaseStore } from './supabase-store';
import { sendPush, type VapidKeys } from './webpush';

// ---------------------------------------------------------------------------
// Corpo da Edge Function `daily-check`. Empacotado com esbuild em
// supabase/functions/daily-check/bundle.js; o index.ts (Deno) só cria o cliente.
// Chamado pelo pg_cron com o cabeçalho x-cron-secret (segredo guardado no Vault).
// ---------------------------------------------------------------------------

export interface EdgeDeps {
  createClient: (url: string, key: string, opts: object) => SupabaseClient;
  env: Record<string, string | undefined>;
  fetch?: typeof fetch;
  now?: () => Date;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });

/** Comparação em tempo constante (não revela o prefixo correto pelo tempo de resposta). */
export function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

async function secret(db: SupabaseClient, name: string): Promise<string | null> {
  const { data, error } = await db.rpc('job_secret', { p_name: name });
  if (error) throw new Error(`job_secret: ${error.message}`);
  return (data as string | null) ?? null;
}

export function parseVapid(raw: string | null): VapidKeys | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<VapidKeys>;
    if (typeof v.publicKey !== 'string' || typeof v.subject !== 'string' || !v.privateJwk?.d)
      return null;
    return v as VapidKeys;
  } catch {
    return null;
  }
}

export async function handleDailyCheck(req: Request, deps: EdgeDeps): Promise<Response> {
  // Saúde, para o monitor de disponibilidade: não toca no banco.
  if (req.method === 'GET') return json(200, { ok: true });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const url = deps.env.SUPABASE_URL;
  const key = deps.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return json(500, { error: 'missing_env' });
  const db = deps.createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const expected = await secret(db, 'contai_cron_secret');
  const given = req.headers.get('x-cron-secret') ?? '';
  if (!expected || !safeEqual(given, expected)) return json(401, { error: 'unauthorized' });

  const vapid = parseVapid(await secret(db, 'contai_vapid_private_jwk'));
  const fetchImpl = deps.fetch ?? fetch;
  const report = await runDailyCheck({
    store: supabaseStore(db),
    now: deps.now?.() ?? new Date(),
    push: vapid ? (sub, msg) => sendPush(sub, msg, vapid, fetchImpl) : null,
  });
  // Só contagens: nada financeiro sai na resposta nem nos logs.
  const summary = {
    ranAt: report.ranAt,
    households: report.households.length,
    newAlerts: report.households.reduce((n, h) => n + h.newAlerts, 0),
    pushed: report.households.reduce((n, h) => n + h.pushed, 0),
    closings: report.households.filter((h) => h.closed).length,
    errors: report.households.filter((h) => h.error).length,
    push: vapid ? 'on' : 'off',
  };
  for (const h of report.households)
    if (h.error) console.error('daily-check', h.householdId, h.error);
  return json(200, summary);
}
