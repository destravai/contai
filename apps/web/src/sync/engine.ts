// Estado da sincronização para a interface: espelho em memória da fila + envio serializado.
import {
  coalesce,
  flushOutbox,
  newEntry,
  type FlushResult,
  type OutboxEntry,
  type OutboxExecutor,
  type OutboxOp,
  type OutboxStorage,
  type OutboxSummary,
} from './outbox';

export interface SyncSnapshot {
  /** Entradas do usuário atual, na ordem em que foram feitas. */
  entries: OutboxEntry[];
  flushing: boolean;
  lastFlushAt: string | null;
  lastResult: FlushResult | null;
  /** Fila carregada do aparelho (antes disso a lista vazia não significa "nada pendente"). */
  loaded: boolean;
}

const EMPTY: SyncSnapshot = {
  entries: [],
  flushing: false,
  lastFlushAt: null,
  lastResult: null,
  loaded: false,
};

export interface SyncEngineDeps {
  storage: OutboxStorage;
  execute: OutboxExecutor;
  now?: () => Date;
  uuid?: () => string;
  /** Chamado quando algo foi enviado (para recarregar os dados da tela). */
  onSent?: (result: FlushResult) => void;
}

export class SyncEngine {
  private snapshot: SyncSnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private userId: string | null = null;
  private running: Promise<FlushResult | null> | null = null;
  private again = false;
  private writing: Promise<unknown> = Promise.resolve();

  constructor(private deps: SyncEngineDeps) {}

  /** Define quem é avisado quando algo foi enviado (o cliente de consultas do usuário). */
  setOnSent(fn: SyncEngineDeps['onSent']) {
    this.deps = { ...this.deps, onSent: fn };
  }

  get currentUser() {
    return this.userId;
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };

  getSnapshot = () => this.snapshot;

  private set(patch: Partial<SyncSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((l) => l());
  }

  private async reload() {
    const all = await this.deps.storage.all();
    const mine = this.userId ? all.filter((e) => e.userId === this.userId) : [];
    this.set({ entries: mine.sort((a, b) => a.seq - b.seq), loaded: true });
    return all;
  }

  /** Troca o usuário (login/logout). Entradas de outro usuário ficam guardadas, sem envio. */
  async setUser(userId: string | null) {
    if (this.userId === userId && this.snapshot.loaded) return;
    this.userId = userId;
    this.snapshot = { ...EMPTY };
    await this.reload();
  }

  /** Serializa escritas na fila para que duas ações seguidas não se percam. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.writing.then(fn, fn);
    this.writing = run.catch(() => undefined);
    return run;
  }

  async enqueue(op: OutboxOp, summary: OutboxSummary): Promise<OutboxEntry> {
    const userId = this.userId;
    if (!userId) throw new Error('Sem usuário para guardar a ação.');
    return this.serial(async () => {
      const all = await this.deps.storage.all();
      const seq = all.reduce((m, e) => Math.max(m, e.seq), 0) + 1;
      const id = this.deps.uuid?.() ?? crypto.randomUUID();
      const entry = newEntry(userId, op, summary, seq, id, this.now());
      const next = coalesce(all, entry);
      const nextIds = new Set(next.map((e) => e.id));
      for (const e of all) if (!nextIds.has(e.id)) await this.deps.storage.del(e.id);
      const before = new Map(all.map((e) => [e.id, e]));
      for (const e of next) if (before.get(e.id) !== e) await this.deps.storage.put(e);
      await this.reload();
      return entry;
    });
  }

  /** Envia o que estiver pendente. Chamadas simultâneas viram uma nova rodada ao final. */
  flush(): Promise<FlushResult | null> {
    if (!this.userId) return Promise.resolve(null);
    if (this.running) {
      this.again = true;
      return this.running;
    }
    const userId = this.userId;
    this.set({ flushing: true });
    this.running = (async () => {
      let total: FlushResult | null = null;
      do {
        this.again = false;
        const r = await this.serial(() =>
          flushOutbox(this.deps.storage, this.deps.execute, userId, () => this.now()),
        );
        total = total
          ? {
              sent: total.sent + r.sent,
              failed: total.failed + r.failed,
              stopped: r.stopped,
              notices: [...total.notices, ...r.notices],
            }
          : r;
        if (r.stopped) break;
      } while (this.again);
      return total;
    })();
    return this.running.then(
      async (r) => {
        this.running = null;
        await this.reload();
        this.set({ flushing: false, lastFlushAt: this.now().toISOString(), lastResult: r });
        if (r && r.sent > 0) this.deps.onSent?.(r);
        return r;
      },
      async (error: unknown) => {
        this.running = null;
        await this.reload();
        this.set({ flushing: false });
        throw error;
      },
    );
  }

  /** Recoloca uma entrada com falha na fila e tenta enviar. */
  async retry(id: string) {
    await this.serial(async () => {
      const e = (await this.deps.storage.all()).find((x) => x.id === id);
      if (e) await this.deps.storage.put({ ...e, status: 'pending', error: null });
    });
    await this.reload();
    return this.flush();
  }

  /** Descarta uma entrada (o servidor não é alterado). */
  async discard(id: string) {
    await this.serial(() => this.deps.storage.del(id));
    await this.reload();
  }

  /** Descarta tudo do usuário atual (ex.: ao sair da conta). */
  async discardAll() {
    const userId = this.userId;
    await this.serial(async () => {
      for (const e of await this.deps.storage.all()) {
        if (e.userId === userId) await this.deps.storage.del(e.id);
      }
    });
    await this.reload();
  }
}
