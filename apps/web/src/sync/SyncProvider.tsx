import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { SyncEngine, type SyncSnapshot } from './engine';
import { supabaseExecutor } from './execute';
import { idbOutbox } from './idb';
import {
  classifyError,
  type OutboxEntry,
  type OutboxOp,
  type OutboxStorage,
  type OutboxSummary,
} from './outbox';

/** Uma fila por aparelho; as entradas carregam o usuário. */
export const syncEngine = new SyncEngine({
  storage: idbOutbox as unknown as OutboxStorage,
  execute: supabaseExecutor(supabase),
});

/** Intervalo das novas tentativas enquanto houver algo pendente. */
export const RETRY_INTERVAL_MS = 30_000;

function isOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * Liga a fila ao usuário logado e às mudanças de conexão. Envia ao abrir, ao voltar a conexão,
 * ao voltar para o app e, enquanto houver pendências, a cada 30 s.
 */
export function SyncProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const qc = useQueryClient();
  const snapshot = useSyncState();
  const pending = snapshot.entries.some((e) => e.status === 'pending');

  useEffect(() => {
    syncEngine.setOnSent(() => {
      void qc.invalidateQueries();
    });
    let alive = true;
    void syncEngine.setUser(userId).then(() => {
      if (alive && !isOffline()) void syncEngine.flush().catch(() => undefined);
    });
    return () => {
      alive = false;
      syncEngine.setOnSent(undefined);
    };
  }, [qc, userId]);

  useEffect(() => {
    const flush = () => {
      if (!isOffline()) void syncEngine.flush().catch(() => undefined);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') flush();
    };
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    if (!pending) return;
    const id = setInterval(() => {
      if (!isOffline()) void syncEngine.flush().catch(() => undefined);
    }, RETRY_INTERVAL_MS);
    return () => clearInterval(id);
  }, [pending]);

  return children;
}

export function useSyncState(): SyncSnapshot {
  return useSyncExternalStore(syncEngine.subscribe, syncEngine.getSnapshot, syncEngine.getSnapshot);
}

/** Entradas pendentes ou com falha para um alvo (lançamento ou item previsto). */
export function usePendingFor(kind: 'tx' | 'planned', id: string): OutboxEntry | undefined {
  const { entries } = useSyncState();
  return entries.find((e) => {
    const op = e.op;
    if (kind === 'planned') return op.kind === 'planned.settle' && op.id === id;
    return (
      (op.kind === 'tx.update' || op.kind === 'tx.delete' || op.kind === 'tx.confirm') &&
      op.id === id
    );
  });
}

export type Queued<T> = { queued: false; value: T } | { queued: true };

/**
 * Tenta gravar agora; sem conexão (ou se a rede cair no meio), guarda na fila do aparelho.
 * Recusas do servidor continuam sendo erros para a tela mostrar na hora.
 */
export async function runOrQueue<T>(
  op: OutboxOp,
  summary: OutboxSummary,
  direct: () => Promise<T>,
  engine: SyncEngine = syncEngine,
): Promise<Queued<T>> {
  if (isOffline()) {
    await engine.enqueue(op, summary);
    return { queued: true };
  }
  try {
    return { queued: false, value: await direct() };
  } catch (error) {
    if (classifyError(error) !== 'network') throw error;
    await engine.enqueue(op, summary);
    return { queued: true };
  }
}

export const QUEUED_MESSAGE =
  'Sem conexão: guardado neste aparelho e enviado quando a conexão voltar.';
