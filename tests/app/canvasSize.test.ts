import { describe, expect, it, vi } from 'vitest';
import { backingStoreSize, DrawScheduler, needsRedraw } from '../../src/app/canvasSize';

describe('backingStoreSize', () => {
    it('is the CSS size at a ratio of 1', () => {
        expect(backingStoreSize(800, 600, 1)).toEqual({ width: 800, height: 600, dpr: 1 });
    });
    it('doubles at a ratio of 2', () => {
        expect(backingStoreSize(800, 600, 2)).toEqual({ width: 1600, height: 1200, dpr: 2 });
    });
    it('rounds fractional results', () => {
        expect(backingStoreSize(333, 201, 1.5)).toEqual({ width: 500, height: 302, dpr: 1.5 });
    });
    it('falls back to 1 for bad ratios', () => {
        expect(backingStoreSize(100, 100, 0).dpr).toBe(1);
        expect(backingStoreSize(100, 100, NaN).dpr).toBe(1);
        expect(backingStoreSize(100, 100, 0.5).dpr).toBe(1);
    });
    it('gives an empty buffer for a hidden container', () => {
        expect(backingStoreSize(-5, NaN, 2)).toEqual({ width: 0, height: 0, dpr: 2 });
    });
});

describe('needsRedraw', () => {
    it('draws while running or when asked', () => {
        expect(needsRedraw(true, false)).toBe(true);
        expect(needsRedraw(false, true)).toBe(true);
        expect(needsRedraw(true, true)).toBe(true);
    });
    it('does not draw when idle and untouched', () => {
        expect(needsRedraw(false, false)).toBe(false);
    });
});

describe('DrawScheduler', () => {
    function setup() {
        const frames: (() => void)[] = [];
        const draw = vi.fn();
        const scheduler = new DrawScheduler((cb) => frames.push(cb), draw);
        const flush = () => frames.splice(0).forEach((cb) => cb());
        return { scheduler, draw, flush, frames };
    }
    it('coalesces many requests into one draw', () => {
        const { scheduler, draw, flush, frames } = setup();
        scheduler.request();
        scheduler.request();
        scheduler.request();
        expect(frames).toHaveLength(1);
        flush();
        expect(draw).toHaveBeenCalledTimes(1);
    });
    it('allows a new request after the frame has run', () => {
        const { scheduler, draw, flush } = setup();
        scheduler.request();
        flush();
        scheduler.request();
        flush();
        expect(draw).toHaveBeenCalledTimes(2);
    });
    it('skips the frame when a draw already happened', () => {
        const { scheduler, draw, flush } = setup();
        scheduler.request();
        scheduler.drawn();
        flush();
        expect(draw).not.toHaveBeenCalled();
        expect(scheduler.isRequested).toBe(false);
    });
    it('draws nothing without a request', () => {
        const { draw, flush } = setup();
        flush();
        expect(draw).not.toHaveBeenCalled();
    });
});
