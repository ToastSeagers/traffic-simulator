/**
 * Tunable values of the simulation, in one place, with where each came from (design: sim-core.md
 * section 20). Only the values that exist in the code today are here; the rest arrive with the
 * task that uses them. "Unsourced" means a reasoned starting value that CORE-13 must check.
 */
export const DEFAULT_PARAMS = {
    /**
     * m. How far ahead a vehicle looks for a leader or a signal, along its route and across
     * junctions (CORE-05; design sim-core.md section 20, the brief's value). IDM brakes gently
     * for an obstacle this far off.
     */
    lookAhead: 150,
    vehicle: {
        /**
         * m/s squared. The hardest a vehicle can brake. Normal driving never asks for more than
         * about 4; the higher cap only stops overlaps when a leader stops suddenly (CORE-05). The
         * brief's suggestion for dry tar; unsourced, CORE-13 checks it.
         */
        maxDecel: 9,
        /**
         * m. A vehicle will not step onto the next road if that would put its front closer than
         * this to the vehicle already there. A last-resort guard behind the leader search. Unsourced.
         */
        minEntryGap: 0.1,
    },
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
    },
    /**
     * Route choice (CORE-04). Penalties in seconds added to a route's cost at each turn, so that
     * of two routes of equal travel time the one with fewer turns wins. They are tie-breakers, not
     * calibrated values (design sim-core.md section 24, item 11). Unsourced.
     */
    routing: {
        leftTurnPenalty: 1,
        rightTurnPenalty: 2,
        /** Only ever applies at a dead end: a U-turn anywhere else is not allowed. */
        uTurnPenalty: 30,
        /** Degrees. A heading change up to this either way counts as going straight on. */
        throughAngleDegrees: 30,
    },
    /** Limits for the trip rates a user can type. */
    demand: {
        /** Vehicles per hour, per origin and destination pair. */
        maxVehPerHour: 10000,
    },
    /** m/s. A vehicle slower than this counts as stopped (for the start-up reaction). */
    stoppedSpeed: 0.1,
    /** m/s squared. A stopped vehicle whose acceleration rises above this has started to move off. */
    moveOffAcceleration: 0.1,
} as const;
