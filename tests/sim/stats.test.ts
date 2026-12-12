import { describe, expect, it } from 'vitest';
import {
    mean,
    pairedDifference,
    sampleSd,
    summarise,
    tQuantile975,
    verdictFor,
    minimumEffect,
    MIN_EFFECT,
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
        expect(verdictFor(d, 'lower', 'seconds')).toBe('unclear');
        expect(verdictFor(d, 'higher', 'seconds')).toBe('unclear');
    });
    it('reads a steady improvement as better, and the reverse as worse', () => {
        const base = [10, 12, 11, 13, 12, 10, 11, 12];
        const better = base.map((v, i) => v - 3 + (i % 2) * 0.2);
        const d = pairedDifference(base, better, 0.5);
        expect(d.summary?.mean).toBeLessThan(-2.5);
        expect(verdictFor(d, 'lower', 'seconds')).toBe('better');
        expect(verdictFor(d, 'higher', 'seconds')).toBe('worse');
        expect(d.fraction).toBeCloseTo((d.summary?.mean ?? 0) / 11.375, 6);
    });
    it('pairs by seed, so a shared swing between seeds does not hide the difference', () => {
        // Seeds differ a lot (10 to 50) but the proposal is always 2 lower.
        const base = [10, 50, 20, 40, 30];
        const prop = base.map((v) => v - 2);
        expect(verdictFor(pairedDifference(base, prop), 'lower', 'seconds')).toBe('better');
        // Unpaired, the two lists overlap hugely.
        expect(summarise(base)?.halfWidth).toBeGreaterThan(10);
    });
    it('says no clear difference when the interval includes zero', () => {
        const d = pairedDifference([10, 12, 11, 13], [11, 11, 12, 12.5]);
        expect(verdictFor(d, 'lower', 'seconds')).toBe('unclear');
    });
    it('leaves out seeds with no figure and gives no percentage for a base near zero', () => {
        const d = pairedDifference([0.1, null, 0.2, 0.1], [0.3, 5, 0.4, null], 0.5);
        expect(d.n).toBe(2);
        expect(d.fraction).toBeNull();
        expect(d.summary?.mean).toBeCloseTo(0.2, 10);
    });
    it('is unclear with fewer than two pairs', () => {
        expect(verdictFor(pairedDifference([5], [1]), 'lower', 'seconds')).toBe('unclear');
        expect(verdictFor(pairedDifference([], []), 'lower', 'seconds')).toBe('unclear');
    });
});

describe('minimum effect on a verdict', () => {
    /** Ten seeds, the proposal always `shift` away from the baseline, with a whisker of noise. */
    const shifted = (base: number, shift: number) => {
        const b = Array.from({ length: 10 }, (_, i) => base + (i % 3));
        const p = b.map((v, i) => v + shift + (i % 2 ? 1e-6 : -1e-6));
        return pairedDifference(b, p);
    };
    it('calls a near-zero difference with a tight interval unclear (BUG-20)', () => {
        const d = shifted(12, -0.0002);
        expect(d.summary?.high).toBeLessThan(0);
        expect(verdictFor(d, 'lower', 'seconds')).toBe('unclear');
    });
    it('still calls a clear 5 s improvement better, and a 5 s rise worse', () => {
        expect(verdictFor(shifted(30, -5), 'lower', 'seconds')).toBe('better');
        expect(verdictFor(shifted(30, 5), 'lower', 'seconds')).toBe('worse');
    });
    it('uses 0.5 s or 1% for times, whichever is bigger', () => {
        expect(verdictFor(shifted(20, -0.4), 'lower', 'seconds')).toBe('unclear');
        expect(verdictFor(shifted(20, -0.6), 'lower', 'seconds')).toBe('better');
        // 1% of about 301 s is 3 s, which beats the 0.5 s floor.
        expect(verdictFor(shifted(300, -2), 'lower', 'seconds')).toBe('unclear');
        expect(verdictFor(shifted(300, -4), 'lower', 'seconds')).toBe('better');
    });
    it('uses 0.05 stops per car', () => {
        expect(verdictFor(shifted(1, -0.04), 'lower', 'stops')).toBe('unclear');
        expect(verdictFor(shifted(1, -0.07), 'lower', 'stops')).toBe('better');
    });
    it('uses 1 veh/h or 1% for throughput, and the direction is reversed', () => {
        expect(verdictFor(shifted(1000, 8), 'higher', 'perHour')).toBe('unclear');
        expect(verdictFor(shifted(1000, 15), 'higher', 'perHour')).toBe('better');
        expect(verdictFor(shifted(1000, -15), 'higher', 'perHour')).toBe('worse');
        expect(verdictFor(shifted(50, 0.5), 'higher', 'perHour')).toBe('unclear');
    });
    it('uses half a vehicle for queues', () => {
        expect(verdictFor(shifted(8, -0.3), 'lower', 'cars')).toBe('unclear');
        expect(verdictFor(shifted(8, -0.8), 'lower', 'cars')).toBe('better');
    });
    it('never calls a difference better or worse that rounds to zero on screen', () => {
        for (const kind of Object.keys(MIN_EFFECT) as (keyof typeof MIN_EFFECT)[]) {
            expect(minimumEffect(kind, 0)).toBeGreaterThanOrEqual(MIN_EFFECT[kind].displayHalfStep);
            expect(minimumEffect(kind, null)).toBeGreaterThanOrEqual(MIN_EFFECT[kind].absolute);
        }
    });
    it('stays unclear with fewer than two pairs whatever the size', () => {
        expect(verdictFor(pairedDifference([50], [1]), 'lower', 'seconds')).toBe('unclear');
    });
});
