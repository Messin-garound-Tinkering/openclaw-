export declare const sourceLimits: {
    maxMessages: number;
    maxBytes: number;
};
export declare const clip: (s: string, n: number) => string;
export declare const compact: (s: string, n: number) => string;
export type Message = {
    role: 'user' | 'assistant';
    content: string;
    ts?: number;
    clipped?: true;
};
export type Archive = {
    sessionId: string;
    reason: string;
    startedAt: number | null;
    endedAt: number;
    topic: string;
    summary: string;
    sourceTruncated: boolean;
    totalSourceMessages: number;
    messageCount: number;
    messages: Message[];
};
export declare function buildArchive(sessionId: string, reason: string, receivedAt: number, source: {
    messages: readonly unknown[];
    totalMessages: number;
    truncated: boolean;
}): Archive;
