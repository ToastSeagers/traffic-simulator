import { describe, it, expect } from 'vitest';
import {
    createRng,
    deriveStream,
    hashSeed,
    isValidSeed,
    MAX_SEED,
    RngStreams,
} from '../../src/sim/rng';

const draw = (rng: { next(): number }, n: number) => Array.from({ length: n }, () => rng.next());

describe('createRng', () => {
    it('gives the same numbers for the same seed and different numbers for another', () => {
        expect(draw(createRng(42), 20)).toEqual(draw(createRng(42), 20));
        expect(draw(createRng(42), 20)).not.toEqual(draw(createRng(43), 20));
    });

    it('pins the mulberry32 sequence for seed 1 (a change would change every seeded run)', () => {
        const first = draw(createRng(1), 3).map((n) => Math.round(n * 1e6) / 1e6);
        expect(first).toEqual([0.627074, 0.002736, 0.527447]);
    });

    it('keeps next() in [0, 1) and roughly uniform', () => {
        const values = draw(createRng(7), 20000);
        expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
        const mean = values.reduce((a, b) => a + b, 0) / values.length;
        expect(Math.abs(mean - 0.5)).toBeLessThan(0.01);
    });

    it('nextInt covers 0 to n - 1 and rejects a bad n', () => {
        const rng = createRng(3);
        const seen = new Set(Array.from({ length: 500 }, () => rng.nextInt(4)));
        expect([...seen].sort()).toEqual([0, 1, 2, 3]);
        expect(() => rng.nextInt(0)).toThrow(RangeError);
        expect(() => rng.nextInt(1.5)).toThrow(RangeError);
    });

    it('exponential has mean 1 / rate', () => {
        const rng = createRng(11);
        const n = 20000;
        let sum = 0;
        for (let i = 0; i < n; i++) sum += rng.exponential(0.5);
        expect(sum / n).toBeGreaterThan(1.9);
        expect(sum / n).toBeLessThan(2.1);
        expect(() => rng.exponential(0)).toThrow(RangeError);
    });

    it('normal has the asked mean and spread and always consumes two draws', () => {
        const rng = createRng(5);
        const n = 20000;
        const values = Array.from({ length: n }, () => rng.normal(10, 2));
        const mean = values.reduce((a, b) => a + b, 0) / n;
        const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
        expect(Math.abs(mean - 10)).toBeLessThan(0.1);
        expect(Math.abs(sd - 2)).toBeLessThan(0.1);

        const a = createRng(9);
        const b = createRng(9);
        a.normal(0, 1);
        b.next();
        b.next();
        expect(a.next()).toBe(b.next());
    });

    it('pick returns an item of the list and refuses an empty one', () => {
        const rng = createRng(2);
        const items = ['a', 'b', 'c'];
        for (let i = 0; i < 50; i++) expect(items).toContain(rng.pick(items));
        expect(() => rng.pick([])).toThrow(RangeError);
    });
});

describe('streams', () => {
    it('hashSeed is pinned for a few values', () => {
        expect(hashSeed(1, 'entry:node_0')).toBe(hashSeed(1, 'entry:node_0'));
        expect(hashSeed(1, 'a')).not.toBe(hashSeed(2, 'a'));
        expect(hashSeed(1, 'a')).not.toBe(hashSeed(1, 'b'));
        expect(hashSeed(0, '')).toBe(hashSeed(0, ''));
        for (const h of [hashSeed(1, 'a'), hashSeed(MAX_SEED, 'zzz')]) {
            expect(Number.isInteger(h) && h >= 0 && h <= MAX_SEED).toBe(true);
        }
        expect([hashSeed(1, 'a'), hashSeed(20261210, 'entry:node_0')]).toEqual([
            3470049400, 2185945495,
        ]);
    });

    it('streams with different names are independent, the same name repeats', () => {
        expect(draw(deriveStream(1, 'x'), 10)).toEqual(draw(deriveStream(1, 'x'), 10));
        expect(draw(deriveStream(1, 'x'), 10)).not.toEqual(draw(deriveStream(1, 'y'), 10));
    });

    it('RngStreams keeps one generator per name until reseeded', () => {
        const streams = new RngStreams(8);
        const first = streams.get('a').next();
        const second = streams.get('a').next();
        expect(second).not.toBe(first); // the same generator carries on
        streams.get('b').next();
        streams.reseed(8);
        expect(streams.get('a').next()).toBe(first); // restarted from the seed
        streams.reseed(9);
        expect(streams.get('a').next()).not.toBe(first);
        expect(streams.seed).toBe(9);
    });

    it('isValidSeed accepts unsigned 32-bit whole numbers only', () => {
        for (const ok of [0, 1, 42, MAX_SEED]) expect(isValidSeed(ok)).toBe(true);
        for (const bad of [-1, 1.5, MAX_SEED + 1, NaN, Infinity, '7', null, undefined]) {
            expect(isValidSeed(bad)).toBe(false);
        }
    });
});
