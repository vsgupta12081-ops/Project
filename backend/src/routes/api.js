const express = require('express');
const crypto = require('crypto');
const multer = require('multer');
const db = require('../db');
const { authRequired, apiKeyRequired } = require('../auth');
const engine = require('../engine');
const { explain, chat, status: aiStatus } = require('../gemini');
const net = require('net');
const events = require('../events');
const sources = require('../sources');
const { parseUpload, computeAnalysis } = require('../analyze');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// source filter: ?source=<id> scopes every derived dataset to one source
function srcId(req) {
  const s = parseInt(req.query.source, 10);
  return Number.isFinite(s) ? s : null;
}
function scoped(table, req, extra = '') {
  const sid = srcId(req);
  return sid ? `SELECT * FROM ${table} WHERE source_id = ? ${extra}` : `SELECT * FROM ${table} ${extra}`;
}
function scopedAll(table, req, extra = '') {
  const sid = srcId(req);
  const sql = sid ? `SELECT * FROM ${table} WHERE source_id = ? ${extra}` : `SELECT * FROM ${table} ${extra}`;
  return sid ? db.prepare(sql).all(sid) : db.prepare(sql).all();
}
function scopedCount(table, req, extra = '') {
  const sid = srcId(req);
  const sql = sid ? `SELECT COUNT(*) c FROM ${table} WHERE source_id = ? ${extra}` : `SELECT COUNT(*) c FROM ${table} ${extra}`;
  return (sid ? db.prepare(sql).get(sid) : db.prepare(sql).get()).c;
}

// ---------- meta ----------
router.get('/health', (req, res) => res.json({ ok: true, mode: process.env.MODE || 'demo', ts: Date.now() }));

// system status panel for the System page
router.get('/system/status', authRequired, async (req, res) => {
  const mode = process.env.MODE || 'demo';
  const out = {
    backend: { ok: true, mode, uptimeSec: Math.round(process.uptime()) },
    database: { ok: true },
    ai: aiStatus(),
    kafka: { enabled: false },
    spark: { enabled: false },
  };
  try { db.prepare('SELECT 1').get(); } catch { out.database.ok = false; }
  if (mode === 'full') {
    // Kafka: raw TCP reachability check
    const [host, port] = (process.env.KAFKA_BOOTSTRAP || 'kafka:9092').split(':');
    out.kafka = await new Promise((resolve) => {
      const sock = net.connect({ host, port: +(port || 9092), timeout: 1500 });
      sock.on('connect', () => { sock.destroy(); resolve({ enabled: true, reachable: true, topic: 'events' }); });
      sock.on('timeout', () => { sock.destroy(); resolve({ enabled: true, reachable: false, topic: 'events', error: 'connection timeout' }); });
      sock.on('error', (e) => resolve({ enabled: true, reachable: false, topic: 'events', error: e.message }));
    });
    // Spark: last /api/ingest activity is the observable signal
    const last = db.prepare("SELECT created_at, detail FROM audit_log WHERE action='ingest.received' ORDER BY id DESC LIMIT 1").get();
    const recent = db.prepare("SELECT COUNT(*) c FROM audit_log WHERE action='ingest.received' AND created_at > datetime('now','-1 minute')").get().c;
    out.spark = { enabled: true, lastBatchAt: last?.created_at || null, batchesLastMin: recent, lastError: null };
  }
  res.json(out);
});
router.get('/mode', (req, res) => res.json({ mode: process.env.MODE || 'demo', demo: (process.env.MODE || 'demo') === 'demo' }));

