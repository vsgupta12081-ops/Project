// E2E: inject failure -> detect -> auto recover (demo mode engine).
const { test } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 3123;
const BASE = `http://localhost:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-e2e-'));

function waitForHealth(retries = 40) {
  return new Promise((resolve, reject) => {
    const tryOnce = (n) => {
      fetch(`${BASE}/health`).then(r => r.ok ? resolve() : n-- > 0 ? setTimeout(() => tryOnce(n), 500) : reject(new Error('health timeout')))
        .catch(() => n-- > 0 ? setTimeout(() => tryOnce(n), 500) : reject(new Error('health timeout')));
    };
    tryOnce(retries);
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('e2e: inject bad data -> incident + quarantine -> auto resolve', { timeout: 90000 }, async (t) => {
  const server = spawn(process.execPath, ['src/index.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), MODE: 'demo', DATA_DIR, JWT_SECRET: 'e2e-secret' },
    stdio: 'ignore',
  });
  t.after(() => server.kill());
  await waitForHealth();

  const login = await fetch(`${BASE}/api/auth/demo`, { method: 'POST' }).then(r => r.json());
  const H = { Authorization: `Bearer ${login.token}`, 'Content-Type': 'application/json' };

  // inject failure
  await fetch(`${BASE}/api/simulator/fault`, { method: 'POST', headers: H, body: JSON.stringify({ type: 'bad_data' }) });

  // detect: quarantine rows + open incident appear
  let quarantined = 0, incident = null;
  for (let i = 0; i < 30 && !(quarantined > 0 && incident); i++) {
    await sleep(1000);
    quarantined = (await fetch(`${BASE}/api/quarantine`, { headers: H }).then(r => r.json())).length;
    const incs = await fetch(`${BASE}/api/incidents`, { headers: H }).then(r => r.json());
    incident = incs.find(x => x.type === 'bad_data' && x.status === 'open');
  }
  assert.ok(quarantined > 0, 'expected quarantined records');
  assert.ok(incident, 'expected open bad_data incident');

  // auto recover: after fault window + repair delay the incident resolves
  let resolved = null;
  for (let i = 0; i < 45 && !resolved; i++) {
    await sleep(1000);
    const incs = await fetch(`${BASE}/api/incidents`, { headers: H }).then(r => r.json());
    resolved = incs.find(x => x.id === incident.id && x.status === 'resolved');
  }
  assert.ok(resolved, 'expected incident to be auto-resolved by recovery worker');

  // audit log captured recovery actions
  const audit = await fetch(`${BASE}/api/audit`, { headers: H }).then(r => r.json());
  assert.ok(audit.some(a => a.action.startsWith('repair.') || a.action.includes('fault')), 'expected audit entries');
});
