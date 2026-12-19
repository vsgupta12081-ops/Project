// Gemini helper. Models come from GEMINI_MODELS (comma-separated; default:
// primary flash -> flash-lite -> newest flash found via ListModels). Transient
// 429/503 errors are retried with backoff; on persistent failure we fall back
// to the next model, then the caller shows a built-in summary. The real error
// (never the key) is kept for /api/ai/status.
const { GoogleGenerativeAI } = require('@google/generative-ai');

const PRIMARY = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const MODELS = (process.env.GEMINI_MODELS || `${PRIMARY},gemini-3.8-flash-lite,auto`)
  .split(',').map(s => s.trim()).filter(Boolean);
let genAI = null;
if (process.env.GEMINI_API_KEY) {
  try { genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY); }
  catch { genAI = null; }
}

const BACKOFF_MS = [800, 2000];
const TOTAL_BUDGET_MS = 8000;   // hard cap — frontend timeout is 20s, stay well under
const MODEL_GOOD_MS = 5 * 60 * 1000;
let lastError = null;   // { status, message } — never contains the key
let stats = { retries: 0, model: null };
let goodModel = null, goodModelUntil = 0;
let modelLookup = null; // in-flight ListModels promise

const sleep = ms => new Promise(r => setTimeout(r, ms));
const code = e => e?.status || e?.response?.status || e?.error?.code || null;
const isTransient = e => {
  const s = code(e);
  return s === 429 || s === 503 ||
    /high demand|overloaded|unavailable|rate.?limit|try again/i.test(String(e?.message || ''));
};
const is404 = e => {
  const s = code(e);
  return s === 404 || /no longer available|not found|404/i.test(String(e?.message || ''));
};

function sanitize(e) {
  const msg = String(e?.message || e).replace(new RegExp(process.env.GEMINI_API_KEY || '', 'g'), '***');
  return { status: code(e), message: msg.slice(0, 300) };
}

// Newest "flash" model supporting generateContent, via ListModels (cached in-flight).
async function resolveFlashModel() {
  if (!modelLookup) {
    modelLookup = (async () => {
      const list = await genAI.listModels();
      const cands = (list?.models || []).filter(m =>
        /flash/i.test(m.name || '') &&
        (m.supportedGenerationMethods || []).includes('generateContent'));
      if (!cands.length) return null;
      cands.sort((a, b) => String(b.name).localeCompare(String(a.name)));
      return String(cands[0].name).replace(/^models\//, '');
    })().finally(() => { modelLookup = null; });
  }
  return modelLookup;
}

// Ordered candidate models; the last-known-good model is tried first for a few minutes.
async function candidates() {
  const out = [];
  for (const m of MODELS) {
    if (m === 'auto') {
      const p = await resolveFlashModel().catch(() => null);
      if (p) out.push(p);
    } else out.push(m);
  }
  const uniq = [...new Set(out.filter(Boolean))];
  if (goodModel && Date.now() < goodModelUntil) {
    const i = uniq.indexOf(goodModel);
    if (i > 0) uniq.unshift(...uniq.splice(i, 1));
  }
  return uniq;
}

function currentModel() { return stats.model || goodModel || PRIMARY; }

function mockAnswer(prompt) {
  const p = (prompt || '').toLowerCase();
  const note = '\n\n_Simulated answer — connect a working GEMINI_API_KEY for real AI insights._';
  if (p.includes('incident') || p.includes('fail') || p.includes('error')) {
    return {
      explanation: 'This incident was most likely caused by a transient upstream failure or malformed records entering the pipeline. The recovery worker has already retried the batch and quarantined bad records.' + note,
      recommendation: 'Check the source system logs around the incident timestamp, and consider adding schema validation before ingestion.'
    };
  }
  return {
    explanation: 'Based on the data shown, quality looks mostly healthy with a few anomalies worth reviewing.' + note,
    recommendation: 'Review flagged columns for missing values and consider adding alerts for unusual volume spikes.'
  };
}

// Race fn(model) against the remaining time budget so a hung request can't exceed it.
function withTimeout(promise, ms) {
  let t;
  const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error('request timeout'), { status: 503 })), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

// Try each candidate model; per model retry transient errors with backoff.
// Returns the text, or null when every model failed or the 8s budget is spent.
// fn(modelName) -> Promise<string>.
async function generate(fn) {
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  let lastErr = null;
  for (const model of await candidates()) {
    for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt++) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      try {
        const text = await withTimeout(fn(model), Math.min(4000, remaining));
        goodModel = model; goodModelUntil = Date.now() + MODEL_GOOD_MS;
        stats.model = model; stats.retries = 0; lastError = null;
        return text;
      } catch (e) {
        lastErr = e;
        if (is404(e)) break;                    // wrong model name -> next candidate
        if (isTransient(e) && attempt < BACKOFF_MS.length && Date.now() + BACKOFF_MS[attempt] < deadline) {
          stats.retries++;
          await sleep(BACKOFF_MS[attempt]);
          continue;
        }
        break;                                  // non-transient or budget spent -> next model
      }
    }
    if (Date.now() > deadline) break;
  }
  lastError = sanitize(lastErr || new Error('all models failed'));
  return null;
}

async function explain(prompt) {
  if (!genAI) return mockAnswer(prompt);
  const text = await generate(async (m) => {
    const model = genAI.getGenerativeModel({ model: m });
    const result = await model.generateContent(prompt);
    return result.response.text();
  });
  return text === null ? null : { explanation: text, recommendation: '' };
}

async function chat(messages) {
  if (!genAI) {
    const last = messages[messages.length - 1]?.content || '';
    const { explanation, recommendation } = mockAnswer(last);
    return `${explanation}\n\nRecommendation: ${recommendation}`;
  }
  return generate(async (m) => {
    const model = genAI.getGenerativeModel({ model: m });
    const c = model.startChat({ history: messages.slice(0, -1).map(x => ({ role: x.role === 'assistant' ? 'model' : 'user', parts: [{ text: x.content }] })) });
    const result = await c.sendMessage(messages[messages.length - 1].content);
    return result.response.text();
  });
}

function status() {
  return {
    configured: !!process.env.GEMINI_API_KEY,
    working: !!genAI && !lastError,
    lastError,
    model: currentModel(),
    retries: stats.retries,
  };
}

module.exports = { explain, chat, status, hasGemini: !!genAI };