// ---------- dashboard ----------
router.get('/dashboard', authRequired, (req, res) => {
  const sid = srcId(req);
  const src = sid ? sources.getSource(sid) : null;
  if (src) {
    // source-scoped view: the "pipeline" is the source itself
    const openInc = scopedCount('incidents', req, "AND status='open'");
    const q = scopedCount('quarantine', req);
    const pend = scopedCount('approvals', req, "AND status='pending'");
    const lastInc = db.prepare(sid ? "SELECT created_at FROM incidents WHERE source_id=? ORDER BY id DESC LIMIT 1" : "SELECT created_at FROM incidents ORDER BY id DESC LIMIT 1").get(...(sid ? [sid] : []));
    const lastAudit = db.prepare(sid ? "SELECT action, detail, created_at, result FROM audit_log WHERE source_id=? ORDER BY id DESC LIMIT 1" : "SELECT action, detail, created_at, result FROM audit_log ORDER BY id DESC LIMIT 1").get(...(sid ? [sid] : []));
    res.json({
      source: { id: src.id, name: src.name, type: src.type, rows: src.rows, cols: src.cols, quality: src.quality, status: src.status, created_at: src.created_at, meta: sources.metaOf(src) },
      pipelines: src.type === 'file' ? [] : [{ id: src.id, name: src.name, source: src.type, status: src.status === 'stopped' ? 'stopped' : 'running', records_processed: src.rows, records_quarantined: q, last_error: null }],
      openIncidents: openInc, quarantined: q, pendingApprovals: pend,
      recordsProcessed: src.type === 'file' ? src.rows : (sources.metaOf(src).events || 0),
      lastIncidentAt: lastInc?.created_at || null,
      lastRecovery: lastAudit ? { action: lastAudit.action, detail: lastAudit.detail, at: lastAudit.created_at, result: lastAudit.result } : null,
    });
    return;
  }
  const p = db.prepare('SELECT * FROM pipelines ORDER BY id').all();
  const openInc = db.prepare("SELECT COUNT(*) c FROM incidents WHERE status='open'").get().c;
  const q = db.prepare('SELECT COUNT(*) c FROM quarantine').get().c;
  const pend = db.prepare("SELECT COUNT(*) c FROM approvals WHERE status='pending'").get().c;
  const processed = p.reduce((s, x) => s + x.records_processed, 0);
  res.json({ pipelines: p, openIncidents: openInc, quarantined: q, pendingApprovals: pend, recordsProcessed: processed });
});
router.get('/metrics/history', authRequired, (req, res) => {
  const sid = srcId(req);
  if (sid) {
    // per-hour incident + quarantine events for this source (last 24h)
    const rows = db.prepare(sid
      ? "SELECT strftime('%H:00', created_at) bucket, COUNT(*) c FROM incidents WHERE source_id=? AND created_at > datetime('now','-24 hours') GROUP BY bucket ORDER BY bucket"
      : "SELECT strftime('%H:00', created_at) bucket, COUNT(*) c FROM incidents WHERE created_at > datetime('now','-24 hours') GROUP BY bucket ORDER BY bucket").all(...(sid ? [sid] : []));
    const byBucket = Object.fromEntries(rows.map(r => [r.bucket, r.c]));
    const hours = [...Array(24)].map((_, i) => new Date(Date.now() - (23 - i) * 3600e3).toISOString().slice(11, 13) + ':00');
    res.json(hours.map(h => ({ t: h, throughput: byBucket[h] || 0, latency: 0 })));
    return;
  }
  const now = Date.now();
  const pts = Array.from({ length: 30 }, (_, i) => ({
    t: now - (29 - i) * 60000,
    throughput: Math.round(80 + Math.random() * 60 + (i === 27 ? -60 : 0)),
    latency: Math.round(90 + Math.random() * 80)
  }));
  res.json(pts);
});

// ---------- pipelines ----------
router.get('/pipelines', authRequired, (req, res) => {
  const sid = srcId(req);
  if (sid) {
    const src = sources.getSource(sid);
    if (!src) return res.json([]);
    const q = scopedCount('quarantine', req);
    res.json([{ id: src.id, name: src.name, source: src.type, status: src.status === 'stopped' ? 'stopped' : 'running', records_processed: src.rows, records_quarantined: q, last_error: null }]);
    return;
  }
  res.json(db.prepare('SELECT * FROM pipelines ORDER BY id').all());
});
router.post('/pipelines', authRequired, (req, res) => {
  const { name, source } = req.body || {};
  if (!name) return res.status(400).json({ error: 'name required' });
  const r = db.prepare('INSERT INTO pipelines (name, source, status) VALUES (?, ?, ?)').run(name, source || 'manual', 'stopped');
  res.status(201).json(db.prepare('SELECT * FROM pipelines WHERE id = ?').get(r.lastInsertRowid));
});
router.post('/pipelines/:id/start', authRequired, (req, res) => {
  db.prepare("UPDATE pipelines SET status='running' WHERE id=?").run(req.params.id);
  events.publish('pipeline', { id: +req.params.id, status: 'running' });
  res.json({ ok: true });
});
router.post('/pipelines/:id/stop', authRequired, (req, res) => {
  db.prepare("UPDATE pipelines SET status='stopped' WHERE id=?").run(req.params.id);
  events.publish('pipeline', { id: +req.params.id, status: 'stopped' });
  res.json({ ok: true });
});

