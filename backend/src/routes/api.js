const express = require('express');
const crypto = require('crypto');
const multer = require('multer');
const db = require('../db');
const { authRequired, apiKeyRequired } = require('../auth');
const engine = require('../engine');
const { explain, chat } = require('../gemini');
const events = require('../events');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// ---------- meta ----------
router.get('/health', (req, res) => res.json({ ok: true, mode: process.env.MODE || 'demo', ts: Date.now() }));
router.get('/mode', (req, res) => res.json({ mode: process.env.MODE || 'demo', demo: (process.env.MODE || 'demo') === 'demo' }));

// ---------- dashboard ----------
router.get('/dashboard', authRequired, (req, res) => {
  const p = db.prepare('SELECT * FROM pipelines ORDER BY id').all();
  const openInc = db.prepare("SELECT COUNT(*) c FROM incidents WHERE status='open'").get().c;
  const q = db.prepare('SELECT COUNT(*) c FROM quarantine').get().c;
  const pend = db.prepare("SELECT COUNT(*) c FROM approvals WHERE status='pending'").get().c;
  const processed = p.reduce((s, x) => s + x.records_processed, 0);
  res.json({ pipelines: p, openIncidents: openInc, quarantined: q, pendingApprovals: pend, recordsProcessed: processed });
});
router.get('/metrics/history', authRequired, (req, res) => {
  // In demo mode we synthesize a plausible series; full mode reads from metrics store.
  const now = Date.now();
  const pts = Array.from({ length: 30 }, (_, i) => ({
    t: now - (29 - i) * 60000,
    throughput: Math.round(80 + Math.random() * 60 + (i === 27 ? -60 : 0)),
    latency: Math.round(90 + Math.random() * 80)
  }));
  res.json(pts);
});

// ---------- pipelines ----------
router.get('/pipelines', authRequired, (req, res) => res.json(db.prepare('SELECT * FROM pipelines ORDER BY id').all()));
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
  const incidents = db.prepare("SELECT type, severity, status FROM incidents").all();
  const open = incidents.filter(i => i.status === 'open');
  const quarantined = db.prepare('SELECT COUNT(*) c FROM quarantine').get().c;
  const repaired = db.prepare("SELECT COUNT(*) c FROM audit_log WHERE action LIKE 'repair.%' AND result='ok'").get().c;
  const checks = [
    { name: 'Missing required fields', type: 'bad_data', weight: 20 },
    { name: 'Duplicate records', type: 'duplicates', weight: 20 },
    { name: 'Invalid amounts / values', type: 'bad_data', weight: 15 },
    { name: 'Schema changes', type: 'schema_change', weight: 20 },
    { name: 'Processing delays / lag', type: 'delay', weight: 10 },
    { name: 'Volume anomalies', type: 'volume_spike', weight: 10 },
  ].map(c => {
    const hits = incidents.filter(i => i.type === c.type);
    const openHits = hits.filter(i => i.status === 'open').length;
    return { ...c, incidents: hits.length, open: openHits, status: openHits ? 'fail' : hits.length ? 'warn' : 'pass' };
  });
  const score = Math.max(0, Math.min(100, Math.round(100 - open.reduce((s, i) => s + ({ critical: 15, warning: 6 }[i.severity] || 5), 0) - quarantined * 0.5)));
  res.json({ score, checks, quarantined, repairsApplied: repaired, openIncidents: open.length });
});

