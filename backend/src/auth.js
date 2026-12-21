const jwt = require('jsonwebtoken');

const SECRET = (process.env.JWT_SECRET || '').trim();
if (!SECRET) {
  console.error('FATAL: JWT_SECRET environment variable is not set. Set it before starting the backend (see .env.example).');
  process.exit(1);
}
const EXPIRES = process.env.JWT_EXPIRES_IN || '7d';

function sign(user) {
  return jwt.sign({ sub: user.id, email: user.email, role: user.role }, SECRET, { expiresIn: EXPIRES });
}

function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Missing token' });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'invalid_token' });
  }
}

// API-key auth for /api/ingest (X-API-Key header or ?key=)
function apiKeyRequired(req, res, next) {
  const db = require('./db');
  const key = req.headers['x-api-key'] || req.query.key;
  if (!key) return res.status(401).json({ error: 'Missing API key (X-API-Key header)' });
  const row = db.prepare('SELECT * FROM api_keys WHERE key = ?').get(key);
  // also accept the env-provided ingest key (used by Spark/full mode before UI keys exist)
  if (!row && process.env.INGEST_API_KEY && key === process.env.INGEST_API_KEY) {
    req.apiKey = { id: 0, key };
    return next();
  }
  if (!row) return res.status(403).json({ error: 'Invalid API key' });
  req.apiKey = row;
  next();
}

module.exports = { sign, authRequired, apiKeyRequired, SECRET };
