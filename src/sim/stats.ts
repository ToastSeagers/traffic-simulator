/*
 * Statistics for comparing runs (EXP-03). Pure functions on plain numbers, no DOM.
 *
 * The method: each scenario is run on the same seeds (the same arrivals and drivers, see
 * sim-core.md section 5), so run k of one scenario pairs with run k of another. For one number
 * (say mean delay) we take the difference per seed and ask whether the mean of those differences
 * is clearly away from zero. "Clearly" means the 95% confidence interval of that mean does not
 * contain zero. The interval uses the t distribution, because with 5 or 10 runs the normal
 * 1.96 would be too narrow and claim more certainty than the runs give.
 */

/** Two-sided 95% critical values of the t distribution, df 1 to 30 (standard tables). */
const T_975: readonly number[] = [
    12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16,
    2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052,
    2.048, 2.045, 2.042,
];
/** Beyond df 30: a few table points, interpolated in 1/df (the t quantile is close to linear in it). */
const T_975_TAIL: readonly (readonly [number, number])[] = [
    [30, 2.042],
    [40, 2.021],
    [60, 2.0],
    [120, 1.98],
    [Infinity, 1.96],
];

/** The t value for a 95% two-sided interval with `df` degrees of freedom (df at least 1). */
export function tQuantile975(df: number): number {
    if (!(df >= 1)) throw new RangeError('Degrees of freedom must be at least 1.');
    const whole = Math.floor(df);
    if (whole <= 30 && whole === df) return T_975[whole - 1] as number;
    if (df < 30) {
        // A fractional df below 30: interpolate between the two table values.
        const lo = Math.floor(df);
        const a = T_975[lo - 1] as number;
        const b = T_975[lo] as number;
        return a + (b - a) * (df - lo);
    }
    for (let i = 1; i < T_975_TAIL.length; i++) {
        const [d0, t0] = T_975_TAIL[i - 1] as readonly [number, number];
        const [d1, t1] = T_975_TAIL[i] as readonly [number, number];
        if (df <= d1) {
            const x0 = 1 / d0;
            const x1 = d1 === Infinity ? 0 : 1 / d1;
            return t0 + ((t1 - t0) * (1 / df - x0)) / (x1 - x0);
        }
    }
    return 1.96;
}

export function mean(values: readonly number[]): number {
    if (values.length === 0) return NaN;
    let sum = 0;
    for (const v of values) sum += v;
    return sum / values.length;
}

/** The sample standard deviation (divides by n - 1). NaN for fewer than two values. */
export function sampleSd(values: readonly number[]): number {
    const n = values.length;
    if (n < 2) return NaN;
    const m = mean(values);
    let sum = 0;
    for (const v of values) sum += (v - m) * (v - m);
    return Math.sqrt(sum / (n - 1));
}

/** A mean with its spread and 95% interval. `halfWidth`, `low` and `high` are null when n is 1. */
export interface Summary {
    n: number;
    mean: number;
    sd: number | null;
    /** mean - halfWidth */
    low: number | null;
    /** mean + halfWidth */
    high: number | null;
    halfWidth: number | null;
    min: number;
    max: number;
}

/** Mean, sample sd, min, max and the 95% interval (t based) of the mean. Null for no values. */
export function summarise(values: readonly number[]): Summary | null {
    const n = values.length;
    if (n === 0) return null;
    const m = mean(values);
    let min = Infinity;
    let max = -Infinity;
    for (const v of values) {
        if (v < min) min = v;
        if (v > max) max = v;
    }
    if (n < 2) return { n, mean: m, sd: null, low: null, high: null, halfWidth: null, min, max };
    const sd = sampleSd(values);
    const halfWidth = (tQuantile975(n - 1) * sd) / Math.sqrt(n);
    return { n, mean: m, sd, low: m - halfWidth, high: m + halfWidth, halfWidth, min, max };
}

/** Which way is good for a number. */
export type Direction = 'lower' | 'higher';

export type Verdict = 'better' | 'worse' | 'unclear';

/** The paired difference of one number between a baseline and a proposal. */
export interface PairedDifference {
    /** Seeds where both runs gave a number. */
    n: number;
    /** The difference per seed, proposal minus baseline, in seed order. */
    differences: number[];
    /** Mean of the differences and its interval. Null when there are no pairs. */
    summary: Summary | null;
    /** The mean difference as a fraction of the baseline mean (0.1 is 10%), or null (see `minBase`). */
    fraction: number | null;
    /** The interval of the difference as fractions of the baseline mean, or null. */
    fractionLow: number | null;
    fractionHigh: number | null;
}

/**
 * Pairs two lists run by run (same index = same seed) and summarises the differences, proposal
 * minus baseline. A seed where either value is null is left out. A percentage is given only when
 * the baseline mean is at least `minBase` in size (a mean near zero makes percentages silly).
 */
export function pairedDifference(
    baseline: readonly (number | null)[],
    proposal: readonly (number | null)[],
    minBase = 0
): PairedDifference {
    const differences: number[] = [];
    const baseValues: number[] = [];
    const count = Math.min(baseline.length, proposal.length);
    for (let i = 0; i < count; i++) {
        const a = baseline[i];
        const b = proposal[i];
        if (a === null || a === undefined || b === null || b === undefined) continue;
        differences.push(b - a);
        baseValues.push(a);
    }
    const summary = summarise(differences);
    const baseMean = mean(baseValues);
    const usable = summary !== null && Math.abs(baseMean) >= minBase && baseMean !== 0;
    const scale = (x: number | null): number | null =>
        usable && x !== null ? x / Math.abs(baseMean) : null;
    return {
        n: differences.length,
        differences,
        summary,
        fraction: usable ? scale(summary.mean) : null,
        fractionLow: usable ? scale(summary.low) : null,
        fractionHigh: usable ? scale(summary.high) : null,
    };
}

/**
 * Reads a paired difference: "better" or "worse" only when the 95% interval of the difference is
 * entirely on one side of zero, otherwise "unclear" (no clear difference at this many runs). With
 * fewer than two pairs there is no interval, so it is always unclear.
 */
export function verdictFor(diff: PairedDifference, direction: Direction): Verdict {
    const s = diff.summary;
    if (s === null || s.low === null || s.high === null) return 'unclear';
    if (s.low > 0) return direction === 'lower' ? 'worse' : 'better';
    if (s.high < 0) return direction === 'lower' ? 'better' : 'worse';
    return 'unclear';
}
