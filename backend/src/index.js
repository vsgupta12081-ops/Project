const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');
const YAML = require('yaml');
const swaggerUi = require('swagger-ui-express');

const authRoutes = require('./routes/auth');
const apiRoutes = require('./routes/api');
const events = require('./events');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const MODE = process.env.MODE || 'demo';

app.use(cors());
app.use(express.json({ limit: '25mb' }));

app.use('/api/auth', authRoutes);
app.use('/api', apiRoutes);

// Swagger UI at /docs (OpenAPI yaml at /openapi.yaml)
const specPath = path.join(__dirname, 'openapi.yaml');
if (fs.existsSync(specPath)) {
  const spec = YAML.parse(fs.readFileSync(specPath, 'utf8'));
  app.get('/openapi.yaml', (req, res) => res.type('application/yaml').send(fs.readFileSync(specPath)));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(spec));
}

// Serve built Angular app in production / demo deploy
const distDir = path.join(__dirname, '..', '..', 'frontend', 'dist', 'frontend', 'browser');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api|\/docs|\/openapi|\/health|\/ws).*/, (req, res) => res.sendFile(path.join(distDir, 'index.html')));
} else {
  // backend-only deployment (e.g. Docker full mode): send people to the API docs
  app.get('/', (req, res) => res.redirect('/docs'));
}

// HTTP server + WebSocket
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws) => {
  const unsub = events.subscribe((msg) => { if (ws.readyState === 1) ws.send(msg); });
  ws.on('close', unsub);
  ws.send(JSON.stringify({ topic: 'hello', payload: { mode: MODE }, ts: Date.now() }));
});

const COMMIT = process.env.RENDER_GIT_COMMIT || (() => { try { return require('child_process').execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'dev'; } })();

app.get('/health', (req, res) => {
  // self-explaining health: runs a light SELECT 1 so it also wakes the database
  let database;
  try {
    db.ping();
    database = { ok: true, engine: db.engine, persistent: db.persistent };
    if (db.degraded) { database.degraded = true; database.reason = db.degradedReason; }
    if (db.pgInfo) {
      const u = (process.env.DATABASE_URL || '').trim();
      const wantsSsl = /sslmode=(require|verify)/.test(u) || !/localhost|127\.0\.0\.1/.test(u);
      database.pg = { ...db.pgInfo, ssl: wantsSsl, last_error: db.lastPgError || undefined };
    }
  } catch (e) {
    database = { ok: false, engine: db.engine, reason: String(e && e.message || e).slice(0, 120) };
    if (db.pgInfo) database.pg = { ...db.pgInfo, last_error: db.lastPgError || undefined };
  }
  const ai = require('./gemini').status();
  res.json({
    ok: true,
    commit: COMMIT,
    mode: MODE,
    database,
    ai: { configured: ai.configured, working: ai.working, model: ai.model },
    uptime: Math.round(process.uptime()),
  });
});

server.listen(PORT, () => {
  console.log(`DataRescue backend (${MODE} mode) on http://localhost:${PORT}`);
  // no background stream by default — the user starts a Simulated stream
  // source explicitly from the UI (Priority: clean empty workspace).
});