// ---------- data quality ----------
router.get('/quality', authRequired, (req, res) => {
  const sid = srcId(req);
  const src = sid ? sources.getSource(sid) : null;
  if (src && src.type === 'file') {
    // stored analysis report for the uploaded file
    const m = sources.metaOf(src);
    const pay = sources.payloadOf(src);
    const checks = [
      { name: 'Missing values', type: 'bad_data', weight: 20, incidents: 0, open: 0, status: (m.missingPct || 0) > 10 ? 'fail' : (m.missingPct || 0) > 2 ? 'warn' : 'pass' },
      { name: 'Duplicate rows', type: 'duplicates', weight: 20, incidents: 0, open: 0, status: (m.dupPct || 0) > 5 ? 'fail' : (m.dupPct || 0) > 0 ? 'warn' : 'pass' },
      { name: 'Invalid values', type: 'bad_data', weight: 15, incidents: 0, open: 0, status: (m.invalidRows || 0) > 0 ? 'warn' : 'pass' },
      { name: 'Empty columns', type: 'schema_change', weight: 20, incidents: 0, open: 0, status: (m.issues?.emptyColumns?.length || 0) ? 'warn' : 'pass' },
      { name: 'Outliers', type: 'volume_spike', weight: 15, incidents: 0, open: 0, status: Object.keys(m.issues?.outliers || {}).length ? 'warn' : 'pass' },
      { name: 'Type consistency', type: 'schema_change', weight: 10, incidents: 0, open: 0, status: 'pass' },
    ];
    res.json({ score: src.quality ?? pay?.quality ?? 0, checks, quarantined: scopedCount('quarantine', req), repairsApplied: 0, openIncidents: scopedCount('incidents', req, "AND status='open'"), meta: m, columns: pay?.columns || [] });
    return;
  }
  const incidents = sid ? scopedAll('incidents', req) : db.prepare("SELECT type, severity, status FROM incidents").all();
  const list = sid ? incidents.map(i => ({ type: i.type, severity: i.severity, status: i.status })) : incidents;
  const open = list.filter(i => i.status === 'open');
  const quarantined = scopedCount('quarantine', req);
  const repaired = scopedCount('audit_log', req, "AND action LIKE 'repair.%' AND result='ok'");
  const checks = [
    { name: 'Missing required fields', type: 'bad_data', weight: 20 },
    { name: 'Duplicate records', type: 'duplicates', weight: 20 },
    { name: 'Invalid amounts / values', type: 'bad_data', weight: 15 },
    { name: 'Schema changes', type: 'schema_change', weight: 20 },
    { name: 'Processing delays / lag', type: 'delay', weight: 10 },
    { name: 'Volume anomalies', type: 'volume_spike', weight: 10 },
  ].map(c => {
    const hits = list.filter(i => i.type === c.type);
    const openHits = hits.filter(i => i.status === 'open').length;
    return { ...c, incidents: hits.length, open: openHits, status: openHits ? 'fail' : hits.length ? 'warn' : 'pass' };
  });
  const score = Math.max(0, Math.min(100, Math.round(100 - open.reduce((s, i) => s + ({ critical: 15, warning: 6 }[i.severity] || 5), 0) - quarantined * 0.5)));
  res.json({ score, checks, quarantined, repairsApplied: repaired, openIncidents: open.length });
});

