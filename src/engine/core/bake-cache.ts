/**
 * Persistent cache (IndexedDB) for procedural bake results: heightmaps, normal maps, and other
 * work that is identical every launch—second visit reads straight from storage.
 *
 * Usage: early in boot `await loadBakeCache()` loads stored results into memory; generators call
 * `cached(key, compute)` synchronously; after entering the game `pruneBakeCache()` drops unused stale keys.
 *
 * Invalidation is keyed: keys embed the generator module's `import.meta.url`. In production builds that
 * URL is a content-hashed chunk path—code changes change the hash. Dev URLs have no hash, so `cached`
 * computes only and skips read/write to avoid caching in-progress edits.
 * If IndexedDB is unavailable (private mode, disabled, timeout), behavior degrades to compute every time without slowing boot.
 */

import { log } from './log';

const DB_NAME = 'cordon-bake';
const STORE = 'results';
/** Max wait to open the DB; beyond this, treat as no cache so boot is not delayed. */
const OPEN_TIMEOUT_MS = 300;
/** Production chunk name: name-<8-char content hash>.js (Vite default); query string or key `|name` may follow. */
const HASHED_MODULE = /-[\w-]{8}\.js(?:[?#|]|$)/;

let db: IDBDatabase | null = null;
const memory = new Map<string, unknown>();
const used = new Set<string>();
const stats = { hits: 0, misses: 0 };

const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const openDb = (): Promise<IDBDatabase | null> =>
  new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      resolve(null);
    }, OPEN_TIMEOUT_MS);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      clearTimeout(timer);
      const opened = req.result;
      // Connection opened after timeout is unused: close it so other tabs can upgrade the DB.
      if (timedOut) {
        opened.close();
        return;
      }
      opened.onversionchange = () => opened.close();
      resolve(opened);
    };
    req.onerror = () => {
      clearTimeout(timer);
      log.warn('[bake] cache unavailable', req.error);
      resolve(null);
    };
  });

/** Read all stored results (call once early in boot). */
export const loadBakeCache = async (): Promise<void> => {
  db = await openDb();
  if (!db) return;
  try {
    const store = db.transaction(STORE, 'readonly').objectStore(STORE);
    const [keys, values] = await Promise.all([
      request(store.getAllKeys()),
      request(store.getAll()),
    ]);
    keys.forEach((key, i) => memory.set(String(key), values[i]));
  } catch (error: unknown) {
    log.warn('[bake] cache read failed', error);
  }
};

/** Whether a key can be cached: must include a production module URL (see file header). */
const cacheable = (key: string): boolean => db !== null && HASHED_MODULE.test(key);

/**
 * Return cached value or compute and store asynchronously. `compute` must return a structured-cloneable
 * result (TypedArray, plain objects).
 * Key format: `${import.meta.url}|name | params`; import.meta.url is the module that owns the generator.
 */
export const cached = <T>(key: string, compute: () => T): T => {
  if (!cacheable(key)) return compute();
  used.add(key);
  if (memory.has(key)) {
    stats.hits += 1;
    return memory.get(key) as T;
  }
  stats.misses += 1;
  const value = compute();
  memory.set(key, value);
  try {
    const tx = db!.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    // Writes that fail (including quota) abort the transaction: log once here.
    tx.onabort = () => log.warn('[bake] cache write failed', tx.error);
  } catch (error: unknown) {
    log.warn('[bake] cache write failed', error);
  }
  return value;
};

/** Drop stale results not used this boot (old chunk URLs) and log hit stats. */
export const pruneBakeCache = (): void => {
  log.info(`[bake] hits ${stats.hits} misses ${stats.misses}`);
  if (!db) {
    memory.clear();
    return;
  }
  const activeModules = new Set<string>();
  for (const key of used) {
    const sep = key.indexOf('|');
    activeModules.add(sep >= 0 ? key.slice(0, sep) : key);
  }
  const stale = [...memory.keys()].filter((key) => {
    const sep = key.indexOf('|');
    const mod = sep >= 0 ? key.slice(0, sep) : key;
    return activeModules.size > 0 && !activeModules.has(mod);
  });
  if (stale.length) {
    try {
      const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
      for (const key of stale) {
        store.delete(key);
      }
    } catch (error: unknown) {
      log.warn('[bake] cache prune failed', error);
    }
  }
  memory.clear();
};
