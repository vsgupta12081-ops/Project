const jwt = require('jsonwebtoken');

let SECRET = (process.env.JWT_SECRET || '').trim();
if (!SECRET) {
  // never crash on boot: random per-run secret (sessions end on restart)
  SECRET = require('crypto').randomBytes(32).toString('hex');
  console.warn('WARNING: JWT_SECRET is not set — using a random secret for this run; all sessions end on restart.');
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
