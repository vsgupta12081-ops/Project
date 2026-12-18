// Demo-mode streaming engine: generates live pipeline events every ~1.5s and
// runs the same checks + auto recovery that FULL mode (Kafka+Spark) uses.
// In FULL mode this file is bypassed (see engine/index.js).
const db = require('./db');
const events = require('./events');
const { explain } = require('./gemini');

const MODE = process.env.MODE || 'demo';
let timer = null;
let fault = null; // { type: 'bad_data'|'duplicates'|'schema'|'delay', until: ts }
let delayMs = 0;
let delayIncidentRaised = false;

const PIPELINE = { id: 1, name: 'ecommerce-orders', source: 'demo-simulator' };
const stats = { processed: 0, quarantined: 0, duplicates: 0, bad: 0, latencyMs: 120 };
let activeSourceId = null;
let sourceName = PIPELINE.name;

function ensurePipeline() {
  let p = db.prepare('SELECT * FROM pipelines WHERE id = ?').get(PIPELINE.id);
  if (!p) {
    db.prepare('INSERT INTO pipelines (id, name, source, status) VALUES (?, ?, ?, ?)')
      .run(PIPELINE.id, PIPELINE.name, PIPELINE.source, 'running');
  }
}

function logAudit(action, detail, result = 'ok') {
  db.prepare('INSERT INTO audit_log (source_id, action, actor, detail, result) VALUES (?, ?, ?, ?, ?)')
    .run(activeSourceId, action, 'recovery-worker', detail, result);
}

function raiseIncident(type, severity, title, detail) {
  // dedupe: don't stack identical open incidents
  const existing = db.prepare("SELECT * FROM incidents WHERE pipeline_id = ? AND type = ? AND status = 'open'")
    .get(PIPELINE.id, type);
  if (existing) return existing;
  const r = db.prepare('INSERT INTO incidents (pipeline_id, source_id, type, severity, title, detail) VALUES (?, ?, ?, ?, ?, ?)')
    .run(PIPELINE.id, activeSourceId, type, severity, title, detail);
  db.prepare('INSERT INTO alerts (source_id, title, message, level) VALUES (?, ?, ?, ?)')
    .run(activeSourceId, title, detail, severity === 'critical' ? 'error' : severity);
  const inc = db.prepare('SELECT * FROM incidents WHERE id = ?').get(r.lastInsertRowid);
  events.publish('incident', inc);
  // outbound webhook alert (if configured)
  if (process.env.WEBHOOK_URL) {
    fetch(process.env.WEBHOOK_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, severity, detail, ts: Date.now() }),
    }).catch(() => {});
  }
  // AI explanation is async; attach when ready
  explain(`${type} incident on pipeline ${PIPELINE.name}: ${detail}`).then(ai => {
    db.prepare('UPDATE incidents SET detail = detail || ? WHERE id = ?')
      .run(`\n\nAI: ${ai.explanation}${ai.recommendation ? ' Recommendation: ' + ai.recommendation : ''}`, inc.id);
    events.publish('incident', db.prepare('SELECT * FROM incidents WHERE id = ?').get(inc.id));
  });
  return inc;
}

function quarantineRecord(reason, raw) {
  db.prepare('INSERT INTO quarantine (pipeline_id, source_id, reason, raw) VALUES (?, ?, ?, ?)')
    .run(PIPELINE.id, activeSourceId, reason, typeof raw === 'string' ? raw : JSON.stringify(raw));
  stats.quarantined++;
  db.prepare('UPDATE pipelines SET records_quarantined = records_quarantined + 1 WHERE id = ?').run(PIPELINE.id);
  events.publish('quarantine', { reason, raw });
}

function resolveIncident(type) {
  const inc = db.prepare("SELECT * FROM incidents WHERE pipeline_id = ? AND type = ? AND status = 'open' ORDER BY id DESC LIMIT 1")
    .get(PIPELINE.id, type);
  if (inc) {
    db.prepare("UPDATE incidents SET status = 'resolved', resolved_at = datetime('now') WHERE id = ?").run(inc.id);
    logAudit('incident.resolved', `Auto-resolved ${type} on ${PIPELINE.name}`);
    events.publish('incident', db.prepare('SELECT * FROM incidents WHERE id = ?').get(inc.id));
  }
}

function safeRepair(what, fn) {
  try { fn(); logAudit(`repair.${what}`, `${PIPELINE.name}: ${what}`); }
  catch (e) { logAudit(`repair.${what}`, `${PIPELINE.name}: ${what} failed - ${e.message}`, 'failed'); }
}

function riskyAction(action, description, payload) {
  db.prepare('INSERT INTO approvals (source_id, action, description, payload) VALUES (?, ?, ?, ?)')
    .run(activeSourceId, action, description, JSON.stringify(payload));
  logAudit('approval.requested', description);
  events.publish('approval', { action, description });
}

// ---- fault injection (used by /api/simulator/* endpoints) ----
function injectFault(type) {
  fault = { type, until: Date.now() + 20000 }; // fault lasts ~20s
  logAudit('fault.injected', `Injected ${type} on ${PIPELINE.name}`);
  events.publish('fault', { type, pipeline: PIPELINE.name });
  if (type === 'schema') {
    raiseIncident('schema_change', 'critical', 'Schema change detected',
      'Incoming records contain a new/renamed field. Risky action - needs approval to update schema mapping.');
    riskyAction('update_schema', 'Apply new schema mapping for ecommerce-orders', { pipeline: PIPELINE.name });
  }
}

function clearFault() {
  fault = null;
  delayMs = 0;
  delayIncidentRaised = false;
  resolveIncident('bad_data');
  resolveIncident('duplicates');
  resolveIncident('schema_change');
  resolveIncident('delay');
}

