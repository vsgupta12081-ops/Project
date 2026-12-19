// Simulates Gemini 503s to verify retry + model fallback + null-on-total-failure.
process.env.GEMINI_API_KEY = 'fake-key-for-test';
process.env.GEMINI_MODELS = 'model-a,model-b';
const Module = require('module');
const orig = Module._load;
const calls = {};
Module._load = function (req, ...rest) {
  if (req === '@google/generative-ai') {
    return {
      GoogleGenerativeAI: class {
        getGenerativeModel(o) {
          const m = o.model;
          const fail = async () => { calls[m] = (calls[m] || 0) + 1; throw Object.assign(new Error('503 Service Unavailable - model is experiencing high demand'), { status: 503 }); };
          return { generateContent: fail, startChat: () => ({ sendMessage: fail }) };
        }
        async listModels() { return { models: [{ name: 'models/gemini-9.9-flash', supportedGenerationMethods: ['generateContent'] }] }; }
      }
    };
  }
  return orig.call(this, req, ...rest);
};
const g = require('../src/gemini.js');
const t0 = Date.now();
g.chat([{ role: 'user', content: 'hi' }]).then(r => {
  console.log('chat result:', r);
  console.log('calls:', JSON.stringify(calls), 'elapsed:', ((Date.now() - t0) / 1000).toFixed(1) + 's');
  console.log('status:', JSON.stringify(g.status()));
});
