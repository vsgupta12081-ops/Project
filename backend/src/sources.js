// Active data sources: files uploaded by the user, live streams fed via
// /api/ingest, and the optional simulated stream. Everything derived
// (incidents, quarantine, approvals, alerts, audit) is tagged source_id.
const db = require('./db');
const events = require('./events');
const { parseUpload, computeAnalysis } = require('./analyze');

const PAYLOAD_ROWS = 1000;    // preview/chart rows sent to browser
const CLEANED_ROWS = 50000; // rows kept for cleaned-file download   // rows kept in DB for re-display/charts
const QUARANTINE_CAP = 400;   // max bad rows stored per upload
const INVALID_ROW_CAP = 200;  // risky-drop approval payload cap

function createSource({ userId, name, type, filename, rows = 0, cols = 0, quality = null, meta = {}, payload = null, status = 'active' }) {
  const r = db.prepare(
    'INSERT INTO sources (user_id, name, type, filename, rows, cols, quality, meta, payload, status) VALUES (?,?,?,?,?,?,?,?,?,?)'
  ).run(userId ?? null, name, type, filename || null, rows, cols, quality, JSON.stringify(meta), payload ? JSON.stringify(payload) : null, status);
  return db.prepare('SELECT * FROM sources WHERE id=?').get(r.lastInsertRowid);
}

function listSources(userId) {
  return db.prepare('SELECT id, user_id, name, type, filename, rows, cols, quality, status, created_at, json_extract(meta, \'$.uploadedAt\') AS uploaded_at FROM sources WHERE user_id = ? OR user_id IS NULL ORDER BY id DESC').all(userId ?? -1);
}

function getSource(id) {
  return db.prepare('SELECT * FROM sources WHERE id=?').get(id);
}

function metaOf(s) { try { return JSON.parse(s.meta || '{}'); } catch { return {}; } }
function payloadOf(s) { try { return s.payload ? JSON.parse(s.payload) : null; } catch { return null; } }

function raiseFinding(sourceId, type, severity, title, detail) {
  const r = db.prepare('INSERT INTO incidents (source_id, type, severity, title, detail) VALUES (?,?,?,?,?)')
    .run(sourceId, type, severity, title, detail);
  db.prepare('INSERT INTO alerts (source_id, title, message, level) VALUES (?,?,?,?)')
    .run(sourceId, title, detail, severity === 'critical' ? 'error' : severity);
  const inc = db.prepare('SELECT * FROM incidents WHERE id=?').get(r.lastInsertRowid);
  events.publish('incident', inc);
  return inc;
}

function quarantineRows(sourceId, rows) {
  const ins = db.prepare('INSERT INTO quarantine (source_id, reason, raw) VALUES (?,?,?)');
  for (const q of rows.slice(0, QUARANTINE_CAP)) ins.run(sourceId, q.reason, JSON.stringify(q.row).slice(0, 4000));
}

