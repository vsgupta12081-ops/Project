const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('../db');
const { sign, authRequired } = require('../auth');

const router = express.Router();

router.post('/signup', (req, res) => {
  const { email, name, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'email and password required' });
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (exists) return res.status(409).json({ error: 'Email already registered' });
  const hash = bcrypt.hashSync(password, 10);
  const r = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)')
    .run(email, name || email.split('@')[0], hash);
  const user = db.prepare('SELECT id, email, name, role FROM users WHERE id = ?').get(r.lastInsertRowid);
  res.status(201).json({ token: sign(user), user });
});

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !bcrypt.compareSync(password || '', user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  res.json({ token: sign(user), user: { id: user.id, email: user.email, name: user.name, role: user.role } });
});

router.post('/demo', (req, res) => {
  // One-click demo login: creates/uses demo@datarescue.app
  const email = 'demo@datarescue.app';
  let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) {
    const hash = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);
    const r = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)')
      .run(email, 'Demo User', hash);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
  }
  res.json({ token: sign(user), user: { id: user.id, email: user.email, name: user.name, role: user.role }, demo: true });
});

router.get('/me', authRequired, (req, res) => {
  const user = db.prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?').get(req.user.sub);
  res.json(user);
});

module.exports = router;
