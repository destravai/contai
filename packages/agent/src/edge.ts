import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseStore } from '@contai/jobs';
import { today as todayIn, type CategoryKind, type Month } from '@contai/shared';
import { MAX_HISTORY_TURNS, MAX_QUESTION_CHARS, runChat, type ChatTurn, type Client } from './chat';
import { MAX_CATEGORIZE_ITEMS, suggestCategories } from './categorize';
import type { AgentData } from './facts';

// ---------------------------------------------------------------------------
// Corpo da Edge Function `agent`. Empacotado em supabase/functions/agent/bundle.js; o index.ts
// (Deno) cria os clientes. Todas as consultas usam o JWT do próprio usuário: o RLS decide o
// que pode ser lido. Nada da pergunta, da resposta ou dos dados vai para logs.
// ---------------------------------------------------------------------------

export interface AgentEdgeDeps {
  createClient: (url: string, key: string, opts: object) => SupabaseClient;
  env: Record<string, string | undefined>;
  /** null quando a chave da IA não foi configurada nos segredos da função. */
  anthropic: Client | null;
  now?: () => Date;
}

const CORS_BASE = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

/**
 * Cabeçalhos CORS. Com `ALLOWED_ORIGINS` (lista separada por vírgulas), só essas origens são
 * liberadas; sem ela, qualquer origem (o token do usuário continua obrigatório de todo jeito).
 */
