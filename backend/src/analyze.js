// File parsing + column analysis shared by /csv/analyze and /api/sources/upload.
const MAX_DATA_ROWS = 100000;

function guessType(vals) {
  if (!vals.length) return 'empty';
  const sample = vals.slice(0, 200).map(v => String(v).trim());
  const bools = sample.filter(v => /^(true|false|yes|no|0|1)$/i.test(v)).length;
  if (bools / sample.length > 0.9) return 'boolean';
  const dates = sample.filter(v => !isNaN(Date.parse(v)) && /[-/:]/.test(v)).length;
  if (dates / sample.length > 0.8) return 'date';
  return 'string';
}

function computeAnalysis(headers, data) {
  const truncated = data.length > MAX_DATA_ROWS;
  const rows = truncated ? data.slice(0, MAX_DATA_ROWS) : data;

  const seen = new Set(); let dupRows = 0;
  const dupIdx = new Set();
  rows.forEach((r, i) => { const k = JSON.stringify(r); if (seen.has(k)) { dupRows++; dupIdx.add(i); } else seen.add(k); });

  const columns = headers.map((h, i) => {
    const vals = rows.map(r => r[i]).filter(v => v !== undefined && v !== null && String(v).trim() !== '');
    const missing = rows.length - vals.length;
    const numericCount = vals.filter(v => v !== '' && !isNaN(Number(v))).length;
    const isNum = vals.length && numericCount / vals.length > 0.8;
    const numericRatio = vals.length ? numericCount / vals.length : 0;
    const col = {
      name: h || `column_${i + 1}`, index: i,
      type: isNum ? 'number' : guessType(vals), numericRatio,
      missing, unique: new Set(vals.map(v => String(v))).size, total: rows.length,
      sample: vals.slice(0, 5).map(v => String(v)),
    };
    if (isNum) {
      const ns = vals.map(Number).filter(n => !isNaN(n));
      if (ns.length) {
        col.min = Math.min(...ns); col.max = Math.max(...ns);
        col.mean = +(ns.reduce((a, b) => a + b, 0) / ns.length).toFixed(2);
      }
    }
    return col;
  });

  const totalCells = rows.length * headers.length;
  const missingTotal = columns.reduce((s, c) => s + c.missing, 0);
  const missingPct = totalCells ? (missingTotal / totalCells) * 100 : 0;
  const dupPct = rows.length ? (dupRows / rows.length) * 100 : 0;
  const quality = Math.max(0, Math.min(100, Math.round(100 - missingPct - dupPct * 2)));

  // outliers per numeric column (mean +/- 3 sd), capped report
  const outliers = {};
  for (const c of columns.filter(c => c.type === 'number')) {
    const ns = rows.map(r => Number(r[c.index])).filter(n => !isNaN(n));
    if (ns.length < 10) continue;
    const mean = ns.reduce((a, b) => a + b, 0) / ns.length;
    const sd = Math.sqrt(ns.reduce((s, n) => s + (n - mean) ** 2, 0) / ns.length) || 1;
    const cnt = ns.filter(n => Math.abs(n - mean) > 3 * sd).length;
    if (cnt) outliers[c.name] = cnt;
  }

  return {
    rows: data.length, returnedRows: rows.length, truncated,
    headers, data: rows.map(r => r.map(v => (v === undefined || v === null) ? '' : v)),
    columns, quality,
    issues: {
      missingCells: missingTotal, duplicateRows: dupRows, dupIdx: [...dupIdx],
      emptyColumns: columns.filter(c => c.missing === c.total).map(c => c.name),
      outliers,
    },
    _stats: { missingPct: +missingPct.toFixed(2), dupPct: +dupPct.toFixed(2) },
  };
}

function parseUpload(file) {
  const name = (file.originalname || '').toLowerCase();
  const buf = file.buffer;
  if (name.endsWith('.json')) {
    const parsed = JSON.parse(buf.toString('utf8'));
    return normalizeJson(parsed);
  }
  if (/\.(xlsx|xls|xlsm|ods)$/.test(name)) {
    const XLSX = require('xlsx');
    const wb = XLSX.read(buf, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (!aoa.length) return { headers: [], data: [] };
    const headers = (aoa[0] || []).map(h => String(h ?? ''));
    const data = aoa.slice(1).filter(r => r.some(c => String(c ?? '').trim() !== ''))
      .map(r => headers.map((_, i) => r[i] ?? ''));
    return { headers, data };
  }
  const rows = parseCsv(buf.toString('utf8'));
  if (!rows.length) return { headers: [], data: [] };
  const headers = rows[0].map(h => String(h).trim());
  const data = rows.slice(1).filter(r => r.some(c => String(c).trim() !== ''));
  return { headers, data };
}

function normalizeJson(parsed) {
  if (Array.isArray(parsed) && parsed.length && typeof parsed[0] === 'object' && !Array.isArray(parsed[0])) {
    const headers = [...new Set(parsed.flatMap(o => Object.keys(o)))];
    return { headers, data: parsed.map(o => headers.map(h => o[h] ?? '')) };
  }
  if (Array.isArray(parsed) && parsed.length && Array.isArray(parsed[0])) {
    const headers = (parsed[0] || []).map((h, i) => String(h ?? `col_${i + 1}`));
    return { headers, data: parsed.slice(1).map(r => headers.map((_, i) => r[i] ?? '')) };
  }
  if (parsed && typeof parsed === 'object') {
    for (const v of Object.values(parsed)) {
      if (Array.isArray(v) && v.length) return normalizeJson(v);
    }
  }
  return { headers: [], data: [] };
}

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

module.exports = { parseUpload, computeAnalysis, MAX_DATA_ROWS };