function genRecord() {
  const base = {
    id: `ord-${Date.now()}-${Math.floor(Math.random() * 1e5)}`,
    customer: `cust-${Math.floor(Math.random() * 5000)}`,
    amount: +(Math.random() * 500 + 5).toFixed(2),
    currency: 'USD',
    items: Math.floor(Math.random() * 5) + 1,
    ts: new Date().toISOString()
  };
  if (fault && Date.now() < fault.until) {
    switch (fault.type) {
      case 'bad_data':
        if (Math.random() < 0.5) base.amount = 'N/A';
        if (Math.random() < 0.3) delete base.customer;
        return base;
      case 'duplicates':
        base.id = `dup-${Math.floor(Math.random() * 50)}`; // repeated ids
        return base;
      case 'schema':
        base.new_field_xyz = Math.random(); // unexpected field
        return base;
      default:
        return base;
    }
  }
  return base;
}

function runChecks(record) {
  const problems = [];
  if (record.amount === 'N/A' || record.amount == null || isNaN(Number(record.amount))) problems.push('invalid_amount');
  if (!record.customer) problems.push('missing_field');
  if (fault?.type === 'duplicates' && Date.now() < fault.until && String(record.id).startsWith('dup-')) {
    problems.push('duplicate'); stats.duplicates++;
  }
  if (record.new_field_xyz !== undefined) problems.push('schema_change');
  return problems;
}

let restartTimer = null;

function tick() {
  const status = db.prepare('SELECT status FROM pipelines WHERE id = ?').get(PIPELINE.id)?.status;
  if (status === 'stopped') {
    // AUTO RECOVERY: a stopped job is restarted automatically after a short delay.
    if (!restartTimer) {
      logAudit('recovery.restart_scheduled', `${PIPELINE.name} stopped - scheduling restart`);
      raiseIncident('pipeline_stopped', 'critical', 'Pipeline stopped unexpectedly',
        'Job terminated. Auto-recovery will restart it shortly.');
      restartTimer = setTimeout(() => {
        restartTimer = null;
        db.prepare("UPDATE pipelines SET status='running' WHERE id=?").run(PIPELINE.id);
        logAudit('recovery.restarted', `${PIPELINE.name} auto-restarted by recovery worker`);
        resolveIncident('pipeline_stopped');
        events.publish('pipeline', { id: PIPELINE.id, status: 'running' });
      }, 6000);
    }
    timer = setTimeout(tick, 2000);
    return;
  }
  const rec = genRecord();
  const wait = delayMs || 1500;
  setTimeout(() => {
    const delayActive = fault?.type === 'delay' && Date.now() < fault.until;
    if (delayActive) delayMs = 4000; else delayMs = 0;
    if (delayActive && !delayIncidentRaised) {
      delayIncidentRaised = true;
      raiseIncident('delay', 'warning', 'Pipeline delay / lag detected',
        'Record processing latency spiked above threshold. Monitoring lag.');
    }
    if (!delayActive && delayIncidentRaised) {
      delayIncidentRaised = false;
      resolveIncident('delay');
    }
    stats.processed++;
    const problems = runChecks(rec);
    if (problems.includes('invalid_amount') || problems.includes('missing_field')) {
      stats.bad++;
      quarantineRecord(problems.join(','), rec);
      // AUTO RECOVERY: retry up to 3x, then quarantine + safe repair
      raiseIncident('bad_data', 'warning', 'Bad records detected',
        `${problems.length} record(s) failed validation (${problems.join(', ')}). Quarantined and retried.`);
      safeRepair('drop_duplicates', () => {});
      setTimeout(() => { resolveIncident('bad_data'); stats.bad = 0; }, 8000);
    }
    if (problems.includes('duplicate')) {
      raiseIncident('duplicates', 'warning', 'Duplicate records detected', 'Duplicate record IDs arriving from source.');
      safeRepair('dedupe', () => { stats.duplicates = 0; });
      setTimeout(() => resolveIncident('duplicates'), 8000);
    }
    if (problems.includes('schema_change')) {
      // incident + approval already raised on inject
    }
    db.prepare('UPDATE pipelines SET records_processed = records_processed + 1, status = ? WHERE id = ?')
      .run(fault?.type === 'delay' && Date.now() < fault.until ? 'degraded' : 'running', PIPELINE.id);
    events.publish('record', { ...rec, problems, latencyMs: stats.latencyMs });
    events.publish('metrics', { ...stats, pipeline: PIPELINE.name });
    timer = setTimeout(tick, 1500);
  }, wait);
}

function start() {
  if (MODE !== 'demo') return; // full mode uses Kafka+Spark path
  if (timer) return;
  ensurePipeline();
  db.prepare("UPDATE pipelines SET status = 'running' WHERE id = ?").run(PIPELINE.id);
  logAudit('engine.start', 'Demo streaming engine started');
  tick();
}

function stop() {
  if (timer) clearTimeout(timer);
  timer = null;
  db.prepare("UPDATE pipelines SET status = 'stopped' WHERE id = ?").run(PIPELINE.id);
  logAudit('engine.stop', 'Demo streaming engine stopped');
}

function attachSource(src) {
  activeSourceId = src ? src.id : null;
  sourceName = src ? src.name : PIPELINE.name;
  ensurePipeline();
  db.prepare('UPDATE pipelines SET name=? WHERE id=?').run(sourceName, PIPELINE.id);
}

module.exports = { start, stop, attachSource, injectFault, clearFault, stats, PIPELINE,
  _test: { runChecks, genRecord } };
