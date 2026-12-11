import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    buildSearchUrl,
    CACHE_STORAGE_KEY,
    MIN_GAP_MS,
    PlaceSearch,
    SearchUnavailableError,
    toLeafletBounds,
    wireSubmitOnly,
} from '../../src/app/search';
import type { KeyValueStore, SearchDeps } from '../../src/app/search';

const reply = [
    {
        display_name: 'Kenilworth, Cape Town, South Africa',
        boundingbox: ['-34.01', '-33.98', '18.46', '18.49'],
    },
];

function okResponse(body: unknown = reply) {
    return { ok: true, status: 200, json: () => Promise.resolve(body) };
}

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
    const data = new Map<string, string>();
    return {
        data,
        getItem: (k) => data.get(k) ?? null,
        setItem: (k, v) => void data.set(k, v),
    };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function makeSearch(fetchFn: SearchDeps['fetchFn'], store: KeyValueStore | null = null) {
    return new PlaceSearch({
        fetchFn,
        store,
        now: () => Date.now(),
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    });
}

describe('search', () => {
    it('two searches within 1 s are spaced at least 1 s apart', async () => {
        const sentAt: number[] = [];
        const fetchFn = vi.fn(() => {
            sentAt.push(Date.now());
            return Promise.resolve(okResponse());
        });
        const search = makeSearch(fetchFn);
        const first = search.search('Kenilworth');
        const second = search.search('Claremont');
        await vi.advanceTimersByTimeAsync(5000);
        await Promise.all([first, second]);
        expect(sentAt).toHaveLength(2);
        expect(sentAt[1] - sentAt[0]).toBeGreaterThanOrEqual(1000);
        expect(sentAt[1] - sentAt[0]).toBeGreaterThanOrEqual(MIN_GAP_MS);
    });

    it('same query twice makes one request', async () => {
        const fetchFn = vi.fn(() => Promise.resolve(okResponse()));
        const search = makeSearch(fetchFn);
        await search.search('Kenilworth, Cape Town');
        await search.search('  kenilworth,   CAPE town ');
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it('a cache kept in storage answers a new page load without a request', async () => {
        const store = memoryStore();
        await makeSearch(
            vi.fn(() => Promise.resolve(okResponse())),
            store
        ).search('Kenilworth');
        expect(store.data.has(CACHE_STORAGE_KEY)).toBe(true);
        const fetchFn = vi.fn<SearchDeps['fetchFn']>();
        const results = await makeSearch(fetchFn, store).search('kenilworth');
        expect(fetchFn).not.toHaveBeenCalled();
        expect(results[0].bounds).toEqual([
            [-34.01, 18.46],
            [-33.98, 18.49],
        ]);
    });

    it('nothing is sent while typing, only on submit', async () => {
        const fetchFn = vi.fn(() => Promise.resolve(okResponse()));
        const search = makeSearch(fetchFn);
        const form = new EventTarget();
        const input = Object.assign(new EventTarget(), { value: '' });
        const onSearch = vi.fn((q: string) => void search.search(q));
        wireSubmitOnly(form, input, onSearch);

        for (const text of ['K', 'Ke', 'Ken', 'Kenilworth']) {
            input.value = text;
            input.dispatchEvent(new Event('input'));
            input.dispatchEvent(new Event('keyup'));
            input.dispatchEvent(new Event('change'));
        }
        await vi.advanceTimersByTimeAsync(5000);
        expect(fetchFn).not.toHaveBeenCalled();

        form.dispatchEvent(new Event('submit', { cancelable: true }));
        await vi.advanceTimersByTimeAsync(5000);
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it('boundingbox is converted to Leaflet bounds in the right order', () => {
        // Nominatim: [south, north, west, east]. Leaflet: [[south, west], [north, east]].
        expect(toLeafletBounds(['-34.01', '-33.98', '18.46', '18.49'])).toEqual([
            [-34.01, 18.46],
            [-33.98, 18.49],
        ]);
        expect(toLeafletBounds(['a', 'b', 'c', 'd'])).toBeNull();
        expect(toLeafletBounds(undefined)).toBeNull();
    });

    it('sends only the typed text, in the documented request', () => {
        const url = new URL(buildSearchUrl('Kenilworth, Cape Town'));
        expect(url.origin + url.pathname).toBe('https://nominatim.openstreetmap.org/search');
        expect([...url.searchParams.keys()].sort()).toEqual([
            'accept-language',
            'countrycodes',
            'format',
            'limit',
            'q',
        ]);
        expect(url.searchParams.get('q')).toBe('Kenilworth, Cape Town');
        expect(url.searchParams.get('limit')).toBe('5');
    });

    it('stops sending after a 429 and remembers it', async () => {
        const store = memoryStore();
        const fetchFn = vi.fn(() =>
            Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve(null) })
        );
        const search = makeSearch(fetchFn, store);
        await expect(search.search('one')).rejects.toBeInstanceOf(SearchUnavailableError);
        await expect(search.search('two')).rejects.toBeInstanceOf(SearchUnavailableError);
        expect(fetchFn).toHaveBeenCalledTimes(1);
        // A new page load still holds off.
        const again = makeSearch(fetchFn, store);
        await expect(again.search('three')).rejects.toBeInstanceOf(SearchUnavailableError);
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it('does not cache a failed request', async () => {
        const fetchFn = vi
            .fn<SearchDeps['fetchFn']>()
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValueOnce(okResponse());
        const search = makeSearch(fetchFn);
        const failed = search.search('Kenilworth').catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(2000);
        expect(await failed).toBeInstanceOf(Error);
        const ok = search.search('Kenilworth');
        await vi.advanceTimersByTimeAsync(2000);
        expect(await ok).toHaveLength(1);
    });
});
