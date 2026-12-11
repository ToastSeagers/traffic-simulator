/**
 * Seeded random numbers (CORE-03). The same seed always gives the same run, on every computer.
 *
 * Nothing here calls the platform's random function: a seed always comes from outside (the app's
 * "random number" button, a saved map, a test). Seeds are unsigned 32-bit whole numbers.
 *
 * Randomness is split into named streams (`deriveStream(seed, name)`), each with its own state, so
 * a draw in one place never moves another. Adding a road or a junction adds streams and leaves
 * every existing stream untouched. The stream names are part of the contract: renaming one changes
 * every seeded result (see `STREAMS` in physics.ts).
 */

/** The seed used when none is given, and for saved maps that predate seeds. */
export const DEFAULT_SEED = 1;

/** Largest seed: an unsigned 32-bit whole number. */
export const MAX_SEED = 0xffffffff;

/** A random number generator. */
export interface Rng {
    /** A number in [0, 1). */
    next(): number;
    /** A whole number from 0 to n - 1. `n` must be a positive whole number. */
    nextInt(n: number): number;
    /** A waiting time with mean 1 / rate (rate in events per unit of time). */
    exponential(rate: number): number;
    /** A normally distributed number (Box-Muller). Always consumes exactly two draws. */
    normal(mean: number, sd: number): number;
    /** One item of a non-empty list. */
    pick<T>(items: readonly T[]): T;
}

/** Whether `value` is a usable seed: a whole number from 0 to 4294967295. */
export function isValidSeed(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_SEED;
}

/** mulberry32 over a 32-bit state. */
export function createRng(seed: number): Rng {
    let state = seed >>> 0;
    const next = (): number => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return {
        next,
        nextInt(n) {
            if (!Number.isInteger(n) || n < 1) throw new RangeError('nextInt needs a whole n >= 1');
            return Math.floor(next() * n);
        },
        exponential(rate) {
            if (!(rate > 0)) throw new RangeError('exponential needs a rate above 0');
            return -Math.log(1 - next()) / rate;
        },
        normal(mean, sd) {
            const u1 = 1 - next(); // in (0, 1], so the logarithm is finite
            const u2 = next();
            return mean + sd * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
        },
        pick<T>(items: readonly T[]): T {
            if (items.length === 0) throw new RangeError('pick needs a non-empty list');
            return items[Math.floor(next() * items.length)];
        },
    };
}

/**
 * Mixes a master seed and a stream name into one 32-bit seed: FNV-1a of the name's UTF-16 code
 * units, xor the seed times the golden-ratio constant, then the murmur3 fmix32 finaliser.
 */
export function hashSeed(seed: number, name: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < name.length; i++) {
        h ^= name.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    h ^= Math.imul(seed >>> 0, 0x9e3779b1);
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
}

/** An independent generator for the stream `name` of a run with `masterSeed`. */
export function deriveStream(masterSeed: number, name: string): Rng {
    return createRng(hashSeed(masterSeed, name));
}

/**
 * Every named stream of one run, made on first use. `reseed` forgets them all, so the next draw
 * starts each stream again from the new seed.
 */
export class RngStreams {
    private seedValue: number;
    private readonly streams = new Map<string, Rng>();

    constructor(seed: number = DEFAULT_SEED) {
        this.seedValue = seed >>> 0;
    }

    get seed(): number {
        return this.seedValue;
    }

    /** The stream called `name`. The same name returns the same generator until `reseed`. */
    get(name: string): Rng {
        let rng = this.streams.get(name);
        if (!rng) {
            rng = deriveStream(this.seedValue, name);
            this.streams.set(name, rng);
        }
        return rng;
    }

    reseed(seed: number): void {
        this.seedValue = seed >>> 0;
        this.streams.clear();
    }
}
