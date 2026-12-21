// Worker thread: owns the single pg connection and executes queries for the
// main thread synchronously (main thread blocks on Atomics until we reply).
// DATABASE_URL arrives via workerData — never logged.
const { workerData } = require('worker_threads');
const port = workerData.port;
const { Client } = require('pg');

const url = workerData.databaseUrl;
const flag = new Int32Array(workerData.sab);
const notify = () => { Atomics.store(flag, 0, 1); Atomics.notify(flag, 0, 1); };

// SSL for hosted Postgres (Neon etc.); off for localhost unless sslmode=require
const wantsSsl = /sslmode=(require|verify-ca|verify-full)/.test(url) ||
  (!/sslmode=disable/.test(url) && !/localhost|127\.0\.0\.1/.test(url));
const client = new Client({ connectionString: url, ssl: wantsSsl ? { rejectUnauthorized: false } : false });

// SQLite-isms used across the codebase -> Postgres equivalents
function translate(sql) {
  let s = sql;
  // strftime('%H:00', col) -> to_char(col, 'HH24:00')
  s = s.replace(/strftime\('%H:00',\s*([a-zA-Z_][\w.]*)\)/g, "to_char($1, 'HH24:00')");
  // datetime('now','-N unit') -> now() - interval 'N unit'
  s = s.replace(/datetime\('now',\s*'([+-]?\d+)\s+(minutes?|hours?|days?|seconds?)'\)/gi,
    (m, n, u) => {
      const neg = n.startsWith('-');
      const num = n.replace(/^[+-]/, '');
      return `now() ${neg ? '-' : '+'} interval '${num} ${u}'`;
    });
  s = s.replace(/datetime\('now'\)/gi, 'now()');
  // json_extract(col, '$.path') -> (col::jsonb #>> '{path}')
  s = s.replace(/json_extract\((\w+),\s*'\$\.([\w.]+)'\)/g, (m, col, p) => `(${col}::jsonb #>> '{${p.replace(/\./g, ',')}}')`);
  // ? placeholders -> $1..$n (SQL text contains no literal '?' in this codebase)
  let i = 0;
  s = s.replace(/\?/g, () => `$${++i}`);
  return s;
}

const INT8 = 20;   // bigint
const NUMERIC = 1700; // numeric (SUM/AVG results)

async function runQuery({ sql, params, wantRows }) {
  const text = translate(sql);
  let isInsert = /^\s*insert/i.test(text) && !/returning/i.test(text);
  try {
    const res = await client.query(isInsert ? `${text} RETURNING id` : text, params || []);
    let rows = res.rows || [];
    // coerce int8 (COUNT(*), BIGINT ids) strings -> numbers
    if (res.fields && res.fields.some(f => f.dataTypeID === INT8 || f.dataTypeID === NUMERIC)) {
      const nums = {};
      for (const f of res.fields) nums[f.name] = f.dataTypeID === INT8 || f.dataTypeID === NUMERIC;
      rows = rows.map(r => {
        const o = {};
        for (const k of Object.keys(r)) {
          const v = r[k];
          o[k] = nums[k] && typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
        }
        return o;
      });
    }
    return { rows, rowCount: res.rowCount };
  } catch (e) {
    if (isInsert) {
      // table without an `id` column or RETURNING unsupported -> retry plain
      const res = await client.query(text, params || []);
      return { rows: res.rows || [], rowCount: res.rowCount };
    }
    throw e;
  }
}

(async () => {
  try {
    await client.connect();
  } catch (e) {
    // surface the real pg error (never includes the password)
    const detail = e && e.errors && e.errors[0] ? e.errors[0].message : (e && e.message || e);
    port.postMessage({ type: 'fatal', error: String(detail).slice(0, 200) });
    notify();
    return;
  }
  port.postMessage({ type: 'ready' });
  notify();
  port.on('message', async (msg) => {
    try {
      const { sql, params } = msg;
      const res = await runQuery({ sql, params });
      port.postMessage({ type: 'result', id: msg.id, ok: true, rows: res.rows, rowCount: res.rowCount });
    } catch (e) {
      port.postMessage({ type: 'result', id: msg.id, ok: false, error: String(e && e.message || e) });
    }
    notify();
  });
})();
