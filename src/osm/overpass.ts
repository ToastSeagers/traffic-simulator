/**
 * Fetching roads from Overpass (docs/design/osm-import.md section 5). Browser-side code: it uses
 * fetch, timers and IndexedDB, all injectable so tests never touch the network.
 *
 * - One request at a time. The first endpoint is tried, then the second, once. No retry loop.
 * - A 200 reply whose `remark` reports an error is a failure: Overpass sends partial data that way.
 * - Good replies are cached for 7 days in IndexedDB, keyed by the rounded box, classes and query version.
 */
import {
    CACHE_DAYS,
    CACHE_MAX_ENTRIES,
    CLIENT_TIMEOUT_MS,
    FAILURE_COOLDOWN_MS,
    MAX_RESPONSE_CHARS,
    MIN_ATTEMPT_MS,
    MIN_REQUEST_GAP_MS,
    OVERPASS_ENDPOINTS,
    TOTAL_TIMEOUT_MS,
} from './config';
import type { HighwayClass } from './config';
import { buildQuery, cacheKey, roundBox } from './query';
import type { Bounds, QueryBlocks } from './types';

export type OverpassErrorKind =
    'busy' | 'wait' | 'aborted' | 'bad-query' | 'unavailable' | 'too-big' | 'bad-response';

export const UNAVAILABLE_MESSAGE =
    "OpenStreetMap's road service is busy or unavailable. Please try again in a few minutes.";

const MESSAGES: Record<OverpassErrorKind, string> = {
    busy: 'An import is already running.',
    wait: 'Please wait a moment before importing again.',
    aborted: 'Import cancelled.',
    'bad-query': 'The road service did not accept the request. This is a fault in the simulator.',
    unavailable: UNAVAILABLE_MESSAGE,
    'too-big': 'This area has too much road data. Zoom in and try again.',
    'bad-response': UNAVAILABLE_MESSAGE,
};

export class OverpassError extends Error {
    constructor(
        readonly kind: OverpassErrorKind,
        message?: string
    ) {
        super(message ?? MESSAGES[kind]);
        this.name = 'OverpassError';
    }
}

export interface FetchResult {
    json: unknown;
    endpoint: string;
    fromCache: boolean;
    osmTimestamp: string | null;
    fetchedAt: string;
}

export interface CacheEntry {
    key: string;
    storedAt: number;
    endpoint: string;
    osmTimestamp: string | null;
    json: unknown;
}

/** Where good replies are kept. Tests pass a Map-backed one. */
export interface OverpassCache {
    get(key: string): Promise<CacheEntry | null>;
    put(entry: CacheEntry): Promise<void>;
    /** Keeps the newest `max` entries. */
    prune(max: number): Promise<void>;
}

export interface FetchOptions {
    signal?: AbortSignal;
    blocks?: QueryBlocks;
    fetchImpl?: typeof fetch;
    /** `null` means no cache. Omitted means IndexedDB, if the browser has it. */
    cache?: OverpassCache | null;
    now?: () => number;
    timeoutMs?: number;
    endpoints?: readonly string[];
}

let running = false;
/** When the last request reached the network, and the time before which none may (OSM-05). */
let lastRequestAt = -Infinity;
let blockedUntil = -Infinity;

/** Forgets the rate-limit state. For tests. */
export function resetOverpassState(): void {
    running = false;
    lastRequestAt = -Infinity;
    blockedUntil = -Infinity;
}

const waitMessage = (ms: number): string =>
    `Please wait ${Math.max(1, Math.ceil(ms / 1000))} seconds before importing again. The free road service is shared, so the simulator spaces its requests.`;
const DAY_MS = 24 * 60 * 60 * 1000;
const FAILURE_REMARK = /error|timed out|out of memory/i;

type Failure = 'fail' | 'too-big' | 'bad-response' | 'bad-query' | 'aborted';

function readJson(text: string): { ok: true; json: unknown } | { ok: false } {
    try {
        const json: unknown = JSON.parse(text);
        if (json === null || typeof json !== 'object' || Array.isArray(json)) return { ok: false };
        const record = json as Record<string, unknown>;
        if (!Array.isArray(record.elements)) return { ok: false };
        if (typeof record.remark === 'string' && FAILURE_REMARK.test(record.remark)) {
            return { ok: false };
        }
        return { ok: true, json };
    } catch {
        return { ok: false };
    }
}

/** One attempt at one endpoint. */
async function attempt(
    endpoint: string,
    query: string,
    opts: FetchOptions
): Promise<{ json: unknown } | { failure: Failure }> {
    const fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init));
    const controller = new AbortController();
    const onAbort = (): void => controller.abort();
    opts.signal?.addEventListener('abort', onAbort);
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? CLIENT_TIMEOUT_MS);
    try {
        const response = await fetchImpl(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            // The Referer is how the service can tell who is asking (a browser cannot set User-Agent).
            referrerPolicy: 'strict-origin-when-cross-origin',
            body: 'data=' + encodeURIComponent(query),
            signal: controller.signal,
        });
        if (response.status === 400) return { failure: 'bad-query' };
        if (!response.ok) return { failure: 'fail' };
        const text = await response.text();
        if (text.length > MAX_RESPONSE_CHARS) return { failure: 'too-big' };
        const parsed = readJson(text);
        return parsed.ok ? { json: parsed.json } : { failure: 'bad-response' };
    } catch {
        return { failure: opts.signal?.aborted ? 'aborted' : 'fail' };
    } finally {
        clearTimeout(timer);
        opts.signal?.removeEventListener('abort', onAbort);
    }
}

