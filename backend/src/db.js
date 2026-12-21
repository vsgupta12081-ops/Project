require('dotenv').config();
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DATABASE_URL = (process.env.DATABASE_URL || '').trim();

// Safe, secret-free description of the configured Postgres target
let pgInfo = null;
let lastPgError = null;
if (DATABASE_URL) {
  try {
    const cs = require('pg-connection-string').parse(DATABASE_URL);
    const mask = (s) => {
      if (!s) return '***';
      const dot = s.indexOf('.');
      if (dot > 0) { // e.g. postgres.<ref> -> postgres.abc…wxyz
        const head = s.slice(0, dot + 1), tail = s.slice(dot + 1);
        return tail.length > 8 ? `${head}${tail.slice(0, 4)}…${tail.slice(-4)}` : `${head}***`;
      }
      return s.length > 12 ? `${s.slice(0, 8)}…${s.slice(-4)}` : '***';
    };
    pgInfo = {
      user_masked: mask(cs.user),
      host: cs.host,
      port: cs.port,
      database: cs.database,
    };
  } catch (e) {
    pgInfo = { parse_error: shortReasonSafe(e) };
  }
}
function shortReasonSafe(e) { return String(e && e.message || e).slice(0, 120); }

// ---------------------------------------------------------------- SQLite --
function sqliteSchema(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT DEFAULT 'user',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS pipelines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  source TEXT DEFAULT 'simulator',
  status TEXT DEFAULT 'stopped',
  records_processed INTEGER DEFAULT 0,
  records_quarantined INTEGER DEFAULT 0,
  last_error TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS incidents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pipeline_id INTEGER,
  type TEXT NOT NULL,
  severity TEXT DEFAULT 'warning',
  title TEXT NOT NULL,
  detail TEXT,
  status TEXT DEFAULT 'open',
  created_at TEXT DEFAULT (datetime('now')),
  resolved_at TEXT
);
CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  description TEXT NOT NULL,
  payload TEXT DEFAULT '{}',
  status TEXT DEFAULT 'pending',
  created_at TEXT DEFAULT (datetime('now')),
  decided_at TEXT
);
CREATE TABLE IF NOT EXISTS quarantine (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pipeline_id INTEGER,
  reason TEXT,
  raw TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  actor TEXT DEFAULT 'system',
  detail TEXT,
  result TEXT DEFAULT 'ok',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  message TEXT,
  level TEXT DEFAULT 'info',
  read INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  key TEXT UNIQUE NOT NULL,
  label TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  filename TEXT,
  rows INTEGER DEFAULT 0,
  cols INTEGER DEFAULT 0,
  quality INTEGER,
  meta TEXT DEFAULT '{}',
  payload TEXT,
  status TEXT DEFAULT 'active',
  created_at TEXT DEFAULT (datetime('now'))
);
`);
  // tag derived rows with their source (nullable for legacy/global rows)
  for (const t of ['incidents', 'quarantine', 'approvals', 'alerts', 'audit_log']) {
    try { db.exec(`ALTER TABLE ${t} ADD COLUMN source_id INTEGER`); } catch {}
  }
  for (const col of ['login_count INTEGER DEFAULT 0', 'last_login_at TEXT']) {
    try { db.exec(`ALTER TABLE users ADD COLUMN ${col}`); } catch {}
  }
}

function makeSqlite(file) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  sqliteSchema(db);
  return {
    prepare: (sql) => db.prepare(sql),
    exec: (sql) => db.exec(sql),
    engine: 'sqlite',
    persistent: file !== ':memory:',
    ping: () => db.prepare('SELECT 1').get(),
  };
}

// ------------------------------------------------------------------ state --
// `active` is swapped atomically between stores; all call sites go through
// api.prepare/api.exec so a Postgres recovery needs no code changes.
let active = null;
let degradedReason = null;

const api = {
  prepare: (sql) => active.prepare(sql),
  exec: (sql) => active.exec(sql),
  ping: () => active.ping(),
  get engine() { return degradedReason ? 'degraded' : active.engine; },
  get persistent() { return !degradedReason && active.persistent; },
  get degraded() { return degradedReason; },
  get degradedReason() { return degradedReason; },
  get pgInfo() { return pgInfo; },
  get lastPgError() { return lastPgError; },
};

// ----------------------------------------------------------------- PG side --
const PG_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT DEFAULT 'user',
  login_count INTEGER DEFAULT 0,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS pipelines (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,
  source TEXT DEFAULT 'simulator',
  status TEXT DEFAULT 'stopped',
  records_processed INTEGER DEFAULT 0,
  records_quarantined INTEGER DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS incidents (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  pipeline_id BIGINT,
  type TEXT NOT NULL,
  severity TEXT DEFAULT 'warning',
  title TEXT NOT NULL,
  detail TEXT,
  status TEXT DEFAULT 'open',
  source_id BIGINT,
  created_at TIMESTAMPTZ DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS approvals (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  action TEXT NOT NULL,
  description TEXT NOT NULL,
  payload TEXT DEFAULT '{}',
  status TEXT DEFAULT 'pending',
  source_id BIGINT,
  created_at TIMESTAMPTZ DEFAULT now(),
  decided_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS quarantine (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  pipeline_id BIGINT,
  reason TEXT,
  raw TEXT,
  source_id BIGINT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_log (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  action TEXT NOT NULL,
  actor TEXT DEFAULT 'system',
  detail TEXT,
  result TEXT DEFAULT 'ok',
  source_id BIGINT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS alerts (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT,
  level TEXT DEFAULT 'info',
  read INTEGER DEFAULT 0,
  source_id BIGINT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS api_keys (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT,
  key TEXT UNIQUE NOT NULL,
  label TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sources (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  filename TEXT,
  rows INTEGER DEFAULT 0,
  cols INTEGER DEFAULT 0,
  quality INTEGER,
  meta TEXT DEFAULT '{}',
  payload TEXT,
  status TEXT DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT now()
);
`;

