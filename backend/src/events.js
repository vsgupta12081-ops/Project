// Tiny pub/sub used to push live events to WebSocket clients.
const listeners = new Set();

function publish(topic, payload) {
  const msg = JSON.stringify({ topic, payload, ts: Date.now() });
  for (const fn of listeners) {
    try { fn(msg); } catch { /* ignore dead sockets */ }
  }
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

module.exports = { publish, subscribe };
