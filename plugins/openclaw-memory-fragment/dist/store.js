import { mkdirSync, chmodSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const columns = 'a.seq,a.session_id,a.reason,a.started_at,a.ended_at,a.topic,a.summary,a.truncated,a.total_source,a.message_count';
const metadata = (r) => ({ sessionId: r.session_id, reason: r.reason, startedAt: r.started_at, endedAt: r.ended_at, topic: r.topic, summary: r.summary,
    sourceTruncated: r.truncated === 1, totalSourceMessages: r.total_source, messageCount: r.message_count });
export class ArchiveStore {
    db;
    constructor(stateDir) {
        const dir = join(stateDir, 'memory-fragment-v2');
        mkdirSync(dir, { mode: 0o700, recursive: true });
        const stat = lstatSync(dir);
        if (!stat.isDirectory() || stat.isSymbolicLink())
            throw new Error('Invalid archive directory');
        if (process.platform !== 'win32')
            chmodSync(dir, 0o700);
        const file = join(dir, 'memory.sqlite');
        const existing = lstatSync(file, { throwIfNoEntry: false });
        if (existing && !existing.isFile())
            throw new Error('Invalid archive database path');
        this.db = new DatabaseSync(file);
        try {
            if (process.platform !== 'win32')
                chmodSync(file, 0o600);
            this.db.exec(`PRAGMA busy_timeout=1000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS archives (
          seq INTEGER PRIMARY KEY, scope TEXT NOT NULL, session_id TEXT NOT NULL, reason TEXT NOT NULL,
          started_at INTEGER, ended_at INTEGER NOT NULL, topic TEXT NOT NULL, summary TEXT NOT NULL,
          truncated INTEGER NOT NULL, total_source INTEGER NOT NULL, message_count INTEGER NOT NULL,
          UNIQUE(scope,session_id));
        CREATE INDEX IF NOT EXISTS archives_chronology ON archives(scope,ended_at,seq);
        CREATE TABLE IF NOT EXISTS messages(archive_seq INTEGER NOT NULL REFERENCES archives(seq) ON DELETE CASCADE,
          ordinal INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(archive_seq,ordinal)) WITHOUT ROWID;
        CREATE VIRTUAL TABLE IF NOT EXISTS archive_fts USING fts5(topic, summary, tokenize='trigram');
        CREATE TRIGGER IF NOT EXISTS archive_ai AFTER INSERT ON archives BEGIN
          INSERT INTO archive_fts(rowid,topic,summary) VALUES(new.seq,new.topic,new.summary);
        END;
        CREATE TRIGGER IF NOT EXISTS archive_ad AFTER DELETE ON archives BEGIN
          DELETE FROM archive_fts WHERE rowid=old.seq;
        END;`);
        }
        catch (err) {
            this.db.close();
            throw err;
        }
    }
    close() { this.db.close(); }
    save(scope, a) {
        this.db.exec('BEGIN IMMEDIATE');
        try {
            const row = this.db.prepare(`INSERT INTO archives(scope,session_id,reason,started_at,ended_at,topic,summary,truncated,total_source,message_count)
        VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(scope,session_id) DO NOTHING RETURNING seq`)
                .get(scope, a.sessionId, a.reason, a.startedAt, a.endedAt, a.topic, a.summary, +a.sourceTruncated, a.totalSourceMessages, a.messageCount);
            if (row) {
                const insert = this.db.prepare('INSERT INTO messages(archive_seq,ordinal,payload) VALUES(?,?,?)');
                a.messages.forEach((m, i) => insert.run(row.seq, i, JSON.stringify(m)));
            }
            this.db.exec('COMMIT');
            return Boolean(row);
        }
        catch (err) {
            this.db.exec('ROLLBACK');
            throw err;
        }
    }
    search(scope, current, terms, limit, start, end) {
        const filters = ['a.scope=?', 'a.session_id<>?'];
        const args = [scope, current];
        if (start !== undefined) {
            filters.push('a.ended_at>=?');
            args.push(start);
        }
        if (end !== undefined) {
            filters.push('coalesce(a.started_at,a.ended_at)<=?');
            args.push(end);
        }
        const phrases = [];
        for (const term of terms) {
            if (Array.from(term).length >= 3)
                phrases.push(`"${term.replaceAll('"', '""')}"`);
            else {
                filters.push('(instr(lower(a.topic),lower(?))>0 OR instr(lower(a.summary),lower(?))>0)');
                args.push(term, term);
            }
        }
        let byRank = '';
        if (phrases.length) {
            filters.push('archive_fts MATCH ?');
            args.push(phrases.join(' AND '));
            byRank = 'bm25(archive_fts),';
        }
        const rows = this.db.prepare(`SELECT ${columns} FROM archives a${phrases.length ? ' JOIN archive_fts ON archive_fts.rowid=a.seq' : ''}
      WHERE ${filters.join(' AND ')} ORDER BY ${byRank}a.ended_at DESC,a.seq DESC LIMIT ?`).all(...args, limit + 1);
        return { matchedCount: Math.min(rows.length, limit), hasMore: rows.length > limit, sessions: rows.slice(0, limit).map(metadata) };
    }
    load(scope, current, id, includeAdjacent, offset, limit, charOffset) {
        const target = this.db.prepare(`SELECT ${columns} FROM archives a WHERE a.scope=? AND a.session_id=? AND a.session_id<>?`)
            .get(scope, id, current);
        if (!target)
            return { error: 'not_found' };
        const adjacent = (prior) => {
            const op = prior ? '<' : '>';
            const order = prior ? 'DESC' : 'ASC';
            return this.db.prepare(`SELECT ${columns} FROM archives a WHERE a.scope=? AND a.session_id<>?
        AND (a.ended_at,a.seq) ${op} (?,?) ORDER BY a.ended_at ${order},a.seq ${order} LIMIT 1`)
                .get(scope, current, target.ended_at, target.seq);
        };
        const prev = includeAdjacent ? adjacent(true) : undefined;
        const next = includeAdjacent ? adjacent(false) : undefined;
        const rows = this.db.prepare('SELECT ordinal,payload FROM messages WHERE archive_seq=? AND ordinal>=? ORDER BY ordinal LIMIT ?')
            .all(target.seq, offset, charOffset === undefined ? limit : 1);
        const messages = [];
        let remaining = 9000;
        const from = charOffset ?? 0;
        if (charOffset !== undefined && !rows.length)
            return { error: 'invalid_arguments' };
        for (const row of rows) {
            if (remaining < 2500)
                break;
            const message = JSON.parse(String(row.payload));
            const chars = Array.from(message.content);
            if (from >= chars.length)
                return { error: 'invalid_arguments' };
            const part = chars.slice(from, from + 2500);
            const nextCharOffset = from + part.length < chars.length ? from + part.length : null;
            remaining -= part.length;
            messages.push({ ...message, content: part.join(''), offset: Number(row.ordinal), charOffset: from, nextCharOffset,
                ...(nextCharOffset !== null ? { previewClipped: true } : {}) });
        }
        const nextOffset = offset + messages.length < target.message_count ? offset + messages.length : null;
        return { targetSessionId: id, sessions: [
                ...(prev ? [{ ...metadata(prev), relation: 'prev', messages: [] }] : []),
                { ...metadata(target), relation: 'target', messages, nextOffset },
                ...(next ? [{ ...metadata(next), relation: 'next', messages: [] }] : []),
            ] };
    }
}
