// TagLedger local backend: Express + SQLite (node:sqlite).
// Replaces Firebase Firestore + Firebase Auth with a local document store
// and email/password sessions. Real-time updates are pushed over SSE.
//
// Security model (mirrors the old Firestore rules):
// - Every data request needs a valid session, except public warranty reads.
// - Roles come from the `admins` collection (plus the bootstrapped owner email).
// - Admin-only collections, append-only movements, self-only profile writes
//   and no self role escalation are enforced here, not just in the UI.
import express from 'express';
import {DatabaseSync} from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.TAGLEDGER_DATA_DIR || path.join(ROOT, 'data');
const PORT = Number(process.env.PORT || 4000);
const SESSION_DAYS = 30;
const BOOTSTRAPPED_ADMIN_EMAIL = 'nirsana3854@gmail.com';

fs.mkdirSync(DATA_DIR, {recursive: true});
const dbFile = path.join(DATA_DIR, 'tagledger.db');
const db = new DatabaseSync(dbFile);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS documents (
    collection TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (collection, id)
  );
  CREATE INDEX IF NOT EXISTS idx_documents_collection ON documents(collection);

  CREATE TABLE IF NOT EXISTS auth_users (
    uid TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS counters (
    name TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  );
`);

console.log(`[tagledger] SQLite database: ${dbFile}`);

// ---------- helpers ----------
const nowMs = () => Date.now();

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function makeSalt() {
  return crypto.randomBytes(16).toString('hex');
}

function safeEqualHex(a, b) {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

// Firestore-like serverTimestamp sentinel sent by the client.
const SERVER_TS_OP = '__op';
const SERVER_TS_VALUE = 'serverTimestamp';

function materialize(value) {
  if (Array.isArray(value)) return value.map(materialize);
  if (value && typeof value === 'object') {
    if (value[SERVER_TS_OP] === SERVER_TS_VALUE) {
      const ms = nowMs();
      return {seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1e6};
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = materialize(v);
    return out;
  }
  return value;
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function findDangerousKey(value) {
  const stack = [value];
  while (stack.length) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object') continue;
    for (const [k, v] of Object.entries(cur)) {
      if (DANGEROUS_KEYS.has(k)) return k;
      if (v && typeof v === 'object') stack.push(v);
    }
  }
  return null;
}

const COLLECTION_RE = /^[a-z_][a-z0-9_]{0,63}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function checkCollectionId(collection, id) {
  if (typeof collection !== 'string' || !COLLECTION_RE.test(collection)) return 'Invalid collection name';
  if (id !== undefined && (typeof id !== 'string' || !ID_RE.test(id))) return 'Invalid document id';
  return null;
}

const ASSET_STATUSES = new Set(['available', 'assigned', 'in_transit', 'maintenance', 'retired', 'missing']);
const MOVEMENT_TYPES = new Set(['grn', 'issue', 'return', 'transfer', 'maintenance', 'audit', 'adjustment', 'retire']);

function isNum(v, min, max) {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

// Lightweight schema guard for the security-critical collections.
function validateData(collection, data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'data must be an object';
  if (JSON.stringify(data).length > 500000) return 'Document too large';
  const badKey = findDangerousKey(data);
  if (badKey) return `Forbidden key: ${badKey}`;

  if (collection === 'assets') {
    if ('quantity' in data && !isNum(data.quantity, 0, 100000)) return 'assets.quantity must be a number 0..100000';
    if ('status' in data && !ASSET_STATUSES.has(data.status)) return 'Invalid asset status';
    if ('assetTag' in data && (typeof data.assetTag !== 'string' || !/^[A-Z0-9-]{2,32}$/.test(data.assetTag)))
      return 'Invalid assetTag';
    if ('locationName' in data && (typeof data.locationName !== 'string' || data.locationName.length > 80))
      return 'Invalid locationName';
  }
  if (collection === 'movements') {
    if (!MOVEMENT_TYPES.has(data.type)) return 'Invalid movement type';
    if (!isNum(data.quantityDelta, -100000, 100000)) return 'Invalid movement quantityDelta';
  }
  if (collection === 'users') {
    if ('role' in data && !['staff', 'admin'].includes(data.role)) return 'Invalid user role';
    if ('email' in data && (typeof data.email !== 'string' || data.email.length > 160)) return 'Invalid email';
  }
  if (collection === 'admins') {
    if ('uid' in data && typeof data.uid !== 'string') return 'Invalid admin uid';
    if ('email' in data && typeof data.email !== 'string') return 'Invalid admin email';
  }
  if (collection === 'asset_financials') {
    if ('unitCost' in data && !isNum(data.unitCost, 0, 10000000)) return 'Invalid unitCost';
    if ('currency' in data && !['NPR', 'USD', 'EUR', 'GBP', 'SGD', 'INR'].includes(data.currency))
      return 'Invalid currency';
  }
  if (collection === 'locations') {
    if ('name' in data && (typeof data.name !== 'string' || data.name.length > 80)) return 'Invalid location name';
    if ('code' in data && (typeof data.code !== 'string' || !/^[A-Z0-9-]{2,16}$/.test(data.code)))
      return 'Invalid location code';
  }
  return null;
}

function getDocRow(collection, id) {
  const row = db.prepare('SELECT data FROM documents WHERE collection = ? AND id = ?').get(collection, id);
  return row ? JSON.parse(row.data) : null;
}

function listDocs(collection, limit) {
  const rows = limit
    ? db.prepare('SELECT id, data FROM documents WHERE collection = ? LIMIT ?').all(collection, limit)
    : db.prepare('SELECT id, data FROM documents WHERE collection = ?').all(collection);
  return rows.map((r) => ({id: r.id, data: JSON.parse(r.data)}));
}

function putDoc(collection, id, data) {
  db.prepare(
    `INSERT INTO documents (collection, id, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
  ).run(collection, id, JSON.stringify(data), nowMs());
}

