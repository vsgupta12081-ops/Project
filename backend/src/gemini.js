// Gemini helper. If GEMINI_API_KEY is missing or a call fails, returns
// friendly built-in answers and records the real error for /api/ai/status.
const { GoogleGenerativeAI } = require('@google/generative-ai');

const MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
let genAI = null;
if (process.env.GEMINI_API_KEY) {
  try { genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY); }
  catch { genAI = null; }
}

let lastError = null; // { status, message } — never contains the key

function sanitize(e) {
  const msg = String(e?.message || e).replace(new RegExp(process.env.GEMINI_API_KEY || '\u0000', 'g'), '***');
  const status = e?.status || e?.response?.status || e?.error?.code || null;
  return { status, message: msg.slice(0, 300) };
}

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

async function explain(prompt) {
  if (!genAI) return mockAnswer(prompt);
  try {
    const model = genAI.getGenerativeModel({ model: MODEL });
    const result = await model.generateContent(prompt);
    lastError = null;
    return { explanation: result.response.text(), recommendation: '' };
  } catch (e) {
    lastError = sanitize(e);
    const m = mockAnswer(prompt);
    return { ...m, explanation: m.explanation.replace(/Simulated answer[^_]*_/, '') + ` (AI call failed: ${lastError.message})` };
  }
}

async function chat(messages) {
  if (!genAI) {
    const last = messages[messages.length - 1]?.content || '';
    const { explanation, recommendation } = mockAnswer(last);
    return `${explanation}\n\nRecommendation: ${recommendation}`;
  }
  try {
    const model = genAI.getGenerativeModel({ model: MODEL });
    const c = model.startChat({ history: messages.slice(0, -1).map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })) });
    const result = await c.sendMessage(messages[messages.length - 1].content);
    lastError = null;
    return result.response.text();
  } catch (e) {
    lastError = sanitize(e);
    return `Sorry, the AI assistant is unavailable right now (${lastError.status ? lastError.status + ': ' : ''}${lastError.message}).`;
  }
}

function status() {
  return {
    configured: !!process.env.GEMINI_API_KEY,
    working: !!genAI && !lastError,
    lastError,
    model: MODEL,
  };
}

module.exports = { explain, chat, status, hasGemini: !!genAI };
