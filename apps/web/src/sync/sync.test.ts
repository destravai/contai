import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDb, idbKv, idbOutbox } from './idb';
import { SyncEngine } from './engine';
import {
  changedFields,
  classifyError,
  coalesce,
  flushOutbox,
  newEntry,
  rejectionMessage,
  sendOrder,
  SyncConflict,
  type OutboxEntry,
  type OutboxOp,
  type OutboxStorage,
} from './outbox';

const NOW = new Date('2026-12-18T15:00:00Z');
let n = 0;
function entry(op: OutboxOp, extra: Partial<OutboxEntry> = {}): OutboxEntry {
  n += 1;
  return { ...newEntry('u1', op, { title: `#${n}` }, n, `e${n}`, NOW), ...extra };
}

function memoryStorage(initial: OutboxEntry[] = []): OutboxStorage & { rows: OutboxEntry[] } {
  const s = {
    rows: [...initial],
    all: async () => s.rows.map((r) => ({ ...r })),
    put: async (e: OutboxEntry) => {
      s.rows = [...s.rows.filter((r) => r.id !== e.id), e];
    },
    del: async (id: string) => {
      s.rows = s.rows.filter((r) => r.id !== id);
    },
  };
  return s;
}

const create = (clientId: string): OutboxOp => ({
  kind: 'tx.create',
  row: { client_id: clientId, amount_cents: 1000 },
});

describe('coalesce', () => {
  it('junta edições do mesmo lançamento; o campo mais novo vence e a versão base mais antiga fica', () => {
    const a = entry({
      kind: 'tx.update',
      id: 't1',
      patch: { amount_cents: 100, notes: 'a' },
      baseUpdatedAt: 'v1',
    });
    const b = entry({
      kind: 'tx.update',
      id: 't1',
      patch: { amount_cents: 200 },
      baseUpdatedAt: 'v2',
    });
    const q = coalesce([a], b);
    expect(q).toHaveLength(1);
    expect(q[0]!.op).toEqual({
      kind: 'tx.update',
      id: 't1',
      patch: { amount_cents: 200, notes: 'a' },
      baseUpdatedAt: 'v1',
    });
  });

  it('exclusão descarta edições e confirmações pendentes do mesmo lançamento', () => {
    const upd = entry({ kind: 'tx.update', id: 't1', patch: { notes: 'x' }, baseUpdatedAt: null });
    const conf = entry({ kind: 'tx.confirm', id: 't1', categoryId: 'c', learn: false });
    const other = entry({
      kind: 'tx.update',
      id: 't2',
      patch: { notes: 'y' },
      baseUpdatedAt: null,
    });
    const del = entry({ kind: 'tx.delete', id: 't1', deleted: true });
    expect(coalesce([upd, conf, other], del).map((e) => e.id)).toEqual([other.id, del.id]);
  });

  it('marcar e desmarcar pago sem conexão se anulam', () => {
    const paid = entry({ kind: 'planned.settle', id: 'p1', settled: true });
    const undo = entry({ kind: 'planned.settle', id: 'p1', settled: false });
    expect(coalesce([paid], undo)).toEqual([]);
  });

  it('não mexe em entradas com falha nem em entradas de outro usuário', () => {
    const failed = entry(
      { kind: 'tx.update', id: 't1', patch: { notes: 'a' }, baseUpdatedAt: null },
      { status: 'failed' },
    );
    const otherUser = entry(
      { kind: 'tx.update', id: 't1', patch: { notes: 'b' }, baseUpdatedAt: null },
      { userId: 'u2' },
    );
    const next = entry({ kind: 'tx.update', id: 't1', patch: { notes: 'c' }, baseUpdatedAt: null });
    expect(coalesce([failed, otherUser], next)).toHaveLength(3);
  });

  it('lançamentos novos nunca se juntam', () => {
    expect(coalesce([entry(create('a'))], entry(create('b')))).toHaveLength(2);
  });
});

describe('classifyError', () => {
  it('sem conexão é "network"', () => {
    expect(classifyError(new TypeError('Failed to fetch'))).toBe('network');
    // Formato do postgrest-js quando o fetch falha.
    expect(classifyError({ message: 'TypeError: Failed to fetch', code: '' })).toBe('network');
    expect(classifyError({ message: 'Load failed', code: '' })).toBe('network');
    expect(classifyError({ message: 'x', code: '', status: 503 })).toBe('network');
  });
  it('sessão expirada é "auth"', () => {
    expect(classifyError({ message: 'JWT expired', code: 'PGRST301' })).toBe('auth');
    expect(classifyError({ message: 'x', status: 401 })).toBe('auth');
  });
  it('recusa do banco é "rejected", com mensagem em pt-BR', () => {
    const fk = { message: 'violates foreign key', code: '23503' };
    expect(classifyError(fk)).toBe('rejected');
    expect(rejectionMessage(fk)).toMatch(/não existe mais/);
    expect(rejectionMessage({ message: 'Item marcado como pulado', code: 'P0001' })).toBe(
      'Item marcado como pulado',
    );
    expect(classifyError(new SyncConflict('excluído'))).toBe('rejected');
  });
});

