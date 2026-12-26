// Local SQLite-backed replacement for the Firestore client API surface
// used by TagLedger. Documents are fetched over HTTP from the Express
// server and kept live through a Server-Sent Events stream, so
// onSnapshot listeners keep working exactly like they did with Firestore.

export const API_BASE = '/api';
const TOKEN_KEY = 'tagledger.sessionToken';

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage failures
  }
}

// The db handle is just a marker; the local server is the single backend.
export const db = {kind: 'sqlite' as const};

type PlainData = Record<string, any>;

export interface DocRef {
  kind: 'doc';
  collection: string;
  id: string;
}

export interface CollectionRef {
  kind: 'collection';
  name: string;
}

interface WhereConstraint {
  kind: 'where';
  field: string;
  op: '==';
  value: unknown;
}

interface LimitConstraint {
  kind: 'limit';
  count: number;
}

export interface QueryRef {
  kind: 'query';
  collection: string;
  filters: WhereConstraint[];
  limitCount?: number;
}

export interface DocSnapshot {
  id: string;
  exists: () => boolean;
  data: () => any;
}

export interface QuerySnapshot {
  docs: DocSnapshot[];
  size: number;
  empty: boolean;
  forEach: (cb: (doc: DocSnapshot) => void) => void;
}

// ---------- timestamp revival ----------
// Stored timestamps are plain {seconds, nanoseconds}; re-attach toDate()
// so code like WarehouseOpsPanel (createdAt.toDate()) keeps working.
function revive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(revive);
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    const seconds = obj.seconds;
    const nanoseconds = obj.nanoseconds;
    if (keys.length === 2 && typeof seconds === 'number' && typeof nanoseconds === 'number') {
      return {
        seconds,
        nanoseconds,
        toDate: () => new Date(seconds * 1000 + Math.floor(nanoseconds / 1e6)),
      };
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = revive(v);
    return out;
  }
  return value;
}

function authHeaders(): Record<string, string> {
  const token = getAuthToken();
  return token ? {Authorization: `Bearer ${token}`} : {};
}

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...(init.headers || {}),
    },
  });
}

// ---------- local document cache ----------
const cache = new Map<string, Map<string, PlainData>>();

function cacheFor(collection: string): Map<string, PlainData> {
  let m = cache.get(collection);
  if (!m) {
    m = new Map();
    cache.set(collection, m);
  }
  return m;
}

const PERSIST_PREFIX = 'tagledger.cache.v1.';

function persistCollection(collection: string): void {
  try {
    const entries = Array.from(cacheFor(collection).entries());
    localStorage.setItem(PERSIST_PREFIX + collection, JSON.stringify(entries));
  } catch {
    // cache is best effort
  }
}

function hydrateCollection(collection: string): void {
  if (cacheFor(collection).size > 0) return;
  try {
    const raw = localStorage.getItem(PERSIST_PREFIX + collection);
    if (!raw) return;
    const entries = JSON.parse(raw) as [string, PlainData][];
    const m = cacheFor(collection);
    for (const [id, data] of entries) m.set(id, revive(data) as PlainData);
  } catch {
    // ignore corrupt cache
  }
}

function makeDocSnapshot(id: string, data: PlainData | undefined): DocSnapshot {
  return {
    id,
    exists: () => data !== undefined,
    data: () => (data === undefined ? undefined : (revive(data) as PlainData)),
  };
}

function matches(data: PlainData, filters: WhereConstraint[]): boolean {
  return filters.every((f) => data[f.field] === f.value);
}

function queryDocs(ref: QueryRef): DocSnapshot[] {
  const m = cacheFor(ref.collection);
  const docs: DocSnapshot[] = [];
  for (const [id, data] of m) {
    if (!matches(data, ref.filters)) continue;
    docs.push(makeDocSnapshot(id, data));
    if (ref.limitCount && docs.length >= ref.limitCount) break;
  }
  return docs;
}

function makeQuerySnapshot(ref: QueryRef): QuerySnapshot {
  const docs = queryDocs(ref);
  return {
    docs,
    size: docs.length,
    empty: docs.length === 0,
    forEach: (cb) => docs.forEach(cb),
  };
}

// ---------- real-time listeners ----------
type Listener = {
  ref: QueryRef | DocRef;
  onNext: (snap: QuerySnapshot | DocSnapshot) => void;
  onError?: (error: Error) => void;
};

const listeners = new Set<Listener>();
let eventSource: EventSource | null = null;
let subscriberCount = 0;

