// Cópia local das consultas (TanStack Query) no IndexedDB, uma por usuário, para o app abrir
// sem conexão com os últimos dados vistos. Apagada ao sair da conta.
import type { PersistedClient, Persister } from '@tanstack/react-query-persist-client';
import { idbKv } from './idb';

/** Quanto tempo uma cópia local continua valendo. */
export const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const WRITE_THROTTLE_MS = 1000;

export const cacheKey = (userId: string) => `query-cache:${userId}`;

export interface UserPersister extends Persister {
  /** Para de gravar (logout): nenhuma escrita atrasada recria a cópia apagada. */
  disable(): void;
}

const persisters = new Map<string, UserPersister>();

export function userPersister(userId: string): UserPersister {
  const existing = persisters.get(userId);
  if (existing) return existing;
  const key = cacheKey(userId);
  let disabled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let latest: PersistedClient | null = null;

  const write = () => {
    timer = null;
    if (disabled || !latest) return;
    const value = latest;
    latest = null;
    // Falha de gravação (cota, modo privado) só significa que não haverá cópia local.
    idbKv.set(key, value).catch(() => undefined);
  };

  const p: UserPersister = {
    persistClient: (client) => {
      if (disabled) return;
      latest = client;
      if (!timer) timer = setTimeout(write, WRITE_THROTTLE_MS);
    },
    restoreClient: async () => {
      if (disabled) return undefined;
      try {
        return await idbKv.get<PersistedClient>(key);
      } catch {
        return undefined;
      }
    },
    removeClient: async () => {
      await idbKv.del(key).catch(() => undefined);
    },
    disable: () => {
      disabled = true;
      latest = null;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
  persisters.set(userId, p);
  return p;
}

/** Apaga a cópia local do usuário e impede novas gravações nesta sessão do app. */
export async function forgetUserCache(userId: string): Promise<void> {
  const p = userPersister(userId);
  p.disable();
  await p.removeClient();
  persisters.delete(userId);
}
