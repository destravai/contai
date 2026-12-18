// Acesso mínimo ao IndexedDB, sem dependências: um armazenamento chave → valor (cache de leitura)
// e a fila de envio (`outbox`). Tudo local ao aparelho; nada aqui vai para terceiros.

const DB_NAME = 'contai';
const DB_VERSION = 1;
export const KV = 'kv';
export const OUTBOX = 'outbox';

let dbPromise: Promise<IDBDatabase> | null = null;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KV)) db.createObjectStore(KV);
      if (!db.objectStoreNames.contains(OUTBOX)) db.createObjectStore(OUTBOX, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Outra aba atualizou o esquema: fecha esta conexão para não bloquear.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

async function withStore<T>(
  name: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  const tx = db.transaction(name, mode);
  const result = await request(fn(tx.objectStore(name)));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return result;
}

export const idbKv = {
  get: <T>(key: string) => withStore<T | undefined>(KV, 'readonly', (s) => s.get(key)),
  set: (key: string, value: unknown) => withStore(KV, 'readwrite', (s) => s.put(value, key)),
  del: (key: string) => withStore(KV, 'readwrite', (s) => s.delete(key)),
  keys: () => withStore(KV, 'readonly', (s) => s.getAllKeys()) as Promise<string[]>,
};

export const idbOutbox = {
  all: <T>() => withStore<T[]>(OUTBOX, 'readonly', (s) => s.getAll()),
  put: (entry: { id: string }) => withStore(OUTBOX, 'readwrite', (s) => s.put(entry)),
  del: (id: string) => withStore(OUTBOX, 'readwrite', (s) => s.delete(id)),
};

/** Fecha a conexão (testes). */
export async function closeDb(): Promise<void> {
  if (!dbPromise) return;
  const db = await dbPromise;
  db.close();
  dbPromise = null;
}
