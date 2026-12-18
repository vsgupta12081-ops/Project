// Unit tests: quality checks + recovery-related engine logic.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-test-'));
process.env.JWT_SECRET = 'test-secret';
process.env.MODE = 'demo';

const engine = require('../src/engine');
const { runChecks, genRecord } = engine._test;
const db = require('../src/db');

test('runChecks passes a healthy record', () => {
  const rec = { id: 'x1', customer: 'c1', amount: 42.5, ts: new Date().toISOString() };
  assert.deepStrictEqual(runChecks(rec), []);
});

test('runChecks flags invalid amount and missing field', () => {
  const rec = { id: 'x2', amount: 'N/A' };
  const problems = runChecks(rec);
  assert.ok(problems.includes('invalid_amount'));
  assert.ok(problems.includes('missing_field'));
});

test('duplicate fault produces flagged records', () => {
  engine.injectFault('duplicates');
  const rec = genRecord();
  assert.ok(String(rec.id).startsWith('dup-'));
  assert.ok(runChecks(rec).includes('duplicate'));
  engine.clearFault();
});

test('bad_data fault produces invalid values', () => {
  engine.injectFault('bad_data');
  let sawBad = false;
  for (let i = 0; i < 30 && !sawBad; i++) {
    const p = runChecks(genRecord());
    if (p.includes('invalid_amount') || p.includes('missing_field')) sawBad = true;
  }
  assert.ok(sawBad, 'expected at least one bad record within 30 tries');
  engine.clearFault();
});

test('schema fault adds unexpected field', () => {
  engine.injectFault('schema');
  const rec = genRecord();
  assert.ok(rec.new_field_xyz !== undefined);
  assert.ok(runChecks(rec).includes('schema_change'));
  engine.clearFault();
});

test('injectFault creates approval for risky schema change', () => {
  engine.injectFault('schema');
  const row = db.prepare("SELECT * FROM approvals WHERE status='pending'").get();
  assert.ok(row, 'expected pending approval');
  assert.strictEqual(row.action, 'update_schema');
  engine.clearFault();
});

test('quarantine + audit logging helpers work via db', () => {
  db.prepare('INSERT INTO quarantine (pipeline_id, reason, raw) VALUES (?,?,?)')
    .run(1, 'test', '{"a":1}');
  const q = db.prepare('SELECT * FROM quarantine ORDER BY id DESC LIMIT 1').get();
  assert.strictEqual(q.reason, 'test');
});