// ---------- file upload -> full source pipeline ----------
function uploadFile(file, userId) {
  const { headers, data, droppedEmpty } = parseUpload(file);
  const a = computeAnalysis(headers, data);
  if (droppedEmpty?.length) a.issues.emptyColumns = [...new Set([...a.issues.emptyColumns, ...droppedEmpty])];

  // --- auto recovery: SAFE fixes = drop exact duplicate rows + trim strings ---
  const seen = new Set();
  const cleaned = a.data.filter(row => {
    const trimmed = row.map(v => typeof v === 'string' ? v.trim() : v);
    const k = JSON.stringify(trimmed);
    if (seen.has(k)) return false;
    seen.add(k); return trimmed;
  });
  const after = computeAnalysis(headers, cleaned);
  const safeApplied = cleaned.length !== a.data.length;

  // --- risky findings: rows with invalid values in numeric columns ---
  // numeric columns + mostly-numeric columns (mixed types still get checked)
  const numCols = a.columns.filter(c => c.type === 'number' || (c.numericRatio > 0.5 && c.numericRatio <= 0.8)).map(c => c.index);
  const invalidRows = [];
  a.data.forEach((row, i) => {
    for (const ci of numCols) {
      const v = row[ci];
      if (v !== '' && v != null && isNaN(Number(v))) { invalidRows.push({ i, row, col: a.columns[ci].name }); break; }
    }
  });

  const worstMissing = [...a.columns].sort((x, y) => y.missing - x.missing)[0];
  const meta = {
    uploadedAt: new Date().toISOString(),
    issues: { missingCells: a.issues.missingCells, duplicateRows: a.issues.duplicateRows, emptyColumns: a.issues.emptyColumns, outliers: a.issues.outliers },
    missingPct: a._stats.missingPct, dupPct: a._stats.dupPct,
    worstMissingCol: worstMissing?.name, invalidRows: invalidRows.length,
    recovery: {
      safeApplied, before: a.quality, after: after.quality,
      rowsRemoved: a.data.length - cleaned.length,
      note: safeApplied ? 'Dropped exact duplicate rows and trimmed whitespace (safe fixes).' : 'No safe fixes needed.',
    },
  };

  // payload keeps analysis + cleaned data for re-display / cleaned download.
  // Wide files get fewer preview rows so the browser payload stays small.
  const previewN = Math.min(PAYLOAD_ROWS, Math.max(50, Math.floor(300000 / Math.max(1, headers.length))));
  const cleanedN = Math.min(CLEANED_ROWS, Math.max(50, Math.floor(2000000 / Math.max(1, headers.length))));
  const payload = {
    filename: file.originalname, headers: a.headers,
    rows: a.rows, returnedRows: a.returnedRows, truncated: a.truncated,
    data: a.data.slice(0, previewN),
    cleaned: cleaned.slice(0, cleanedN),
    columns: a.columns, issues: { ...a.issues, dupIdx: undefined },
    quality: a.quality, _stats: a._stats,
  };

  const src = createSource({
    userId, name: file.originalname, type: 'file', filename: file.originalname,
    rows: a.rows, cols: headers.length, quality: a.quality, meta, payload,
  });
  const sid = src.id;

  // --- derived findings ---
  const badQ = [];
  a.data.forEach((row, i) => {
    if (a.issues.dupIdx.includes(i)) badQ.push({ reason: 'duplicate_row', row });
  });
  for (const ir of invalidRows.slice(0, QUARANTINE_CAP)) badQ.push({ reason: `invalid_value:${ir.col}`, row: ir.row });
  quarantineRows(sid, badQ);

  if (a.issues.duplicateRows) raiseFinding(sid, 'duplicates', 'warning',
    `${a.issues.duplicateRows} duplicate rows found`, `File "${file.originalname}" contains ${a.issues.duplicateRows} exact duplicate row(s).`);
  if (a.issues.missingCells) raiseFinding(sid, 'bad_data', a.issues.missingCells / a.data.length > 0.2 ? 'critical' : 'warning',
    `Missing values detected`, `${a.issues.missingCells} missing cells (${a._stats.missingPct}%). Worst column: "${worstMissing?.name}" (${worstMissing?.missing}/${worstMissing?.total}).`);
  if (a.issues.emptyColumns.length) raiseFinding(sid, 'bad_data', 'warning',
    `Empty columns found`, `Columns with no data: ${a.issues.emptyColumns.join(', ')}`);
  const outlierTotal = Object.values(a.issues.outliers).reduce((s, n) => s + n, 0);
  if (outlierTotal) raiseFinding(sid, 'bad_data', 'info',
    `Outliers detected`, `${outlierTotal} outlier value(s) outside 3σ in: ${Object.keys(a.issues.outliers).join(', ')}`);
  if (a.quality < 70) raiseFinding(sid, 'bad_data', a.quality < 40 ? 'critical' : 'warning',
    `Low quality score`, `Overall quality score is ${a.quality}/100 for "${file.originalname}".`);

  // risky fix -> approval queue (dropping rows with invalid values)
  if (invalidRows.length) {
    db.prepare('INSERT INTO approvals (source_id, action, description, payload) VALUES (?,?,?,?)')
      .run(sid, 'drop_invalid_rows',
        `Drop ${invalidRows.length} row(s) with invalid values from "${file.originalname}"`,
        JSON.stringify({ source_id: sid, rows: invalidRows.slice(0, INVALID_ROW_CAP).map(x => x.i) }));
    db.prepare('INSERT INTO audit_log (source_id, action, actor, detail) VALUES (?,?,?,?)')
      .run(sid, 'approval.requested', 'system', `Risky fix queued: drop ${invalidRows.length} invalid rows`);
    events.publish('approval', { action: 'drop_invalid_rows', source_id: sid });
  }

  db.prepare('INSERT INTO audit_log (source_id, action, actor, detail) VALUES (?,?,?,?)')
    .run(sid, 'source.uploaded', 'user', `Uploaded "${file.originalname}": ${a.rows} rows x ${headers.length} cols, quality ${a.quality}/100`);
  events.publish('source', { id: sid, type: 'file', name: src.name });

  const { cleaned: _c, ...pub } = payload;
  return { source: getSource(sid), analysis: pub };
}

