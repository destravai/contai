// Fila de envio (outbox): o que o usuário fez sem conexão, em ordem, para enviar depois.
// Este módulo é puro (sem IndexedDB nem rede) para ser testado à parte.

/** Operações que podem ser feitas sem conexão. Todas são idempotentes no servidor. */
export type OutboxOp =
  /** Novo lançamento manual; `row.client_id` garante que reenviar não duplica. */
  | { kind: 'tx.create'; row: Record<string, unknown> & { client_id: string } }
  /**
   * Edição: só os campos alterados (última escrita vence por campo). `baseUpdatedAt` é a versão
   * que o usuário viu; serve para avisar se outro aparelho mexeu no mesmo lançamento.
   */
  | { kind: 'tx.update'; id: string; patch: Record<string, unknown>; baseUpdatedAt: string | null }
  | { kind: 'tx.delete'; id: string; deleted: boolean }
  | { kind: 'tx.confirm'; id: string; categoryId: string | null; learn: boolean }
  | { kind: 'planned.settle'; id: string; settled: boolean };

export type OutboxKind = OutboxOp['kind'];

/** Resumo para mostrar na tela, montado na hora em que a ação foi feita. */
export interface OutboxSummary {
  title: string;
  detail?: string;
  amountCents?: number | null;
}

export interface OutboxEntry {
  id: string;
  /** Cada entrada pertence a quem a criou; outro login no aparelho não a envia. */
  userId: string;
  seq: number;
  createdAt: string;
  op: OutboxOp;
  summary: OutboxSummary;
  status: 'pending' | 'failed';
  attempts: number;
  lastAttemptAt: string | null;
  error: string | null;
  /** Aviso não bloqueante do último envio (ex.: alteração feita por cima de outra). */
  notice?: string | null;
}

/** Alvo da operação, para juntar ações repetidas sobre o mesmo registro. */
export function targetOf(op: OutboxOp): string {
  switch (op.kind) {
    case 'tx.create':
      return `tx-client:${op.row.client_id}`;
    case 'tx.update':
    case 'tx.delete':
    case 'tx.confirm':
      return `tx:${op.id}`;
    case 'planned.settle':
      return `planned:${op.id}`;
  }
}

/**
 * Junta a nova ação com as que ainda não foram enviadas:
 * - edições do mesmo lançamento viram uma só (campos mais novos vencem, versão base mais antiga fica);
 * - excluir descarta edições e confirmações pendentes do mesmo lançamento (exclusão vence edição);
 * - nova confirmação ou nova exclusão/restauração substitui a anterior;
 * - marcar/desmarcar pago substitui a anterior; se voltar ao estado inicial, as duas se anulam
 *   só quando a primeira ainda não foi enviada.
 * Entradas com falha não são mexidas: o usuário decide na Central de sincronização.
 */
export function coalesce(queue: OutboxEntry[], next: OutboxEntry): OutboxEntry[] {
  const target = targetOf(next.op);
  const pendingSame = (e: OutboxEntry) =>
    e.status === 'pending' && e.userId === next.userId && targetOf(e.op) === target;
  const op = next.op;

  if (op.kind === 'tx.update') {
    const prev = queue.find((e) => pendingSame(e) && e.op.kind === 'tx.update');
    if (prev && prev.op.kind === 'tx.update') {
      const merged: OutboxEntry = {
        ...prev,
        op: { ...prev.op, patch: { ...prev.op.patch, ...op.patch } },
        summary: next.summary,
      };
      return queue.map((e) => (e === prev ? merged : e));
    }
    return [...queue, next];
  }

  if (op.kind === 'tx.delete') {
    const rest = queue.filter(
      (e) =>
        !(
          pendingSame(e) &&
          (e.op.kind === 'tx.update' || e.op.kind === 'tx.confirm' || e.op.kind === 'tx.delete')
        ),
    );
    return [...rest, next];
  }

  if (op.kind === 'tx.confirm') {
    return [...queue.filter((e) => !(pendingSame(e) && e.op.kind === 'tx.confirm')), next];
  }

  if (op.kind === 'planned.settle') {
    const prev = queue.find((e) => pendingSame(e) && e.op.kind === 'planned.settle');
    if (prev && prev.op.kind === 'planned.settle' && prev.op.settled !== op.settled) {
      // Marcou e desmarcou (ou o contrário) sem conexão: nada a enviar.
      return queue.filter((e) => e !== prev);
    }
    return [...queue.filter((e) => e !== prev), next];
  }

  return [...queue, next];
}

/** Ordem de envio: na ordem em que o usuário fez. */
export function sendOrder(queue: OutboxEntry[], userId: string): OutboxEntry[] {
  return queue
    .filter((e) => e.userId === userId && e.status === 'pending')
    .sort((a, b) => a.seq - b.seq);
}