function patchDoc(collection, id, patch) {
  const existing = getDocRow(collection, id);
  if (existing === null) {
    const err = new Error(`No document to update: ${collection}/${id}`);
    err.status = 404;
    throw err;
  }
  const merged = {...existing, ...materialize(patch)};
  putDoc(collection, id, merged);
  return merged;
}

function deleteDocRow(collection, id) {
  db.prepare('DELETE FROM documents WHERE collection = ? AND id = ?').run(collection, id);
}

// Atomic stock change inside the current transaction.
function applyStockOp(op) {
  const existing = getDocRow(op.collection, op.id);
  if (existing === null) {
    const err = new Error(`No document to update: ${op.collection}/${op.id}`);
    err.status = 404;
    throw err;
  }
  const delta = Number(op.delta);
  if (!Number.isFinite(delta)) throw new Error('stock delta must be a number');
  const min = Number.isFinite(Number(op.min)) ? Number(op.min) : 0;
  const max = Number.isFinite(Number(op.max)) ? Number(op.max) : 100000;
  const current = Number(existing.quantity) || 0;
  const next = Math.max(min, Math.min(max, Math.round((current + delta) * 1000) / 1000));
  putDoc(op.collection, op.id, {...existing, quantity: next});
  return next;
}

// ---------- SSE bus ----------
const sseClients = new Set();

function broadcast(event) {
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

// ---------- auth ----------
function createSession(uid) {
  const token = crypto.randomBytes(32).toString('hex');
  const created = nowMs();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(created);
  db.prepare('INSERT INTO sessions (token, uid, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    uid,
    created,
    created + SESSION_DAYS * 24 * 60 * 60 * 1000
  );
  return token;
}

function userForToken(token) {
  if (!token) return null;
  const row = db.prepare(
    `SELECT s.uid, s.expires_at, u.email FROM sessions s JOIN auth_users u ON u.uid = s.uid WHERE s.token = ?`
  ).get(token);
  if (!row) return null;
  if (row.expires_at < nowMs()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return {uid: row.uid, email: row.email};
}

function roleFor(uid, email) {
  if (email && email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) return 'admin';
  const row = db.prepare("SELECT 1 FROM documents WHERE collection = 'admins' AND id = ?").get(uid);
  return row ? 'admin' : 'staff';
}

function bearerToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7);
  if (typeof req.query.token === 'string') return req.query.token;
  return null;
}

function requireAuth(req, res, next) {
  const user = userForToken(bearerToken(req));
  if (!user) return res.status(401).json({error: 'Not authenticated'});
  req.user = {...user, role: roleFor(user.uid, user.email)};
  next();
}

function forbidden(message) {
  const err = new Error(message);
  err.status = 403;
  return err;
}

