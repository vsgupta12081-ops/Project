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

// Decode buffer: UTF-8 (with/without BOM) or Latin-1 fallback.
function decodeText(buf) {
  if (buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) return buf.slice(3).toString('utf8');
  const u8 = buf.toString('utf8');
  return u8.includes('') ? buf.toString('latin1') : u8;
}

// Real type from magic bytes, not the extension.
function detectKind(buf) {
  if (buf[0] === 0x50 && buf[1] === 0x4b) return 'excel';          // PK zip = .xlsx/.xlsm
  if (buf[0] === 0xD0 && buf[1] === 0xCF && buf[2] === 0x11 && buf[3] === 0xE0) return 'excel'; // OLE2 = .xls
  const head = buf.slice(0, 4096).toString('utf8').trimStart();
  if (head[0] === '{' || head[0] === '[') return 'json';
  return 'csv';
}

function cleanValue(v) {
  let s = String(v ?? '').trim();
  if (s.length > 1 && s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1).trim();
  return s;
}

function guessDelimiter(text) {
  const line = text.split(/\r?\n/).find(l => l.trim()) || '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (!q && ch in counts) counts[ch]++;
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : ',';
}

// Drop columns that are completely empty; returns dropped names for reporting.
function dropEmptyColumns(headers, data) {
  if (!data.length) return { headers, data, dropped: [] };
  const keep = [];
  const dropped = [];
  for (let i = 0; i < headers.length; i++) {
    const any = data.some(r => String(r[i] ?? '').trim() !== '');
    (any ? keep : dropped).push(i);
  }
  if (!dropped.length) return { headers, data, dropped: [] };
  const dropSet = new Set(dropped);
  const names = dropped.map(i => headers[i]);
  return {
    headers: keep.map(i => headers[i]),
    data: data.map(r => keep.map(i => r[i] ?? '')),
    dropped: names,
  };
}

function parseUpload(file) {
  const buf = file.buffer;
  const kind = detectKind(buf);
  let headers = [], data = [], dropped = [];

  if (kind === 'json') {
    const { headers: h, data: d } = normalizeJson(JSON.parse(decodeText(buf)));
    headers = h; data = d;
  } else if (kind === 'excel') {
    const XLSX = require('xlsx');
    const wb = XLSX.read(buf, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (aoa.length) {
      headers = (aoa[0] || []).map(h => cleanValue(h));
      data = aoa.slice(1).filter(r => r.some(c => cleanValue(c) !== ''))
        .map(r => headers.map((_, i) => cleanValue(r[i])));
    }
  } else {
    const text = decodeText(buf);
    const delim = guessDelimiter(text);
    const rows = parseCsv(text, delim);
    if (rows.length) {
      headers = rows[0].map(h => cleanValue(h));
      data = rows.slice(1).filter(r => r.some(c => cleanValue(c) !== ''))
        .map(r => headers.map((_, i) => cleanValue(r[i])));
    }
  }

  if (!headers.length || !data.length) {
    const ext = (file.originalname || '').split('.').pop();
    throw new Error(`unsupported or empty file (detected type: ${kind}, extension: .${ext}) — use CSV, Excel (.xlsx/.xls) or JSON`);
  }
  ({ headers, data, dropped } = dropEmptyColumns(headers, data));
  return { headers, data, droppedEmpty: dropped };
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

function parseCsv(text, delim = ',') {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  return lines.map(line => {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  });
}

module.exports = { parseUpload, computeAnalysis, MAX_DATA_ROWS };