function emitToListeners(collection: string, id: string): void {
  for (const listener of listeners) {
    const ref = listener.ref;
    const refCollection = ref.kind === 'doc' ? ref.collection : ref.collection;
    if (refCollection !== collection) continue;
    try {
      if (ref.kind === 'doc') {
        if (ref.id !== id) continue;
        listener.onNext(makeDocSnapshot(id, cacheFor(collection).get(id)));
      } else {
        listener.onNext(makeQuerySnapshot(ref));
      }
    } catch (err) {
      listener.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  }
}

function ensureEventStream(): void {
  if (eventSource || subscriberCount === 0) return;
  const token = getAuthToken();
  if (!token) return;
  const es = new EventSource(`${API_BASE}/events?token=${encodeURIComponent(token)}`);
  es.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data) as {
        collection?: string;
        id?: string;
        type?: string;
      };
      if (!payload.collection || !payload.id || !payload.type) return;
      void refreshDoc(payload.collection, payload.id, payload.type === 'delete');
    } catch {
      // ignore malformed events
    }
  };
  es.onerror = () => {
    // EventSource retries automatically; nothing else to do.
  };
  eventSource = es;
}

function closeEventStreamIfIdle(): void {
  if (subscriberCount > 0 || !eventSource) return;
  eventSource.close();
  eventSource = null;
}

async function refreshDoc(collection: string, id: string, deleted: boolean): Promise<void> {
  const m = cacheFor(collection);
  if (deleted) {
    m.delete(id);
  } else {
    try {
      const res = await api(`/data/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`);
      if (res.status === 404) {
        m.delete(id);
      } else if (res.ok) {
        const body = (await res.json()) as {data: PlainData};
        m.set(id, body.data);
      } else {
        return;
      }
    } catch {
      return;
    }
  }
  persistCollection(collection);
  emitToListeners(collection, id);
}

async function loadCollection(collection: string, limitCount?: number): Promise<void> {
  const qs = limitCount ? `?limit=${limitCount}` : '';
  const res = await api(`/data/${encodeURIComponent(collection)}${qs}`);
  if (!res.ok) throw new Error(`Failed to load ${collection}: HTTP ${res.status}`);
  const body = (await res.json()) as {docs: {id: string; data: PlainData}[]};
  const m = cacheFor(collection);
  m.clear();
  for (const d of body.docs) m.set(d.id, d.data);
  persistCollection(collection);
}

// ---------- API compatible with firebase/firestore ----------
export function collection(_db: unknown, name: string): CollectionRef {
  return {kind: 'collection', name};
}

export function doc(dbOrCollection: unknown, pathOrId: string, id?: string): DocRef {
  if (id !== undefined) return {kind: 'doc', collection: pathOrId, id};
  // doc(collectionRef, id)
  const coll = dbOrCollection as CollectionRef;
  return {kind: 'doc', collection: coll.name, id: pathOrId};
}

export function where(field: string, op: '==', value: unknown): WhereConstraint {
  return {kind: 'where', field, op, value};
}

export function limit(count: number): LimitConstraint {
  return {kind: 'limit', count};
}

export function query(
  ref: CollectionRef | QueryRef,
  ...constraints: (WhereConstraint | LimitConstraint)[]
): QueryRef {
  const base: QueryRef =
    ref.kind === 'collection'
      ? {kind: 'query', collection: ref.name, filters: []}
      : {kind: 'query', collection: ref.collection, filters: [...ref.filters], limitCount: ref.limitCount};
  for (const c of constraints) {
    if (c.kind === 'where') base.filters.push(c);
    else if (c.kind === 'limit') base.limitCount = c.count;
  }
  return base;
}

