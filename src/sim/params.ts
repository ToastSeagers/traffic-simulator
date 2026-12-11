/**
 * Tunable values of the simulation, in one place, with where each came from (design: sim-core.md
 * section 20). Only the values that exist in the code today are here; the rest arrive with the
 * task that uses them. "Unsourced" means a reasoned starting value that CORE-13 must check.
 */
export const DEFAULT_PARAMS = {
    signal: {
        /**
         * m/s squared. The deceleration the amber decision assumes a driver will accept. It is the
         * one the South African Road Traffic Signs Manual, Volume 3, section 6.12.2, uses to set
         * yellow times. (The comfortable `b` of 2 m/s squared would make a car 40 m from the line
         * at 50 km/h run the amber.)
         */
        amberDecel: 3.7,
        /**
         * s. How long a stopped driver takes to start moving after the space ahead opens up. Applies
         * to every stopped vehicle, so the start wave travels back through a queue. Calibrated so
         * that, with IDM, a queue loses about 2 s at the start of green (SARTSM s6.13.5, HCM).
         */
        startReactionTime: 0.3,
        /** m. A car that can stop only if it ends closer than this to the line counts as unable. Unsourced. */
        restMargin: 0.75,
        /** m. A vehicle starts to heed a signal this far from the line. */
        lookAhead: 100,
    },
    /** m/s. A vehicle slower than this counts as stopped (for the start-up reaction). */
    stoppedSpeed: 0.1,
    /** m/s squared. A stopped vehicle whose acceleration rises above this has started to move off. */
    moveOffAcceleration: 0.1,
} as const;
