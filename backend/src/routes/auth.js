const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('../db');
const { sign, authRequired } = require('../auth');

const router = express.Router();
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();

function recordLogin(userId) {
  try {
    db.prepare("UPDATE users SET login_count = COALESCE(login_count,0) + 1, last_login_at = datetime('now') WHERE id = ?").run(userId);
  } catch {}
}
function roleFor(email) {
  return ADMIN_EMAIL && email.toLowerCase() === ADMIN_EMAIL ? 'admin' : 'user';
}
const pub = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role });

router.post('/signup', (req, res) => {
  const { email, name, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'email and password required' });
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (exists) return res.status(409).json({ error: 'Email already registered' });
  const hash = bcrypt.hashSync(password, 10);
  const role = roleFor(email);
  const r = db.prepare('INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(email, name || email.split('@')[0], hash, role);
  recordLogin(r.lastInsertRowid);
  const user = db.prepare('SELECT id, email, name, role FROM users WHERE id = ?').get(r.lastInsertRowid);
  res.status(201).json({ token: sign(user), user });
});

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !bcrypt.compareSync(password || '', user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  recordLogin(user.id);
  res.json({ token: sign(user), user: pub(user) });
});

router.post('/demo', (req, res) => {
  // One-click demo login: creates/uses demo@datarescue.app — counts as one login
  const email = 'demo@datarescue.app';
  let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) {
    const hash = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);
    const r = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)')
      .run(email, 'Demo User', hash);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
  }
  recordLogin(user.id);
  res.json({ token: sign(user), user: pub(user), demo: true });
});

router.get('/me', authRequired, (req, res) => {
  const user = db.prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?').get(req.user.sub);
  res.json(user);
});

module.exports = router;
