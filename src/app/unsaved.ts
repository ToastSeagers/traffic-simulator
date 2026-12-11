/**
 * Unsaved changes (UX-14). Autosave (UX-02) keeps the map across a refresh, so leaving the page only
 * loses work when autosave is not working and the map has changed since it was last put in a file.
 * The decision is here, with no DOM, so it can be tested. The page reads the facts and calls it.
 */

/** Leaving in the first second after the page opens never warns (a reload that was just clicked, say). */
export const LEAVE_GRACE_MS = 1000;

/** The facts the leave warning depends on. */
export interface LeaveFacts {
    /** The map differs from the last export, import, example load or Start fresh. */
    dirty: boolean;
    /** Autosave is keeping the map (its storage works). */
    autosaveOk: boolean;
    /** The map has no roads or junctions: there is nothing to lose. */
    empty: boolean;
    /** Milliseconds since the page opened. */
    msSinceLoad: number;
}

/**
 * Warn on leaving only when the map would really be lost: it has changes since the last file, autosave
 * is not keeping them, the map is not empty and the page has been open for a moment.
 */
export function shouldWarnOnLeave(facts: LeaveFacts): boolean {
    if (!facts.dirty || facts.autosaveOk || facts.empty) return false;
    return facts.msSinceLoad >= LEAVE_GRACE_MS;
}

/**
 * Remembers the map as it was when it was last put in a file, and says whether it has changed since.
 * `snapshot` returns the map's text (the page passes the project text without the view and run
 * number, so panning and a new run number do not count as changes). Undoing back to the saved map
 * is not a change either.
 */
export class UnsavedChanges {
    private saved: string;

    constructor(private readonly snapshot: () => string) {
        this.saved = snapshot();
    }

    /** Call after the map was exported, imported, loaded from an example, or started fresh. */
    markSaved(): void {
        this.saved = this.snapshot();
    }

    /** True when the map differs from the last saved state. */
    get dirty(): boolean {
        return this.snapshot() !== this.saved;
    }
}