// Admin-only collections, same set the Firestore rules protected.
const ADMIN_ONLY_COLLECTIONS = new Set([
  'asset_financials',
  'quotes',
  'credit_ledger',
  'cashbook_entries',
  'fiscal_snapshots',
  'petty_cash',
  'bandwidth_costs',
  'distributor_credits',
  'cashier_shifts',
  'vendor_rfqs',
]);

// op: read | list | create | update | delete
function assertAllowed(user, collection, op, id, data) {
  const isAdmin = user.role === 'admin';

  if (ADMIN_ONLY_COLLECTIONS.has(collection)) {
    if (!isAdmin) throw forbidden(`Only admins can access ${collection}`);
    return;
  }

  if (collection === 'admins') {
    if (op === 'read' && id === user.uid) return;
    if (!isAdmin) throw forbidden('Only admins can access admin records');
    return;
  }

  if (collection === 'users') {
    if (op === 'read') {
      if (id === user.uid || isAdmin) return;
      throw forbidden('You can only read your own profile');
    }
    if (op === 'list') {
      if (!isAdmin) throw forbidden('Only admins can list users');
      return;
    }
    if (isAdmin) return;
    if (id !== user.uid) throw forbidden('You can only change your own profile');
    if (op === 'delete') throw forbidden('You cannot delete your profile');
    const patch = data || {};
    if ('rolePreset' in patch) throw forbidden('Only admins can change role presets');
    if ('role' in patch && patch.role !== 'staff') throw forbidden('Only admins can grant roles');
    if ('uid' in patch && patch.uid !== user.uid) throw forbidden('Cannot change your uid');
    if ('email' in patch && String(patch.email).toLowerCase() !== String(user.email).toLowerCase())
      throw forbidden('Cannot change your email');
    return;
  }

  if (collection === 'movements') {
    if (op === 'update' || op === 'delete') throw forbidden('Movement history is append-only');
    return;
  }

  if (collection === 'adjustment_requests' || collection === 'audit_sessions') {
    if ((op === 'update' || op === 'delete') && !isAdmin) throw forbidden('Only admins can modify this record');
    return;
  }

  if (collection === 'change_diffs') {
    if ((op === 'read' || op === 'list') && !isAdmin) throw forbidden('Only admins can read change diffs');
    return;
  }

  if (collection === 'tax_entities' && op !== 'read' && op !== 'list') {
    if (!isAdmin) throw forbidden('Only admins can change tax entities');
    return;
  }

  if (collection === 'meta' && op !== 'read' && op !== 'list') {
    if (!isAdmin) throw forbidden('Only admins can write meta records');
  }
}

function publicReadable(collection, method) {
  // Warranty lookup page is intentionally public, read-only, by code.
  return collection === 'public_warranty' && method === 'GET';
}

function validateCredentials(email, password) {
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Enter a valid email address.';
  }
  if (typeof password !== 'string' || password.length < 6) {
    return 'Password must be at least 6 characters.';
  }
  return null;
}

function registerUser(email, password, displayName) {
  const problem = validateCredentials(email, password);
  if (problem) {
    const err = new Error(problem);
    err.status = 400;
    throw err;
  }
  const existing = db.prepare('SELECT uid FROM auth_users WHERE email = ?').get(email);
  if (existing) {
    const err = new Error('An account with this email already exists.');
    err.status = 409;
    throw err;
  }
  const isFirst = db.prepare('SELECT COUNT(*) AS n FROM auth_users').get().n === 0;
  const isAdmin = isFirst || email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
  const uid = crypto.randomUUID();
  const salt = makeSalt();
  db.prepare('INSERT INTO auth_users (uid, email, password_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)').run(
    uid,
    email,
    hashPassword(password, salt),
    salt,
    nowMs()
  );

  const ts = {seconds: Math.floor(nowMs() / 1000), nanoseconds: 0};
  const profile = {
    uid,
    email,
    displayName: (displayName || email.split('@')[0]).slice(0, 100),
    photoURL: '',
    department: isAdmin ? 'IT Operations' : 'Field Support',
    role: isAdmin ? 'admin' : 'staff',
    createdAt: ts,
    updatedAt: ts,
  };
  putDoc('users', uid, profile);
  if (isAdmin) {
    putDoc('admins', uid, {uid, email, grantedBy: 'bootstrap', grantedAt: ts});
  }
  broadcast({collection: 'users', id: uid, type: 'set'});
  if (isAdmin) broadcast({collection: 'admins', id: uid, type: 'set'});
  return {uid, email, isAdmin};
}

