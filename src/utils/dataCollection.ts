import { useCallback, useEffect, useRef, useState } from 'react';
import { ServerError, serverJson } from './serverApi';

// The app's shared data, used like useState over an array of items: every collection is kept
// in one cache per page, filled by a single poll of GET /api/data/changes every pollSeconds (from
// /api/me, 12 s by default) and right after each own write. The server only sends what the signed-in
// person may read.

type WithId = { id: string };
type Updater<T> = T[] | ((prev: T[]) => T[]);
interface Row {
  item: WithId;
  order: number;
  /** The server's version of this row (sent back on an edit, so a clash answers 409). */
  updatedAt?: number;
}
interface Cache {
  rows: Map<string, Row>;
  loaded: boolean;
  clock: number;
  listeners: Set<() => void>;
  /** Own writes still on their way, per id: the next edit of that id waits for them. */
  inFlight: Map<string, Promise<void>>;
}
export interface ChangeRow {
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
/** Changes when this person may see more or less than before (their department, role…). */
let accessKey: string | undefined;

const cacheFor = (name: string): Cache => {
  let cache = caches.get(name);
  if (!cache) {
    cache = { rows: new Map(), loaded: false, clock: 0, listeners: new Set(), inFlight: new Map() };
    caches.set(name, cache);
  }
  return cache;
};

const apply = (cache: Cache, row: ChangeRow) => {
  if (row.deleted || !row.data) cache.rows.delete(row.id);
  else
    cache.rows.set(row.id, {
      item: { ...row.data, id: row.id },
      order: typeof row._order === 'number' ? row._order : 0,
      updatedAt: row.updatedAt,
    });
};

const notify = (cache: Cache) => cache.listeners.forEach(listener => listener());

const pollOnce = async () => {
  const since: Record<string, number> = {};
  caches.forEach((cache, name) => (since[name] = cache.clock));
  const answer = await serverJson<{ changes: Record<string, ChangeRow[]>; clock: Record<string, number>; accessKey?: string }>(
    'GET',
    `/api/data/changes?since=${encodeURIComponent(JSON.stringify(since))}`
  );
  const { changes, clock } = answer;
  Object.entries(clock).forEach(([name, ms]) => {
    const cache = cacheFor(name);
    (changes[name] ?? []).forEach(row => {
      // Asked before an own action was answered: what the screen has is newer
      if ((cache.rows.get(row.id)?.updatedAt ?? 0) <= row.updatedAt) apply(cache, row);
    });
    cache.clock = Math.max(cache.clock, ms);
    cache.loaded = true;
    notify(cache);
  });
  // Rows that did not change themselves may have come into or gone out of view: read everything again
  if (accessKey !== undefined && answer.accessKey !== accessKey) {
    caches.forEach(cache => (cache.clock = 0));
    again = true;
  }
  accessKey = answer.accessKey;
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
  timer = window.setInterval(() => void pollNow(), pollMs);
  serverJson<{ pollSeconds?: number }>('GET', '/api/me')
    .then(me => {
      if (typeof me.pollSeconds !== 'number' || me.pollSeconds <= 0 || me.pollSeconds * 1000 === pollMs || timer === undefined) return;
      pollMs = me.pollSeconds * 1000;
      window.clearInterval(timer);
      timer = window.setInterval(() => void pollNow(), pollMs);
    })
    .catch(() => undefined);
};

/** Forgets every collection and stops polling: at sign-out, so the next person never sees the last one's rows. */
export const resetServerData = () => {
  if (timer !== undefined) window.clearInterval(timer);
  timer = undefined;
  accessKey = undefined;
  caches.forEach(cache => {
    cache.rows.clear();
    cache.inFlight.clear();
    cache.clock = 0;
    cache.loaded = false;
    notify(cache);
  });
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

/** JSON without undefined fields. */
const clean = <T,>(item: T): T => JSON.parse(JSON.stringify(item)) as T;

/** The rows of a collection as shown, in order. */
export const itemsOf = <T extends WithId>(name: string): T[] =>
  [...cacheFor(name).rows.values()].sort((a, b) => a.order - b.order).map(r => r.item as T);

/** The server's version of a row on screen. */
export const rowVersion = (name: string, id: string): number | undefined => cacheFor(name).rows.get(id)?.updatedAt;

/** Shows a row the server just answered with. */
export const applyServerRow = (name: string, row: ChangeRow) => {
  const cache = cacheFor(name);
  apply(cache, row);
  notify(cache);
};

/** Waits for this item's write; the item as the server saved it, or undefined when it was refused. */
export const whenSaved = async <T,>(name: string, id: string): Promise<T | undefined> => {
  const cache = cacheFor(name);
  try {
    await cache.inFlight.get(id);
  } catch {
    return undefined;
  }
  return cache.rows.get(id)?.item as T | undefined;
};

/** Before sending a new item again: the item, if an earlier try did reach the server and only its answer was lost. */
export const reachedServer = async <T,>(name: string, id: string): Promise<T | undefined> => {
  await pollNow();
  const row = cacheFor(name).rows.get(id);
  return row?.updatedAt === undefined ? undefined : (row.item as T);
};

/** Shows the new list right away and writes what changed in it; `onWriteError` hears about each refused write. */
export const writeItems = <T extends WithId>(name: string, updater: Updater<T>, onWriteError: (error: unknown) => void) => {
  const cache = cacheFor(name);
  const prev = itemsOf<T>(name);
  const next = typeof updater === 'function' ? updater(prev) : updater;
  if (next === prev) return;
  const prevById = new Map(prev.map(item => [item.id, item]));
  const nextIds = new Set(next.map(item => item.id));
  const known = [...cache.rows.values()].map(r => r.order);
  let minOrder = known.length ? Math.min(...known) : 0;
  let maxOrder = known.length ? Math.max(...known) : 0;
  const writes: Promise<unknown>[] = [];
  const url = (id: string) => `/api/data/${name}/${encodeURIComponent(id)}`;
  // One write per id at a time: an edit made before the last one's answer waits for it, so it
  // sends the version that answer gave (its own write is not a clash)
  const queue = (id: string, send: () => Promise<void>) => {
    const run = (cache.inFlight.get(id) ?? Promise.resolve()).catch(() => undefined).then(send);
    const tracked = run.finally(() => {
      if (cache.inFlight.get(id) === tracked) cache.inFlight.delete(id);
    });
    cache.inFlight.set(id, tracked);
    writes.push(run);
  };

  next.forEach((item, index) => {
    const before = prevById.get(item.id);
    if (before && stableStringify(before) === stableStringify(item)) return;
    const existing = cache.rows.get(item.id);
    // The version this edit was made on: the screen's copy, or (if an own write is still out) its answer
    const ownWriteOut = cache.inFlight.has(item.id);
    const seenVersion = existing?.updatedAt;
    let order = existing?.order;
    if (order === undefined) order = index === 0 && next.length > 1 ? --minOrder : ++maxOrder;
    const data = clean(item);
    cache.rows.set(item.id, { item: data, order, updatedAt: seenVersion });
    const isNew = !before && seenVersion === undefined && !ownWriteOut;
    queue(item.id, async () => {
      const expected = ownWriteOut ? cache.rows.get(item.id)?.updatedAt : seenVersion;
      try {
        const { row } = await serverJson<{ row: ChangeRow }>('PUT', url(item.id), {
          data,
          _order: order,
          ...(expected !== undefined ? { expectedUpdatedAt: expected } : {}),
        });
        // The server's copy wins (e.g. the code it gave a new request)
        apply(cache, row);
      } catch (error) {
        const current = error instanceof ServerError && error.status === 409 ? (error.body.current as ChangeRow | null) : undefined;
        // Someone else saved first: show their version (the message asks to try again)
        if (current) apply(cache, current);
        // A new item the server refused was never stored: take it off the screen
        else if (isNew) cache.rows.delete(item.id);
        throw error;
      }
    });
  });
  prev.forEach(item => {
    if (nextIds.has(item.id)) return;
    cache.rows.delete(item.id);
    queue(item.id, async () => {
      await serverJson('DELETE', url(item.id));
    });
  });

  // Show the change right away; the server's answer and the next poll confirm (or revert) it
  notify(cache);
  Promise.allSettled(writes).then(results => {
    results.forEach(r => {
      if (r.status !== 'rejected') return;
      const error = r.reason instanceof ServerError ? r.reason : new Error(String(r.reason));
      onWriteError(
        error instanceof ServerError && error.status === 409
          ? new ServerError(409, 'มีคนแก้ไขรายการนี้ไปก่อนแล้ว หน้าจอแสดงข้อมูลล่าสุดแล้ว กรุณาทำรายการอีกครั้ง')
          : error
      );
    });
    // A refused write: read the collection again from the start, so the screen shows what is saved
    if (results.some(r => r.status === 'rejected')) cache.clock = 0;
    notify(cache);
    void pollNow();
  });
};

export const useDataCollection = <T extends WithId>(name: string, onWriteError: (error: unknown) => void) => {
  const cache = cacheFor(name);
  const read = () => itemsOf<T>(name);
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
    (updater: Updater<T>) => writeItems<T>(name, updater, error => onErrorRef.current(error)),
    [name]
  );

  return [items, setItems, loaded] as const;
};

/**
 * Fill empty data with starting items, once (POST /api/data/seed, admins only). A marker row records
 * that seeding happened, so deleting items later never brings the samples back. Data added later
 * (e.g. a new built-in form) uses its own markerId, and a startOrder that lists it after the rest.
 */
export const seedCollectionsOnce = async (seeds: Record<string, WithId[]>, markerId = 'seed', startOrder = 0) => {
  const { seeded } = await serverJson<{ seeded: boolean }>('POST', '/api/data/seed', { marker: markerId, startOrder, seeds });
  if (seeded) void pollNow();
  return seeded;
};
