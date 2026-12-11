import { describe, it, expect } from 'vitest';
import { OVERPASS_ENDPOINTS } from '../../src/osm/config';
import { OverpassError, fetchOverpass } from '../../src/osm/overpass';
import type { CacheEntry, OverpassCache } from '../../src/osm/overpass';
import { KENILWORTH_BOX } from './helpers';

const GOOD = { osm3s: { timestamp_osm_base: '2026-12-11T07:00:00Z' }, elements: [] };
const reply = (body: unknown, status = 200): Response =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

function memoryCache(): OverpassCache & { entries: Map<string, CacheEntry> } {
    const entries = new Map<string, CacheEntry>();
    return {
        entries,
        get: async (key) => entries.get(key) ?? null,
        put: async (entry) => void entries.set(entry.key, entry),
        prune: async (max) => {
            const keep = [...entries.values()]
                .sort((a, b) => b.storedAt - a.storedAt)
                .slice(0, max);
            entries.clear();
            for (const e of keep) entries.set(e.key, e);
        },
    };
}

function fakeFetch(...responses: Array<Response | Error>): {
    impl: typeof fetch;
    calls: Array<{ url: string; body: string }>;
} {
    const calls: Array<{ url: string; body: string }> = [];
    let i = 0;
    const impl: typeof fetch = async (input, init) => {
        calls.push({ url: String(input), body: String(init?.body) });
        const next = responses[Math.min(i++, responses.length - 1)];
        if (next instanceof Error) throw next;
        return next.clone();
    };
    return { impl, calls };
}

const get = (over: Parameters<typeof fetchOverpass>[2]) =>
    fetchOverpass(KENILWORTH_BOX, ['residential'], over);

describe('overpass', () => {
    it('posts the query to the first endpoint, then the same box comes from the cache', async () => {
        const cache = memoryCache();
        const net = fakeFetch(reply(GOOD));
        const first = await get({ fetchImpl: net.impl, cache, now: () => 1_000_000 });
        expect(first.fromCache).toBe(false);
        expect(first.osmTimestamp).toBe('2026-12-11T07:00:00Z');
        expect(net.calls).toHaveLength(1);
        expect(net.calls[0].url).toBe(OVERPASS_ENDPOINTS[0]);
        expect(net.calls[0].body.startsWith('data=')).toBe(true);
        const second = await get({ fetchImpl: net.impl, cache, now: () => 2_000_000 });
        expect(second.fromCache).toBe(true);
        expect(second.fetchedAt).toBe(first.fetchedAt);
        expect(net.calls).toHaveLength(1);
    });

    it('asks again once the cached copy is a week old', async () => {
        const cache = memoryCache();
        const net = fakeFetch(reply(GOOD));
        await get({ fetchImpl: net.impl, cache, now: () => 0 });
        await get({ fetchImpl: net.impl, cache, now: () => 8 * 24 * 3600 * 1000 });
        expect(net.calls).toHaveLength(2);
    });

    it('falls back once on 429, then fails with a message', async () => {
        const net = fakeFetch(reply('busy', 429));
        const error = await get({ fetchImpl: net.impl, cache: null }).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(OverpassError);
        expect((error as OverpassError).kind).toBe('unavailable');
        expect((error as OverpassError).message).toContain('try again in a few minutes');
        expect(net.calls.map((c) => c.url)).toEqual([...OVERPASS_ENDPOINTS]);
    });

    it('uses the second endpoint when the first fails', async () => {
        const net = fakeFetch(new Error('network'), reply(GOOD));
        const result = await get({ fetchImpl: net.impl, cache: null });
        expect(result.endpoint).toBe(OVERPASS_ENDPOINTS[1]);
    });

    it('counts a 200 with a runtime error remark as a failure', async () => {
        const cache = memoryCache();
        const bad = { remark: 'runtime error: Query timed out in "query" at line 3', elements: [] };
        const net = fakeFetch(reply(bad));
        await expect(get({ fetchImpl: net.impl, cache })).rejects.toMatchObject({
            kind: 'unavailable',
        });
        expect(net.calls).toHaveLength(2);
        expect(cache.entries.size).toBe(0);
    });

    it('does not retry on 400', async () => {
        const net = fakeFetch(reply('bad', 400));
        await expect(get({ fetchImpl: net.impl, cache: null })).rejects.toMatchObject({
            kind: 'bad-query',
        });
        expect(net.calls).toHaveLength(1);
    });

    it('does not retry or cache a cancelled import', async () => {
        const cache = memoryCache();
        const controller = new AbortController();
        const impl: typeof fetch = (_input, init) =>
            new Promise((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
                controller.abort();
            });
        await expect(
            get({ fetchImpl: impl, cache, signal: controller.signal })
        ).rejects.toMatchObject({
            kind: 'aborted',
        });
        expect(cache.entries.size).toBe(0);
    });

    it('sends one request at a time', async () => {
        let release: (r: Response) => void = () => {};
        const pending = new Promise<Response>((resolve) => (release = resolve));
        const impl: typeof fetch = () => pending;
        const first = get({ fetchImpl: impl, cache: null });
        await expect(get({ fetchImpl: impl, cache: null })).rejects.toMatchObject({ kind: 'busy' });
        release(reply(GOOD));
        await expect(first).resolves.toMatchObject({ fromCache: false });
        // Free again afterwards.
        await expect(
            get({ fetchImpl: fakeFetch(reply(GOOD)).impl, cache: null })
        ).resolves.toBeDefined();
    });

    it('keeps only the newest cache entries', async () => {
        const cache = memoryCache();
        const net = fakeFetch(reply(GOOD));
        for (let i = 0; i < 22; i++) {
            const box = { ...KENILWORTH_BOX, north: -33.9895 + i * 0.0001 };
            await fetchOverpass(box, ['residential'], { fetchImpl: net.impl, cache, now: () => i });
        }
        expect(cache.entries.size).toBe(20);
    });

    it('carries on when the cache breaks', async () => {
        const broken: OverpassCache = {
            get: async () => {
                throw new Error('no storage');
            },
            put: async () => {
                throw new Error('no storage');
            },
            prune: async () => {},
        };
        const result = await get({ fetchImpl: fakeFetch(reply(GOOD)).impl, cache: broken });
        expect(result.fromCache).toBe(false);
    });
});