/**
 * Gets the roads in a box: from the cache if a fresh copy exists, otherwise from Overpass. Throws
 * OverpassError. Only one call may run at a time.
 */
export async function fetchOverpass(
    bounds: Bounds,
    classes: HighwayClass[],
    opts: FetchOptions = {}
): Promise<FetchResult> {
    if (running) throw new OverpassError('busy');
    running = true;
    try {
        const blocks = opts.blocks ?? { restrictions: true, stops: true };
        const box = roundBox(bounds);
        const query = buildQuery(box, classes, blocks);
        const key = cacheKey(box, classes, blocks);
        const now = opts.now ?? Date.now;
        const cache = opts.cache === undefined ? openIdbCache() : opts.cache;

        if (cache) {
            try {
                const hit = await cache.get(key);
                if (hit && now() - hit.storedAt < CACHE_DAYS * DAY_MS) {
                    return {
                        json: hit.json,
                        endpoint: hit.endpoint,
                        fromCache: true,
                        osmTimestamp: hit.osmTimestamp,
                        fetchedAt: new Date(hit.storedAt).toISOString(),
                    };
                }
            } catch {
                // A broken cache is the same as no cache.
            }
        }

        const started = now();
        if (started < blockedUntil)
            throw new OverpassError('wait', waitMessage(blockedUntil - started));
        if (started - lastRequestAt < MIN_REQUEST_GAP_MS) {
            throw new OverpassError(
                'wait',
                waitMessage(MIN_REQUEST_GAP_MS - (started - lastRequestAt))
            );
        }
        lastRequestAt = started;

        let last: Failure = 'fail';
        let tried = 0;
        for (const endpoint of opts.endpoints ?? OVERPASS_ENDPOINTS) {
            if (opts.signal?.aborted) throw new OverpassError('aborted');
            // One try on each server, and the second only if there is time left for it to finish.
            const left = TOTAL_TIMEOUT_MS - (now() - started);
            if (tried > 0 && left < MIN_ATTEMPT_MS) break;
            tried++;
            const timeoutMs = Math.min(opts.timeoutMs ?? CLIENT_TIMEOUT_MS, left);
            const result = await attempt(endpoint, query, { ...opts, timeoutMs });
            if ('json' in result) {
                const storedAt = now();
                const osm3s = (result.json as { osm3s?: { timestamp_osm_base?: unknown } }).osm3s;
                const osmTimestamp =
                    typeof osm3s?.timestamp_osm_base === 'string' ? osm3s.timestamp_osm_base : null;
                if (cache) {
                    try {
                        await cache.put({
                            key,
                            storedAt,
                            endpoint,
                            osmTimestamp,
                            json: result.json,
                        });
                        await cache.prune(CACHE_MAX_ENTRIES);
                    } catch {
                        // Not cached; the import still works.
                    }
                }
                return {
                    json: result.json,
                    endpoint,
                    fromCache: false,
                    osmTimestamp,
                    fetchedAt: new Date(storedAt).toISOString(),
                };
            }
            last = result.failure;
            if (last === 'aborted') throw new OverpassError('aborted');
            if (last === 'bad-query') throw new OverpassError('bad-query');
        }
        blockedUntil = now() + FAILURE_COOLDOWN_MS;
        throw new OverpassError(last === 'too-big' ? 'too-big' : 'unavailable');
    } finally {
        running = false;
    }
}

// --- The IndexedDB cache ---------------------------------------------------------------------

const DB_NAME = 'traffic-sim-osm';
const STORE = 'overpass';

function request<T>(req: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB failed'));
    });
}

function openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open(DB_NAME, 1);
        open.onupgradeneeded = () => {
            open.result.createObjectStore(STORE, { keyPath: 'key' });
        };
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error ?? new Error('IndexedDB failed'));
    });
}

/** The browser's IndexedDB as an OverpassCache, or null when there is none (private windows). */
export function openIdbCache(): OverpassCache | null {
    if (typeof indexedDB === 'undefined') return null;
    let db: Promise<IDBDatabase> | null = null;
    const store = async (mode: IDBTransactionMode): Promise<IDBObjectStore> => {
        db ??= openDb();
        return (await db).transaction(STORE, mode).objectStore(STORE);
    };
    return {
        async get(key) {
            const found = await request((await store('readonly')).get(key));
            return (found as CacheEntry | undefined) ?? null;
        },
        async put(entry) {
            await request((await store('readwrite')).put(entry));
        },
        async prune(max) {
            const all = (await request((await store('readonly')).getAll())) as CacheEntry[];
            const old = all.sort((a, b) => b.storedAt - a.storedAt).slice(max);
            if (old.length === 0) return;
            const rw = await store('readwrite');
            for (const entry of old) await request(rw.delete(entry.key));
        },
    };
}