// ---------- incidents / approvals / quarantine / alerts ----------
router.get('/incidents', authRequired, (req, res) => res.json(db.prepare('SELECT * FROM incidents ORDER BY id DESC LIMIT 200').all()));
router.post('/incidents/:id/resolve', authRequired, (req, res) => {
  db.prepare("UPDATE incidents SET status='resolved', resolved_at=datetime('now') WHERE id=?").run(req.params.id);
  res.json({ ok: true });
});
router.get('/approvals', authRequired, (req, res) => res.json(db.prepare('SELECT * FROM approvals ORDER BY id DESC').all()));
router.post('/approvals/:id/decide', authRequired, (req, res) => {
  const { approve } = req.body || {};
  const a = db.prepare('SELECT * FROM approvals WHERE id=?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  db.prepare("UPDATE approvals SET status=?, decided_at=datetime('now') WHERE id=?")
    .run(approve ? 'approved' : 'rejected', req.params.id);
  db.prepare('INSERT INTO audit_log (action, actor, detail, result) VALUES (?,?,?,?)')
    .run(approve ? 'approval.approved' : 'approval.rejected', 'user', a.description, 'ok');
  events.publish('approval', { id: a.id, status: approve ? 'approved' : 'rejected' });
  res.json({ ok: true });
});
router.get('/quarantine', authRequired, (req, res) => res.json(db.prepare('SELECT * FROM quarantine ORDER BY id DESC LIMIT 200').all()));
router.post('/quarantine/:id/release', authRequired, (req, res) => {
  const q = db.prepare('SELECT * FROM quarantine WHERE id=?').get(req.params.id);
  if (q) {
    db.prepare('DELETE FROM quarantine WHERE id=?').run(req.params.id);
    db.prepare('INSERT INTO audit_log (action, actor, detail) VALUES (?,?,?)').run('quarantine.released', 'user', `Released record ${q.id}`);
    events.publish('quarantine', { released: q.id });
  }
  res.json({ ok: true });
});
router.get('/alerts', authRequired, (req, res) => res.json(db.prepare('SELECT * FROM alerts ORDER BY id DESC LIMIT 100').all()));
router.post('/alerts/:id/read', authRequired, (req, res) => {
  db.prepare('UPDATE alerts SET read=1 WHERE id=?').run(req.params.id); res.json({ ok: true });
});
router.get('/audit', authRequired, (req, res) => res.json(db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200').all()));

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
  db.prepare("UPDATE pipelines SET status='running' WHERE id=?").run(engine.PIPELINE.id);
  engine.start();
  res.json({ ok: true });
});
// ---------- AI ----------
router.post('/ai/explain', authRequired, async (req, res) => {
  const { prompt } = req.body || {};
  res.json(await explain(prompt || 'Explain recent pipeline incidents'));
});
router.post('/ai/chat', authRequired, async (req, res) => {
  const { messages } = req.body || {};
  if (!Array.isArray(messages) || !messages.length) return res.status(400).json({ error: 'messages required' });
  db.prepare('INSERT INTO chat_messages (user_id, role, content) VALUES (?,?,?)').run(req.user.sub, 'user', messages[messages.length - 1].content);
  const reply = await chat(messages);
  db.prepare('INSERT INTO chat_messages (user_id, role, content) VALUES (?,?,?)').run(req.user.sub, 'assistant', reply);
  res.json({ reply });
});
router.get('/ai/history', authRequired, (req, res) => {
  res.json(db.prepare('SELECT role, content, created_at FROM chat_messages WHERE user_id=? ORDER BY id DESC LIMIT 100').all(req.user.sub).reverse());
});

// ---------- CSV analyzer ----------
const MAX_DATA_ROWS = 50000;

router.post('/csv/analyze', authRequired, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file required (field name: file)' });
  try {
    const { headers, data } = parseUpload(req.file);
    if (!headers.length || !data.length) return res.status(400).json({ error: 'empty or unparsable file' });

    const truncated = data.length > MAX_DATA_ROWS;
    const rows = truncated ? data.slice(0, MAX_DATA_ROWS) : data;

    // duplicate rows
    const seen = new Set(); let dupRows = 0;
    for (const r of rows) { const k = JSON.stringify(r); if (seen.has(k)) dupRows++; else seen.add(k); }

    const columns = headers.map((h, i) => {
      const vals = rows.map(r => r[i]).filter(v => v !== undefined && v !== null && String(v).trim() !== '');
      const missing = rows.length - vals.length;
      const numericCount = vals.filter(v => v !== '' && !isNaN(Number(v))).length;
      const isNum = vals.length && numericCount / vals.length > 0.8;
      const unique = new Set(vals.map(v => String(v))).size;
      const col = {
        name: h || `column_${i + 1}`, index: i,
        type: isNum ? 'number' : guessType(vals),
        missing, unique, total: rows.length,
        sample: vals.slice(0, 5).map(v => String(v)),
      };
      if (isNum) {
        const ns = vals.map(Number).filter(n => !isNaN(n));
        col.min = Math.min(...ns); col.max = Math.max(...ns);
        col.mean = +(ns.reduce((a, b) => a + b, 0) / ns.length).toFixed(2);
      }
      return col;
    });

    const totalCells = rows.length * headers.length;
    const missingTotal = columns.reduce((s, c) => s + c.missing, 0);
    const missingPct = totalCells ? (missingTotal / totalCells) * 100 : 0;
    const dupPct = rows.length ? (dupRows / rows.length) * 100 : 0;
    const quality = Math.max(0, Math.min(100, Math.round(100 - missingPct - dupPct * 2)));

    res.json({
      filename: req.file.originalname, rows: data.length, returnedRows: rows.length, truncated,
      headers, data: rows.map(r => r.map(v => (v === undefined || v === null) ? '' : v)),
      columns, quality,
      issues: {
        missingCells: missingTotal, duplicateRows: dupRows,
        emptyColumns: columns.filter(c => c.missing === c.total).map(c => c.name),
      },
    });
  } catch (e) {
    res.status(400).json({ error: `Could not parse file: ${e.message}` });
  }
});

