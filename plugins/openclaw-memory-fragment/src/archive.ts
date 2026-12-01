export const sourceLimits = { maxMessages: 240, maxBytes: 512 * 1024 };
export const clip = (s: string, n: number): string => Array.from(s.slice(0, n * 2)).slice(0, n).join('');
export const compact = (s: string, n: number): string => clip(s.replace(/\s+/gu, ' ').trim(), n);
const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  v !== null && typeof v === 'object' ? v as Record<string, unknown> : undefined;

export type Message = { role: 'user' | 'assistant'; content: string; ts?: number; clipped?: true };
export type Archive = {
  sessionId: string; reason: string; startedAt: number | null; endedAt: number;
  topic: string; summary: string; sourceTruncated: boolean; totalSourceMessages: number;
  messageCount: number; messages: Message[];
};

function timestamp(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 8.64e15) return undefined;
  // OpenClaw message timestamps are Unix milliseconds.
  return Math.floor(value / 1000);
}

export function buildArchive(sessionId: string, reason: string, receivedAt: number,
  source: { messages: readonly unknown[]; totalMessages: number; truncated: boolean }): Archive {
  const messages: Message[] = [];
  let clipped = false;
  for (const raw of source.messages.slice(-sourceLimits.maxMessages)) {
    const outer = asRecord(raw);
    const m = asRecord(outer?.message) ?? outer;
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
    const content = typeof m.content === 'string' ? m.content : Array.isArray(m.content)
      ? m.content.flatMap(b => {
        const block = asRecord(b);
        return block?.type === 'text' && typeof block.text === 'string' ? [block.text] : [];
      }).join('\n') : '';
    if (!content.trim()) continue;
    const bounded = clip(content, 16_000);
    const cut = bounded.length < content.length;
    clipped ||= cut;
    const ts = timestamp(m.timestamp);
    messages.push({ role: m.role, content: bounded, ...(ts === undefined ? {} : {ts}), ...(cut ? {clipped:true as const} : {}) });
  }
  const users = messages.filter(m=>m.role === 'user');
  const assistants = messages.filter(m=>m.role === 'assistant');
  const excerpts = [users[0], users.at(-1), assistants.at(-1)]
    .filter((m, i, all): m is Message => m !== undefined && all.indexOf(m) === i);
  const times = messages.flatMap(m => m.ts === undefined ? [] : [m.ts]);
  return {
    sessionId, reason, startedAt:times.length ? Math.min(...times) : null,
    endedAt:times.length ? Math.max(...times) : receivedAt,
    topic:compact((users[0] ?? messages[0])?.content ?? '', 120),
    summary:excerpts.map(m => `${m.role === 'user' ? '用户' : '助手'}：${compact(m.content, 220)}`).join('；'),
    sourceTruncated:source.truncated || source.messages.length > sourceLimits.maxMessages || clipped,
    totalSourceMessages:source.totalMessages, messageCount:messages.length, messages,
  };
}
