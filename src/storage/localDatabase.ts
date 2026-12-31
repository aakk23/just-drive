const DB_NAME = 'just-drive-db';
const DB_VERSION = 2;

export type StoreName =
  | 'identity'
  | 'sessions'
  | 'settings'
  | 'migrations'
  | 'backups'
  | 'achievements';

export interface LocalDatabaseLike {
  get<T>(store: StoreName, key: string): Promise<T | null>;
  getAll<T>(store: StoreName): Promise<T[]>;
  put<T extends { id?: string; key?: string }>(store: StoreName, value: T): Promise<void>;
  delete(store: StoreName, key: string): Promise<void>;
  clear(store: StoreName): Promise<void>;
}

/**
 * In-memory fallback used when IndexedDB is unavailable (private browsing, older WebViews,
 * or Node unit tests). Never throws so driving always remains playable.
 */
export function createMemoryLocalDatabase(): LocalDatabaseLike {
  const stores = new Map<StoreName, Map<string, unknown>>([
    ['identity', new Map()],
    ['sessions', new Map()],
    ['settings', new Map()],
    ['migrations', new Map()],
    ['backups', new Map()],
    ['achievements', new Map()],
  ]);

  const getStore = (name: StoreName): Map<string, unknown> => {
    let map = stores.get(name);
    if (!map) {
      map = new Map();
      stores.set(name, map);
    }
    return map;
  };

  return {
    async get<T>(store: StoreName, key: string): Promise<T | null> {
      const value = getStore(store).get(key);
      return value === undefined ? null : (structuredClone(value) as T);
    },
    async getAll<T>(store: StoreName): Promise<T[]> {
      return Array.from(getStore(store).values()).map((v) => structuredClone(v) as T);
    },
    async put<T extends { id?: string; key?: string }>(store: StoreName, value: T): Promise<void> {
      const k = store === 'migrations' ? value.key : value.id;
      if (!k) {
        throw new Error(`Missing primary key for store "${store}"`);
      }
      getStore(store).set(k, structuredClone(value));
    },
    async delete(store: StoreName, key: string): Promise<void> {
      getStore(store).delete(key);
    },
    async clear(store: StoreName): Promise<void> {
      getStore(store).clear();
    },
  };
}

let cachedDbPromise: Promise<LocalDatabaseLike> | null = null;

function openIndexedDb(): Promise<LocalDatabaseLike> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(createMemoryLocalDatabase());
      return;
    }

    let settled = false;
    const fallback = () => {
      if (!settled) {
        settled = true;
        resolve(createMemoryLocalDatabase());
      }
    };

    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('identity')) {
          db.createObjectStore('identity', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('sessions')) {
          const s = db.createObjectStore('sessions', { keyPath: 'id' });
          s.createIndex('userId', 'userId', { unique: false });
          s.createIndex('syncStatus', 'syncStatus', { unique: false });
          s.createIndex('completedAt', 'completedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('migrations')) {
          db.createObjectStore('migrations', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('backups')) {
          db.createObjectStore('backups', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('achievements')) {
          db.createObjectStore('achievements', { keyPath: 'id' });
        }
      };

      req.onerror = () => fallback();
      req.onblocked = () => fallback();

      req.onsuccess = () => {
        if (settled) {
          req.result.close();
          return;
        }
        settled = true;
        const db = req.result;

        const wrapTx = <T>(
          store: StoreName,
          mode: IDBTransactionMode,
          op: (objectStore: IDBObjectStore) => IDBRequest<T>,
        ): Promise<T> =>
          new Promise((res, rej) => {
            try {
              const tx = db.transaction(store, mode);
              const objectStore = tx.objectStore(store);
              const r = op(objectStore);
              r.onsuccess = () => res(r.result);
              r.onerror = () => rej(r.error ?? new Error('IndexedDB request failed'));
            } catch (err) {
              rej(err);
            }
          });

        resolve({
          async get<T>(store: StoreName, key: string): Promise<T | null> {
            const val = await wrapTx<T | undefined>(store, 'readonly', (os) => os.get(key));
            return val ?? null;
          },
          async getAll<T>(store: StoreName): Promise<T[]> {
            const vals = await wrapTx<T[]>(store, 'readonly', (os) => os.getAll());
            return vals ?? [];
          },
          async put<T extends { id?: string; key?: string }>(store: StoreName, value: T): Promise<void> {
            await wrapTx(store, 'readwrite', (os) => os.put(value));
          },
          async delete(store: StoreName, key: string): Promise<void> {
            await wrapTx(store, 'readwrite', (os) => os.delete(key));
          },
          async clear(store: StoreName): Promise<void> {
            await wrapTx(store, 'readwrite', (os) => os.clear());
          },
        });
      };
    } catch {
      fallback();
    }
  });
}

export function getLocalDatabase(): Promise<LocalDatabaseLike> {
  if (!cachedDbPromise) {
    cachedDbPromise = openIndexedDb();
  }
  return cachedDbPromise;
}
