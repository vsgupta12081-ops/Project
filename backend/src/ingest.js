// Shared ingest pipeline: used by POST /api/ingest (Spark/feeder/external)
// and by the file replay engine. Flags bad records into quarantine, raises
// deduped incidents + alerts, bumps the live-stream source, audits, publishes.
const db = require('./db');
const sources = require('./sources');
const events = require('./events');

function ingestEvents({ userId, pipeline, list, actor = 'ingest', sourceId = null }) {
  const src = sourceId ? sources.getSource(sourceId) : sources.streamSourceFor(userId, pipeline || 'default');
  if (!src) throw new Error('source not found');
  let flagged = 0;
  for (const ev of list) {
    const problems = Array.isArray(ev?.problems) ? ev.problems : [];
    if (!problems.length) continue;
    flagged++;
    db.prepare('INSERT INTO quarantine (source_id, reason, raw) VALUES (?,?,?)')
      .run(src.id, problems.join(','), JSON.stringify(ev).slice(0, 4000));
    if (problems.includes('checkpoint_reset')) {
      db.prepare('INSERT INTO audit_log (source_id, action, actor, detail, result) VALUES (?,?,?,?,?)')
        .run(src.id, 'recovery.checkpoint_reset', 'spark', `Spark checkpoint corrupted — cleared and query restarted (${String(ev.detail || '').slice(0, 200)})`, 'ok');
    }
    for (const p of problems) {
      const type = p === 'schema_change' ? 'schema_change' : p === 'duplicate' ? 'duplicates' : 'bad_data';
      const open = db.prepare("SELECT id FROM incidents WHERE source_id=? AND type=? AND status='open'").get(src.id, type);
      if (!open) {
        db.prepare('INSERT INTO incidents (source_id, type, severity, title, detail) VALUES (?,?,?,?,?)')
          .run(src.id, type, 'warning', `Live stream flagged ${type.replace('_', ' ')}`,
            `Record ${ev.id || '?'} failed checks (${actor}) on "${src.name}": ${problems.join(', ')}`);
        db.prepare('INSERT INTO alerts (source_id, title, message, level) VALUES (?,?,?,?)')
          .run(src.id, `Live stream: ${type.replace('_', ' ')}`, `Bad record on "${src.name}"`, 'warning');
      }
    }
  }
  sources.bumpStream(src.id, list.length, flagged);
  db.prepare('INSERT INTO audit_log (source_id, action, actor, detail) VALUES (?,?,?,?)')
    .run(src.id, 'ingest.received', actor, `${list.length} event(s) via ${actor}, ${flagged} flagged`);
  events.publish('ingest', { count: list.length, flagged, pipeline, source_id: src.id });
  return { received: list.length, flagged, source_id: src.id };
}

module.exports = { ingestEvents };
