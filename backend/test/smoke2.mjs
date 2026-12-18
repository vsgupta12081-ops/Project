// Final smoke: source-centric flows. Usage: node test/smoke2.mjs <baseUrl>
const B = process.argv[2] || 'http://localhost:3100';
const j = async (p, o = {}) => { const r = await fetch(B + p, o); const t = await r.text(); try { return JSON.parse(t); } catch { return { _raw: t.slice(0, 200), _status: r.status }; } };
const post = (p, b, tok) => j(p, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(b) });
const get = (p, tok) => j(p, { headers: tok ? { authorization: `Bearer ${tok}` } : {} });
const upload = async (tok, name, csv) => { const fd = new FormData(); fd.append('file', new Blob([csv], { type: 'text/csv' }), name); return j('/api/sources/upload', { method: 'POST', headers: { authorization: `Bearer ${tok}` }, body: fd }); };
const results = []; const ok = (n, c, d = '') => { results.push(`${c ? 'PASS' : 'FAIL'} ${n}${d ? ' — ' + d : ''}`); };

const h = await get('/api/health'); ok('health', h.ok === true, `mode=${h.mode}`);
const login = await post('/api/auth/demo', {});
const tok = login.token; ok('demo login + empty workspace', !!tok && (await get('/api/sources', tok)).length === 0);

const keyRes = await post('/api/integrations/keys', { label: 'smoke' }, tok); const APIKEY = keyRes.key || keyRes.api_key;
const csv = 'id,name,amount,email\n1,Alice,100,a@x.com\n2,Bob,,b@x.com\n2,Bob,,b@x.com\n3,Carol,-50,c@x.com\n4,,400,d@x.com\n5,Eve,abc,e@x.com\n';
const up = await upload(tok, 'dirty.csv', csv);
const sid = up.source?.id; ok('upload dirty csv -> source', !!sid, `src=${sid} q=${up.source?.quality}`);
ok('derived findings (incidents/quarantine/approval)', up.source && (await get(`/api/incidents?source=${sid}`, tok)).length >= 1 && (await get(`/api/quarantine?source=${sid}`, tok)).length >= 1, '');
const an = await get(`/api/sources/${sid}/analysis`, tok); ok('stored analysis reload', !!an.headers?.length, `${an.rows} rows`);
const rp = await getText(`/api/sources/${sid}/cleaned.csv`, tok); ok('report download', typeof rp === 'string' && rp.includes('id'), `${(rp||'').length}b`);
async function getText(p, tok) { const r = await fetch(B + p, { headers: { authorization: `Bearer ${tok}` } }); return r.text(); }
const al = await get(`/api/alerts?source=${sid}`, tok); ok('alerts for source', Array.isArray(al) && al.length >= 1, `${al.length}`);
const au = await get(`/api/audit?source=${sid}`, tok); ok('audit for source', Array.isArray(au) && au.length >= 1, `${au.length}`);

const up2 = await upload(tok, 'clean.csv', 'id,val\n1,10\n2,20\n3,30\n');
await post(`/api/sources/${up2.source.id}/select`, {}, tok);
ok('switch source isolates data', (await get(`/api/incidents?source=${sid}`, tok)).length >= 1 && (await get(`/api/incidents?source=${up2.source.id}`, tok)).length === 0);
await fetch(B + `/api/sources/${up2.source.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${tok}` } });
await fetch(B + `/api/sources/${sid}`, { method: 'DELETE', headers: { authorization: `Bearer ${tok}` } });
ok('remove clears derived data', (await get(`/api/incidents?source=${sid}`, tok)).length === 0);

const ing = await j('/api/ingest', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': APIKEY }, body: JSON.stringify({ event_type: 'record', id: 'x1', amount: 'NaN', problems: ['invalid_amount'] }) });
const ingQ = await get(`/api/quarantine?source=${ing.source_id || ''}`, tok); ok('ingest flagged -> quarantine+incident', (await get('/api/incidents', tok)).length >= 1, 'incident raised');
const ais = await get('/api/ai/status', tok); ok('ai/status', typeof ais.configured === 'boolean', JSON.stringify(ais).slice(0, 90));
const chat = await post('/api/ai/chat', { messages: [{ role: 'user', content: 'Summarize my data' }] }, tok);
ok('ai chat', !!chat.reply, (chat.reply || '').slice(0, 50));
await post('/api/ingest', { event_type: 'record', payload: { id: 'live1', amount: 5 }, flagged: false }, tok);
const ingRes = await j('/api/ingest', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': APIKEY }, body: JSON.stringify({ event_type: 'record', id: 'live2', amount: 7 }) }); const lsid = ingRes.source_id || ingRes.source?.id; const lsrc = lsid ? await get(`/api/sources/${lsid}`, tok) : null; ok('ingest creates live-stream source', !!lsrc, lsrc ? lsrc.type + '/' + lsrc.name : JSON.stringify(ingRes).slice(0,80));

console.log('\n' + results.join('\n'));
const fails = results.filter(r => r.startsWith('FAIL'));
console.log(`\n${results.length - fails.length}/${results.length} PASS`);
process.exit(fails.length ? 1 : 0);
