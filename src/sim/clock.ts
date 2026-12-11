/** Fixed steps per simulated second (dt = 0.1 s). The design allows a test to try 20. */
export const DEFAULT_STEPS_PER_SECOND = 10;

/**
 * The simulation's only source of time. It counts whole steps, so the time is exact: 600 steps at
 * 10 steps a second is 60 s with no accumulated rounding. Pausing is the app not calling
 * `advance`, so everything measured on this clock stands still while paused.
 */
export class SimClock {
    /** Steps in one simulated second. A positive integer. */
    readonly stepsPerSecond: number;
    /** Length of one step, in seconds. */
    readonly dt: number;
    /** Whole steps since the last reset. */
    step = 0;

    constructor(stepsPerSecond: number = DEFAULT_STEPS_PER_SECOND) {
        if (!Number.isInteger(stepsPerSecond) || stepsPerSecond < 1) {
            throw new RangeError('stepsPerSecond must be a positive whole number');
        }
        this.stepsPerSecond = stepsPerSecond;
        this.dt = 1 / stepsPerSecond;
    }

    /** Simulated seconds since the last reset. */
    get now(): number {
        return this.step / this.stepsPerSecond;
    }

    /** Simulated milliseconds since the last reset. */
    get nowMs(): number {
        return (this.step * 1000) / this.stepsPerSecond;
    }

    /** Length of one step, in milliseconds. */
    get dtMs(): number {
        return 1000 / this.stepsPerSecond;
    }

    advance(): void {
        this.step += 1;
    }

    reset(): void {
        this.step = 0;
    }
}
