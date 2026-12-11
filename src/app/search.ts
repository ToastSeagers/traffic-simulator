/**
 * Search for a place (OSM-06), using Nominatim, the OpenStreetMap search service. Plain
 * TypeScript with no DOM, so it can be tested. The usage policy is
 * https://operations.osmfoundation.org/policies/nominatim/ and this module follows it:
 *
 * - One queue for the whole app, and at least 1.1 seconds between requests (the limit is 1 a second).
 * - A search is sent only when the caller asks for one (Enter or the Search button). Never as
 *   the user types: autocomplete is not allowed on the public service.
 * - Results are cached by query, in memory and in localStorage, so a repeated query sends nothing.
 * - Only the typed text is sent: no map position, no map data and no user data.
 * - On 403 or 429 searching stops (for an hour, remembered across page loads).
 */

/** Where searches go. A constant so it can be switched without touching the rest. */
export const SEARCH_BASE_URL = 'https://nominatim.openstreetmap.org/search';
/** The shortest time between two requests, in milliseconds. The policy limit is 1000. */
export const MIN_GAP_MS = 1100;
export const MAX_RESULTS = 5;
export const MAX_QUERY_LENGTH = 200;
/** How long searching stays off after the service says no (403 or 429). */
export const BLOCK_MS = 60 * 60 * 1000;
export const CACHE_STORAGE_KEY = 'traffic-simulator.search-cache';
export const BLOCK_STORAGE_KEY = 'traffic-simulator.search-blocked-until';
const CACHE_LIMIT = 50;

export const ATTRIBUTION = 'Search by Nominatim, \u00a9 OpenStreetMap contributors';
export const UNAVAILABLE_MESSAGE = 'Search is unavailable right now.';
export const FAILED_MESSAGE = 'Search did not work. Check your connection and try again.';

/** Leaflet bounds: [[south, west], [north, east]]. */
export type LeafletBounds = [[number, number], [number, number]];

export interface PlaceResult {
    name: string;
    bounds: LeafletBounds;
}

/** The service said no (403 or 429), or searching is switched off after that. */
export class SearchUnavailableError extends Error {
    constructor() {
        super(UNAVAILABLE_MESSAGE);
        this.name = 'SearchUnavailableError';
    }
}

/** The request failed for another reason (no connection, a server error, an odd reply). */
export class SearchFailedError extends Error {
    constructor() {
        super(FAILED_MESSAGE);
        this.name = 'SearchFailedError';
    }
}

