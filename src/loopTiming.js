/**
 * Largest frame time the simulation will step by in one frame, in milliseconds.
 *
 * 100 ms is a 10 frames per second floor. A hidden tab stops requestAnimationFrame, and the first
 * frame back can be many seconds late. Without a cap that one frame would spawn a burst of
 * vehicles and jump every position and light timer. At 100 ms a normal 60 fps frame (about 16.7 ms)
 * is untouched, and a device slower than 10 fps runs in slow motion, which is accepted for now.
 */
export const MAX_FRAME_DELTA_MS = 100;

/**
 * Limit one frame's time step so a stalled frame cannot cause a large jump in the simulation.
 *
 * Stopgap, replaced by the fixed step in CORE-02.
 *
 * @param {number} rawMs Time since the previous frame, in milliseconds.
 * @param {number} [maxMs=100] Largest step allowed, in milliseconds.
 * @returns {number} `0` for a negative or non-finite input, otherwise `rawMs` capped at `maxMs`.
 */
export function clampFrameDelta(rawMs, maxMs = MAX_FRAME_DELTA_MS) {
    if (!Number.isFinite(rawMs) || rawMs < 0) return 0;
    return Math.min(rawMs, maxMs);
}