// ---------- stream source (fed via /api/ingest) ----------
function streamSourceFor(userId, pipelineName) {
  const name = pipelineName || 'live-stream';
  let s = db.prepare("SELECT * FROM sources WHERE type='stream' AND name=? AND (user_id=? OR user_id IS NULL) ORDER BY id DESC LIMIT 1").get(name, userId ?? -1);
  if (!s) {
    s = createSource({ userId, name: `Live stream: ${name}`, type: 'stream', filename: null, meta: { events: 0, flagged: 0, startedAt: new Date().toISOString() } });
    db.prepare('INSERT INTO audit_log (source_id, action, actor, detail) VALUES (?,?,?,?)')
      .run(s.id, 'source.stream_started', 'system', `Live stream source "${name}" created via /api/ingest`);
  }
  return s;
}

function bumpStream(sourceId, received, flagged) {
  const s = getSource(sourceId); if (!s) return;
  const m = metaOf(s);
  m.events = (m.events || 0) + received; m.flagged = (m.flagged || 0) + flagged;
  m.lastEventAt = new Date().toISOString();
  db.prepare('UPDATE sources SET meta=?, rows=? WHERE id=?').run(JSON.stringify(m), m.events, sourceId);
}

// ---------- simulated source (explicit user start) ----------
function simulatedSourceFor(userId) {
  let s = db.prepare("SELECT * FROM sources WHERE type='simulated' AND (user_id=? OR user_id IS NULL) ORDER BY id DESC LIMIT 1").get(userId ?? -1);
  if (!s) {
    s = createSource({ userId, name: 'Simulated stream', type: 'simulated', meta: { events: 0, startedAt: new Date().toISOString() } });
    db.prepare('INSERT INTO audit_log (source_id, action, actor, detail) VALUES (?,?,?,?)')
      .run(s.id, 'source.sim_started', 'user', 'Simulated stream source started');
  }
  return s;
}

function stopSimulated(userId) {
  db.prepare("UPDATE sources SET status='stopped' WHERE type='simulated' AND (user_id=? OR user_id IS NULL)").run(userId ?? -1);
}

// ---------- delete = remove source + everything derived ----------
function deleteSource(id) {
  const s = getSource(id); if (!s) return false;
  for (const t of ['incidents', 'quarantine', 'approvals', 'alerts', 'audit_log'])
    db.prepare(`DELETE FROM ${t} WHERE source_id=?`).run(id);
  db.prepare('DELETE FROM sources WHERE id=?').run(id);
  if (s.type === 'simulated') {
    try { require('./engine').stop(); } catch {}
  }
  events.publish('source', { id, deleted: true });
  return true;
}

// apply approved risky fix: drop invalid rows from stored payload
function applyApprovedFix(approval) {
  const p = JSON.parse(approval.payload || '{}');
  const s = getSource(p.source_id); if (!s || !p.rows?.length) return false;
  const pay = payloadOf(s); if (!pay) return false;
  const drop = new Set(p.rows);
  const kept = pay.data.filter((_, i) => !drop.has(i));
  pay.data = kept; pay.cleaned = kept;
  const a = computeAnalysis(pay.headers, kept);
  pay.quality = a.quality; pay._stats = a._stats; pay.columns = a.columns;
  const m = metaOf(s);
  m.recovery = { ...(m.recovery || {}), invalidDropped: p.rows.length, afterQuality: a.quality, appliedAt: new Date().toISOString() };
  db.prepare('UPDATE sources SET payload=?, meta=?, quality=?, rows=? WHERE id=?')
    .run(JSON.stringify(pay), JSON.stringify(m), a.quality, kept.length, s.id);
  db.prepare('INSERT INTO audit_log (source_id, action, actor, detail, result) VALUES (?,?,?,?,?)')
    .run(s.id, 'recovery.invalid_rows_dropped', 'user', `Dropped ${p.rows.length} invalid rows from "${s.name}"`, 'ok');
  events.publish('source', { id: s.id, updated: true });
  return true;
}

module.exports = { createSource, listSources, getSource, metaOf, payloadOf, uploadFile, streamSourceFor, bumpStream, simulatedSourceFor, stopSimulated, deleteSource, applyApprovedFix };
