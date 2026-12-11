/**
 * The one place in `src/sim/` that may use `Math.random`. A random function returns a number in
 * [0, 1). The physics takes one as an option, so a test (and later the seeded generator, CORE-03)
 * can replace it.
 *
 * It looks `Math.random` up on every call rather than keeping a reference, so a test that
 * replaces `Math.random` still takes effect, as it did before this was injected.
 */
export type RandomFn = () => number;

export const defaultRandom: RandomFn = () => Math.random();
