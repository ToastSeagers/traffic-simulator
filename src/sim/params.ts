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
    /**
     * Which side of the road traffic keeps to. South Africa drives on the left. It decides which
     * movements cross each other at a junction (CORE-06): a right turn crosses oncoming traffic
     * when this is 'left'. Tests set 'right' to check the mirror.
     */
    drivingSide: 'left',
    /**
     * Giving way at junctions with no signal (CORE-06; design sim-core.md sections 13 and 14).
     */
    junction: {
        /** m. How far upstream of a junction a vehicle is looked for as a possible conflict. At 60 km/h this is 18 s. */
        scanDistance: 300,
        /**
         * m. A vehicle starts asking whether it may enter once it is this much closer to the line
         * than its braking distance, so it can still stop smoothly if the answer is no. Unsourced.
         */
        decisionMargin: 10,
        /** m. A vehicle this close to the line, or unable to stop before it, is committed and always goes through. */
        commitDistance: 1,
        /**
         * m. How far into an exit road a vehicle's rear must be before it no longer occupies the
         * junction. The stop line is the node centre (there is no setback), so this
         * covers the half-width of the junction. Unsourced.
         */
        clearDistance: 6,
        /**
         * m/s. A vehicle slower than this, on a road that leads to a junction, is stopped in a queue.
         * The vehicles behind the head of a queue are not counted as approaching, because they
         * cannot arrive before it moves. This stops two queues that wait for each other's followers
         * from waiting for ever. Unsourced.
         */
        queuedSpeed: 0.5,
    },
    /**
     * s. Critical gap and follow-up time for each class of movement that must give way. A driver
     * enters only if the next higher-priority vehicle is at least `criticalGap` seconds behind
     * their own arrival at the line, or `criticalGap - followUp` when following another vehicle
     * through the same gap. HCM 2010 Exhibit 19-10 (two-lane major street), mapped to left-hand
     * traffic by geometry, not by name (design section 14). `uturn` has no published value and uses
     * the minor right turn's. Not read directly this session: CORE-13 checks them.
     */
    gap: {
        majorRight: { criticalGap: 4.1, followUp: 2.2 },
        minorLeft: { criticalGap: 6.2, followUp: 3.3 },
        minorThrough: { criticalGap: 6.5, followUp: 4.0 },
        minorRight: { criticalGap: 7.1, followUp: 3.5 },
        uturn: { criticalGap: 7.1, followUp: 3.5 },
    },
    /**
     * All-way stop (CORE-07). Stop completion is the design's (sim-core.md section 14): below
     * 0.3 m/s within 1 m of the line, held for 1 s. The tie window and the rest are unsourced.
     */
    stopSign: {
        /** m/s. Slower than this counts as stopped. */
        stopSpeed: 0.3,
        /** m. A stopped vehicle this close to the line has stopped at it. */
        stopWithin: 1,
        /** s. A vehicle holds this long at the line before it may go. */
        holdTime: 1,
        /** s. Stops that complete within this of each other are a tie (right-hand rule, then id). */
        tieWindow: 1,
        /**
         * m. Where a vehicle's front comes to rest short of the line. IDM rests `s0` (2 m) behind
         * a stopped obstacle, which is more than `stopWithin`, so the obstacle is placed this much
         * short of the line instead. Unsourced.
         */
        stopTarget: 0.5,
    },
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
        /**
         * A queued vehicle enters a road once the gap to the vehicle ahead is the equilibrium gap
         * for the leader's speed, capped at this fraction of the limit, and enters at that speed
         * (CORE-16). At 0.8 a fed lane carries about 1,800 veh/h. Unsourced; 0.8 is the brief's
         * suggestion.
         */
        entrySpeedFraction: 0.8,
    },
    /**
     * Slowing for turns and tight curves (CORE-14). A turn onto another road is taken no faster
     * than the speed for its heading change; straight on (within `routing.throughAngleDegrees`)
     * has no limit. The speed is set a braking distance before the node (comfortable deceleration
     * `b` of the vehicle), not at it.
     */
    turn: {
        /**
         * [heading change in degrees, km/h], joined by straight lines between points. The brief's
         * starting values: about 25 km/h for a right angle and about 10 km/h for a U-turn. They
         * are of the order of the 15 to 30 km/h design speeds the AASHTO Green Book (ch. 3,
         * intersection curves) gives for turning roadways with small radii; not checked against
         * local measurements. The 40 km/h at 30 degrees, 35 at 45 and 15 at 135 are this
         * project's own mid-points. Unsourced.
         */
        speeds: [
            [30, 40],
            [45, 35],
            [90, 25],
            [135, 15],
            [180, 10],
        ],
        /**
         * m/s squared. The sideways acceleration a driver accepts on a bend in a road: speed is
         * sqrt(this * radius). The brief's value; unsourced.
         */
        maxLateralAccel: 2,
        /** Degrees. A bend point that turns the road by less than this is not slowed for. */
        minCurveAngleDegrees: 5,
    },
    /**
     * Each driver has a desired-speed factor, drawn once from the `driver` stream (CORE-14), so
     * traffic is not a uniform stream. The brief's values: mean 1.0, standard deviation 0.08,
     * clamped. A factor above 1 means driving over the limit, as some drivers do. Unsourced.
     */
    driver: {
        speedFactorMean: 1,
        speedFactorSd: 0.08,
        speedFactorMin: 0.8,
        speedFactorMax: 1.15,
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
        /**
         * Right turns on a permissive green (CORE-08, design section 15). When a green ends, up to
         * this many right turners at the head of the queue may clear the junction on amber and
         * all-red, as long as nothing oncoming has chosen to go. SARTSM Vol 3 s6.13.5: 1 to 3 right
         * turns per cycle, 2 for an average junction.
         */
        clearingPerCycle: 2,
        /** m/s. A right turner must be slower than this at the start of amber to clear. */
        clearingSpeed: 3,
        /** s. A clearing right turner that has not cleared in this long loses its permission. */
        clearingTimeout: 10,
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
    /**
     * Multi-lane roads (ADV-01, design lanes.md section 5.3). Where lanes drop at the end of a road,
     * vehicles that have not changed lane by then zip into the one lane in order of position
     * (lane changing itself is ADV-02, below).
     */
    lanes: {
        /**
         * m. A vehicle ahead in another lane that merges into the same lane counts with its full
         * gap only this close to the line; further back the gap is taken as longer by the extra
         * distance, so a driver falls in behind gently instead of braking hard 150 m out. A guess,
         * and so is stretching it metre for metre, which sets what a queued zip carries. ADV-12
         * checked the result against a real 4 to 3 lane drop (design merges.md section 10).
         */
        zipZone: 30,
        /**
         * m. In a weave zone after a marked merge (ADV-09; design merges.md section 7), a vehicle
         * starts moving to the lanes its exit at the split needs once that split's line is this
         * close to the start of the road it is on. About the longest weaving section the HCM
         * treats as one (its L_max is roughly 1 to 1.7 km at typical weaving shares). Unsourced as
         * a driver figure: to be checked against counts.
         */
        weaveReach: 1000,
        /**
         * m. Before a painted shallow split (ADV-13; design merges.md section 13), every vehicle in
         * the wrong lane asks its neighbours for room in earnest at the latest this far from the
         * split's line. Each has its own point, spread evenly from here back over the weaving
         * section, so they do not all swap at one spot. A guess: 300 carries about 8% less.
         */
        weaveZone: 150,
        /** m. How far back that spread goes where no merge comes before the split. A guess. */
        sortLength: 400,
        /**
         * Lane changing (ADV-02, MOBIL; design lanes.md section 12). Kesting, Treiber and Helbing
         * (2007), Transportation Research Record 1999, table 1: threshold 0.1 m/s squared, safe
         * braking 4 m/s squared, bias 0.3 m/s squared. The per-driver figures (politeness,
         * threshold, safe braking) are on the vehicle type, not here.
         */
        mobil: {
            /** s. How often a vehicle weighs up a change (brief), not every step. */
            evalInterval: 0.5,
            /** s. After a change a vehicle may not change again for this long (brief). */
            cooldown: 3,
            /** s. How long a change takes; the drawn sideways move follows it (brief: about 2 s). */
            changeDuration: 2,
            /** m/s squared. Bonus for the kerb lane and penalty for leaving it (Kesting 2007, table 1). */
            bias: 0.3,
            /** km/h. Below this a lane ahead counts as congested and the passing rule is off (Kesting 2007: 60). */
            congestedKmh: 60,
            /** Fraction of the limit. The congested speed is never above this share of the limit, so the rule still bites on a 50 or 60 km/h road. Unsourced. */
            congestedLimitFraction: 0.5,
            /**
             * m/s. No discretionary change below this speed: in a standing queue the IDM gain
             * from a car's length of difference is large, so cars would hop between queues. Unsourced.
             */
            minChangeSpeed: 2,
            /**
             * s. After a change, a discretionary change back into the lane just left waits until
             * the vehicle has passed the one that was ahead of it there, or this long. A cap only,
             * so a stuck reference cannot hold a car for ever. Unsourced.
             */
            returnHoldMax: 20,
            /** m. A change does not start nearer than this to the end of the road. Unsourced. */
            minToLine: 5,
            /** m. A needed change gets more urgent within this distance of the line (brief: 50). */
            urgencyDistance: 50,
            /** m/s squared. The braking a follower may be asked for at the line by a needed change. Unsourced, well under the 9 of a hard stop. */
            urgentBSafe: 6,
            /** Share of the comfortable braking a vehicle uses to slow while it looks for a gap. Unsourced. */
            seekDecelFraction: 0.5,
            /** m/s. A vehicle looking for a gap does not slow below this. Unsourced. */
            seekMinSpeed: 2,
        },
    },
    /** Limits for the trip rates a user can type. */
    demand: {
        /** Vehicles per hour, per origin and destination pair. */
        maxVehPerHour: 10000,
    },
    /**
     * Metrics (CORE-11; design sim-core.md section 16). The queue and stop thresholds are this
     * project's own definitions, not standards. The warm-up and gridlock values are the brief's.
     */
    metrics: {
        /** m/s. On an approach, slower than this and close to the vehicle ahead is "in a queue". */
        queueSpeed: 1.4,
        /** m. Closer than this to the vehicle ahead (or to the stop line) is "close". */
        queueGap: 7,
        /** m/s. A vehicle below this speed has stopped. */
        stopSpeed: 0.3,
        /** m/s. A vehicle must have reached this speed since its last stop for the next one to count. */
        restartSpeed: 1.4,
        /** The warm-up is this fraction of the run length, up to `warmupMax`. */
        warmupFraction: 0.1,
        /** s. The longest default warm-up, and the warm-up when the run length is not known. */
        warmupMax: 300,
        /** s. No vehicle crossing any node or completing for this long, with vehicles about, is gridlock. */
        gridlockSeconds: 300,
        /** An approach needs this many vehicles served before it can be named the worst. */
        bottleneckMinServed: 5,
    },
    /**
     * Minibus taxi and bus stops (ADV-05; design docs/design/lanes.md section 14). THE FIGURES ARE
     * GUESSES, not measurements: the brief's starting values, to be tuned against timed real stops
     * and counted traffic by calibration (ADV-07). Only taxis (and, for marked stops, buses) read
     * them, so a map with neither behaves exactly as before.
     */
    stops: {
        /** Chance a taxi stops at a marked taxi stop it passes (brief: 0.5). A stop may carry its own. */
        pStopTaxi: 0.5,
        /** Chance a bus stops at a marked bus stop: it always does (brief: 1). */
        pStopBus: 1,
        /** Taxi hails a kilometre driven on a taxi route, a Poisson process along the road (brief: 1.5). */
        hailRatePerKm: 1.5,
        /** s. Mean dwell of a hailed taxi stop, and the default for a new taxi stop (brief: 15). */
        dwellMeanTaxi: 15,
        /** s. Default mean dwell at a bus stop (brief: 25). */
        dwellMeanBus: 25,
        /** The dwell is max(dwellMin, N(mean, dwellSdFraction x mean)) seconds (brief: 5 and 0.4). */
        dwellMin: 5,
        dwellSdFraction: 0.4,
        /** m. The driver decides about a marked stop when it is this near (unsourced, a few seconds at urban speed). */
        decideDistance: 150,
        /** m. A stop nearer the start of its road than this is not used: the vehicle is not yet wholly on the road. */
        minFromStart: 12,
        /** m. A stop nearer the end of its road than this is not used, so a stopped vehicle never sits in a junction mouth. */
        minFromLine: 15,
        /** m. A hail may stop this near the line when the taxi is about to turn left (kerb side), if `junctionMouth` is on. */
        mouthFromLine: 4,
        /** m. Stopped is within this of the stop, below `arrivedSpeed`. */
        arrivedWithin: 2,
        /** m/s. */
        arrivedSpeed: 0.3,
        /** m. Past the stop by more than this, the stop is given up (it was missed). */
        overshoot: 3,
        /** m. A hailed taxi stops this much beyond the distance it needs to brake at its comfortable rate. */
        hailLead: 3,
        /** m/s. A hail is only acted on above this speed (a taxi creeping in a queue is already stopping). */
        hailMinSpeed: 2,
        /** m. A bay stop leaves the lane this much before the distance it needs to brake at its comfortable rate. */
        bayLead: 10,
        /** s. How long the sideways move into and out of a bay takes (drawn only). */
        bayMoveSeconds: 2,
        /** Lanes. How far the bay sits from the centre of lane 0, towards the kerb (drawn only). */
        bayOffsetLanes: 1,
        /** m. Room a vehicle in a lane other than the kerb lane needs, per lane, to get across to the kerb for a stop. */
        roomPerLane: 50,
    },
    /** m/s. A vehicle slower than this counts as stopped (for the start-up reaction). */
    stoppedSpeed: 0.1,
    /** m/s squared. A stopped vehicle whose acceleration rises above this has started to move off. */
    moveOffAcceleration: 0.1,
} as const;
