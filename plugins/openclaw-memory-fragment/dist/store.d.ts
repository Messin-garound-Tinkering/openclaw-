import type { Archive, Message } from './archive.js';
export declare class ArchiveStore {
    private readonly db;
    constructor(stateDir: string);
    close(): void;
    save(scope: string, a: Archive): boolean;
    search(scope: string, current: string, terms: readonly string[], limit: number, start?: number, end?: number): {
        matchedCount: number;
        hasMore: boolean;
        sessions: {
            sessionId: string;
            reason: string;
            startedAt: number | null;
            endedAt: number;
            topic: string;
            summary: string;
            sourceTruncated: boolean;
            totalSourceMessages: number;
            messageCount: number;
        }[];
    };
    load(scope: string, current: string, id: string, includeAdjacent: boolean, offset: number, limit: number, charOffset?: number): {
        error: string;
        targetSessionId?: undefined;
        sessions?: undefined;
    } | {
        targetSessionId: string;
        sessions: ({
            relation: string;
            messages: never[];
            sessionId: string;
            reason: string;
            startedAt: number | null;
            endedAt: number;
            topic: string;
            summary: string;
            sourceTruncated: boolean;
            totalSourceMessages: number;
            messageCount: number;
        } | {
            relation: string;
            messages: (Message & {
                offset: number;
                charOffset: number;
                nextCharOffset: number | null;
                previewClipped?: true;
            })[];
            nextOffset: number | null;
            sessionId: string;
            reason: string;
            startedAt: number | null;
            endedAt: number;
            topic: string;
            summary: string;
            sourceTruncated: boolean;
            totalSourceMessages: number;
            messageCount: number;
        })[];
        error?: undefined;
    };
}