// ---------------------------------------------------------------------------
// Classificação de erros
// ---------------------------------------------------------------------------

/** Erro de regra de negócio detectado ao enviar (o servidor não foi alterado). */
export class SyncConflict extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncConflict';
  }
}

export type ErrorClass =
  /** Sem conexão ou servidor fora do ar: guardar e tentar depois. */
  | 'network'
  /** Sessão expirada: tentar de novo depois de entrar. */
  | 'auth'
  /** O servidor recusou: não adianta repetir sem o usuário decidir. */
  | 'rejected';

interface ErrorLike {
  name?: string;
  message?: string;
  code?: string;
  status?: number;
}

const NETWORK_PATTERN =
  /failed to fetch|networkerror|network request failed|load failed|fetch failed/i;

export function classifyError(error: unknown): ErrorClass {
  if (error instanceof SyncConflict) return 'rejected';
  if (error instanceof TypeError) return 'network';
  const e = (error ?? {}) as ErrorLike;
  const code = e.code ?? '';
  if (code === 'PGRST301' || code === 'PGRST302' || code === 'PGRST303' || e.status === 401) {
    return 'auth';
  }
  if (!code && NETWORK_PATTERN.test(e.message ?? '')) return 'network';
  if (typeof e.status === 'number' && (e.status === 0 || e.status >= 500)) return 'network';
  if (code === '' && !e.message) return 'network';
  return 'rejected';
}

/** Mensagem em pt-BR para o que o servidor recusou. */
export function rejectionMessage(error: unknown): string {
  if (error instanceof SyncConflict) return error.message;
  const e = (error ?? {}) as ErrorLike;
  switch (e.code) {
    case '23503':
      return 'Uma categoria, pessoa ou conta usada aqui não existe mais.';
    case '23514':
      return 'Algum valor não é aceito (confira valor, data e tipo).';
    case '42501':
      return 'Você não tem permissão para esta alteração.';
    case 'P0002':
      return 'O registro não existe mais.';
    case 'P0001':
      // Mensagens de regra das funções do banco já são escritas em pt-BR.
      return e.message ?? 'O servidor recusou a alteração.';
    default:
      return e.code
        ? `O servidor recusou a alteração (código ${e.code}).`
        : 'O servidor recusou a alteração.';
  }
}

// ---------------------------------------------------------------------------
// Envio
// ---------------------------------------------------------------------------

export interface OutboxStorage {
  all(): Promise<OutboxEntry[]>;
  put(entry: OutboxEntry): Promise<unknown>;
  del(id: string): Promise<unknown>;
}

/** Executa uma operação no servidor. Pode devolver um aviso (o envio aconteceu). */
export type OutboxExecutor = (op: OutboxOp) => Promise<string | void>;

export interface FlushResult {
  sent: number;
  failed: number;
  /** Parou antes do fim (sem conexão ou sessão expirada); o resto fica para depois. */
  stopped: ErrorClass | null;
  notices: string[];
}

/**
 * Envia as entradas pendentes do usuário, em ordem.
 * Sem conexão ou sem sessão: para e guarda o resto. Recusa do servidor: marca a entrada como
 * falha e segue com as demais (uma recusa não pode travar a fila inteira).
 */
export async function flushOutbox(
  storage: OutboxStorage,
  execute: OutboxExecutor,
  userId: string,
  now: () => Date = () => new Date(),
): Promise<FlushResult> {
  const result: FlushResult = { sent: 0, failed: 0, stopped: null, notices: [] };
  for (const entry of sendOrder(await storage.all(), userId)) {
    const at = now().toISOString();
    try {
      const notice = await execute(entry.op);
      await storage.del(entry.id);
      result.sent += 1;
      if (notice) result.notices.push(notice);
    } catch (error) {
      const kind = classifyError(error);
      if (kind === 'rejected') {
        await storage.put({
          ...entry,
          status: 'failed',
          attempts: entry.attempts + 1,
          lastAttemptAt: at,
          error: rejectionMessage(error),
        });
        result.failed += 1;
        continue;
      }
      await storage.put({ ...entry, attempts: entry.attempts + 1, lastAttemptAt: at });
      result.stopped = kind;
      break;
    }
  }
  return result;
}

/** Monta uma entrada nova. */
export function newEntry(
  userId: string,
  op: OutboxOp,
  summary: OutboxSummary,
  seq: number,
  id: string,
  now: Date,
): OutboxEntry {
  return {
    id,
    userId,
    seq,
    createdAt: now.toISOString(),
    op,
    summary,
    status: 'pending',
    attempts: 0,
    lastAttemptAt: null,
    error: null,
  };
}

/** Campos de `next` diferentes de `base` (para enviar só o que mudou). */
export function changedFields(
  base: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(next)) {
    if (!Object.is(base[k] ?? null, v ?? null)) out[k] = v;
  }
  return out;
}