export function onSnapshot(
  ref: QueryRef,
  onNext: (snap: QuerySnapshot) => void,
  onError?: (error: Error) => void
): () => void;
export function onSnapshot(
  ref: DocRef,
  onNext: (snap: DocSnapshot) => void,
  onError?: (error: Error) => void
): () => void;
export function onSnapshot(
  ref: QueryRef | DocRef,
  onNext: (snap: any) => void,
  onError?: (error: Error) => void
): () => void {
  const listener: Listener = {ref, onNext, onError};
  listeners.add(listener);
  subscriberCount += 1;
  ensureEventStream();

  const collectionName = ref.kind === 'doc' ? ref.collection : ref.collection;
  const start = async () => {
    try {
      if (ref.kind === 'doc') {
        await loadCollection(ref.collection);
        onNext(makeDocSnapshot(ref.id, cacheFor(ref.collection).get(ref.id)));
      } else {
        await loadCollection(ref.collection, ref.limitCount);
        onNext(makeQuerySnapshot(ref));
      }
    } catch (err) {
      // Offline fallback: serve the last cached copy.
      hydrateCollection(collectionName);
      if (cacheFor(collectionName).size > 0) {
        if (ref.kind === 'doc') {
          onNext(makeDocSnapshot(ref.id, cacheFor(ref.collection).get(ref.id)));
        } else {
          onNext(makeQuerySnapshot(ref));
        }
      } else {
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    }
  };
  void start();

  return () => {
    listeners.delete(listener);
    subscriberCount = Math.max(0, subscriberCount - 1);
    closeEventStreamIfIdle();
  };
}

export async function getDoc(ref: DocRef): Promise<DocSnapshot> {
  try {
    const res = await api(`/data/${encodeURIComponent(ref.collection)}/${encodeURIComponent(ref.id)}`);
    if (res.status === 404) return makeDocSnapshot(ref.id, undefined);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as {data: PlainData};
    cacheFor(ref.collection).set(ref.id, body.data);
    persistCollection(ref.collection);
    return makeDocSnapshot(ref.id, body.data);
  } catch (err) {
    hydrateCollection(ref.collection);
    const cached = cacheFor(ref.collection).get(ref.id);
    if (cached !== undefined) return makeDocSnapshot(ref.id, cached);
    throw err;
  }
}

export async function setDoc(ref: DocRef, data: PlainData): Promise<void> {
  const res = await api(`/data/${encodeURIComponent(ref.collection)}`, {
    method: 'POST',
    body: JSON.stringify({id: ref.id, data}),
  });
  if (!res.ok) throw new Error(await res.text());
}

export async function updateDoc(ref: DocRef, patch: PlainData): Promise<void> {
  const res = await api(`/data/${encodeURIComponent(ref.collection)}/${encodeURIComponent(ref.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({data: patch}),
  });
  if (!res.ok) throw new Error(await res.text());
}

export async function deleteDoc(ref: DocRef): Promise<void> {
  const res = await api(`/data/${encodeURIComponent(ref.collection)}/${encodeURIComponent(ref.id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await res.text());
}

type BatchOp =
  | {type: 'set'; collection: string; id: string; data: PlainData}
  | {type: 'update'; collection: string; id: string; data: PlainData}
  | {type: 'delete'; collection: string; id: string}
  | {type: 'stock'; collection: string; id: string; delta: number; min?: number; max?: number};

export function writeBatch(_db: unknown) {
  const ops: BatchOp[] = [];
  return {
    set(ref: DocRef, data: PlainData) {
      ops.push({type: 'set', collection: ref.collection, id: ref.id, data});
      return this;
    },
    update(ref: DocRef, data: PlainData) {
      ops.push({type: 'update', collection: ref.collection, id: ref.id, data});
      return this;
    },
    delete(ref: DocRef) {
      ops.push({type: 'delete', collection: ref.collection, id: ref.id});
      return this;
    },
    // Atomic quantity change applied inside the server transaction
    // (avoids lost updates when several movements hit the same asset).
    stock(ref: DocRef, delta: number, options?: {min?: number; max?: number}) {
      ops.push({
        type: 'stock',
        collection: ref.collection,
        id: ref.id,
        delta,
        min: options?.min,
        max: options?.max,
      });
      return this;
    },
    async commit(): Promise<void> {
      const res = await api('/batch', {method: 'POST', body: JSON.stringify({ops})});
      if (!res.ok) throw new Error(await res.text());
      ops.length = 0;
    },
  };
}

// Gapless document numbers backed by the SQLite counters table,
// e.g. nextDocNumber('RMA') -> "RMA-2026-0001".
export async function nextDocNumber(prefix: string, pad = 4): Promise<string> {
  const year = new Date().getFullYear();
  try {
    const res = await api(`/counters/${encodeURIComponent(prefix)}`, {method: 'POST'});
    if (res.ok) {
      const body = (await res.json()) as {value: number};
      return `${prefix}-${year}-${String(body.value).padStart(pad, '0')}`;
    }
  } catch {
    // server unreachable: fall through to a unique fallback
  }
  return `${prefix}-${year}-${Date.now().toString(36).toUpperCase()}`;
}

export interface ServerTimestamp {
  __op: 'serverTimestamp';
}

export function serverTimestamp(): ServerTimestamp {
  return {__op: 'serverTimestamp'};
}
