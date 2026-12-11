import { describe, it, expect } from 'vitest';
import {
    isBelowRequested,
    makeLoopLimits,
    planFrame,
    planSteps,
    SpeedMeter,
} from '../../src/app/loop';
import type { LoopState } from '../../src/app/loop';

const limits = makeLoopLimits(0.1);
const fresh = (): LoopState => ({ accumulator: 0 });

describe('planSteps', () => {
    it('runs 10 steps for one real second at 1x, carrying the remainder', () => {
        const state = fresh();
        let total = 0;
        for (let i = 0; i < 60; i++) total += planSteps(state, 1 / 60, 1, limits).steps;
        expect(total).toBe(10);
    });

    it('runs 20 times the steps at 20x', () => {
        const state = fresh();
        let total = 0;
        for (let i = 0; i < 60; i++) total += planSteps(state, 1 / 60, 20, limits).steps;
        expect(total).toBe(200);
    });

    it('clamps a stalled frame to 0.25 s, so a hidden tab cannot jump', () => {
        const { steps } = planSteps(fresh(), 60, 1, limits);
        expect(steps).toBe(2); // 0.25 s of sim time is 2 whole steps, 0.05 s carried over
    });

    it('treats NaN and negative frame times as zero', () => {
        expect(planSteps(fresh(), NaN, 5, limits).steps).toBe(0);
        expect(planSteps(fresh(), -3, 5, limits).steps).toBe(0);
        expect(planSteps(fresh(), Infinity, 5, limits).steps).toBe(0);
    });

    it('caps the steps per frame, drops the backlog and reports it', () => {
        const tight = { dt: 0.1, maxFrameDelta: 0.25, maxStepsPerFrame: 20 };
        const state = fresh();
        const plan = planSteps(state, 0.25, 20, tight); // 5 s owed, 50 steps wanted
        expect(plan).toEqual({ steps: 20, limited: true });
        expect(state.accumulator).toBe(0);
        expect(planSteps(state, 0, 20, tight).steps).toBe(0);
    });

    it('does not report a limit when the cap is not reached', () => {
        expect(planSteps(fresh(), 0.25, 20, limits).limited).toBe(false);
    });

    it('asks for the full cap at max and keeps nothing owed', () => {
        const state = { accumulator: 3 };
        expect(planSteps(state, 0.016, 'max', limits)).toEqual({ steps: 200, limited: false });
        expect(state.accumulator).toBe(0);
    });
});

describe('planFrame', () => {
    it('adds nothing while paused and clears what was owed', () => {
        const state = { accumulator: 0.07 };
        for (let i = 0; i < 100; i++) {
            expect(planFrame(state, 0.25, 20, limits, false).steps).toBe(0);
        }
        expect(state.accumulator).toBe(0);
    });

    it('does not play catch-up on resume', () => {
        const state = fresh();
        planFrame(state, 0.25, 1, limits, false);
        expect(planFrame(state, 0.016, 1, limits, true).steps).toBe(0);
    });
});

describe('SpeedMeter', () => {
    it('reports sim seconds per real second over its window', () => {
        const meter = new SpeedMeter(1);
        for (let i = 0; i < 120; i++) meter.record(0.2, 0.01); // 20x
        expect(meter.value).toBeCloseTo(20, 5);
    });

    it('forgets frames older than the window', () => {
        const meter = new SpeedMeter(1);
        for (let i = 0; i < 100; i++) meter.record(0.01, 0.01); // 1x
        for (let i = 0; i < 100; i++) meter.record(0.05, 0.01); // 5x for the next second
        expect(meter.value).toBeCloseTo(5, 1);
    });

    it('is 0 before anything is recorded and after clear', () => {
        const meter = new SpeedMeter();
        expect(meter.value).toBe(0);
        meter.record(1, 1);
        meter.clear();
        expect(meter.value).toBe(0);
    });
});

describe('isBelowRequested', () => {
    it('flags a clear shortfall, not rounding noise, and never at max', () => {
        expect(isBelowRequested(7, 20)).toBe(true);
        expect(isBelowRequested(19.5, 20)).toBe(false);
        expect(isBelowRequested(3, 'max')).toBe(false);
    });
});