/** The cache key: trimmed, lower case, with runs of spaces made single. */
export function normaliseQuery(query: string): string {
    return query.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** The request URL. The typed text is the only thing that varies. */
export function buildSearchUrl(query: string, baseUrl: string = SEARCH_BASE_URL): string {
    const params = new URLSearchParams({
        q: query.trim().replace(/\s+/g, ' ').slice(0, MAX_QUERY_LENGTH),
        format: 'jsonv2',
        limit: String(MAX_RESULTS),
        countrycodes: 'za',
        'accept-language': 'en',
    });
    return `${baseUrl}?${params.toString()}`;
}

/**
 * Nominatim gives boundingbox as [south, north, west, east] strings. Leaflet wants
 * [[south, west], [north, east]]. Null when the values are not numbers.
 */
export function toLeafletBounds(boundingbox: unknown): LeafletBounds | null {
    if (!Array.isArray(boundingbox) || boundingbox.length !== 4) return null;
    const [south, north, west, east] = boundingbox.map((v) => Number(v));
    if (![south, north, west, east].every((v) => Number.isFinite(v))) return null;
    return [
        [south, west],
        [north, east],
    ];
}

/** Turns the service's reply into at most five results, skipping any that are unusable. */
export function parseResults(data: unknown): PlaceResult[] {
    if (!Array.isArray(data)) return [];
    const results: PlaceResult[] = [];
    for (const item of data) {
        if (typeof item !== 'object' || item === null) continue;
        const record = item as Record<string, unknown>;
        const name = record.display_name;
        const bounds = toLeafletBounds(record.boundingbox);
        if (typeof name !== 'string' || bounds === null) continue;
        results.push({ name, bounds });
        if (results.length === MAX_RESULTS) break;
    }
    return results;
}

/** The part of localStorage this module uses. */
export interface KeyValueStore {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

export interface SearchDeps {
    fetchFn: (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
    now: () => number;
    sleep: (ms: number) => Promise<void>;
    /** Where the cache and the "stopped" flag are kept. Null: memory only. */
    store: KeyValueStore | null;
    baseUrl: string;
}

export function defaultDeps(): SearchDeps {
    const store = ((): KeyValueStore | null => {
        try {
            return typeof localStorage === 'undefined' ? null : localStorage;
        } catch {
            return null; // storage blocked by the browser
        }
    })();
    return {
        fetchFn: (url) => fetch(url),
        now: () => Date.now(),
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        store,
        baseUrl: SEARCH_BASE_URL,
    };
}

export class PlaceSearch {
    private readonly deps: SearchDeps;
    private readonly cache = new Map<string, PlaceResult[]>();
    /** The end of the queue: each request waits for the one before it. */
    private queue: Promise<unknown> = Promise.resolve();
    private lastSentAt = -Infinity;
    private blockedUntil = 0;

    constructor(deps: Partial<SearchDeps> = {}) {
        this.deps = { ...defaultDeps(), ...deps };
        this.loadStored();
    }

    /** True while searching is switched off after a 403 or 429. */
    get unavailable(): boolean {
        return this.deps.now() < this.blockedUntil;
    }

    /**
     * Looks a place up. Same query as before: answered from the cache, nothing sent. Throws
     * SearchUnavailableError or SearchFailedError. Call it only when the user asks for a search.
     */
    search(query: string): Promise<PlaceResult[]> {
        const key = normaliseQuery(query).slice(0, MAX_QUERY_LENGTH);
        if (key === '') return Promise.resolve([]);
        const cached = this.cache.get(key);
        if (cached) return Promise.resolve(cached);
        if (this.unavailable) return Promise.reject(new SearchUnavailableError());

        const run = this.queue.then(() => this.send(key, query));
        // The queue carries on whether this request worked or not.
        this.queue = run.catch(() => undefined);
        return run;
    }

    private async send(key: string, query: string): Promise<PlaceResult[]> {
        // An identical query may have been answered while this one waited its turn.
        const cached = this.cache.get(key);
        if (cached) return cached;
        if (this.unavailable) throw new SearchUnavailableError();

        const wait = this.lastSentAt + MIN_GAP_MS - this.deps.now();
        if (wait > 0) await this.deps.sleep(wait);
        this.lastSentAt = this.deps.now();

        let response;
        try {
            response = await this.deps.fetchFn(buildSearchUrl(query, this.deps.baseUrl));
        } catch {
            throw new SearchFailedError();
        }
        if (response.status === 403 || response.status === 429) {
            this.block();
            throw new SearchUnavailableError();
        }
        if (!response.ok) throw new SearchFailedError();
        let data: unknown;
        try {
            data = await response.json();
        } catch {
            throw new SearchFailedError();
        }
        const results = parseResults(data);
        this.remember(key, results);
        return results;
    }

    private block(): void {
        this.blockedUntil = this.deps.now() + BLOCK_MS;
        this.write(BLOCK_STORAGE_KEY, String(this.blockedUntil));
    }

    private remember(key: string, results: PlaceResult[]): void {
        this.cache.delete(key);
        this.cache.set(key, results);
        while (this.cache.size > CACHE_LIMIT) {
            const oldest = this.cache.keys().next().value;
            if (oldest === undefined) break;
            this.cache.delete(oldest);
        }
        this.write(CACHE_STORAGE_KEY, JSON.stringify([...this.cache.entries()]));
    }

    private write(key: string, value: string): void {
        try {
            this.deps.store?.setItem(key, value);
        } catch {
            // Storage full or blocked: the in-memory cache still works.
        }
    }

    private loadStored(): void {
        const store = this.deps.store;
        if (!store) return;
        try {
            const until = Number(store.getItem(BLOCK_STORAGE_KEY));
            if (Number.isFinite(until)) this.blockedUntil = until;
            const raw = store.getItem(CACHE_STORAGE_KEY);
            const entries: unknown = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(entries)) return;
            for (const entry of entries) {
                if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue;
                // Re-check each result, in case the stored text was edited or is from an old version.
                const results = parseResults(
                    (Array.isArray(entry[1]) ? entry[1] : []).map(
                        (r: Partial<PlaceResult> | null) => ({
                            display_name: r?.name,
                            boundingbox: r?.bounds
                                ? [r.bounds[0][0], r.bounds[1][0], r.bounds[0][1], r.bounds[1][1]]
                                : null,
                        })
                    )
                );
                this.cache.set(entry[0], results);
            }
        } catch {
            // A damaged cache is the same as no cache.
        }
    }
}

/** The part of a form and its text box that wireSubmitOnly needs. */
export interface SubmitTarget {
    addEventListener(type: 'submit', listener: (e: { preventDefault(): void }) => void): void;
}

/**
 * Runs `onSearch` with the text box's value when the form is submitted (Enter, or the Search
 * button), and at no other time. It listens to nothing else, so typing sends nothing.
 */
export function wireSubmitOnly(
    form: SubmitTarget,
    input: { value: string },
    onSearch: (query: string) => void
): void {
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        onSearch(input.value);
    });
}