// ---------- app ----------
const app = express();
app.use(express.json({limit: '10mb'}));

app.get('/api/health', (_req, res) => {
  res.json({ok: true, storage: 'sqlite', database: dbFile});
});

app.post('/api/auth/register', (req, res) => {
  try {
    const {email, password, displayName} = req.body || {};
    const user = registerUser(email, password, displayName);
    const token = createSession(user.uid);
    res.json({token, uid: user.uid, email: user.email, isAdmin: user.isAdmin});
  } catch (err) {
    res.status(err.status || 500).json({error: err.message});
  }
});

app.post('/api/auth/login', (req, res) => {
  const {email, password} = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({error: 'Email and password are required.'});
  }
  const row = db.prepare('SELECT uid, email, password_hash, salt FROM auth_users WHERE email = ?').get(email);
  if (!row || !safeEqualHex(row.password_hash, hashPassword(password, row.salt))) {
    return res.status(401).json({error: 'Wrong email or password.'});
  }
  const token = createSession(row.uid);
  res.json({token, uid: row.uid, email: row.email});
});

app.post('/api/auth/logout', (req, res) => {
  const token = bearerToken(req);
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.json({ok: true});
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({uid: req.user.uid, email: req.user.email, role: req.user.role});
});

// Gapless document numbers (RMA-2026-0001, INV-2026-0007, ...).
app.post('/api/counters/:name', requireAuth, (req, res) => {
  const name = String(req.params.name || '').toUpperCase();
  if (!/^[A-Z0-9_]{1,16}$/.test(name)) return res.status(400).json({error: 'Invalid counter name'});
  const row = db
    .prepare(
      `INSERT INTO counters (name, value) VALUES (?, 1)
       ON CONFLICT(name) DO UPDATE SET value = value + 1
       RETURNING value`
    )
    .get(name);
  res.json({name, value: row.value});
});

