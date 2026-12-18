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
  raiseStoppedIncident();
  res.json({ ok: true });
});
router.post('/simulator/start-pipeline', authRequired, (req, res) => {
  db.prepare("UPDATE pipelines SET status='running' WHERE id=?").run(engine.PIPELINE.id);
  engine.start();
  res.json({ ok: true });
});
function raiseStoppedIncident() {
  db.prepare('INSERT INTO incidents (pipeline_id, type, severity, title, detail) VALUES (?,?,?,?,?)')
    .run(engine.PIPELINE.id, 'pipeline_stopped', 'critical', 'Pipeline stopped unexpectedly', 'Job terminated - auto recovery will restart it.');
}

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
router.post('/csv/analyze', authRequired, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file required (field name: file)' });
  const text = req.file.buffer.toString('utf8');
  const name = req.file.originalname;
  // Lightweight analysis: parse CSV, detect columns/types, basic stats.
  const rows = parseCsv(text);
  if (!rows.length) return res.status(400).json({ error: 'empty or unparsable file' });
  const headers = rows[0];
  const data = rows.slice(1);
  const columns = headers.map((h, i) => {
    const vals = data.map(r => r[i]).filter(v => v !== undefined && v !== '');
    const numeric = vals.filter(v => !isNaN(Number(v)) && v !== '').length;
    const missing = data.length - vals.length;
    const unique = new Set(vals).size;
    return {
      name: h, index: i,
      type: numeric / Math.max(vals.length, 1) > 0.8 ? 'number' : 'string',
      missing, unique, sample: vals.slice(0, 5)
    };
  });
  const missingTotal = columns.reduce((s, c) => s + c.missing, 0);
  const quality = Math.max(0, Math.round(100 - (missingTotal / Math.max(data.length * headers.length, 1)) * 100));
  res.json({ filename: name, rows: data.length, columns, preview: data.slice(0, 50), quality });
});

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
  db.prepare('INSERT INTO audit_log (action, actor, detail) VALUES (?,?,?)')
    .run('ingest.received', `apikey:${req.apiKey.id}`, `${list.length} event(s) via /api/ingest`);
  events.publish('ingest', { count: list.length, pipeline });
  res.json({ ok: true, received: list.length });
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