let pgBridge = null;   // { port1, flag, worker } once connected
let pgStarting = false;
let pgNextId = 1;

function drain(port) {
  const out = [];
  for (;;) { const m = require('worker_threads').receiveMessageOnPort(port); if (!m) break; out.push(m.message); }
  return out;
}

function pgQuery(sql, params) {
  if (!pgBridge) throw new Error('Postgres not connected');
  const { port1, flag, worker } = pgBridge;
  const id = pgNextId++;
  port1.postMessage({ id, sql, params });
  const deadline = Date.now() + 30000;
  for (;;) {
    Atomics.wait(flag, 0, 0, Math.max(1, deadline - Date.now()));
    const m = drain(port1).find(x => x && x.type === 'result' && x.id === id);
    Atomics.store(flag, 0, 0);
    if (m) {
      if (!m.ok) throw new Error(m.error);
      return m;
    }
    if (Date.now() > deadline) throw new Error('Database query timeout');
  }
}

const pgStmt = (sql) => ({
  get: (...p) => pgQuery(sql, p).rows[0],
  all: (...p) => pgQuery(sql, p).rows,
  run: (...p) => {
    const r = pgQuery(sql, p);
    return { changes: r.rowCount ?? 0, lastInsertRowid: r.rows && r.rows[0] ? r.rows[0].id : undefined };
  },
});
const pgExec = (sql) => { for (const c of sql.split(';').map(s => s.trim()).filter(Boolean)) pgQuery(c, []); };

function shortReason(e) {
  return String(e && e.message || e).replace(/[^\x20-\x7E]/g, '').slice(0, 120);
}

function launchPg(onDone) {
  if (pgStarting || pgBridge) return;
  pgStarting = true;
  const { Worker, MessageChannel } = require('worker_threads');
  const { port1, port2 } = new MessageChannel();
  const sab = new SharedArrayBuffer(8);
  const flag = new Int32Array(sab);
  const worker = new Worker(path.join(__dirname, 'db-pg-worker.js'), {
    workerData: { databaseUrl: DATABASE_URL, sab, port: port2 },
    transferList: [port2],
  });
  worker.unref?.();

  // async readiness poll (non-blocking so the server keeps serving)
  const started = Date.now();
  const poll = setInterval(() => {
    const msgs = drain(port1);
    const fatal = msgs.find(m => m && m.type === 'fatal');
    const ready = msgs.some(m => m && m.type === 'ready');
    if (fatal || Date.now() - started > 45000) {
      clearInterval(poll);
      worker.terminate();
      pgStarting = false;
      onDone(new Error(fatal ? fatal.error : 'connection timed out'));
      return;
    }
    if (ready) {
      clearInterval(poll);
      pgBridge = { port1, flag, worker };
      pgStarting = false;
      try {
        pgExec(PG_SCHEMA);
        active = { prepare: pgStmt, exec: pgExec, engine: 'postgres', persistent: true, ping: () => pgQuery('SELECT 1', []) };
        degradedReason = null;
        lastPgError = null;
        console.log('Database: connected to Postgres');
        onDone(null);
      } catch (e) {
        worker.terminate();
        pgBridge = null;
        onDone(e);
      }
    }
  }, 200);
  poll.unref?.();
}

// -------------------------------------------------------------------- boot --
if (DATABASE_URL) {
  // start immediately in temporary in-memory mode; Postgres connects in the
  // background and hot-swaps `active` when ready (retries every 30s on failure)
  active = makeSqlite(':memory:');
  degradedReason = 'connecting…';
  const tryPg = () => launchPg((err) => {
    if (err) {
      lastPgError = shortReason(err);
      degradedReason = lastPgError;
      console.warn(`Database: Postgres unavailable (${degradedReason}) — running in temporary mode, retrying in 30s`);
      setTimeout(tryPg, 30000).unref?.();
    }
  });
  tryPg();
} else {
  active = makeSqlite(path.join(DATA_DIR, 'datarescue.db'));
}

module.exports = api;