// Real-time stream (token via query string, EventSource cannot send headers).
app.get('/api/events', (req, res) => {
  const user = userForToken(bearerToken(req));
  if (!user) return res.status(401).end();
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write(`data: ${JSON.stringify({type: 'hello'})}\n\n`);
  sseClients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(': keep-alive\n\n');
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 25000);
  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

// Collection list.
app.get('/api/data/:collection', (req, res, next) => {
  const {collection} = req.params;
  const bad = checkCollectionId(collection);
  if (bad) return res.status(400).json({error: bad});
  try {
    if (!publicReadable(collection, 'GET')) {
      const user = userForToken(bearerToken(req));
      if (!user) return res.status(401).json({error: 'Not authenticated'});
      assertAllowed({...user, role: roleFor(user.uid, user.email)}, collection, 'list');
    }
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    let docs = listDocs(collection, Number.isFinite(limit) && limit > 0 ? limit : undefined);
    // Mirror the rules: staff only see their own adjustment requests.
    if (collection === 'adjustment_requests') {
      const user = userForToken(bearerToken(req));
      if (user && roleFor(user.uid, user.email) !== 'admin') {
        docs = docs.filter((d) => d.data.requestedBy === user.uid);
      }
    }
    res.json({docs});
  } catch (err) {
    if (err.status) return res.status(err.status).json({error: err.message});
    next(err);
  }
});

// Single document read.
app.get('/api/data/:collection/:id', (req, res) => {
  const {collection, id} = req.params;
  const bad = checkCollectionId(collection, id);
  if (bad) return res.status(400).json({error: bad});
  try {
    if (!publicReadable(collection, 'GET')) {
      const user = userForToken(bearerToken(req));
      if (!user) return res.status(401).json({error: 'Not authenticated'});
      assertAllowed({...user, role: roleFor(user.uid, user.email)}, collection, 'read', id);
    }
    const data = getDocRow(collection, id);
    if (data === null) return res.status(404).json({error: 'Not found'});
    res.json({id, data});
  } catch (err) {
    if (err.status) return res.status(err.status).json({error: err.message});
    res.status(500).json({error: err.message});
  }
});

// Create / overwrite document.
app.post('/api/data/:collection', requireAuth, (req, res) => {
  const {collection} = req.params;
  const {id, data} = req.body || {};
  const bad = checkCollectionId(collection, id);
  if (bad) return res.status(400).json({error: bad});
  try {
    assertAllowed(req.user, collection, 'create', id, data);
    const invalid = validateData(collection, data);
    if (invalid) return res.status(400).json({error: invalid});
    putDoc(collection, id, materialize(data));
    broadcast({collection, id, type: 'set'});
    if (collection === 'assets') void pushToErp(erpEventForAsset('asset.created', id, getDocRow(collection, id)));
    res.json({ok: true});
  } catch (err) {
    res.status(err.status || 500).json({error: err.message});
  }
});

// Merge update.
app.patch('/api/data/:collection/:id', requireAuth, (req, res) => {
  const {collection, id} = req.params;
  const bad = checkCollectionId(collection, id);
  if (bad) return res.status(400).json({error: bad});
  try {
    const patch = req.body?.data || {};
    assertAllowed(req.user, collection, 'update', id, patch);
    const invalid = validateData(collection, patch);
    if (invalid) return res.status(400).json({error: invalid});
    patchDoc(collection, id, patch);
    broadcast({collection, id, type: 'update'});
    if (collection === 'assets') void pushToErp(erpEventForAsset('asset.updated', id, getDocRow(collection, id)));
    res.json({ok: true});
  } catch (err) {
    res.status(err.status || 500).json({error: err.message});
  }
});

app.delete('/api/data/:collection/:id', requireAuth, (req, res) => {
  const {collection, id} = req.params;
  const bad = checkCollectionId(collection, id);
  if (bad) return res.status(400).json({error: bad});
  try {
    assertAllowed(req.user, collection, 'delete', id);
    deleteDocRow(collection, id);
    broadcast({collection, id, type: 'delete'});
    if (collection === 'assets') void pushToErp(erpEventForAsset('asset.deleted', id, null));
    res.json({ok: true});
  } catch (err) {
    res.status(err.status || 500).json({error: err.message});
  }
});

// Atomic batch write. Ops: set | update | delete | stock.
app.post('/api/batch', requireAuth, (req, res) => {
  const ops = Array.isArray(req.body?.ops) ? req.body.ops : null;
  if (!ops) return res.status(400).json({error: 'ops array is required'});
  try {
    db.exec('BEGIN IMMEDIATE');
    for (const op of ops) {
      const {type, collection, id} = op;
      const bad = checkCollectionId(collection, id);
      if (bad) throw new Error(bad);
      const policyOp = type === 'delete' ? 'delete' : type === 'stock' ? 'update' : type === 'update' ? 'update' : 'create';
      assertAllowed(req.user, collection, policyOp, id, op.data);
      if (type !== 'delete' && type !== 'stock') {
        const invalid = validateData(collection, op.data || {});
        if (invalid) throw new Error(invalid);
      }
      if (type === 'set') putDoc(collection, id, materialize(op.data || {}));
      else if (type === 'update') patchDoc(collection, id, op.data || {});
      else if (type === 'delete') deleteDocRow(collection, id);
      else if (type === 'stock') applyStockOp(op);
      else throw new Error(`Unknown batch op: ${type}`);
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // no open transaction
    }
    return res.status(err.status || 400).json({error: err.message});
  }
  for (const op of ops) {
    broadcast({collection: op.collection, id: op.id, type: op.type});
    if (op.collection === 'assets') {
      const deleted = op.type === 'delete';
      void pushToErp(erpEventForAsset(deleted ? 'asset.deleted' : 'asset.updated', op.id, deleted ? null : getDocRow('assets', op.id)));
    }
  }
  res.json({ok: true});
});

// ---------- ERP bridge ----------
// Lets an external ERP resolve a scanned QR code (TLG:<ASSET_TAG>), asset tag,
// serial, MAC or GPON SN to the full asset record. Auth: X-Api-Key
// (TAGLEDGER_ERP_KEY env) or a normal session token. CORS is open so a browser
// based ERP on another origin can call it.
const ERP_KEY = process.env.TAGLEDGER_ERP_KEY || '';
const ERP_WEBHOOK = process.env.TAGLEDGER_ERP_WEBHOOK || '';

function erpAuthorized(req) {
  const provided = req.headers['x-api-key'];
  if (ERP_KEY && provided === ERP_KEY) return true;
  return Boolean(userForToken(bearerToken(req)));
}

// Push asset changes to the ERP automatically when a webhook is configured.
async function pushToErp(event) {
  if (!ERP_WEBHOOK) return;
  const payload = JSON.stringify({source: 'tagledger', sentAt: new Date().toISOString(), ...event});
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(ERP_WEBHOOK, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: payload,
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) return;
    } catch {
      // retry below
    }
    await new Promise((r) => setTimeout(r, attempt * 1000));
  }
  console.error(`[tagledger] ERP webhook failed for ${event.type} ${event.asset?.id || event.assetId || ''}`);
}