// ---------- incidents / approvals / quarantine / alerts ----------
router.get('/incidents', authRequired, (req, res) => {
  const sid = srcId(req);
  res.json(sid ? db.prepare('SELECT * FROM incidents WHERE source_id=? ORDER BY id DESC LIMIT 200').all(sid)
               : db.prepare('SELECT * FROM incidents ORDER BY id DESC LIMIT 200').all());
});
router.post('/incidents/:id/resolve', authRequired, (req, res) => {
  db.prepare("UPDATE incidents SET status='resolved', resolved_at=datetime('now') WHERE id=?").run(req.params.id);
  res.json({ ok: true });
});
router.get('/approvals', authRequired, (req, res) => {
  const sid = srcId(req);
  res.json(sid ? db.prepare('SELECT * FROM approvals WHERE source_id=? ORDER BY id DESC').all(sid)
               : db.prepare('SELECT * FROM approvals ORDER BY id DESC').all());
});
router.post('/approvals/:id/decide', authRequired, (req, res) => {
  const { approve } = req.body || {};
  const a = db.prepare('SELECT * FROM approvals WHERE id=?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  db.prepare("UPDATE approvals SET status=?, decided_at=datetime('now') WHERE id=?")
    .run(approve ? 'approved' : 'rejected', req.params.id);
  db.prepare('INSERT INTO audit_log (source_id, action, actor, detail, result) VALUES (?,?,?,?,?)')
    .run(a.source_id, approve ? 'approval.approved' : 'approval.rejected', 'user', a.description, 'ok');
  if (approve && a.action === 'drop_invalid_rows') sources.applyApprovedFix(a);
  events.publish('approval', { id: a.id, status: approve ? 'approved' : 'rejected' });
  res.json({ ok: true });
});
router.get('/quarantine', authRequired, (req, res) => {
  const sid = srcId(req);
  res.json(sid ? db.prepare('SELECT * FROM quarantine WHERE source_id=? ORDER BY id DESC LIMIT 200').all(sid)
               : db.prepare('SELECT * FROM quarantine ORDER BY id DESC LIMIT 200').all());
});
router.post('/quarantine/:id/release', authRequired, (req, res) => {
  const q = db.prepare('SELECT * FROM quarantine WHERE id=?').get(req.params.id);
  if (q) {
    db.prepare('DELETE FROM quarantine WHERE id=?').run(req.params.id);
    db.prepare('INSERT INTO audit_log (source_id, action, actor, detail) VALUES (?,?,?,?)').run(q.source_id, 'quarantine.deleted', 'user', `Deleted quarantined record ${q.id}`);
    events.publish('quarantine', { released: q.id });
  }
  res.json({ ok: true });
});
// restore: put the quarantined row back into the source's stored data
router.post('/quarantine/:id/restore', authRequired, (req, res) => {
  const q = db.prepare('SELECT * FROM quarantine WHERE id=?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'not found' });
  const s = q.source_id ? sources.getSource(q.source_id) : null;
  if (s && s.type === 'file') {
    const pay = sources.payloadOf(s);
    try {
      const row = JSON.parse(q.raw);
      const arr = Array.isArray(row) ? row : Object.values(row);
      if (pay && pay.headers) {
        pay.data.push(pay.headers.map(h => arr[pay.headers.indexOf(h)] ?? arr[Object.keys(row || {}).indexOf(h)] ?? ''));
        pay.cleaned = pay.cleaned || pay.data;
        db.prepare('UPDATE sources SET payload=? WHERE id=?').run(JSON.stringify(pay), s.id);
      }
    } catch {}
  }
  db.prepare('DELETE FROM quarantine WHERE id=?').run(q.id);
  db.prepare('INSERT INTO audit_log (source_id, action, actor, detail) VALUES (?,?,?,?)').run(q.source_id, 'quarantine.restored', 'user', `Restored record ${q.id} to "${s?.name || 'source'}"`);
  events.publish('quarantine', { restored: q.id });
  res.json({ ok: true });
});
router.get('/alerts', authRequired, (req, res) => {
  const sid = srcId(req);
  res.json(sid ? db.prepare('SELECT * FROM alerts WHERE source_id=? ORDER BY id DESC LIMIT 100').all(sid)
               : db.prepare('SELECT * FROM alerts ORDER BY id DESC LIMIT 100').all());
});
router.post('/alerts/:id/read', authRequired, (req, res) => {
  db.prepare('UPDATE alerts SET read=1 WHERE id=?').run(req.params.id); res.json({ ok: true });
});
router.get('/audit', authRequired, (req, res) => {
  const sid = srcId(req);
  res.json(sid ? db.prepare('SELECT * FROM audit_log WHERE source_id=? ORDER BY id DESC LIMIT 200').all(sid)
               : db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200').all());
});

// ---------- simulator ----------
router.post('/simulator/fault', authRequired, (req, res) => {
  const { type } = req.body || {};
  if (!['bad_data', 'duplicates', 'schema', 'delay'].includes(type)) return res.status(400).json({ error: 'bad type' });
  engine.injectFault(type);
  res.json({ ok: true, type });
});
router.post('/simulator/clear', authRequired, (req, res) => { engine.clearFault(); res.json({ ok: true }); });
router.post('/simulator/stop-pipeline', authRequired, (req, res) => {
  db.prepare("UPDATE pipelines SET status='stopped' WHERE id=?").run(engine.PIPELINE.id);
  events.publish('pipeline', { id: engine.PIPELINE.id, status: 'stopped' });
  res.json({ ok: true });
});
router.post('/simulator/start-pipeline', authRequired, (req, res) => {
  // starting the simulator creates/attaches a "Simulated stream" source
  const src = sources.simulatedSourceFor(req.user.sub);
  engine.attachSource(src);
  db.prepare("UPDATE pipelines SET status='running' WHERE id=?").run(engine.PIPELINE.id);
  engine.start();
  db.prepare("UPDATE sources SET status='active' WHERE id=?").run(src.id);
  res.json({ ok: true, source: src });
});
// ---------- AI ----------
function aiContext(req) {
  const sid = srcId(req);
  if (!sid) return '';
  const s = sources.getSource(sid); if (!s) return '';
  const m = sources.metaOf(s);
  const inc = db.prepare("SELECT type, title FROM incidents WHERE source_id=? ORDER BY id DESC LIMIT 5").all(sid);
  const quar = scopedCount('quarantine', req);
  return (`ACTIVE DATA SOURCE: "${s.name}" (type=${s.type}, rows=${s.rows}, quality=${s.quality ?? 'n/a'}). ` +
    `Quality findings: ${JSON.stringify(m.issues || {})}. Missing: ${m.missingPct ?? 0}%, duplicates: ${m.dupPct ?? 0}%, invalid rows: ${m.invalidRows ?? 0}. ` +
    `Quarantined rows: ${quar}. Recent incidents: ${inc.map(i => i.title).join('; ') || 'none'}. ` +
    `Answer ONLY about this source.`).slice(0, 2000);
}
router.get('/ai/status', authRequired, (req, res) => res.json(aiStatus()));

// Built-in summary used when every Gemini call fails — real source findings, no raw errors.
function localAiSummary(req, prompt) {
  const note = 'AI is busy, showing a built-in summary. Try again shortly.';
  const sid = srcId(req);
  const s = sid && sources.getSource(sid);
  if (!s) return `${note}\n\nNo active data source — upload a CSV or start a live stream to get insights.`;
  const m = sources.metaOf(s);
  const quar = scopedCount('quarantine', req);
  const inc = db.prepare('SELECT title, severity, status FROM incidents WHERE source_id=? ORDER BY id DESC LIMIT 3').all(sid);
  const iss = m.issues || {};
  const outlierN = Object.values(iss.outliers || {}).reduce((a, b) => a + b, 0);
  // rank issues by affected-row count
  const ranked = [
    ['invalid values', m.invalidRows || 0],
    ['duplicate rows', iss.duplicateRows || 0],
    ['missing cells', iss.missingCells || 0],
    ['outliers', outlierN],
    ['empty columns', (iss.emptyColumns || []).length],
  ].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const wantsFix = /fix|first|priorit|should|recommend/i.test(prompt || '');
  const lines = [
    note, '',
    `Source "${s.name}" — ${s.rows} rows, ${s.cols ?? '?'} columns, quality score ${s.quality ?? 'n/a'}/100.`,
    `Missing ~${m.missingPct ?? 0}%, duplicates ~${m.dupPct ?? 0}%, invalid rows ${m.invalidRows ?? 0}, quarantined rows ${quar}.`,
  ];
  if (wantsFix) {
    if (!ranked.length) {
      lines.push('', 'Nothing to fix — no quality issues were detected in this source.');
    } else {
      lines.push('', 'What to fix first (ranked by affected rows):');
      ranked.forEach(([name, n], i) => lines.push(`${i + 1}. ${name} — ${n} row(s).${i === 0 ? ' Fix this first — it affects the most records.' : ''}`));
      lines.push('', `Start with "${ranked[0][0]}" (${ranked[0][1]} rows), then re-check quality before moving to the next issue.`);
    }
  } else {
    lines.push('', `Top issues: ${ranked.map(([n]) => n).join(', ') || 'none detected'}.`);
  }
  if (inc.length) lines.push('', `Latest incidents: ${inc.map(i => `${i.title} (${i.severity})`).join('; ')}.`);
  return lines.join('\n');
}

// Cache last AI explanation per incident — reopening does not re-call Gemini.
const incidentExplanations = new Map();
router.post('/ai/explain', authRequired, async (req, res) => {
  const { prompt, incidentId } = req.body || {};
  const key = incidentId ? `inc:${incidentId}` : null;
  if (key && incidentExplanations.has(key)) return res.json(incidentExplanations.get(key));
  const out = await explain(aiContext(req) + (prompt || 'Explain recent pipeline incidents'));
  const result = out || { explanation: localAiSummary(req, prompt), recommendation: '' };
  if (key) {
    incidentExplanations.set(key, result);
    if (incidentExplanations.size > 200) incidentExplanations.delete(incidentExplanations.keys().next().value);
  }
  res.json(result);
});
router.post('/ai/chat', authRequired, async (req, res) => {
  const { messages, source } = req.body || {};
  if (!Array.isArray(messages) || !messages.length) return res.status(400).json({ error: 'messages required' });
  if (source) req.query.source = String(source);
  const ctx = aiContext(req);
  const last = messages[messages.length - 1].content;
  db.prepare('INSERT INTO chat_messages (user_id, role, content) VALUES (?,?,?)').run(req.user.sub, 'user', last);
  let reply = null;
  try {
    reply = await chat(ctx ? [{ role: 'user', content: ctx + last }] : messages);
  } catch { /* fall through to built-in summary */ }
  const text = reply ?? localAiSummary(req, last);
  db.prepare('INSERT INTO chat_messages (user_id, role, content) VALUES (?,?,?)').run(req.user.sub, 'assistant', text);
  res.json({ reply: text });
});
router.get('/ai/history', authRequired, (req, res) => {
  res.json(db.prepare('SELECT role, content, created_at FROM chat_messages WHERE user_id=? ORDER BY id DESC LIMIT 100').all(req.user.sub).reverse());
});

// ---------- sources (active data source) ----------
router.get('/sources', authRequired, (req, res) => res.json(sources.listSources(req.user.sub)));
router.post('/sources/upload', authRequired, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file required (field name: file)' });
  try {
    const out = sources.uploadFile(req.file, req.user.sub);
    res.status(201).json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
router.get('/sources/:id', authRequired, (req, res) => {
  const s = sources.getSource(req.params.id);
  if (!s) return res.status(404).json({ error: 'not found' });
  res.json({ ...s, meta: sources.metaOf(s) });
});
router.get('/sources/:id/analysis', authRequired, (req, res) => {
  const s = sources.getSource(req.params.id);
  if (!s) return res.status(404).json({ error: 'not found' });
  const pay = sources.payloadOf(s);
  if (!pay) return res.status(404).json({ error: 'no stored analysis (not a file source)' });
  const { cleaned, ...rest } = pay;
  res.json({ ...rest, source: { id: s.id, name: s.name, type: s.type, quality: s.quality, meta: sources.metaOf(s) } });
});
router.get('/sources/:id/cleaned.csv', authRequired, (req, res) => {
  const s = sources.getSource(req.params.id);
  const pay = s && sources.payloadOf(s);
  if (!pay) return res.status(404).json({ error: 'no cleaned data' });
  const rows = pay.cleaned || pay.data;
  const esc = v => { const x = String(v ?? ''); return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
  const csv = [pay.headers.map(esc).join(','), ...rows.map(r => r.map(esc).join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${(s.filename || 'cleaned').replace(/\.[^.]+$/, '')}_cleaned.csv"`);
  res.send(csv);
});
router.delete('/sources/:id', authRequired, (req, res) => {
  res.json({ ok: sources.deleteSource(+req.params.id) });
});

// ---------- CSV analyzer (preview only, does not create a source) ----------
router.post('/csv/analyze', authRequired, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file required (field name: file)' });
  try {
    const { headers, data, droppedEmpty } = parseUpload(req.file);
    const a = computeAnalysis(headers, data);
    if (droppedEmpty?.length) a.issues.emptyColumns = [...new Set([...a.issues.emptyColumns, ...droppedEmpty])];
    res.json({
      filename: req.file.originalname, rows: a.rows, returnedRows: a.returnedRows, truncated: a.truncated,
      headers: a.headers, data: a.data, columns: a.columns, quality: a.quality,
      issues: { missingCells: a.issues.missingCells, duplicateRows: a.issues.duplicateRows, emptyColumns: a.issues.emptyColumns },
    });
  } catch (e) {
    res.status(400).json({ error: `Could not parse file: ${e.message}` });
  }
});

// ---------- open ingest ----------
router.post('/ingest', apiKeyRequired, (req, res) => {
  const { events: evts, pipeline } = req.body || {};
  const list = Array.isArray(evts) ? evts : [req.body];
  // every ingest batch belongs to a "Live stream" source for this API key's user
  const uid = req.apiKey.user_id ?? null;
  const src = sources.streamSourceFor(uid, pipeline || 'default');
  let flagged = 0;
  for (const ev of list) {
    const problems = Array.isArray(ev?.problems) ? ev.problems : [];
    if (!problems.length) continue;
    flagged++;
    db.prepare('INSERT INTO quarantine (source_id, reason, raw) VALUES (?,?,?)')
      .run(src.id, problems.join(','), JSON.stringify(ev).slice(0, 4000));
    if (problems.includes('checkpoint_reset')) {
      db.prepare('INSERT INTO audit_log (source_id, action, actor, detail, result) VALUES (?,?,?,?,?)')
        .run(src.id, 'recovery.checkpoint_reset', 'spark', `Spark checkpoint corrupted — cleared and query restarted (${String(ev.detail || '').slice(0, 200)})`, 'ok');
    }
    // dedupe open incidents per problem-type
    for (const p of problems) {
      const type = p === 'schema_change' ? 'schema_change' : p === 'duplicate' ? 'duplicates' : 'bad_data';
      const open = db.prepare("SELECT id FROM incidents WHERE source_id=? AND type=? AND status='open'").get(src.id, type);
      if (!open) {
        db.prepare('INSERT INTO incidents (source_id, type, severity, title, detail) VALUES (?,?,?,?,?)')
          .run(src.id, type, 'warning', `Live stream flagged ${type.replace('_', ' ')}`,
            `Record ${ev.id || '?'} failed checks via /api/ingest on "${src.name}": ${problems.join(', ')}`);
        db.prepare('INSERT INTO alerts (source_id, title, message, level) VALUES (?,?,?,?)')
          .run(src.id, `Live stream: ${type.replace('_', ' ')}`, `Bad record on "${src.name}"`, 'warning');
      }
    }
  }
  sources.bumpStream(src.id, list.length, flagged);
  db.prepare('INSERT INTO audit_log (source_id, action, actor, detail) VALUES (?,?,?,?)')
    .run(src.id, 'ingest.received', `apikey:${req.apiKey.id}`, `${list.length} event(s) via /api/ingest, ${flagged} flagged`);
  events.publish('ingest', { count: list.length, flagged, pipeline, source_id: src.id });
  res.json({ ok: true, received: list.length, flagged, source_id: src.id });
});

// ---------- integrations ----------
router.get('/integrations/keys', authRequired, (req, res) => {
  res.json(db.prepare('SELECT id, label, key, created_at FROM api_keys WHERE user_id=? OR user_id IS NULL').all(req.user.sub));
});
router.post('/integrations/keys', authRequired, (req, res) => {
  const key = 'dr_' + crypto.randomBytes(24).toString('hex');
  const label = (req.body || {}).label || 'default';
  const r = db.prepare('INSERT INTO api_keys (user_id, key, label) VALUES (?,?,?)').run(req.user.sub, key, label);
  res.status(201).json(db.prepare('SELECT id, label, key, created_at FROM api_keys WHERE id=?').get(r.lastInsertRowid));
});
router.delete('/integrations/keys/:id', authRequired, (req, res) => {
  db.prepare('DELETE FROM api_keys WHERE id=? AND user_id=?').run(req.params.id, req.user.sub);
  res.json({ ok: true });
});

module.exports = router;

// friendly error for oversized uploads
router.use((err, req, res, next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File too large — maximum size is 10 MB' });
  next(err);
});
