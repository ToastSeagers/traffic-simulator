/** The speeds offered: a multiple of real time, or as fast as the frame budget allows. */
export type Speed = 1 | 5 | 20 | 'max';

/** Every speed, in the order the buttons show them. */
export const SPEEDS: readonly Speed[] = [1, 5, 20, 'max'];

/** Sim time owed to the simulation, in seconds. Carried from one frame to the next. */
export interface LoopState {
    accumulator: number;
}

export interface LoopLimits {
    /** Length of one sim step, in seconds. */
    dt: number;
    /** Largest real frame time counted, in seconds. A hidden tab or a stall cannot jump further. */
    maxFrameDelta: number;
    /** Most steps run in one frame. */
    maxStepsPerFrame: number;
}

/** Real time the app spends stepping in one frame at "max", in milliseconds. */
export const MAX_SPEED_BUDGET_MS = 12;

export function makeLoopLimits(dt: number): LoopLimits {
    return { dt, maxFrameDelta: 0.25, maxStepsPerFrame: 200 };
}

/**
 * How many steps to run this frame.
 * @param realDelta Real time since the previous frame, in seconds.
 * @returns `limited` is true when the step cap cut the work, so the real speed is below the
 *   requested one.
 */
export function planSteps(
    state: LoopState,
    realDelta: number,
    speed: Speed,
    limits: LoopLimits
): { steps: number; limited: boolean } {
    if (speed === 'max') {
        state.accumulator = 0;
        return { steps: limits.maxStepsPerFrame, limited: false };
    }
    const clamped = Number.isFinite(realDelta)
        ? Math.min(Math.max(realDelta, 0), limits.maxFrameDelta)
        : 0;
    state.accumulator += clamped * speed;
    const steps = Math.floor(state.accumulator / limits.dt + 1e-9);
    if (steps > limits.maxStepsPerFrame) {
        // Drop the backlog rather than chase it: the sim runs slower than asked, and says so.
        state.accumulator = 0;
        return { steps: limits.maxStepsPerFrame, limited: true };
    }
    state.accumulator -= steps * limits.dt;
    return { steps, limited: false };
}

/**
 * `planSteps`, or nothing while paused. A paused frame owes the sim no time and clears what was
 * owed, so resuming never plays catch-up.
 */
export function planFrame(
    state: LoopState,
    realDelta: number,
    speed: Speed,
    limits: LoopLimits,
    running: boolean
): { steps: number; limited: boolean } {
    if (!running) {
        state.accumulator = 0;
        return { steps: 0, limited: false };
    }
    return planSteps(state, realDelta, speed, limits);
}

/** Achieved speed: sim seconds advanced per real second, over the last `windowSeconds`. */
export class SpeedMeter {
    private samples: { sim: number; real: number }[] = [];
    private simTotal = 0;
    private realTotal = 0;

    constructor(private readonly windowSeconds = 1) {}

    /** Records one frame. `realSeconds` is the clamped frame time, `simSeconds` what was run. */
    record(simSeconds: number, realSeconds: number): void {
        this.samples.push({ sim: simSeconds, real: realSeconds });
        this.simTotal += simSeconds;
        this.realTotal += realSeconds;
        while (this.samples.length > 1 && this.realTotal > this.windowSeconds) {
            const old = this.samples.shift();
            if (!old) break;
            this.simTotal -= old.sim;
            this.realTotal -= old.real;
        }
    }

    /** The smoothed speed, or 0 before any time has been recorded. */
    get value(): number {
        return this.realTotal > 0 ? Math.max(0, this.simTotal) / this.realTotal : 0;
    }

    clear(): void {
        this.samples = [];
        this.simTotal = 0;
        this.realTotal = 0;
    }
}

/** True when the achieved speed is clearly below the requested one (10% tolerance). */
export function isBelowRequested(achieved: number, speed: Speed): boolean {
    return speed !== 'max' && achieved < speed * 0.9;
}
