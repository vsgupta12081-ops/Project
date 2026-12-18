// DataRescue smoke test — run: node test/smoke.mjs [baseUrl]
// Covers: health, auth, dashboard, WS live updates, all fault injections,
// approval queue, CSV analyze (3 samples), AI chat, report data endpoints.
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const WebSocket = require('ws');
const BASE = process.argv[2] || 'http://localhost:3100';
const SAMPLES = join(dirname(fileURLToPath(import.meta.url)), '../../frontend/public/samples');

const results = [];
const check = (name, ok, extra = '') => {
  results.push([name, ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function api(path, opts = {}, token) {
  const r = await fetch(BASE + '/api' + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) },
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

// 1. health
{
  const r = await fetch(BASE + '/health').then(r => r.json());
  check('health endpoint', r.ok === true, `mode=${r.mode}`);
}

// 2. demo login
let token;
{
  const r = await api('/auth/demo', { method: 'POST', body: '{}' });
  token = r.body?.token;
  check('demo login', r.status === 200 && !!token);
}
const auth = t => api(t, {}, token);

// 3. dashboard data
{
  const r = await auth('/dashboard');
  check('dashboard data', r.status === 200 && Array.isArray(r.body?.pipelines), `pipelines=${r.body?.pipelines?.length}`);
}

// 4. WS live updates
{
  const ok = await new Promise(resolve => {
    const ws = new WebSocket(BASE.replace('http', 'ws') + '/ws');
    const to = setTimeout(() => { ws.close(); resolve(false); }, 8000);
    ws.on('message', m => {
      const msg = JSON.parse(m);
      if (msg.topic && msg.topic !== 'hello') { clearTimeout(to); ws.close(); resolve(true); }
    });
    ws.on('error', () => { clearTimeout(to); resolve(false); });
  });
  check('dashboard live updates (WS)', ok);
}

// 5. fault injections (4 types) + pipeline stop/start
for (const t of ['bad_data', 'duplicates', 'schema', 'delay']) {
  const r = await api('/simulator/fault', { method: 'POST', body: JSON.stringify({ type: t }) }, token);
  check(`fault injection: ${t}`, r.status === 200 && r.body?.ok);
  await api('/simulator/clear', { method: 'POST', body: '{}' }, token);
  await sleep(300);
}
{
  const r1 = await api('/simulator/stop-pipeline', { method: 'POST', body: '{}' }, token);
  await sleep(8000); // recovery worker restarts stopped job after ~6s
  const r2 = await api('/simulator/start-pipeline', { method: 'POST', body: '{}' }, token);
  const audit = await auth('/audit');
  const restarted = audit.body?.some(a => /restart/i.test(a.action + ' ' + (a.detail || '')));
  check('pipeline stop -> auto-restart', r1.status === 200 && r2.status === 200 && !!restarted);
}

// 6. incidents + quarantine produced by faults
await sleep(6000);
{
  const inc = await auth('/incidents');
  const quar = await auth('/quarantine');
  check('incidents detected', inc.status === 200 && inc.body.length > 0, `${inc.body?.length} open`);
  check('quarantine populated', quar.status === 200 && quar.body.length > 0, `${quar.body?.length} records`);
}

// 7. approval queue (schema fault creates risky approval)
{
  await api('/simulator/fault', { method: 'POST', body: JSON.stringify({ type: 'schema' }) }, token);
  await sleep(5000);
  await api('/simulator/clear', { method: 'POST', body: '{}' }, token);
  const ap = await auth('/approvals');
  check('approval queue', ap.status === 200 && ap.body.length > 0, `${ap.body?.length} pending`);
}

// 8. CSV analyze x3 samples
for (const f of ['sales.csv', 'students.csv', 'bank.csv']) {
  const fd = new FormData();
  fd.append('file', new Blob([readFileSync(join(SAMPLES, f))]), f);
  const r = await fetch(BASE + '/api/csv/analyze', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
  const b = await r.json().catch(() => null);
  const ok = r.status === 200 && b?.rows > 0 && b?.columns?.length > 0 && typeof b?.quality === 'number';
  check(`csv analyze: ${f}`, ok, b ? `${b.rows} rows x ${b.headers?.length} cols, quality ${b.quality}` : `HTTP ${r.status}`);
}

// 9. AI assistant chat + explain
{
  const r = await api('/ai/chat', { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: 'Summarize my pipeline health' }] }) }, token);
  const reply = r.body?.reply || '';
  check('AI assistant chat', r.status === 200 && reply.length > 10, `${reply.length} chars`);
  check('AI answer has no demo prefix', !reply.includes('[Demo mode'));
  const e = await api('/ai/explain', { method: 'POST', body: JSON.stringify({ prompt: 'explain this incident' }) }, token);
  check('AI explain', e.status === 200 && (e.body?.explanation || '').length > 10);
}

// 10. report data sources (reports page exports these)
{
  const [inc, quar, aud] = await Promise.all([auth('/incidents'), auth('/quarantine'), auth('/audit')]);
  check('reports data (incidents/quarantine/audit)',
    [inc, quar, aud].every(r => r.status === 200 && Array.isArray(r.body)));
}

const failed = results.filter(r => !r[1]);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