export function corsHeaders(
  origin: string | null,
  allowed: string | undefined,
): Record<string, string> {
  const list = (allowed ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
  if (list.length === 0) return { ...CORS_BASE, 'Access-Control-Allow-Origin': '*' };
  if (origin && list.includes(origin)) {
    return { ...CORS_BASE, 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }
  return { ...CORS_BASE, Vary: 'Origin' };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function must<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

/** Erros do Postgres que viram respostas para o app. */
function quotaError(e: unknown): Response | null {
  const msg = (e as { message?: string })?.message ?? '';
  if (msg.includes('ai_consent_required')) return json(403, { error: 'consent_required' });
  if (msg.includes('ai_quota_exceeded')) return json(429, { error: 'quota_exceeded' });
  return null;
}

export function parseHistory(raw: unknown): ChatTurn[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_HISTORY_TURNS * 2) return null;
  const out: ChatTurn[] = [];
  for (const t of raw as { role?: unknown; text?: unknown }[]) {
    if ((t?.role !== 'user' && t?.role !== 'assistant') || typeof t.text !== 'string') return null;
    out.push({ role: t.role, text: t.text.slice(0, 4000) });
  }
  return out;
}

export async function handleAgent(req: Request, deps: AgentEdgeDeps): Promise<Response> {
  const cors = corsHeaders(req.headers.get('Origin'), deps.env.ALLOWED_ORIGINS);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const res = await handle(req, deps);
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
  return res;
}

async function handle(req: Request, deps: AgentEdgeDeps): Promise<Response> {
  // Saúde, para o monitor de disponibilidade: não toca no banco nem na IA.
  if (req.method === 'GET') return json(200, { ok: true });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const url = deps.env.SUPABASE_URL;
  const anon = deps.env.SUPABASE_ANON_KEY ?? req.headers.get('apikey') ?? undefined;
  const auth = req.headers.get('Authorization') ?? '';
  if (!url || !anon) return json(500, { error: 'missing_env' });
  if (!auth.startsWith('Bearer ')) return json(401, { error: 'unauthorized' });

  const db = deps.createClient(url, anon, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await db.auth.getUser(auth.slice(7));
  if (userError || !userData?.user) return json(401, { error: 'unauthorized' });

  let body: { action?: unknown; question?: unknown; history?: unknown; ids?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json(400, { error: 'invalid_body' });
  }

  if (body.action === 'status') {
    return json(200, { configured: deps.anthropic !== null });
  }
  if (body.action !== 'chat' && body.action !== 'categorize') {
    return json(400, { error: 'invalid_action' });
  }
  if (!deps.anthropic) return json(503, { error: 'not_configured' });

  // Validação antes de gastar cota.
  let question = '';
  let history: ChatTurn[] = [];
  let ids: string[] = [];
  if (body.action === 'chat') {
    const parsed = parseHistory(body.history);
    if (typeof body.question !== 'string' || !body.question.trim() || !parsed) {
      return json(400, { error: 'invalid_body' });
    }
    if (body.question.length > MAX_QUESTION_CHARS) return json(400, { error: 'question_too_long' });
    question = body.question;
    history = parsed;
  } else {
    if (
      !Array.isArray(body.ids) ||
      body.ids.length === 0 ||
      body.ids.length > MAX_CATEGORIZE_ITEMS ||
      !body.ids.every((id) => typeof id === 'string' && UUID.test(id))
    ) {
      return json(400, { error: 'invalid_body' });
    }
    ids = [...new Set(body.ids as string[])];
  }

  let remaining: number;
  try {
    remaining = await must<number>(db.rpc('consume_ai_quota'));
  } catch (e) {
    return quotaError(e) ?? json(500, { error: 'quota_check_failed' });
  }

  const now = deps.now?.() ?? new Date();
  const record = (u: { input: number; output: number }) =>
    db.rpc('record_ai_tokens', { p_input: u.input, p_output: u.output }).then(
      () => undefined,
      () => undefined,
    );

  try {
    if (body.action === 'chat') {
      const members = await must<{ household_id: string }[]>(
        db.from('household_members').select('household_id').limit(1),
      );
      const household = members[0]?.household_id;
      if (!household) return json(409, { error: 'no_household' });
      const store = supabaseStore(db);
      const cache = new Map<string, ReturnType<AgentData['load']>>();
      const data: AgentData = {
        today: todayIn(now),
        load: (from: Month, to: Month) => {
          const key = `${from}:${to}`;
          if (!cache.has(key)) cache.set(key, store.loadHousehold(household, from, to));
          return cache.get(key)!;
        },
      };
      const result = await runChat({ client: deps.anthropic, data, question, history });
      await record(result.usage);
      return json(200, {
        status: result.status,
        answer: result.answer,
        sources: result.sources,
        remaining,
      });
    }

    const [rows, categories] = await Promise.all([
      must<{ id: string; type: string; merchant_normalized: string | null }[]>(
        db
          .from('transactions')
          .select('id, type, merchant_normalized')
          .in('id', ids)
          .is('category_id', null)
          .is('deleted_at', null),
      ),
      must<{ id: string; name: string; kind: CategoryKind }[]>(
        db.from('categories').select('id, name, kind').is('archived_at', null),
      ),
    ]);
    const items = rows
      .filter((r) => r.merchant_normalized && (r.type === 'expense' || r.type === 'income'))
      .map((r) => ({
        id: r.id,
        merchant: r.merchant_normalized!,
        type: r.type as 'expense' | 'income',
      }));
    const result = await suggestCategories({ client: deps.anthropic, items, categories });
    await record(result.usage);
    return json(200, { suggestions: result.suggestions, remaining });
  } catch (e) {
    // Só o código do erro vai para o log: nunca o conteúdo da conversa.
    const status = (e as { status?: number })?.status;
    const detail = requestErrorDetail(e);
    if (detail) console.error('agent_error', status, detail);
    else console.error('agent_error', typeof status === 'number' ? status : 'internal');
    // Erro da IA não conta no limite diário: devolve o pedido reservado acima.
    await refundQuota(deps, url, userData.user.id);
    return json(502, { error: 'ai_unavailable' });
  }
}

/**
 * Para erros 4xx da API da Anthropic (pedido recusado: sem créditos, parâmetro inválido…), o tipo e
 * a mensagem do erro, que descrevem o pedido e nunca trazem o texto da conversa. Cortada em 200
 * caracteres e sem sequências longas de dígitos, por garantia.
 */
export function requestErrorDetail(e: unknown): string | null {
  const status = (e as { status?: number })?.status;
  if (typeof status !== 'number' || status < 400 || status >= 500) return null;
  const body = (e as { error?: { error?: { type?: unknown; message?: unknown } } })?.error?.error;
  const type = typeof body?.type === 'string' ? body.type : 'unknown';
  const message = typeof body?.message === 'string' ? body.message : '';
  return `${type}: ${message}`.replace(/\d{5,}/g, '#').slice(0, 200);
}

/**
 * Devolve um pedido do limite diário. Usa a chave de serviço (a pessoa não pode chamar
 * refund_ai_quota). Sem a chave ou com falha, segue em frente: o pedido só fica contado.
 */
async function refundQuota(deps: AgentEdgeDeps, url: string, userId: string): Promise<void> {
  const key = deps.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return;
  try {
    const admin = deps.createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await admin.rpc('refund_ai_quota', { p_user: userId });
    if (error) console.error('quota_refund_failed');
  } catch {
    console.error('quota_refund_failed');
  }
}
