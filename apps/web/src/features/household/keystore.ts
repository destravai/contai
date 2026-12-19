// Chave das observações desbloqueada neste aparelho. Fica na memória e numa cópia local
// (IndexedDB, por usuário e domicílio) para não pedir a frase a cada abertura. "Trancar este
// aparelho" apaga as duas. Nunca é enviada ao servidor.
import { idbKv } from '../../sync/idb';

interface Stored {
  keyId: string;
  key: CryptoKey;
}

const memory = new Map<string, Stored>();
const listeners = new Set<() => void>();
let version = 0;

const slot = (userId: string, householdId: string) => `notes-key:${userId}:${householdId}`;

function changed() {
  version++;
  for (const l of listeners) l();
}

export const keystore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  version: () => version,

  peek(userId: string, householdId: string): Stored | undefined {
    return memory.get(slot(userId, householdId));
  },

  /** Carrega a cópia local, se houver (uma vez por sessão do app). */
  async load(userId: string, householdId: string): Promise<Stored | undefined> {
    const k = slot(userId, householdId);
    if (memory.has(k)) return memory.get(k);
    try {
      const stored = await idbKv.get<Stored>(k);
      if (stored?.key && stored.keyId) {
        memory.set(k, stored);
        changed();
        return stored;
      }
    } catch {
      // Sem IndexedDB (navegação privada etc.): a chave fica só na memória.
    }
    return undefined;
  },

  async save(userId: string, householdId: string, value: Stored): Promise<void> {
    const k = slot(userId, householdId);
    memory.set(k, value);
    changed();
    try {
      await idbKv.set(k, value);
    } catch {
      // idem
    }
  },

  async forget(userId: string, householdId: string): Promise<void> {
    const k = slot(userId, householdId);
    memory.delete(k);
    changed();
    try {
      await idbKv.del(k);
    } catch {
      // idem
    }
  },

  /** Apaga todas as chaves do usuário (ao sair do domicílio ou da conta). */
  async forgetUser(userId: string): Promise<void> {
    for (const k of [...memory.keys()]) if (k.startsWith(`notes-key:${userId}:`)) memory.delete(k);
    changed();
    try {
      for (const k of await idbKv.keys()) {
        if (String(k).startsWith(`notes-key:${userId}:`)) await idbKv.del(String(k));
      }
    } catch {
      // idem
    }
  },
};
