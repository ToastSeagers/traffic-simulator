import { describe, expect, it } from 'vitest';
import {
    mean,
    pairedDifference,
    sampleSd,
    summarise,
    tQuantile975,
    verdictFor,
} from '../../src/sim';

describe('t quantile', () => {
    it('matches the standard table', () => {
        expect(tQuantile975(1)).toBe(12.706);
        expect(tQuantile975(9)).toBe(2.262);
        expect(tQuantile975(19)).toBe(2.093);
        expect(tQuantile975(30)).toBe(2.042);
    });
    it('stays close to the table beyond 30 and falls towards 1.96', () => {
        expect(tQuantile975(40)).toBeCloseTo(2.021, 3);
        expect(tQuantile975(49)).toBeGreaterThan(2.0);
        expect(tQuantile975(49)).toBeLessThan(2.021);
        expect(tQuantile975(60)).toBeCloseTo(2.0, 3);
        expect(tQuantile975(100000)).toBeCloseTo(1.96, 2);
        expect(tQuantile975(Infinity)).toBeCloseTo(1.96, 5);
    });
    it('never uses 1.96 for a small sample', () => {
        for (let df = 1; df <= 30; df++) expect(tQuantile975(df)).toBeGreaterThan(2.0);
    });
    it('refuses less than one degree of freedom', () => {
        expect(() => tQuantile975(0)).toThrow(RangeError);
    });
});

describe('summarise', () => {
    const sample = [2, 4, 4, 4, 5, 5, 7, 9];
    it('gives the known mean, sd and interval', () => {
        const s = summarise(sample);
        expect(s).not.toBeNull();
        expect(s?.mean).toBe(5);
        expect(sampleSd(sample)).toBeCloseTo(Math.sqrt(32 / 7), 10);
        // t(7) = 2.365, half = 2.365 * 2.13809 / sqrt(8)
        expect(s?.halfWidth).toBeCloseTo(1.7878, 3);
        expect(s?.low).toBeCloseTo(5 - 1.7878, 3);
        expect(s?.high).toBeCloseTo(5 + 1.7878, 3);
        expect(s?.min).toBe(2);
        expect(s?.max).toBe(9);
    });
    it('has no interval for one value and nothing for none', () => {
        const one = summarise([3]);
        expect(one?.mean).toBe(3);
        expect(one?.halfWidth).toBeNull();
        expect(summarise([])).toBeNull();
        expect(Number.isNaN(mean([]))).toBe(true);
    });
});

describe('paired difference', () => {
    it('is exactly zero, with no clear difference, for identical scenarios', () => {
        const runs = [3.1, 4.7, 2.2, 5.9, 4.0];
        const d = pairedDifference(runs, runs, 0.5);
        expect(d.summary?.mean).toBe(0);
        expect(d.summary?.halfWidth).toBe(0);
        expect(verdictFor(d, 'lower')).toBe('unclear');
        expect(verdictFor(d, 'higher')).toBe('unclear');
    });
    it('reads a steady improvement as better, and the reverse as worse', () => {
        const base = [10, 12, 11, 13, 12, 10, 11, 12];
        const better = base.map((v, i) => v - 3 + (i % 2) * 0.2);
        const d = pairedDifference(base, better, 0.5);
        expect(d.summary?.mean).toBeLessThan(-2.5);
        expect(verdictFor(d, 'lower')).toBe('better');
        expect(verdictFor(d, 'higher')).toBe('worse');
        expect(d.fraction).toBeCloseTo((d.summary?.mean ?? 0) / 11.375, 6);
    });
    it('pairs by seed, so a shared swing between seeds does not hide the difference', () => {
        // Seeds differ a lot (10 to 50) but the proposal is always 2 lower.
        const base = [10, 50, 20, 40, 30];
        const prop = base.map((v) => v - 2);
        expect(verdictFor(pairedDifference(base, prop), 'lower')).toBe('better');
        // Unpaired, the two lists overlap hugely.
        expect(summarise(base)?.halfWidth).toBeGreaterThan(10);
    });
    it('says no clear difference when the interval includes zero', () => {
        const d = pairedDifference([10, 12, 11, 13], [11, 11, 12, 12.5]);
        expect(verdictFor(d, 'lower')).toBe('unclear');
    });
    it('leaves out seeds with no figure and gives no percentage for a base near zero', () => {
        const d = pairedDifference([0.1, null, 0.2, 0.1], [0.3, 5, 0.4, null], 0.5);
        expect(d.n).toBe(2);
        expect(d.fraction).toBeNull();
        expect(d.summary?.mean).toBeCloseTo(0.2, 10);
    });
    it('is unclear with fewer than two pairs', () => {
        expect(verdictFor(pairedDifference([5], [1]), 'lower')).toBe('unclear');
        expect(verdictFor(pairedDifference([], []), 'lower')).toBe('unclear');
    });
});
