import { describe, it, expect } from 'vitest';
import { clampFrameDelta, MAX_FRAME_DELTA_MS } from '../../src/app/loopTiming';

describe('clampFrameDelta', () => {
    it('clampFrameDelta passes small values through', () => {
        expect(clampFrameDelta(16.7)).toBe(16.7);
        expect(clampFrameDelta(0)).toBe(0);
        expect(clampFrameDelta(MAX_FRAME_DELTA_MS)).toBe(MAX_FRAME_DELTA_MS);
    });

    it('caps a 30 second gap at 100 ms', () => {
        expect(clampFrameDelta(30000)).toBe(100);
        expect(clampFrameDelta(100.5)).toBe(100);
    });

    it('returns 0 for negative or NaN', () => {
        expect(clampFrameDelta(-5)).toBe(0);
        expect(clampFrameDelta(NaN)).toBe(0);
    });

    it('returns 0 for Infinity', () => {
        expect(clampFrameDelta(Infinity)).toBe(0);
        expect(clampFrameDelta(-Infinity)).toBe(0);
    });

    it('uses a custom maximum when given one', () => {
        expect(clampFrameDelta(500, 50)).toBe(50);
        expect(clampFrameDelta(20, 50)).toBe(20);
    });
});
