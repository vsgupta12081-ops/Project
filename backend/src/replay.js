// Replays an uploaded file's rows through the live ingest pipeline
// (~5 rows/sec base, speeds 1x/5x/20x), looping at end of file.
// Runs only while the Live Monitoring page polls its status (idle auto-stop).
const sources = require('./sources');
const { ingestEvents } = require('./ingest');
const events = require('./events');

const BASE_RPS = 5;
const TICK_MS = 200;
const IDLE_STOP_MS = 60000;
const MAX_LATEST = 100;
const MAX_COLS_IN_EVENT = 50;

const runs = new Map(); // sourceId -> run state

function loadRows(sid) {
  const s = sources.getSource(sid);
  const pay = s && sources.payloadOf(s);
  if (!pay) return null;
  const rows = pay.cleaned || pay.data || [];
  const headers = pay.headers || [];
  const numCols = (pay.columns || []).filter(c => c.type === 'number').map(c => c.index);
  return { rows, headers, numCols, name: s.name, total: pay.rows ?? rows.length };
}

function start(sid, userId) {
  const data = loadRows(sid);
  if (!data || !data.rows.length) throw new Error('no rows to replay');
  stop(sid);
  const run = {
    sid, userId, data,
    idx: 0, speed: 5, paused: false,
    rowsSent: 0, badRows: 0, loops: 0,
    startedAt: Date.now(), lastActivity: Date.now(),
    latest: [], seen: new Set(),
    timer: null,
  };
  run.timer = setInterval(() => tick(run), TICK_MS);
  runs.set(sid, run);
  return status(sid);
}

function tick(run) {
  run.lastActivity = Date.now();
  if (run.paused) return;
  const batch = [];
  const n = Math.max(1, Math.round((BASE_RPS * run.speed) * (TICK_MS / 1000)));
  const t0 = Date.now();
  for (let k = 0; k < n && run.idx < run.data.rows.length; k++) {
    const i = run.idx;
    const row = run.data.rows[run.idx];
    run.idx++;
    if (run.idx >= run.data.rows.length) { run.idx = 0; run.loops++; run.seen.clear(); }

    // lightweight per-row checks (same categories as live ingest)
    const problems = [];
    const key = JSON.stringify(row);
    if (run.seen.has(key)) problems.push('duplicate'); else run.seen.add(key);
    for (const ci of run.data.numCols) {
      const v = row[ci];
      if (v !== '' && v != null && isNaN(Number(v))) { problems.push('invalid_value'); break; }
    }
    const empty = row.filter(v => String(v ?? '').trim() === '').length;
    if (row.length && empty / row.length > 0.6) problems.push('missing_values');

    const ev = {
      id: `replay-${run.loops}-${i}`,
      v: row.slice(0, MAX_COLS_IN_EVENT),
      ...(problems.length ? { problems } : {}),
    };
    batch.push({ ev, problems, row });
    run.rowsSent++;
    if (problems.length) run.badRows++;
    run.latest.unshift({ i, cells: row.slice(0, MAX_COLS_IN_EVENT).map(v => String(v ?? '').slice(0, 24)), problems, t: Date.now() });
    if (run.latest.length > MAX_LATEST) run.latest.length = MAX_LATEST;
  }
  if (!batch.length) return;

  // feed through the same pipeline as /api/ingest (works in demo + full mode)
  try {
    ingestEvents({
      userId: run.userId, pipeline: `replay:${run.data.name}`, sourceId: run.sid,
      list: batch.map(b => b.ev), actor: 'replay',
    });
  } catch { /* source deleted mid-run */ }

  const latency = Date.now() - t0;
  events.publish('metrics', {
    processed: run.rowsSent, quarantined: run.badRows, duplicates: 0, bad: run.badRows,
    latencyMs: latency, pipeline: `Replay: ${run.data.name}`,
  });
  events.publish('replay', publicStatus(run));
}

function status(sid) {
  const run = runs.get(sid);
  if (!run) return { active: false };
  run.lastActivity = Date.now();
  return publicStatus(run);
}

function publicStatus(run) {
  return {
    active: true, paused: run.paused, speed: run.speed,
    rowsSent: run.rowsSent, badRows: run.badRows, loops: run.loops,
    totalRows: run.data.total, rps: BASE_RPS * run.speed,
    headers: run.data.headers.slice(0, 50),
    latest: run.latest.slice(0, 30),
    uptimeSec: Math.round((Date.now() - run.startedAt) / 1000),
  };
}

function control(sid, action, speed) {
  if (action === 'start' || action === 'restart') return start(sid, runs.get(sid)?.userId);
  const run = runs.get(sid);
  if (!run) return { active: false };
  if (action === 'pause') run.paused = true;
  else if (action === 'resume') run.paused = false;
  else if (action === 'stop') { stop(sid); return { active: false }; }
  else if (action === 'speed' && [1, 5, 20].includes(+speed)) run.speed = +speed;
  return status(sid);
}

function stop(sid) {
  const run = runs.get(sid);
  if (run?.timer) clearInterval(run.timer);
  runs.delete(sid);
}

function stopAll(sid) { stop(sid); }

// auto-stop replays nobody is watching (status polls count as activity)
setInterval(() => {
  for (const [sid, run] of runs) {
    if (Date.now() - run.lastActivity > IDLE_STOP_MS) stop(sid);
  }
}, 15000).unref();

module.exports = { start, status, control, stop, stopAll };