describe('flushOutbox', () => {
  beforeEach(() => {
    n = 0;
  });

  it('envia em ordem e remove o que foi enviado', async () => {
    const s = memoryStorage([entry(create('a')), entry(create('b'))]);
    const seen: string[] = [];
    const r = await flushOutbox(
      s,
      async (op) => {
        if (op.kind === 'tx.create') seen.push(op.row.client_id);
      },
      'u1',
    );
    expect(seen).toEqual(['a', 'b']);
    expect(r).toMatchObject({ sent: 2, failed: 0, stopped: null });
    expect(s.rows).toEqual([]);
  });

  it('sem conexão: para, conta a tentativa e guarda o resto', async () => {
    const s = memoryStorage([entry(create('a')), entry(create('b'))]);
    const exec = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const r = await flushOutbox(s, exec, 'u1', () => NOW);
    expect(exec).toHaveBeenCalledTimes(1);
    expect(r.stopped).toBe('network');
    expect(s.rows).toHaveLength(2);
    expect(s.rows.find((e) => e.id === 'e1')).toMatchObject({
      status: 'pending',
      attempts: 1,
      lastAttemptAt: NOW.toISOString(),
    });
  });

  it('recusa do servidor marca falha e segue com as próximas', async () => {
    const s = memoryStorage([entry(create('a')), entry(create('b'))]);
    const exec = vi
      .fn()
      .mockRejectedValueOnce({ code: '23514', message: 'check' })
      .mockResolvedValueOnce('aviso');
    const r = await flushOutbox(s, exec, 'u1');
    expect(r).toMatchObject({ sent: 1, failed: 1, stopped: null, notices: ['aviso'] });
    expect(s.rows).toHaveLength(1);
    expect(s.rows[0]).toMatchObject({ id: 'e1', status: 'failed', attempts: 1 });
    expect(s.rows[0]!.error).toMatch(/não é aceito/);
  });

  it('só envia entradas pendentes do próprio usuário', async () => {
    const mine = entry(create('a'));
    const failed = entry(create('b'), { status: 'failed' });
    const theirs = entry(create('c'), { userId: 'u2' });
    expect(sendOrder([theirs, failed, mine], 'u1')).toEqual([mine]);
  });
});

describe('changedFields', () => {
  it('devolve só os campos alterados, tratando ausente como nulo', () => {
    expect(
      changedFields(
        { amount_cents: 100, notes: null, category_id: 'c1' },
        { amount_cents: 150, notes: null, category_id: 'c1', person_id: null },
      ),
    ).toEqual({ amount_cents: 150 });
  });
});

describe('IndexedDB + SyncEngine', () => {
  afterEach(async () => {
    await closeDb();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('contai');
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
  });

  it('guarda chave/valor e a fila entre aberturas do banco', async () => {
    await idbKv.set('k', { a: 1 });
    await idbOutbox.put(entry(create('a')));
    await closeDb();
    expect(await idbKv.get('k')).toEqual({ a: 1 });
    expect(await idbOutbox.all()).toHaveLength(1);
    await idbKv.del('k');
    expect(await idbKv.get('k')).toBeUndefined();
  });

  it('enfileira sem conexão, envia ao reconectar e avisa quem precisa recarregar', async () => {
    let online = false;
    const sent: OutboxOp[] = [];
    const onSent = vi.fn();
    let id = 0;
    const engine = new SyncEngine({
      storage: idbOutbox as unknown as OutboxStorage,
      execute: async (op) => {
        if (!online) throw new TypeError('Failed to fetch');
        sent.push(op);
      },
      now: () => NOW,
      uuid: () => `id-${++id}`,
      onSent,
    });
    await engine.setUser('u1');
    await engine.enqueue(create('a'), { title: 'Mercado', amountCents: 1000 });
    await engine.enqueue({ kind: 'planned.settle', id: 'p1', settled: true }, { title: 'Aluguel' });
    expect(engine.getSnapshot().entries.map((e) => e.summary.title)).toEqual([
      'Mercado',
      'Aluguel',
    ]);

    const offline = await engine.flush();
    expect(offline?.stopped).toBe('network');
    expect(engine.getSnapshot().entries).toHaveLength(2);
    expect(onSent).not.toHaveBeenCalled();

    online = true;
    const r = await engine.flush();
    expect(r).toMatchObject({ sent: 2, stopped: null });
    expect(sent.map((o) => o.kind)).toEqual(['tx.create', 'planned.settle']);
    expect(engine.getSnapshot()).toMatchObject({ entries: [], flushing: false });
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it('outro usuário no mesmo aparelho não vê nem envia a fila do primeiro', async () => {
    const execute = vi.fn();
    const engine = new SyncEngine({ storage: idbOutbox as unknown as OutboxStorage, execute });
    await engine.setUser('u1');
    await engine.enqueue(create('a'), { title: 'A' });
    await engine.setUser('u2');
    expect(engine.getSnapshot().entries).toEqual([]);
    await engine.flush();
    expect(execute).not.toHaveBeenCalled();
    await engine.setUser('u1');
    expect(engine.getSnapshot().entries).toHaveLength(1);
  });

  it('tentar de novo e descartar entradas com falha', async () => {
    let fail = true;
    const engine = new SyncEngine({
      storage: idbOutbox as unknown as OutboxStorage,
      execute: async () => {
        if (fail) throw { code: '23503', message: 'fk' };
      },
    });
    await engine.setUser('u1');
    await engine.enqueue(create('a'), { title: 'A' });
    await engine.enqueue(create('b'), { title: 'B' });
    await engine.flush();
    const [a, b] = engine.getSnapshot().entries;
    expect(a!.status).toBe('failed');
    fail = false;
    await engine.retry(a!.id);
    expect(engine.getSnapshot().entries.map((e) => e.id)).toEqual([b!.id]);
    await engine.discard(b!.id);
    expect(engine.getSnapshot().entries).toEqual([]);
  });

  it('flushes simultâneos não enviam a mesma entrada duas vezes', async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const engine = new SyncEngine({ storage: idbOutbox as unknown as OutboxStorage, execute });
    await engine.setUser('u1');
    await engine.enqueue(create('a'), { title: 'A' });
    await Promise.all([engine.flush(), engine.flush(), engine.flush()]);
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
