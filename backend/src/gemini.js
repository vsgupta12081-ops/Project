// Gemini helper. If GEMINI_API_KEY is missing, returns friendly mock answers.
const { GoogleGenerativeAI } = require('@google/generative-ai');

let genAI = null;
if (process.env.GEMINI_API_KEY) {
  try { genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY); }
  catch { genAI = null; }
}

function mockAnswer(prompt) {
  const p = (prompt || '').toLowerCase();
  if (p.includes('incident') || p.includes('fail') || p.includes('error')) {
    return {
      explanation: "[Demo mode - no GEMINI_API_KEY set] This incident was most likely caused by a transient upstream failure or malformed records entering the pipeline. The recovery worker has already retried the batch and quarantined bad records.",
      recommendation: 'Check the source system logs around the incident timestamp, and consider adding schema validation before ingestion. Set GEMINI_API_KEY for real AI explanations.'
    };
  }
  return {
    explanation: '[Demo mode - no GEMINI_API_KEY set] Based on the data shown, quality looks mostly healthy with a few anomalies worth reviewing.',
    recommendation: 'Review flagged columns for missing values and consider adding alerts for unusual volume spikes.'
  };
}

async function explain(prompt) {
  if (!genAI) return mockAnswer(prompt);
  try {
    const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
    const result = await model.generateContent(prompt);
    return { explanation: result.response.text(), recommendation: '' };
  } catch (e) {
    return { ...mockAnswer(prompt), explanation: mockAnswer(prompt).explanation + ` (Gemini call failed: ${e.message})` };
  }
}

async function chat(messages) {
  if (!genAI) {
    const last = messages[messages.length - 1]?.content || '';
    const { explanation, recommendation } = mockAnswer(last);
    return `${explanation}\n\nRecommendation: ${recommendation}`;
  }
  try {
    const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
    const chat = model.startChat({ history: messages.slice(0, -1).map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })) });
    const result = await chat.sendMessage(messages[messages.length - 1].content);
    return result.response.text();
  } catch (e) {
    return `Sorry, the AI assistant is unavailable right now (${e.message}). Demo answers are shown when GEMINI_API_KEY is not configured.`;
  }
}

module.exports = { explain, chat, hasGemini: !!genAI };
