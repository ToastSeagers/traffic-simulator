import { describe, it, expect } from 'vitest';
import type { StorageLike } from '../../src/app/autosave';
import { isSafeExampleFile, parseExampleIndex } from '../../src/app/io/examples';
import { markWelcomeSeen, shouldShowWelcome, WELCOME_SEEN_KEY } from '../../src/app/ui/welcome';

function fakeStorage(): StorageLike & { data: Map<string, string> } {
    const data = new Map<string, string>();
    return {
        data,
        getItem: (k) => data.get(k) ?? null,
        setItem: (k, v) => void data.set(k, v),
        removeItem: (k) => void data.delete(k),
    };
}

const broken: StorageLike = {
    getItem: () => {
        throw new Error('blocked');
    },
    setItem: () => {
        throw new Error('blocked');
    },
    removeItem: () => {
        throw new Error('blocked');
    },
};

describe('welcome', () => {
    it('shows on a first visit and not again once seen', () => {
        const storage = fakeStorage();
        expect(shouldShowWelcome(storage, false)).toBe(true);
        markWelcomeSeen(storage);
        expect(storage.data.get(WELCOME_SEEN_KEY)).toBe('1');
        expect(shouldShowWelcome(storage, false)).toBe(false);
    });

    it('does not show when autosave brought a map back', () => {
        expect(shouldShowWelcome(fakeStorage(), true)).toBe(false);
    });

    it('copes with storage that is missing or throws', () => {
        expect(shouldShowWelcome(null, false)).toBe(true);
        expect(shouldShowWelcome(broken, false)).toBe(true);
        expect(() => markWelcomeSeen(broken)).not.toThrow();
        expect(() => markWelcomeSeen(null)).not.toThrow();
    });
});

describe('parseExampleIndex', () => {
    it('reads good entries and skips bad ones', () => {
        const list = parseExampleIndex([
            { file: 'a.json', title: 'A', description: 'one', teaches: 't', featured: true },
            { file: '../secret.json', title: 'B', description: 'x' },
            { file: 'https://example.com/c.json', title: 'C', description: 'x' },
            { file: 'd.json', title: '', description: 'x' },
            'junk',
            { file: 'e.json', title: 'E', description: 'two' },
        ]);
        expect(list.map((e) => e.file)).toEqual(['a.json', 'e.json']);
        expect(list[0].featured).toBe(true);
        expect(list[1]).toMatchObject({ teaches: '', featured: false });
    });

    it('gives an empty list for something that is not a list', () => {
        expect(parseExampleIndex({})).toEqual([]);
        expect(parseExampleIndex(null)).toEqual([]);
    });

    it('accepts plain json file names only', () => {
        expect(isSafeExampleFile('single-light.json')).toBe(true);
        for (const bad of ['a/b.json', '..json', 'a.txt', '/x.json', '.json', 'a..b.json']) {
            expect(isSafeExampleFile(bad), bad).toBe(false);
        }
    });
});