function erpEventForAsset(type, id, data) {
  if (!ERP_WEBHOOK) return null;
  return {type, assetId: id, asset: data ? {id, ...data} : null};
}

app.use('/api/erp', (req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type, X-Api-Key, Authorization');
  res.header('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/api/erp/lookup/:code', (req, res) => {
  const isErp = Boolean(ERP_KEY) && req.headers['x-api-key'] === ERP_KEY;
  if (!erpAuthorized(req)) {
    return res.status(401).json({error: 'Provide X-Api-Key or a session token'});
  }

  const raw = String(req.params.code || '').trim();
  const upper = raw.toUpperCase();
  const tag = upper.startsWith('TLG:') ? upper.slice(4).trim() : upper;
  const field = (v) => String(v || '').toUpperCase();

  const match = listDocs('assets').find(({id, data}) => {
    return (
      id.toUpperCase() === upper ||
      field(data.assetTag) === tag ||
      field(data.qrPayload) === upper ||
      field(data.serialNumber) === upper ||
      field(data.secondarySerial) === upper ||
      field(data.macAddress) === upper ||
      field(data.gponSn) === upper
    );
  });
  if (!match) return res.status(404).json({error: 'No asset matches that code'});

  const recentMovements = listDocs('movements')
    .filter((m) => m.data.assetId === match.id)
    .sort((a, b) => (b.data.createdAt?.seconds || 0) - (a.data.createdAt?.seconds || 0))
    .slice(0, 10)
    .map((m) => ({id: m.id, ...m.data}));

  res.json({
    asset: {id: match.id, ...match.data},
    // Financials are only exposed to the trusted ERP key, never to staff sessions.
    financial: isErp ? getDocRow('asset_financials', match.id) : null,
    recentMovements,
    fetchedAt: new Date().toISOString(),
  });
});

// Bulk export for the ERP's initial import / reconciliation.
app.get('/api/erp/export', (req, res) => {
  const isErp = Boolean(ERP_KEY) && req.headers['x-api-key'] === ERP_KEY;
  if (!erpAuthorized(req)) {
    return res.status(401).json({error: 'Provide X-Api-Key or a session token'});
  }
  res.json({
    assets: listDocs('assets').map((d) => ({id: d.id, ...d.data})),
    locations: listDocs('locations').map((d) => ({id: d.id, ...d.data})),
    financials: isErp
      ? Object.fromEntries(listDocs('asset_financials').map((d) => [d.id, d.data]))
      : null,
    exportedAt: new Date().toISOString(),
  });
});

// Serve the built app when dist/ exists (npm run build && npm start).
const distDir = path.join(ROOT, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

app.use((err, _req, res, _next) => {
  console.error('[tagledger] server error:', err);
  res.status(500).json({error: err.message || 'Internal error'});
});

// Serve over HTTPS when a certificate exists (needed for phones: PWA install
// and camera access require a secure context). Create one with `npm run cert`.
const certDir = path.join(DATA_DIR, 'certs');
const tlsKey = path.join(certDir, 'key.pem');
const tlsCert = path.join(certDir, 'cert.pem');
const tlsOptions =
  fs.existsSync(tlsKey) && fs.existsSync(tlsCert)
    ? {key: fs.readFileSync(tlsKey), cert: fs.readFileSync(tlsCert)}
    : null;
const protocol = tlsOptions ? 'https' : 'http';

if (tlsOptions) {
  https.createServer(tlsOptions, app).listen(PORT, () => {
    console.log(`[tagledger] API listening on ${protocol}://localhost:${PORT}`);
  });
} else {
  app.listen(PORT, () => {
    console.log(`[tagledger] API listening on ${protocol}://localhost:${PORT}`);
  });
}
