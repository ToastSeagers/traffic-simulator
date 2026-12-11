import { describe, it, expect } from 'vitest';
import { parseSeed, randomSeed } from '../../src/app/seedControl';

describe('parseSeed', () => {
    it('accepts whole numbers from 0 to 4294967295, with spaces around', () => {
        expect(parseSeed('0')).toBe(0);
        expect(parseSeed(' 42 ')).toBe(42);
        expect(parseSeed('4294967295')).toBe(4294967295);
    });

    it('refuses blanks, negatives, fractions, text and too-big numbers', () => {
        for (const bad of ['', '  ', '-1', '1.5', '1e3', 'abc', '4294967296', '12 3']) {
            expect(parseSeed(bad), bad).toBeNull();
        }
    });

    it('randomSeed gives a valid seed', () => {
        for (let i = 0; i < 100; i++) expect(parseSeed(String(randomSeed()))).not.toBeNull();
    });
});
