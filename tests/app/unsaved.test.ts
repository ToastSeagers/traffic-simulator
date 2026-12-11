import { describe, expect, it } from 'vitest';
import { LEAVE_GRACE_MS, UnsavedChanges, shouldWarnOnLeave } from '../../src/app/unsaved';
import type { LeaveFacts } from '../../src/app/unsaved';

/** Facts for a map that would be lost on leaving: every condition true. */
const LOSABLE: LeaveFacts = { dirty: true, autosaveOk: false, empty: false, msSinceLoad: 60_000 };

describe('shouldWarnOnLeave', () => {
    it('warns when the map has changes, autosave is off and the map is not empty', () => {
        expect(shouldWarnOnLeave(LOSABLE)).toBe(true);
    });

    it('does not warn when there are no changes since the last file', () => {
        expect(shouldWarnOnLeave({ ...LOSABLE, dirty: false })).toBe(false);
    });

    it('does not warn while autosave is keeping the map', () => {
        expect(shouldWarnOnLeave({ ...LOSABLE, autosaveOk: true })).toBe(false);
    });

    it('does not warn for an empty map', () => {
        expect(shouldWarnOnLeave({ ...LOSABLE, empty: true })).toBe(false);
    });

    it('does not warn in the first second after the page opens', () => {
        expect(shouldWarnOnLeave({ ...LOSABLE, msSinceLoad: 0 })).toBe(false);
        expect(shouldWarnOnLeave({ ...LOSABLE, msSinceLoad: LEAVE_GRACE_MS - 1 })).toBe(false);
    });

    it('warns from exactly one second after the page opens', () => {
        expect(LEAVE_GRACE_MS).toBe(1000);
        expect(shouldWarnOnLeave({ ...LOSABLE, msSinceLoad: LEAVE_GRACE_MS })).toBe(true);
    });

    it('needs every condition: any one that fails means no warning', () => {
        const cases: LeaveFacts[] = [
            { ...LOSABLE, dirty: false },
            { ...LOSABLE, autosaveOk: true },
            { ...LOSABLE, empty: true },
            { ...LOSABLE, msSinceLoad: 10 },
        ];
        for (const facts of cases) expect(shouldWarnOnLeave(facts)).toBe(false);
    });
});

describe('UnsavedChanges', () => {
    /** A map whose text the test sets by hand. */
    function trackerOver(initial: string) {
        let text = initial;
        const tracker = new UnsavedChanges(() => text);
        return {
            tracker,
            set(next: string) {
                text = next;
            },
        };
    }

    it('is clean at the start, when the map is the one it was created with', () => {
        const { tracker } = trackerOver('empty map');
        expect(tracker.dirty).toBe(false);
    });

    it('becomes dirty when the map changes', () => {
        const { tracker, set } = trackerOver('empty map');
        set('one road');
        expect(tracker.dirty).toBe(true);
    });

    it('is clean again after markSaved (export, import, example load or Start fresh)', () => {
        const { tracker, set } = trackerOver('empty map');
        set('one road');
        tracker.markSaved();
        expect(tracker.dirty).toBe(false);
    });

    it('is dirty again after a change that follows a save', () => {
        const { tracker, set } = trackerOver('empty map');
        set('one road');
        tracker.markSaved();
        set('two roads');
        expect(tracker.dirty).toBe(true);
    });

    it('is clean when the map is put back to the saved state (undo)', () => {
        const { tracker, set } = trackerOver('empty map');
        set('one road');
        tracker.markSaved();
        set('two roads');
        set('one road');
        expect(tracker.dirty).toBe(false);
    });

    it('becomes dirty when the map is emptied after changes', () => {
        const { tracker, set } = trackerOver('empty map');
        set('one road');
        tracker.markSaved();
        set('empty map');
        expect(tracker.dirty).toBe(true);
    });
});
