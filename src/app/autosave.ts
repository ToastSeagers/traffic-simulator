import { Graph } from '../sim';
import type { MapView } from '../sim';

/**
 * Autosave (UX-02). The map and the view are kept in the browser's localStorage, so a refresh or a
 * closed tab does not lose your work. It is not a backup: the browser can clear its storage, so
 * Export Map is still the way to keep a map. Plain TypeScript with no DOM, so it runs in tests with
 * a fake storage and a fake timer.
 */

/** The storage key. The `.v1` is the entry format: a new format gets a new key and old ones are left alone. */
export const AUTOSAVE_KEY = 'trafficSim.autosave.v1';

/** Wait this long after the last edit before saving. */
export const SAVE_DELAY_MS = 500;

/** Wait this long after the last pan or zoom before saving the view. */
export const VIEW_SAVE_DELAY_MS = 1000;

/** The part of `localStorage` that autosave uses. A test passes a fake. */
export interface StorageLike {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}

/** What is stored: when it was saved, the map file text and the view. */
export interface AutosaveEntry {
    /** ISO date and time. */
    savedAt: string;
    /** The text `graph.toJSON()` wrote. */
    map: string;
    view: MapView | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v);

/** A view with finite numbers and a position on Earth, or null. */
export function readView(value: unknown): MapView | null {
    if (!isRecord(value)) return null;
    const { lat, lng, zoom } = value;
    if (typeof lat !== 'number' || typeof lng !== 'number' || typeof zoom !== 'number') return null;
    if (![lat, lng, zoom].every(Number.isFinite)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return { lat, lng, zoom };
}

/** The text to store for an entry. */
export function encodeEntry(entry: AutosaveEntry): string {
    return JSON.stringify(entry);
}

/** Reads a stored value back. Returns null for anything that is not a usable entry (corrupt, wrong shape, no map). */
export function parseEntry(raw: string | null): AutosaveEntry | null {
    if (raw === null) return null;
    let data: unknown;
    try {
        data = JSON.parse(raw);
    } catch {
        return null;
    }
    if (!isRecord(data)) return null;
    const { savedAt, map } = data;
    if (typeof savedAt !== 'string' || Number.isNaN(Date.parse(savedAt))) return null;
    if (typeof map !== 'string' || map === '') return null;
    return { savedAt, map, view: readView(data.view) };
}

/** "11 Dec 2026, 14:32", in the reader's own language and clock. Falls back to the raw text. */
export function describeSavedAt(iso: string, locale?: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

/** The browser's localStorage, or null when it is missing or blocked (some private modes throw even to look). */
export function browserStorage(): StorageLike | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

/** Starts a timer. Returns a function that cancels it. A test passes its own. */
export type Scheduler = (fn: () => void, ms: number) => () => void;

const realScheduler: Scheduler = (fn, ms) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
};

/** Runs `fn` once, `ms` after the last call to `trigger`. */
export class Debounce {
    private cancel: (() => void) | null = null;

    constructor(
        private readonly fn: () => void,
        private readonly ms: number,
        private readonly schedule: Scheduler
    ) {}

    trigger(): void {
        this.cancel?.();
        this.cancel = this.schedule(() => {
            this.cancel = null;
            this.fn();
        }, this.ms);
    }

    /** Drops a waiting run. */
    clear(): void {
        this.cancel?.();
        this.cancel = null;
    }

    /** Runs it now if one is waiting. */
    flush(): void {
        if (this.cancel === null) return;
        this.clear();
        this.fn();
    }
}

/** What `restore` found. */
export type RestoreResult =
    | { kind: 'none' }
    | { kind: 'discarded' }
    | { kind: 'restored'; savedAt: string; view: MapView | null };

export interface AutosaveOptions {
    /** Where to keep the entry. null means this browser has no usable storage. */
    storage: StorageLike | null;
    schedule?: Scheduler;
    now?: () => Date;
    /** Called once when saving fails or storage is missing ("Autosave is off in this browser"). */
    onProblem?: () => void;
    /** Called after every attempt to write, saved or failed, so the page can show `ok` again (UX-14). */
    onSaveAttempt?: () => void;
    /**
     * Puts a map file's text into the graph. It must throw when the text is not a valid map (the
     * default, `graph.fromJSON`, does). The app passes one that also resets the run and moves the map.
     */
    load?: (mapText: string, view: MapView | null) => void;
    /**
     * Writes the text to store (the map and its scenarios). It is called with the graph's view
     * cleared, and must not write one. The default is `graph.toJSON`.
     */
    save?: () => string;
}

/** A map with no nodes is not worth restoring. */
const EMPTY_MAP = JSON.stringify({ version: 3, nodes: [], edges: [] });

export class Autosave {
    /** False once storage is missing or a save has failed (UX-14 shows it). A later good save sets it back. */
    ok: boolean;

    private readonly storage: StorageLike | null;
    private readonly now: () => Date;
    private readonly onProblem: () => void;
    private readonly onSaveAttempt: () => void;
    private readonly loader: (mapText: string, view: MapView | null) => void;
    private readonly serialise: () => string;
    private readonly mapSaver: Debounce;
    private readonly viewSaver: Debounce;
    private problemReported = false;
    /** True while this class itself changes the graph, so that is not mistaken for an edit. */
    private replacing = false;
    /** The last entry this tab wrote or read. A view-only save reuses its map. */
    private current: AutosaveEntry | null = null;
    /** True while another tab's change is waiting for the user: this tab must not overwrite it. */
    private paused = false;
    /** Set by readEntry: the stored text was there but unusable. */
    private readFailed = false;

    constructor(
        private readonly graph: Graph,
        private readonly getView: () => MapView,
        options: AutosaveOptions
    ) {
        this.storage = options.storage;
        this.now = options.now ?? (() => new Date());
        this.onProblem = options.onProblem ?? (() => {});
        this.onSaveAttempt = options.onSaveAttempt ?? (() => {});
        this.loader =
            options.load ??
            ((text, view) => {
                graph.fromJSON(text);
                if (view) graph.view = view;
            });
        this.serialise = options.save ?? (() => graph.toJSON());
        const schedule = options.schedule ?? realScheduler;
        this.mapSaver = new Debounce(() => this.saveMap(), SAVE_DELAY_MS, schedule);
        this.viewSaver = new Debounce(() => this.saveView(), VIEW_SAVE_DELAY_MS, schedule);
        this.ok = this.storage !== null;
        if (!this.ok) this.reportProblem();
        graph.onChange(() => {
            if (this.replacing) return;
            this.mapSaver.trigger();
        });
    }

    /** Call when something to save changed without the graph changing (a scenario was renamed). */
    changed(): void {
        if (this.replacing) return;
        this.mapSaver.trigger();
    }

    /** Call when the map was panned or zoomed. Saves the view only (and only when there is something saved). */
    viewChanged(): void {
        if (this.current === null || this.paused) return;
        this.viewSaver.trigger();
    }

    /**
     * Loads the saved map into the graph, if there is one and it passes the same checks as an
     * imported file. A bad entry is removed. Call it once at start-up, while the map is empty.
     */
    restore(): RestoreResult {
        const entry = this.readEntry();
        if (entry === null) return this.readFailed ? this.discardBad() : { kind: 'none' };
        if (!this.load(entry)) return this.discardBad();
        if (this.graph.nodes.size === 0) {
            this.removeEntry();
            return { kind: 'none' };
        }
        this.current = entry;
        return { kind: 'restored', savedAt: entry.savedAt, view: entry.view };
    }

    /** The user took the other tab's version. Same as `restore`, and saving carries on. */
    adoptStored(): RestoreResult {
        this.paused = false;
        return this.restore();
    }

    /** The user kept this tab's version: saving carries on and overwrites the other tab's. */
    keepMine(): void {
        this.paused = false;
        this.mapSaver.trigger();
    }

    /** Removes the saved map and clears the graph. Nothing is saved again until the next edit. */
    startFresh(): void {
        this.mapSaver.clear();
        this.viewSaver.clear();
        this.removeEntry();
        this.current = null;
        this.paused = false;
        this.replacing = true;
        try {
            this.loader(EMPTY_MAP, null);
        } finally {
            this.replacing = false;
        }
    }

    /**
     * Another tab changed the saved entry (the `storage` event). Returns true when the user must be
     * asked. This tab stops saving until they answer, so it cannot overwrite the other tab's work.
     */
    storageChanged(key: string | null): boolean {
        if (key !== AUTOSAVE_KEY || this.storage === null) return false;
        this.mapSaver.clear();
        this.viewSaver.clear();
        this.paused = true;
        return true;
    }

    /** Saves a waiting change now (the page is closing). */
    flush(): void {
        this.mapSaver.flush();
        this.viewSaver.flush();
    }

    private readEntry(): AutosaveEntry | null {
        this.readFailed = false;
        if (this.storage === null) return null;
        let raw: string | null;
        try {
            raw = this.storage.getItem(AUTOSAVE_KEY);
        } catch {
            this.markFailed();
            return null;
        }
        if (raw === null) return null;
        const entry = parseEntry(raw);
        if (entry === null) this.readFailed = true;
        return entry;
    }

    /** Puts the entry's map into the graph. False when it does not pass the loader's checks. */
    private load(entry: AutosaveEntry): boolean {
        this.replacing = true;
        try {
            this.loader(entry.map, entry.view);
            return true;
        } catch {
            return false;
        } finally {
            this.replacing = false;
        }
    }

    private discardBad(): RestoreResult {
        this.removeEntry();
        return { kind: 'discarded' };
    }

    private saveMap(): void {
        if (this.paused) return;
        const view = this.getView();
        // toJSON writes graph.view; the entry keeps the live view separately, so leave the graph's alone.
        const saved = this.graph.view;
        this.graph.view = null;
        let map: string;
        try {
            map = this.serialise();
        } finally {
            this.graph.view = saved;
        }
        this.write({ savedAt: this.now().toISOString(), map, view });
    }

    private saveView(): void {
        if (this.paused || this.current === null) return;
        this.write({ ...this.current, savedAt: this.now().toISOString(), view: this.getView() });
    }

    private write(entry: AutosaveEntry): void {
        if (this.storage === null) return;
        try {
            this.storage.setItem(AUTOSAVE_KEY, encodeEntry(entry));
            this.current = entry;
            this.ok = true;
        } catch {
            this.markFailed();
        }
        this.onSaveAttempt();
    }

    private removeEntry(): void {
        if (this.storage === null) return;
        try {
            this.storage.removeItem(AUTOSAVE_KEY);
        } catch {
            this.markFailed();
        }
    }

    private markFailed(): void {
        this.ok = false;
        this.reportProblem();
    }

    private reportProblem(): void {
        if (this.problemReported) return;
        this.problemReported = true;
        this.onProblem();
    }
}