function guessType(vals) {
  if (!vals.length) return 'empty';
  const sample = vals.slice(0, 200).map(v => String(v).trim());
  const bools = sample.filter(v => /^(true|false|yes|no|0|1)$/i.test(v)).length;
  if (bools / sample.length > 0.9) return 'boolean';
  const dates = sample.filter(v => !isNaN(Date.parse(v)) && /[-/:]/.test(v)).length;
  if (dates / sample.length > 0.8) return 'date';
  return 'string';
}

function parseUpload(file) {
  const name = (file.originalname || '').toLowerCase();
  const buf = file.buffer;
  if (name.endsWith('.json')) {
    const parsed = JSON.parse(buf.toString('utf8'));
    return normalizeJson(parsed);
  }
  if (/\.(xlsx|xls|xlsm|ods)$/.test(name)) {
    const XLSX = require('xlsx');
    const wb = XLSX.read(buf, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (!aoa.length) return { headers: [], data: [] };
    const headers = (aoa[0] || []).map(h => String(h ?? ''));
    const data = aoa.slice(1).filter(r => r.some(c => String(c ?? '').trim() !== ''))
      .map(r => headers.map((_, i) => r[i] ?? ''));
    return { headers, data };
  }
  // default: CSV
  const rows = parseCsv(buf.toString('utf8'));
  if (!rows.length) return { headers: [], data: [] };
  const headers = rows[0].map(h => String(h).trim());
  const data = rows.slice(1).filter(r => r.some(c => String(c).trim() !== ''));
  return { headers, data };
}

function normalizeJson(parsed) {
  if (Array.isArray(parsed) && parsed.length && typeof parsed[0] === 'object' && !Array.isArray(parsed[0])) {
    const headers = [...new Set(parsed.flatMap(o => Object.keys(o)))];
    return { headers, data: parsed.map(o => headers.map(h => o[h] ?? '')) };
  }
  if (Array.isArray(parsed) && parsed.length && Array.isArray(parsed[0])) {
    const headers = (parsed[0] || []).map((h, i) => String(h ?? `col_${i + 1}`));
    return { headers, data: parsed.slice(1).map(r => headers.map((_, i) => r[i] ?? '')) };
  }
  if (parsed && typeof parsed === 'object') {
    // { "data": [...] } or key -> rows
    for (const v of Object.values(parsed)) {
      if (Array.isArray(v) && v.length) return normalizeJson(v);
    }
  }
  return { headers: [], data: [] };
}

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  return lines.map(line => {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  });
}

// ---------- open ingest ----------
router.post('/ingest', apiKeyRequired, (req, res) => {
  const { events: evts, pipeline } = req.body || {};
  const list = Array.isArray(evts) ? evts : [req.body];
  let flagged = 0;
  for (const ev of list) {
    const problems = Array.isArray(ev?.problems) ? ev.problems : [];
    if (!problems.length) continue;
    flagged++;
    db.prepare('INSERT INTO quarantine (pipeline_id, reason, raw) VALUES (?,?,?)')
      .run(null, problems.join(','), JSON.stringify(ev).slice(0, 4000));
    // dedupe open incidents per problem-type
    for (const p of problems) {
      const type = p === 'schema_change' ? 'schema_change' : p === 'duplicate' ? 'duplicates' : 'bad_data';
      const open = db.prepare("SELECT id FROM incidents WHERE type=? AND status='open'").get(type);
      if (!open) {
        db.prepare('INSERT INTO incidents (pipeline_id, type, severity, title, detail) VALUES (?,?,?,?,?)')
          .run(null, type, 'warning', `Ingest flagged ${type.replace('_', ' ')}`,
            `Record ${ev.id || '?'} failed checks via /api/ingest: ${problems.join(', ')}`);
      }
    }
  }
  db.prepare('INSERT INTO audit_log (action, actor, detail) VALUES (?,?,?)')
    .run('ingest.received', `apikey:${req.apiKey.id}`, `${list.length} event(s) via /api/ingest, ${flagged} flagged`);
  events.publish('ingest', { count: list.length, flagged, pipeline });
  res.json({ ok: true, received: list.length, flagged });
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
