import { useCallback, useEffect, useRef, useState } from 'react';
import { ServerError, serverJson } from './serverApi';

// The server version of useFirestoreCollection (same shape, same behaviour): every collection is kept
// in one cache per page, filled by a single poll of GET /api/data/changes every pollSeconds (from
// /api/me, 12 s by default) and right after each own write. The server only sends what the signed-in
// person may read, so the Firestore "scope" queries are not needed here.

type WithId = { id: string };
type Updater<T> = T[] | ((prev: T[]) => T[]);
interface Row {
  item: WithId;
  order: number;
}
interface Cache {
  rows: Map<string, Row>;
  loaded: boolean;
  clock: number;
  listeners: Set<() => void>;
}
interface ChangeRow {
  id: string;
  deleted?: boolean;
  data?: Record<string, unknown>;
  _order?: number | null;
  updatedAt: number;
}

const caches = new Map<string, Cache>();
let pollMs = 12_000;
let timer: number | undefined;
let polling: Promise<void> | null = null;
let again = false;

const cacheFor = (name: string): Cache => {
  let cache = caches.get(name);
  if (!cache) {
    cache = { rows: new Map(), loaded: false, clock: 0, listeners: new Set() };
    caches.set(name, cache);
  }
  return cache;
};

const apply = (cache: Cache, row: ChangeRow) => {
  if (row.deleted || !row.data) cache.rows.delete(row.id);
  else cache.rows.set(row.id, { item: { ...row.data, id: row.id }, order: typeof row._order === 'number' ? row._order : 0 });
};

const notify = (cache: Cache) => cache.listeners.forEach(listener => listener());

const pollOnce = async () => {
  const since: Record<string, number> = {};
  caches.forEach((cache, name) => (since[name] = cache.clock));
  const { changes, clock } = await serverJson<{ changes: Record<string, ChangeRow[]>; clock: Record<string, number> }>(
    'GET',
    `/api/data/changes?since=${encodeURIComponent(JSON.stringify(since))}`
  );
  Object.entries(clock).forEach(([name, ms]) => {
    const cache = cacheFor(name);
    (changes[name] ?? []).forEach(row => apply(cache, row));
    cache.clock = Math.max(cache.clock, ms);
    cache.loaded = true;
    notify(cache);
  });
};

/** Asks the server for changes now (one request at a time; a call during a poll runs once more after it). */
export const pollNow = (): Promise<void> => {
  if (polling) {
    again = true;
    return polling;
  }
  polling = pollOnce()
    .catch(error => console.warn('DeskOS: could not refresh data', error))
    .finally(() => {
      polling = null;
      if (again) {
        again = false;
        void pollNow();
      }
    });
  return polling;
};

const ensurePolling = () => {
  if (timer !== undefined) return;
  serverJson<{ pollSeconds?: number }>('GET', '/api/me')
    .then(me => {
      if (typeof me.pollSeconds === 'number' && me.pollSeconds > 0) pollMs = me.pollSeconds * 1000;
    })
    .catch(() => undefined);
  timer = window.setInterval(() => void pollNow(), pollMs);
};

/** JSON with sorted keys, so items read back compare equal to local ones. */
const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter(key => record[key] !== undefined)
      .sort()
      .map(key => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

/** JSON without undefined fields (Firestore's ignoreUndefinedProperties, on the server too). */
const clean = <T,>(item: T): T => JSON.parse(JSON.stringify(item)) as T;

export const useServerCollection = <T extends WithId>(name: string, onWriteError: (error: unknown) => void, _scope?: unknown) => {
  const cache = cacheFor(name);
  const read = () => [...cache.rows.values()].sort((a, b) => a.order - b.order).map(r => r.item as T);
  const [items, setItemsState] = useState<T[]>(read);
  const [loaded, setLoaded] = useState(cache.loaded);
  const onErrorRef = useRef(onWriteError);
  onErrorRef.current = onWriteError;

  useEffect(() => {
    const listener = () => {
      setItemsState(read());
      setLoaded(cache.loaded);
    };
    cache.listeners.add(listener);
    ensurePolling();
    if (!cache.loaded) void pollNow();
    else listener();
    return () => void cache.listeners.delete(listener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  const setItems = useCallback(
    (updater: Updater<T>) => {
      const prev = read();
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (next === prev) return;
      const prevById = new Map(prev.map(item => [item.id, item]));
      const nextIds = new Set(next.map(item => item.id));
      const known = [...cache.rows.values()].map(r => r.order);
      let minOrder = known.length ? Math.min(...known) : 0;
      let maxOrder = known.length ? Math.max(...known) : 0;
      const writes: Promise<unknown>[] = [];

      next.forEach((item, index) => {
        const before = prevById.get(item.id);
        if (before && stableStringify(before) === stableStringify(item)) return;
        let order = cache.rows.get(item.id)?.order;
        if (order === undefined) order = index === 0 && next.length > 1 ? --minOrder : ++maxOrder;
        const data = clean(item);
        cache.rows.set(item.id, { item: data, order });
        writes.push(
          serverJson<{ row: ChangeRow }>('PUT', `/api/data/${name}/${encodeURIComponent(item.id)}`, { data, _order: order })
            // The server's copy wins (e.g. the code it gave a new request)
            .then(({ row }) => apply(cache, row))
        );
      });
      prev.forEach(item => {
        if (nextIds.has(item.id)) return;
        cache.rows.delete(item.id);
        writes.push(serverJson('DELETE', `/api/data/${name}/${encodeURIComponent(item.id)}`));
      });

      // Show the change right away; the server's answer and the next poll confirm (or revert) it
      notify(cache);
      Promise.allSettled(writes).then(results => {
        results.forEach(r => {
          if (r.status === 'rejected') onErrorRef.current(r.reason instanceof ServerError ? r.reason : new Error(String(r.reason)));
        });
        // A refused write: read the collection again from the start, so the screen shows what is saved
        if (results.some(r => r.status === 'rejected')) cache.clock = 0;
        notify(cache);
        void pollNow();
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [name]
  );

  return [items, setItems, loaded] as const;
};

/** seedCollectionsOnce on the server: POST /api/data/seed (admins only). */
export const seedOnServer = async (seeds: Record<string, WithId[]>, markerId: string, startOrder: number) => {
  const { seeded } = await serverJson<{ seeded: boolean }>('POST', '/api/data/seed', { marker: markerId, startOrder, seeds });
  if (seeded) void pollNow();
  return seeded;
};
