// Operator-only offline export. This is not an agent tool or a Gateway endpoint.
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';

try {
  const { values } = parseArgs({options:{database:{type:'string'},scope:{type:'string'},archive:{type:'string'}}});
  if (!values.database || !values.scope || !values.archive) {
    throw new Error('Usage: export-jsonl.mjs --database PATH --scope SESSION_KEY --archive ARCHIVE_ID');
  }
  const db = new DatabaseSync(values.database,{readOnly:true});
  try {
    db.exec('BEGIN');
    const row = db.prepare(`SELECT seq, session_id AS sessionId, reason, started_at AS startedAt, ended_at AS endedAt,
      truncated AS sourceTruncated, total_source AS totalSourceMessages, message_count AS messageCount
      FROM archives WHERE scope=? AND session_id=?`).get(values.scope,values.archive);
    if (!row) throw new Error('Archive not found for the supplied scope.');
    const {seq,...metadata}=row;
    const rows=db.prepare('SELECT payload FROM messages WHERE archive_seq=? ORDER BY ordinal').all(seq);
    if (rows.length!==metadata.messageCount) throw new Error('Archive is incomplete; no output written.');
    const records=rows.map(row=>JSON.stringify({type:'message',...JSON.parse(String(row.payload))}));
    const header=JSON.stringify({type:'archive',formatVersion:1,scope:values.scope,...metadata,sourceTruncated:Boolean(metadata.sourceTruncated)});
    process.stdout.write([header,...records].join('\n')+'\n');
  } finally { db.close(); }
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : String(error))+'\n');
  process.exitCode=1;
}
