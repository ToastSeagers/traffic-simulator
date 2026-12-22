import { carTypeFor, DEFAULT_BEHAVIOUR } from './behaviour';
import type { Behaviour } from './behaviour';
import { ArrivalGenerator, demandStream, validateDemand } from './demand';
import type { DemandProblem } from './demand';
import { cachedEdgeLength, positionAlongEdge } from './geometry';
import type { VehiclePosition } from './geometry';
import type { Edge, Graph } from './graph';
import {
    createOccupancy,
    findLeader,
    occupancyInsertAtStart,
    occupancyInsertByProgress,
    occupancyRemove,
} from './following';
import type { EdgeOccupancy, FollowingContext, LeaderResult } from './following';
import { calculateIDM, equilibriumGap } from './idm';
import { allLanesMask, lanesInto, laneSpan, maskHas } from './lanes';
import type { LaneBlock } from './lanes';
import {
    LaneConnections,
    inWrongLane,
    lanesLeadingInto,
    nearestLaneIn,
    preferredLanes,
    requiredLane,
} from './laneConnections';
import { buildMerges, EMPTY_MERGES, roadsBeforeJoints } from './merges';
import type { MergeTable } from './merges';
import { evaluateLaneChange, neighboursIn } from './mobil';
import { MetricsCollector } from './metrics';
import {
    arrivalTimeUnderLimit,
    buildJunctions,
    canEnter,
    canGoAllWayStop,
    EMPTY_TABLE,
    gatherAllWayStop,
    gatherConflicting,
} from './junctions';
import type { Junction, JunctionTable, Movement, ScanContext } from './junctions';
import { DEFAULT_PARAMS } from './params';
import { deriveStream, RngStreams } from './rng';
import type { Rng } from './rng';
import { classifyTurn, RouteCache } from './routing';
import type { TrafficLightController, TrafficLightSystem } from './signals';
import { accelerationUnderLimit, sampleSpeedFactor, TurnLimits } from './turns';
import {
    brakingDistance,
    defaultStopSettings,
    dwellSeconds,
    isDwelling,
    isTaxiRoute,
} from './stops';
import type { RoadStop, StopSettings, StopState } from './stops';
import { Vehicle } from './vehicle';
import { CAR, pickVehicleType } from './vehicleTypes';

/**
 * Names of the random streams (rng.ts). The names are part of the contract: renaming one changes
 * every seeded result. Each is per origin and destination pair, so adding or removing one trip
 * never moves the arrivals of another.
 */
export const STREAMS = {
    /** When cars of one origin and destination pair arrive (exponential gaps). */
    demand: demandStream,
    /** Each driver's desired-speed factor (CORE-14), per origin and destination pair like `demand`. */
    driver: (from: string, to: string): string => `driver:${from}>${to}`,
    /**
     * What type each vehicle of a trip is (ADV-04), per origin and destination pair. Its own
     * stream, so a mix never moves the arrivals or the drivers' speed factors. Nothing is drawn
     * from it for a trip with no mix.
     */
    vehicleType: (from: string, to: string): string => `vehicleType:${from}>${to}`,
    /** Reserved for choosing between equal routes at random. Nothing draws from it yet: ties break by road order. */
    routing: 'routing',
} as const;

/** Options for `PhysicsEngine`. */
export interface PhysicsOptions {
    /** The run's random streams. Default: a fresh set with `DEFAULT_SEED`. */
    streams?: RngStreams;
    /** Changes to the taxi and bus stop figures (ADV-05), for tests and experiments. Default: `DEFAULT_PARAMS.stops`. */
    stops?: Partial<StopSettings>;
}

/** m. The smallest gap handed to IDM, so a bumper-to-bumper touch gives hard braking, not NaN. */
const MIN_GAP = 0.01;

export class PhysicsEngine {
    trafficLights: TrafficLightSystem;
    vehicles: Vehicle[] = [];

    /**
     * Who is on each road, by road id: one ordered list per lane, index = lane (CORE-05, ADV-01).
     * Kept in step with `vehicles`.
     */
    occupancy: Map<string, EdgeOccupancy[]> = new Map();

    /**
     * Vehicles in the middle of a lane change (ADV-02), in the order they began. Each is in the
     * list of its target lane (`lane`) and still counts as a vehicle in `laneFrom`; see
     * docs/design/lanes.md section 12.
     */
    changing: Vehicle[] = [];

    /**
     * The taxi and bus stop figures of this run (ADV-05, stops.ts). Changing a field takes effect
     * for the decisions made from then on.
     */
    stopSettings: StopSettings = defaultStopSettings();

    /** Vehicles standing in their lane at a stop right now (ADV-05): followers queue behind them. */
    dwellingNow = 0;

    /** Turn lane changing off (for tests of the lane model alone). On by default. */
    laneChangesEnabled = true;

    /**
     * The lanes a vehicle's next movement needs it in, as a mask (bit `i` is lane `i`), or null
     * for any lane (ADV-03, laneConnections.ts). A property so a test can stand in for the turn
     * lanes.
     */
    requiredLaneOf: (v: Vehicle) => number | null = (v) => this.requiredLanes(v);

    /** Lane changes started this run. */
    laneChangeCount = 0;

    /** Entry queues, first in first out: entry road id -> vehicles waiting to enter that road. */
    entryQueues: Map<string, Vehicle[]> = new Map();

    /** Vehicles made so far this run (generated = completed + abandoned + on the roads + waiting). */
    generatedCount = 0;
    /** Vehicles removed because the next road of their route no longer exists. */
    abandonedCount = 0;

    private arrivals: ArrivalGenerator;
    private routes: RouteCache | null = null;
    private syncedGraph: Graph | null = null;
    private syncedRevision = -1;
    private started = false;
    private problems: DemandProblem[] = [];
    private followingContext: FollowingContext;
    private scanContext: ScanContext;
    private nextVehicleId = 1;
    /** Turn and curve speeds by road (CORE-14), emptied when the map changes. */
    private turnLimits = new TurnLimits();
    /** Which lanes may make which movement (ADV-03), emptied with `turnLimits`. */
    private laneTable = new LaneConnections();
    private lightEpoch = -1;

    /**
     * Calibrated driver behaviour (ADV-07, behaviour.ts), read from the map with the trips. The
     * defaults (and the table's own car) when the map carries none, so such a run is unchanged.
     */
    behaviour: Behaviour = DEFAULT_BEHAVIOUR;
    private carType = CAR;

    /** The junctions with no signal and their movements, rebuilt when `graph.revision` changes (CORE-06). */
    junctions: JunctionTable = EMPTY_TABLE;
    /** The marked freeway merges and their weave zones (ADV-09, merges.ts), rebuilt with `junctions`. */
    merges: MergeTable = EMPTY_MERGES;
    /**
     * For each road with two or more lanes, the roads that lead into it (`roadsBeforeJoints`): a
     * lane change just after the joint checks the follower still on the road before
     * (`followerBefore`; ADV-10, every joint since BUG-31).
     */
    private roadsBefore = new Map<string, Edge[]>();
    private junctionGraph: Graph | null = null;
    /**
     * The run of vehicles that last went through each movement, close behind each other: when the
     * first and the latest crossed (sim seconds) and how many. For the follow-up headway. Kept per
     * lane (ADV-01): the movement id for lane 0, `<id>#<lane>` for the others.
     */
    private platoons: Map<string, { first: number; last: number; count: number }> = new Map();
    /** The amber counts already handled (CORE-08), by controller, so clearing is marked once per green. */
    private clearingSeen: WeakMap<TrafficLightController, number> = new WeakMap();

    /** Trips completed since the start of the run (the metrics have the windowed figures). */
    completedJourneys = 0;

    /** Observes the run: the hooks below tell it what happened (metrics.ts). */
    readonly metrics: MetricsCollector = new MetricsCollector();

    /**
     * The sim clock's time at the current step in milliseconds, as given to `update`. The
     * one-minute counts and the journey times are measured on it, so they stand still while paused.
     */
    nowMs = 0;

    /** Length of the current step in seconds, as given to `update`. */
    stepSeconds = 0.1;

    /** The run's named random streams, for choosing entry and onward roads. */
    streams: RngStreams;

    constructor(
        trafficLights: TrafficLightSystem,
        { streams = new RngStreams(), stops }: PhysicsOptions = {}
    ) {
        this.trafficLights = trafficLights;
        this.laneTable.planLanes = (edge, out) => this.trafficLights.greenLanes(edge, out);
        this.laneTable.spanOf = (edge, lane, next) => this.spanOf(edge, lane, next);
        if (stops) Object.assign(this.stopSettings, stops);
        this.streams = streams;
        this.arrivals = new ArrivalGenerator(streams);
        this.followingContext = {
            occupancy: (edge) => this.occupancy.get(edge.id),
            entryLane: (v, next, lane) => this.entryLaneOnto(v, next, lane),
            changing: this.changing,
            rearInLane: (edge, lane) => this.rearInLane(edge, lane),
            edgeLength: (edge) => this.getEdgeLength(edge),
            edgeById: (id) => this.syncedGraph?.edges.get(id),
            lightState: (edge, outEdgeId, lane) =>
                this.trafficLights.getState(edge, outEdgeId, lane),
            maxDecel: DEFAULT_PARAMS.vehicle.maxDecel,
            zipZone: DEFAULT_PARAMS.lanes.zipZone,
            join: (edge) => this.merges.joins.get(edge.id),
            span: (edge, lane, next) => this.spanOf(edge, lane, next),
            special: (edge) => this.leadsOnSpecially(edge),
            followerBefore: (edge, lane, within) => this.followerBefore(edge, lane, within),
            serves: (edge, lane, next) =>
                !this.merges.splits.has(edge.id) ||
                edge.laneCount === 1 ||
                maskHas(this.laneTable.mask(edge, next), lane),
        };
        this.scanContext = {
            occupancy: (edge) => this.occupancy.get(edge.id),
            edgeLength: (edge) => this.getEdgeLength(edge),
            proceeds: (w, edge) => this.proceedsAtSignal(w, edge),
            lineSpeed: (w) => this.lineSpeed(w),
        };
    }

    /**
     * Will this vehicle drive through the light at the end of `edge` (CORE-08)? False for one that
     * will stop for red or decided to stop on amber: it is not oncoming traffic to a right turner.
     */
    private proceedsAtSignal(w: Vehicle, edge: Edge): boolean {
        if (w.committed || w.clearingUntil > this.nowMs / 1000) return true;
        const state = this.trafficLights.getState(edge, w.route[w.routeIndex + 1], w.lane);
        if (state === 'green') return true;
        if (state === 'amber') return w.amberDecision !== 'stop';
        return w.amberDecision === 'go';
    }

    /**
     * The vehicle still on a road before `edge` that will next enter lane `lane` of it, the one
     * nearest the joint, and how far its front is short of the start of `edge` (metres). A lane
     * change just after the joint must not cut in on it (ADV-10, design merges.md section 10; at
     * every joint since BUG-31). Null when there is none within `within` metres of the joint (the
     * caller passes what is left of `lookAhead` behind the changer's rear), and for a road with one
     * lane (`roadsBefore`).
     */
    private followerBefore(
        edge: Edge,
        lane: number,
        within: number
    ): { vehicle: Vehicle; back: number } | null {
        const before = this.roadsBefore.get(edge.id);
        if (before === undefined) return null;
        let best: { vehicle: Vehicle; back: number } | null = null;
        for (const road of before) {
            const lists = this.occupancy.get(road.id);
            if (!lists) continue;
            const length = this.getEdgeLength(road);
            for (const occ of lists) {
                // The front-most vehicle of this lane that goes on to `edge`.
                for (let w = occ.first; w !== null; w = w.behind) {
                    const back = length - w.progress;
                    if (back > within || (best !== null && back >= best.back)) break;
                    if (w.route[w.routeIndex + 1] !== edge.id) continue;
                    if (this.entryLaneOnto(w, edge) === lane) best = { vehicle: w, back };
                    break;
                }
            }
        }
        // A vehicle changing out of the lane that feeds `lane` still takes up room in it (as in
        // `neighboursIn`), and would enter `lane` from there if the change were cut short.
        for (const c of this.changing) {
            if (c.route[c.routeIndex + 1] !== edge.id || !before.includes(c.edge)) continue;
            const back = this.getEdgeLength(c.edge) - c.progress;
            if (back > within || (best !== null && back >= best.back)) continue;
            if (this.entryLaneOnto(c, edge, c.laneFrom) === lane) best = { vehicle: c, back };
        }
        return best;
    }

    /** Puts a vehicle on the road it is on, at the end of its lane's list (it is the rearmost). */
    addVehicle(v: Vehicle): void {
        if (v.id === 0) v.id = this.nextVehicleId++;
        this.vehicles.push(v);
        this.enterEdge(v);
        this.metrics.onEntered(v, this.nowMs / 1000);
    }

    /** Takes a vehicle off the roads altogether. */
    removeVehicle(v: Vehicle): void {
        const i = this.vehicles.indexOf(v);
        if (i >= 0) this.vehicles.splice(i, 1);
        this.leaveEdge(v);
    }

    private enterEdge(v: Vehicle): void {
        let lanes = this.occupancy.get(v.edge.id);
        if (!lanes) {
            lanes = [];
            this.occupancy.set(v.edge.id, lanes);
        }
        // One list per lane of the road (and for a lane it no longer has, after an edit mid-run).
        while (lanes.length < Math.max(v.edge.laneCount, v.lane + 1)) lanes.push(createOccupancy());
        occupancyInsertAtStart(lanes[v.lane], v);
    }

    private leaveEdge(v: Vehicle): void {
        if (v.laneFrom >= 0) this.endLaneChange(v);
        if (v.stop !== null && v.stop.phase === 'dwell' && !v.stop.bay) this.dwellingNow--;
        v.stop = null;
        // A vehicle in a bay is in no lane list, so there is nothing to take it out of.
        if (v.bayed) {
            v.bayed = false;
            v.bayT = 0;
            return;
        }
        const occ = this.occupancy.get(v.edge.id)?.[v.lane];
        if (occ) occupancyRemove(occ, v);
    }

    /**
     * The lane of `next`, the road after its own, that this vehicle takes (ADV-01, lanes.ts): the
     * connected lane, or, on a lane gain, the allowed lane with the largest gap at its start (ties to
     * the lower lane). Worked out the same way by the leader search and when the vehicle crosses,
     * so the lane it follows is the lane it takes.
     */
    entryLaneOnto(v: Vehicle, next: Edge, fromLane: number = v.lane): number {
        const lanesOut = next.laneCount;
        if (lanesOut === 1) return 0;
        const [lo, hi] = this.spanOf(v.edge, fromLane, next);
        // Among the lanes it may enter, those that suit the turn after (ADV-03), if any do.
        let allowed = ((1 << (hi + 1)) - 1) & ~((1 << lo) - 1);
        const afterId = v.route[v.routeIndex + 2];
        const after = afterId === undefined ? undefined : this.syncedGraph?.edges.get(afterId);
        if (after !== undefined) {
            const suits = allowed & this.laneTable.mask(next, after);
            if (suits !== 0) allowed = suits;
        }
        if ((allowed & (allowed - 1)) === 0) return 31 - Math.clz32(allowed); // one lane to take
        return this.emptiestLane(next, allowed);
    }

    /**
     * Does `edge` lead on by `laneSpan` (ADV-09): into a marked merge, with a lane ending on the
     * kerb side, or as the last road of a weave zone into a split? Otherwise by `lanesInto`.
     */
    private leadsOnSpecially(edge: Edge): boolean {
        return (
            edge.laneDrop !== undefined ||
            this.merges.joins.has(edge.id) ||
            this.merges.splits.has(edge.id)
        );
    }

    /**
     * The lanes of `next` that lane `lane` of `edge` leads into, `[lo, hi]` (lanes.ts): `lanesInto`
     * for every ordinary road, `laneSpan` at a marked merge, a kerb-side lane drop or a split at the
     * end of a weave zone, where the lanes that serve each road out lead into it side by side
     * (ADV-09; design merges.md sections 4, 6 and 7).
     */
    spanOf(edge: Edge, lane: number, next: Edge): [number, number] {
        if (!this.leadsOnSpecially(edge)) return lanesInto(lane, edge.laneCount, next.laneCount);
        let block: LaneBlock | undefined;
        if (edge.laneCount > 1 && this.merges.splits.has(edge.id)) {
            const mask = this.laneTable.mask(edge, next);
            const from = 31 - Math.clz32(mask & -mask);
            block = { from, size: 32 - Math.clz32(mask) - from };
        }
        return laneSpan(
            lane,
            edge.laneCount,
            next.laneCount,
            this.merges.joins.get(edge.id),
            edge.laneDrop === 'kerb',
            block
        );
    }

    /**
     * The vehicle nearest the start of a lane: the end of its list, or a vehicle that is changing
     * out of the lane and has not yet left it (ADV-02), whichever is further back.
     */
    rearInLane(edge: Edge, lane: number): Vehicle | null {
        let best = this.occupancy.get(edge.id)?.[lane]?.last ?? null;
        for (const c of this.changing) {
            if (
                c.edge === edge &&
                c.laneFrom === lane &&
                (best === null || c.progress < best.progress)
            ) {
                best = c;
            }
        }
        return best;
    }

    /** Of the lanes in `mask` of a road, the one with the most room at its start (ties: the lower). */
    private emptiestLane(edge: Edge, mask: number): number {
        let best = -1;
        let bestGap = -Infinity;
        for (let lane = 0; lane < edge.laneCount; lane++) {
            if (!maskHas(mask, lane)) continue;
            const last = this.rearInLane(edge, lane);
            const gap = last ? last.progress - last.length : Infinity;
            if (gap > bestGap) {
                best = lane;
                bestGap = gap;
            }
        }
        return best < 0 ? 0 : best;
    }

    /** The platoon key of a movement in a lane (see `platoons`). */
    private platoonKey(movementId: string, lane: number): string {
        return lane === 0 ? movementId : `${movementId}#${lane}`;
    }

    /** Clears every vehicle, backlog and statistic, as at the start of a run. */
    reset(): void {
        this.vehicles = [];
        this.changing.length = 0;
        this.laneChangeCount = 0;
        this.dwellingNow = 0;
        this.occupancy.clear();
        this.entryQueues.clear();
        this.platoons.clear();
        this.turnLimits.clear();
        this.laneTable.clear();
        this.clearingSeen = new WeakMap();
        this.nextVehicleId = 1;
        this.arrivals.reset();
        this.started = false;
        this.syncedGraph = null; // the next step starts the trips afresh
        this.generatedCount = 0;
        this.abandonedCount = 0;
        this.completedJourneys = 0;
        this.metrics.reset();
        this.nowMs = 0;
    }

    getEdgeLength(edge: Edge): number {
        // The length is cached on the edge itself, so it is dropped with the edge and
        // never shared with another map that happens to use the same id.
        return edge.lengthMetres ?? cachedEdgeLength(edge);
    }

    /** What this vehicle follows now (CORE-05, per lane since ADV-01): the same search the step uses. */
    leaderOf(v: Vehicle): LeaderResult {
        return findLeader(v, this.followingContext, DEFAULT_PARAMS.lookAhead);
    }

    /** Finds the lat/lng position of a vehicle given its progress along an edge. */
    getVehiclePosition(vehicle: Vehicle): VehiclePosition {
        return positionAlongEdge(vehicle.edge, vehicle.progress);
    }

    /**
     * Advances the traffic by one step.
     * @param deltaTimeMs Length of the step, in milliseconds.
     * @param graph The road network.
     * @param nowMs Sim clock time of this step in milliseconds (`SimClock.nowMs`). Timestamps and
     *   journey times are measured on it.
     */
    update(deltaTimeMs: number, graph: Graph, nowMs: number): void {
        const dt = deltaTimeMs / 1000; // seconds
        this.stepSeconds = dt;
        this.nowMs = nowMs;

        this.handleSpawning(dt, graph);
        this.updateVehicles(dt, graph);
        this.metrics.afterStep(
            this.nowMs / 1000,
            dt,
            this.nowMs,
            this.vehicles,
            (edge) => this.getEdgeLength(edge),
            this.getVehiclesWaitingToEnter()
        );
    }

    getVehiclesWaitingToEnter(): number {
        let total = 0;
        for (const queue of this.entryQueues.values()) total += queue.length;
        return total;
    }

    /** Trips that cannot run (no road to the destination, a node that is no longer a spawn/exit point). */
    getDemandProblems(): readonly DemandProblem[] {
        return this.problems;
    }

    /** Brings the routes and the trips up to date when the map or the trips have changed. */
    private syncDemand(graph: Graph, dt: number): void {
        if (this.syncedGraph === graph && this.syncedRevision === graph.revision) return;
        if (this.syncedGraph !== graph || this.routes === null) this.routes = new RouteCache(graph);
        else this.routes.clear();
        const { usable, problems } = validateDemand(graph, this.routes, graph.demand);
        this.problems = problems;
        this.behaviour = graph.behaviour ?? DEFAULT_BEHAVIOUR;
        this.carType = carTypeFor(graph.behaviour);
        // The first sync of a run starts the clock at the beginning of this step.
        const nowSeconds = this.nowMs / 1000;
        this.arrivals.sync(usable, this.started ? nowSeconds : nowSeconds - dt);
        this.started = true;
        this.syncedGraph = graph;
        this.syncedRevision = graph.revision;
    }

    /**
     * Makes this step's new trips and lets queued vehicles onto their entry roads. A trip's
     * vehicle gets its whole route when it is made and joins the queue of its first road.
     */
    handleSpawning(dt: number, graph: Graph): void {
        this.syncDemand(graph, dt);
        const routes = this.routes;
        if (routes === null) return;

        for (const { od } of this.arrivals.generate(this.nowMs / 1000)) {
            const route = routes.get(od.from, od.to);
            const first = route ? graph.edges.get(route.edgeIds[0]) : undefined;
            if (!route || !first) continue; // cannot happen for a usable trip
            const picked = od.mix
                ? pickVehicleType(od.mix, this.streams.get(STREAMS.vehicleType(od.from, od.to)))
                : CAR;
            const type = picked === CAR ? this.carType : picked;
            const vehicle = new Vehicle(first, this.nowMs, type);
            vehicle.route = route.edgeIds;
            vehicle.setSpeedFactor(
                sampleSpeedFactor(
                    this.streams.get(STREAMS.driver(od.from, od.to)),
                    this.behaviour.speedFactorMean
                )
            );
            let queue = this.entryQueues.get(first.id);
            if (!queue) {
                queue = [];
                this.entryQueues.set(first.id, queue);
            }
            queue.push(vehicle);
            this.generatedCount++;
            this.metrics.onGenerated(this.nowMs / 1000, type);
        }

        // At most one vehicle per entry road per step, and only if there is room.
        for (const [edgeId, queue] of this.entryQueues) {
            const edge = graph.edges.get(edgeId);
            const vehicle = queue[0];
            if (!edge) {
                // The road went away under a queue (only possible if a map is edited mid-run).
                this.abandonedCount += queue.length;
                this.entryQueues.delete(edgeId);
                continue;
            }
            // The lane with the most room (ADV-01), and the vehicle nearest the start of it
            let lane = 0;
            if (edge.laneCount > 1) {
                const second = vehicle.route[1];
                const third = vehicle.route[2];
                const mask = preferredLanes(
                    edge,
                    second === undefined ? undefined : graph.edges.get(second),
                    third === undefined ? undefined : graph.edges.get(third),
                    this.laneTable
                );
                lane = this.emptiestLane(edge, mask);
            }
            const last = this.rearInLane(edge, lane);
            const gap = last === null ? Infinity : last.progress - last.length;
            // Released once there is room for it to enter at a sensible speed (CORE-16): the
            // leader's speed, but no more than `entrySpeedFraction` of the limit. That gap is the
            // equilibrium gap for that speed, so a fed lane carries its capacity; a stopped or
            // creeping leader needs only `s0`. It enters at that speed, and no faster than lets
            // it stop behind the leader.
            const entrySpeed =
                last === null
                    ? vehicle.v0
                    : Math.min(vehicle.v0 * DEFAULT_PARAMS.vehicle.entrySpeedFraction, last.speed);
            if (gap >= Math.max(vehicle.s0, equilibriumGap(entrySpeed, vehicle))) {
                vehicle.speed = Math.min(
                    entrySpeed,
                    last === null
                        ? Infinity
                        : Math.sqrt(last.speed ** 2 + 2 * vehicle.b * Math.max(0, gap - vehicle.s0))
                );
                vehicle.spawnTime = this.nowMs;
                vehicle.lane = lane;
                this.addVehicle(vehicle);
                queue.shift();
            }
            if (queue.length === 0) this.entryQueues.delete(edgeId);
        }
    }

    /**
     * The amber decision (CORE-09): stop if the vehicle can pull up before the line at the
     * deceleration drivers accept, otherwise go. Made once, when amber first comes into view.
     * @param v The vehicle: its speed (m/s).
     * @param distanceToLine Metres from its front bumper to the stop line.
     */
    decideOnAmber(v: Vehicle, distanceToLine: number): 'stop' | 'go' {
        const { amberDecel, restMargin } = DEFAULT_PARAMS.signal;
        const stoppingDistance = (v.speed * v.speed) / (2 * amberDecel);
        return stoppingDistance <= distanceToLine - restMargin ? 'stop' : 'go';
    }

    /**
     * Start-up reaction (CORE-09): a vehicle that is stopped and first wants to accelerate waits
     * `startReactionTime` before it does, so each driver in a queue reacts when the one ahead moves.
     * @param v The vehicle. Its reaction state is updated.
     * @param acceleration What the car-following model asks for, in m/s squared.
     * @returns The acceleration to use, in m/s squared.
     */
    applyStartReaction(v: Vehicle, acceleration: number): number {
        const { startReactionTime } = this.behaviour;
        const { stoppedSpeed, moveOffAcceleration } = DEFAULT_PARAMS;
        if (v.reactionStepsLeft > 0) {
            v.reactionStepsLeft--;
            return Math.min(acceleration, 0);
        }
        if (v.speed >= stoppedSpeed) {
            v.holding = false;
            return acceleration;
        }
        if (acceleration <= moveOffAcceleration) {
            v.holding = true; // stopped and still held by the light or the car ahead
            return acceleration;
        }
        if (v.holding) {
            // Just now free to move: react first.
            v.holding = false;
            v.reactionStepsLeft = Math.round(startReactionTime / this.stepSeconds) - 1;
            return Math.min(acceleration, 0);
        }
        return acceleration;
    }

    /** Notes a vehicle going through a movement, for the follow-up headway of the next one. */
    private recordCrossing(key: string, followUp: number, now: number): void {
        const run = this.platoons.get(key);
        if (run && now - run.last < followUp + 1) {
            run.last = now;
            run.count++;
        } else {
            this.platoons.set(key, { first: now, last: now, count: 1 });
        }
    }

    /**
     * The speed (m/s) the vehicle will cross the end of its own road at, when the turn it makes
     * there slows it (CORE-14). The speed round a bend is the road's, not the driver's, so the
     * desired-speed factor does not scale it. Infinity when it goes straight on or
     * its route ends.
     */
    private lineSpeed(v: Vehicle): number {
        this.hop(v);
        return v.hopNext ? v.hopTurn : Infinity;
    }

    /**
     * Makes sure the vehicle's `hop*` fields describe the end of its current road: the next road of
     * its route, the turn speed onto it and the bends in this road. They are looked up once when
     * the vehicle takes a road (or the map or its route changes), not every step (CORE-12).
     */
    private hop(v: Vehicle): void {
        const limits = this.turnLimits;
        if (
            v.hopEdge === v.edge &&
            v.hopRoute === v.route &&
            v.hopIndex === v.routeIndex &&
            v.hopEpoch === limits.epoch
        ) {
            return;
        }
        const nextId = v.route[v.routeIndex + 1];
        const next = nextId === undefined ? undefined : this.syncedGraph?.edges.get(nextId);
        v.hopNext = next;
        v.hopTurn = next ? limits.turn(v.edge, next) : Infinity;
        const afterId = v.route[v.routeIndex + 2];
        const after = afterId === undefined ? undefined : this.syncedGraph?.edges.get(afterId);
        this.neededLanes(v, next, after);
        v.hopAllowed = requiredLane(v, next, undefined, this.laneTable);
        v.hopCurves = limits.curve(v.edge);
        v.hopEdge = v.edge;
        v.hopRoute = v.route;
        v.hopIndex = v.routeIndex;
        v.hopEpoch = limits.epoch;
    }

    /**
     * Fills `hopRequired`, `hopOwnNeed` and `hopWeaveExtra` (part of `hop`): the lanes the next
     * movements need (ADV-03), less the lanes that end on the kerb side, and, in a weave zone, the
     * lanes the split ahead needs (ADV-09; design merges.md sections 6 and 7). Each extra need is
     * dropped if it would leave no lane.
     */
    private neededLanes(v: Vehicle, next: Edge | undefined, after: Edge | undefined): void {
        const edge = v.edge;
        let own = requiredLane(v, next, after, this.laneTable);
        v.hopTurnNeed = own;
        v.hopWeaveExtra = 0;
        if (edge.laneCount > 1 && next !== undefined) {
            const all = allLanesMask(edge.laneCount);
            if (
                next.laneCount < edge.laneCount &&
                !this.merges.joins.has(edge.id) &&
                (edge.laneDrop === 'kerb' || this.onlyRoadOn(edge, next))
            ) {
                // A kerb-side drop ends the kerb lanes; a centre-side drop on a road that simply
                // carries on (ADV-10) ends the lanes past the top lane of the road ahead.
                const ending =
                    edge.laneDrop === 'kerb'
                        ? (1 << (edge.laneCount - next.laneCount)) - 1
                        : all & ~allLanesMask(next.laneCount);
                const keep = (own ?? all) & ~ending;
                if (keep !== 0) own = keep === all ? null : keep;
            }
            v.hopOwnNeed = own;
            const weave = this.merges.weave.has(edge.id) ? this.weaveLanes(v) : null;
            if (weave !== null) {
                const base = own ?? all;
                const both = base & weave.mask;
                if (both !== 0 && both !== base) {
                    v.hopRequired = both;
                    v.hopWeaveExtra = weave.extra;
                    return;
                }
            }
        } else {
            v.hopOwnNeed = own;
        }
        v.hopRequired = own;
    }

    /**
     * Is `next` the only road on from the end of `edge` (the way back, a U-turn, aside)? Then a
     * road with fewer lanes there is a lane drop on the road itself, not a turn at a junction, and
     * the lanes that end are signed and left early (ADV-10; design merges.md section 10).
     */
    private onlyRoadOn(edge: Edge, next: Edge): boolean {
        for (const out of edge.endNode.edges) {
            if (out !== next && out.id !== edge.pairedEdgeId) return false;
        }
        return true;
    }

    /**
     * The lanes of its own road a vehicle in a weave zone needs for the split ahead (ADV-09; design
     * merges.md section 7), and how far past the end of its road that split's line is. Follows its
     * route through junctions with one road out to the road that ends at a split, takes the lanes
     * its movement there needs and carries them back road by road (on a road into a merge from which
     * none can be reached, before a painted shallow split, to the nearest: ADV-13). Null when there is no split
     * within `weaveReach`, its own road ends at the split (the ordinary rule covers it), or the lanes
     * cannot be reached.
     */
    private weaveLanes(v: Vehicle): { mask: number; extra: number } | null {
        const graph = this.syncedGraph;
        if (!graph) return null;
        const reach = DEFAULT_PARAMS.lanes.weaveReach;
        const roads: Edge[] = [v.edge];
        let index = v.routeIndex;
        let distance = this.getEdgeLength(v.edge);
        let extra = 0;
        for (;;) {
            const road = roads[roads.length - 1];
            if (road.endNode.edges.length !== 1) break;
            const nextId = v.route[index + 1];
            const next = nextId === undefined ? undefined : graph.edges.get(nextId);
            if (next === undefined) return null;
            roads.push(next);
            index++;
            const length = this.getEdgeLength(next);
            distance += length;
            extra += length;
            if (distance > reach) return null;
        }
        if (roads.length === 1) return null;
        const split = roads[roads.length - 1];
        const outId = v.route[index + 1];
        const out = outId === undefined ? undefined : graph.edges.get(outId);
        if (out === undefined) return null;
        const afterId = v.route[index + 2];
        const after = afterId === undefined ? undefined : graph.edges.get(afterId);
        let mask = preferredLanes(split, out, after, this.laneTable);
        for (let k = roads.length - 2; k >= 0; k--) {
            const road = roads[k];
            const next = roads[k + 1];
            const span = (lane: number) => this.spanOf(road, lane, next);
            const into = lanesLeadingInto(road, next, mask, span);
            if (into !== 0) {
                mask = into;
                continue;
            }
            if (!this.merges.yields.has(road.id)) return null;
            // Before a merge none may lead there: take the lane that comes out nearest (ADV-13).
            const off = (lane: number) => {
                const [out] = span(lane);
                return Math.abs(nearestLaneIn(mask, out, next.laneCount) - out);
            };
            let best = 0;
            for (let lane = 1; lane < road.laneCount; lane++)
                if (off(lane) < off(best)) best = lane;
            mask = 1 << best;
        }
        return { mask, extra };
    }

    /**
     * The lanes this vehicle's next movement needs it in (ADV-03), as a mask, or null for any
     * lane. Kept with the other `hop` answers, so it is looked up once per road, not every step.
     */
    private requiredLanes(v: Vehicle): number | null {
        if (v.edge.laneCount === 1) return null;
        // On its way to a stop at the kerb it needs the kerb lane, whatever its turn needs (ADV-05).
        if (v.stop !== null && v.stop.phase === 'approach') return 1;
        this.hop(v);
        return v.hopRequired;
    }

    /** The lanes that allow this vehicle's next movement, as a mask, or null for any (ADV-03). */
    private allowedLanes(v: Vehicle): number | null {
        this.hop(v);
        return v.hopAllowed;
    }

    /**
     * The most acceleration the bends ahead allow (CORE-14): each turn at a node on its route and
     * each tight bend in a road, within `lookAhead`, is a speed limit that starts a braking
     * distance before it (`accelerationUnderLimit`). Infinity when nothing ahead needs slowing for.
     */
    private turnAcceleration(v: Vehicle, dt: number): number {
        const graph = this.syncedGraph;
        if (!graph) return Infinity;
        const { lookAhead } = DEFAULT_PARAMS;
        let cap = Infinity;
        this.hop(v);
        let edge = v.edge;
        let base = -v.progress; // metres from the front bumper to the start of `edge`
        for (let i = v.routeIndex; ; i++) {
            // The first road is the vehicle's own: its answers are kept on the vehicle.
            const own = i === v.routeIndex;
            for (const c of own ? v.hopCurves : this.turnLimits.curve(edge)) {
                const d = base + c.s;
                if (d <= 0) continue;
                if (d > lookAhead) break;
                cap = Math.min(cap, accelerationUnderLimit(v.speed, d, c.speed, v.b, dt));
            }
            const end = base + this.getEdgeLength(edge);
            if (end > lookAhead) break;
            let next: Edge | undefined;
            if (own) {
                next = v.hopNext;
            } else {
                const nextId = v.route[i + 1];
                next = nextId === undefined ? undefined : graph.edges.get(nextId);
            }
            if (!next) break;
            const limit = own ? v.hopTurn : this.turnLimits.turn(edge, next);
            cap = Math.min(cap, accelerationUnderLimit(v.speed, end, limit, v.b, dt));
            edge = next;
            base = end;
        }
        return Math.max(cap, -DEFAULT_PARAMS.vehicle.maxDecel);
    }

    /**
     * Lane changing (ADV-02, mobil.ts). Each vehicle on a road with more than one lane weighs up
     * a change every `evalInterval` seconds and, if it is allowed (not within the cooldown of its
     * last change, not at the line, not holding at a stop), starts one at once. Vehicles are taken
     * in order and each change is in the lists before the next vehicle looks, so two vehicles never
     * choose the same gap. No random number is drawn, so no stream moves.
     */
    private updateLaneChanges(): void {
        const mobil = DEFAULT_PARAMS.lanes.mobil;
        const now = this.nowMs / 1000;
        for (const v of this.vehicles) {
            if (v.edge.laneCount < 2 || v.laneFrom >= 0 || v.bayed || now < v.nextLaneEval)
                continue;
            // Standing at a stop it stays where it is (ADV-05).
            if (v.stop !== null && v.stop.phase !== 'approach') continue;
            v.nextLaneEval = now + mobil.evalInterval;
            const toLine = this.getEdgeLength(v.edge) - v.progress;
            const required = this.requiredLaneOf(v);
            // A vehicle held in the wrong lane at the line may still start the change it needs
            // (ADV-03): it is standing, so the change does not reach the line, and it has nowhere
            // else to go. Any other change keeps its distance from the line.
            const stuck =
                required !== null &&
                !maskHas(required, v.lane) &&
                v.speed < DEFAULT_PARAMS.stoppedSpeed;
            const allow =
                now - v.lastLaneChange >= mobil.cooldown &&
                (toLine > mobil.minToLine || stuck) &&
                !v.committed &&
                v.clearingUntil <= now &&
                v.stopHoldStart === null;
            // A change needed only for a weave's split is urgent near that line, not this one (ADV-09).
            // One to reach a stop at the kerb is needed by the point where it could no longer brake
            // for the stop, where `approachStop` gives the stop up (BUG-30).
            const forStop = v.stop !== null && v.stop.phase === 'approach';
            const needBy = forStop
                ? Math.min(
                      toLine,
                      (v.stop?.s ?? 0) -
                          v.progress -
                          brakingDistance(v.speed, v.b) -
                          DEFAULT_PARAMS.stops.hailLead
                  )
                : v.hopWeaveExtra > 0 && v.hopEdge === v.edge && !inWrongLane(v.hopOwnNeed, v.lane)
                  ? toLine + v.hopWeaveExtra
                  : toLine;
            // A needed change that is not for the turn: leaving a lane that ends, or moving over
            // for a weave. It also checks the changer's own braking (ADV-10), as does every one
            // before a painted shallow split, where others make room for it (ADV-13).
            const leaving =
                !forStop &&
                (this.merges.yields.has(v.edge.id) ||
                    (v.hopEdge === v.edge &&
                        v.hopTurnNeed !== v.hopRequired &&
                        !inWrongLane(v.hopTurnNeed, v.lane)));
            const evaluation = evaluateLaneChange(
                v,
                this.followingContext,
                required,
                allow,
                now,
                needBy,
                leaving
            );
            v.passCap = evaluation.passCap;
            // Slowing to find a gap is for a lane the turn needs (ADV-03) or a stop (BUG-30). A car
            // leaving a lane that ends, or moving over for a weave, keeps its speed and merges in
            // turn (ADV-09).
            v.seeking = evaluation.seeking && !leaving;
            if (evaluation.lane !== null) this.startLaneChange(v, evaluation.lane, now);
        }
    }

    /**
     * Begins a change into `target`. The vehicle moves to the target lane's list at once, in its
     * place by `progress`, and stays on `changing` so the lane it is leaving still sees it as a
     * leader until `endLaneChange` (design lanes.md section 12).
     */
    private startLaneChange(v: Vehicle, target: number, now: number): void {
        const lists = this.occupancy.get(v.edge.id);
        if (!lists) return;
        const from = v.lane;
        // Remember who it pulled out for, so it does not slip straight back behind them.
        v.returnLane = from;
        v.returnEdge = v.edge;
        v.returnRef = findLeader(v, this.followingContext, DEFAULT_PARAMS.lookAhead).vehicle;
        v.returnUntil = now + DEFAULT_PARAMS.lanes.mobil.returnHoldMax;
        while (lists.length <= target) lists.push(createOccupancy());
        occupancyRemove(lists[from], v);
        v.laneFrom = from;
        v.lane = target;
        v.laneT = 0;
        v.lastLaneChange = now;
        v.laneChanges++;
        v.passCap = Infinity;
        v.seeking = false;
        occupancyInsertByProgress(lists[target], v);
        this.changing.push(v);
        this.laneChangeCount++;
    }

    /** The change is done (or cut short at the end of the road): the vehicle is in one lane only. */
    private endLaneChange(v: Vehicle): void {
        v.laneFrom = -1;
        v.laneT = 1;
        const i = this.changing.indexOf(v);
        if (i >= 0) this.changing.splice(i, 1);
    }

    /** Builds the junction table again when the map has changed since it was made. */
    private ensureJunctions(graph: Graph): void {
        // The lane table also depends on the light plans (ADV-09), which are rebuilt with the lights.
        if (this.lightEpoch !== this.trafficLights.epoch) {
            this.lightEpoch = this.trafficLights.epoch;
            this.laneTable.clear();
        }
        if (this.junctionGraph === graph && this.junctions.revision === graph.revision) return;
        this.junctions = buildJunctions(graph);
        this.merges = buildMerges(graph);
        this.roadsBefore = roadsBeforeJoints(graph);
        this.junctionGraph = graph;
        this.turnLimits.clear();
        this.laneTable.clear();
    }

    /**
     * Giving way (CORE-06, CORE-07, CORE-08). A front vehicle that is close enough to the end of
     * its road to need an answer asks `canEnter` for its movement. If the answer is no, the stop
     * line is a stopped obstacle for it, as a red light would be, and it creeps up on IDM. If the
     * answer is yes and it could no longer stop, it commits and is never refused at this junction
     * again. Vehicles behind the front one follow it and do not ask.
     *
     * - No signal: the rules of the main road (CORE-06).
     * - All-way stop: it must stop at the line first and then take its turn (CORE-07).
     * - Signal: only a right turn on green asks, and gives way to oncoming traffic that is also
     *   going (CORE-08). Through and left movements go as the light says. A vehicle the light is
     *   stopping does not ask, so it cannot be marked committed while it waits at red.
     * @param v The vehicle.
     * @param distanceToLine Metres from its front bumper to the end of its road.
     * @param lightFree False when the light for this road is stopping the vehicle.
     * @returns The gap to treat as a stopped obstacle, or null when it need not stop.
     */
    private giveWayDistance(v: Vehicle, distanceToLine: number, lightFree: boolean): number | null {
        if (v.committed || v.ahead !== null) return null;
        const nextId = v.route[v.routeIndex + 1];
        if (nextId === undefined) return null;
        const movement = this.junctions.lookup.get(v.edge.id)?.get(nextId);
        if (!movement) return null;
        const junction = this.junctions.junctions.get(movement.nodeId);
        if (!junction) return null;
        if (junction.control === 'allWayStop') {
            return this.allWayStopDistance(v, distanceToLine, movement, junction);
        }
        if (junction.control === 'signal' && (!lightFree || movement.rank === 1)) return null;
        // A stop sign on this road only (CORE-17): halt at the line first, then wait for a gap below.
        if (movement.sign === 'stop') {
            const held = this.stopLineDistance(v, distanceToLine);
            if (held !== null) return held;
        }
        const { decisionMargin, commitDistance } = DEFAULT_PARAMS.junction;
        const stopping = (v.speed * v.speed) / (2 * v.b);
        if (distanceToLine > stopping + decisionMargin) return null;

        // Time to the line, at best. A stopped driver also takes the start-up reaction time, and
        // counts from the stop line: IDM rests it `s0` short of the line, and the critical gap
        // (HCM 2010 ch. 19) is already measured from a vehicle at the stop line and contains
        // that start-up, so the `s0` it needs to creep forward is not counted again (CORE-16).
        // The turn it makes at this line caps the speed it can arrive at (CORE-14).
        const { startReactionTime } = this.behaviour;
        const lineSpeed = this.lineSpeed(v);
        const stopped = v.speed < DEFAULT_PARAMS.stoppedSpeed;
        const timeToLine = stopped
            ? arrivalTimeUnderLimit(
                  Math.max(0, distanceToLine - v.s0),
                  0,
                  v.v0,
                  v.a,
                  v.b,
                  lineSpeed
              ) + startReactionTime
            : arrivalTimeUnderLimit(distanceToLine, v.speed, v.v0, v.a, v.b, lineSpeed);
        const now = this.nowMs / 1000;
        const arrival = now + timeToLine;
        const run = this.platoons.get(this.platoonKey(movement.id, v.lane));
        const following = run !== undefined && arrival - run.last < movement.followUp + 1;
        const verdict = canEnter(
            movement,
            {
                vehicleId: v.id,
                timeToLine,
                platoon: following ? run.count : 0,
                sinceFirst: following ? arrival - run.first : 0,
            },
            gatherConflicting(v, movement, junction, this.scanContext),
            junction.byId
        );
        if (!verdict.allowed) return distanceToLine;
        // A head vehicle resting at the line that is told to go commits, or it would be judged
        // again from where it has crept to a moment later, with its own 2 m counted after all.
        const atLine = stopped && distanceToLine <= v.s0 + 1;
        if (stopping > distanceToLine || distanceToLine <= commitDistance || atLine) {
            v.committed = true;
        }
        return null;
    }

    /**
     * A stop sign on one road (CORE-17), the first half of it: the front vehicle treats the line
     * as a stopped obstacle until it has stopped there and held for `holdTime`, as at an all-way
     * stop. Once the hold is complete it returns null and the vehicle waits for a gap exactly as a
     * give-way vehicle does (`giveWayDistance`). `stopHoldStart` stays set until the next road.
     */
    private stopLineDistance(v: Vehicle, distanceToLine: number): number | null {
        const rule = DEFAULT_PARAMS.stopSign;
        if (distanceToLine > DEFAULT_PARAMS.lookAhead) return null;
        const now = this.nowMs / 1000;
        if (v.stopHoldStart !== null && now - v.stopHoldStart >= rule.holdTime - 1e-6) return null;
        if (v.speed < rule.stopSpeed && distanceToLine <= rule.stopWithin) {
            v.stopHoldStart ??= now;
        } else {
            v.stopHoldStart = null;
        }
        if (v.stopHoldStart !== null && now - v.stopHoldStart >= rule.holdTime - 1e-6) return null;
        // IDM rests `s0` behind an obstacle: put it beyond the line so the vehicle rests `stopTarget` short.
        return distanceToLine + Math.max(0, v.s0 - rule.stopTarget);
    }

    /**
     * All-way stop (CORE-07). The front vehicle treats the line as a stopped obstacle until it has
     * stopped there, held for `holdTime` and `canGoAllWayStop` says it is its turn. Then it commits.
     * IDM rests `s0` behind an obstacle, so the obstacle is put `s0 - stopTarget` beyond the line
     * and the vehicle rests `stopTarget` short of it, inside the 1 m the stop rule asks for.
     */
    private allWayStopDistance(
        v: Vehicle,
        distanceToLine: number,
        movement: Movement,
        junction: Junction
    ): number | null {
        const rule = DEFAULT_PARAMS.stopSign;
        if (distanceToLine > DEFAULT_PARAMS.lookAhead) return null;
        const now = this.nowMs / 1000;
        const obstacle = distanceToLine + Math.max(0, v.s0 - rule.stopTarget);
        if (v.speed < rule.stopSpeed && distanceToLine <= rule.stopWithin) {
            v.stopHoldStart ??= now;
        } else {
            v.stopHoldStart = null;
        }
        if (v.stopHoldStart === null || now - v.stopHoldStart < rule.holdTime - 1e-6) {
            return obstacle;
        }
        const verdict = canGoAllWayStop(
            movement,
            { id: v.id, holdStart: v.stopHoldStart },
            gatherAllWayStop(v, junction, this.scanContext),
            junction.byId
        );
        if (!verdict.allowed) return obstacle;
        v.committed = true; // it is within 1 m of the line and stopped: it goes
        return null;
    }

    /**
     * When a green ends (CORE-08), lets the right turners waiting at the head of the queue clear
     * the junction on amber and all-red: up to `clearingPerCycle`, each slow and close to the line
     * (design section 15). Only permissive right turns qualify, those that cross a through or left
     * movement of the same phase. They still check oncoming vehicles that chose to go.
     */
    private markClearing(): void {
        const now = this.nowMs / 1000;
        for (const controller of this.trafficLights.controllers.values()) {
            if (controller.state !== 'amber') continue;
            if (this.clearingSeen.get(controller) === controller.amberCount) continue;
            this.clearingSeen.set(controller, controller.amberCount);
            const phase = controller.steps[controller.currentPhaseIndex];
            if (!phase) continue;
            for (const edge of phase.edges) {
                const length = this.getEdgeLength(edge);
                for (const occ of this.occupancy.get(edge.id) ?? []) {
                    this.markClearingInLane(occ, edge, phase, length, now);
                }
            }
        }
    }

    /** `markClearing` for one lane: up to `clearingPerCycle` right turners from its head. */
    private markClearingInLane(
        occ: EdgeOccupancy,
        edge: Edge,
        phase: { allows(inEdgeId: string, outEdgeId: string, lane?: number): boolean },
        length: number,
        now: number
    ): void {
        const { clearingPerCycle, clearingSpeed, clearingTimeout } = DEFAULT_PARAMS.signal;
        let place = 0;
        for (let w = occ.first; w !== null && place < clearingPerCycle; w = w.behind) {
            place++;
            const next = w.route[w.routeIndex + 1];
            const m =
                next === undefined ? undefined : this.junctions.lookup.get(edge.id)?.get(next);
            // Only a right turn this phase lets go: a through car ahead of it would block it
            // anyway, and one the phase holds at red is not clearing.
            if (!m || m.cls !== 'majorRight' || !phase.allows(edge.id, next ?? '', w.lane)) break;
            const permissive = m.conflicts.some((c) => {
                const other = this.junctions.junctions.get(m.nodeId)?.byId.get(c.movementId);
                return (
                    other !== undefined &&
                    other.rank < m.rank &&
                    phase.allows(other.inEdge.id, other.outEdge.id)
                );
            });
            if (!permissive) break;
            if (w.speed >= clearingSpeed || length - w.progress > place * (w.length + w.s0) + 2) {
                break;
            }
            w.clearingUntil = now + clearingTimeout;
        }
    }

    /**
     * What lane changing adds to a vehicle's acceleration (ADV-02): the no-undertaking cap from a
     * slower vehicle in the lane to its right, a gentle slowing while a needed change is blocked
     * near the line, to find a gap, and room for others before a shallow split (ADV-13).
     */
    private laneLimited(v: Vehicle, wanted: number): number {
        const mobil = DEFAULT_PARAMS.lanes.mobil;
        let a = wanted;
        if (v.passCap < a) a = v.passCap;
        if (v.seeking && v.speed > mobil.seekMinSpeed) {
            a = Math.min(a, -mobil.seekDecelFraction * v.b);
        }
        if (this.merges.yields.has(v.edge.id)) a = Math.min(a, this.yieldForWeave(v));
        return a;
    }

    /** The next lane over that a vehicle needs to move into, or -1 when it is in a lane it needs. */
    private laneWantedBy(v: Vehicle): number {
        const need = this.requiredLaneOf(v);
        if (need === null || maskHas(need, v.lane)) return -1;
        return v.lane + Math.sign(nearestLaneIn(need, v.lane, v.edge.laneCount) - v.lane);
    }

    /**
     * Metres a vehicle has left before it asks for room in earnest (0: it does now). Each has its own
     * point in the weaving section, from its number (the golden ratio spreads them evenly, with no
     * random draw).
     */
    private weavePatience(v: Vehicle): number {
        const { weaveZone } = DEFAULT_PARAMS.lanes;
        const spread = Math.max(0, (this.merges.yields.get(v.edge.id) ?? 0) - weaveZone);
        const start = weaveZone + spread * ((v.id * 0.6180339887498949) % 1);
        return Math.max(0, this.getEdgeLength(v.edge) - v.progress + v.hopWeaveExtra - start);
    }

    /**
     * Making room before a painted shallow split (ADV-13; design merges.md section 13). Where a
     * vehicle needs the lane another is in, the one behind follows the one ahead as if they shared a
     * lane: it falls in behind to move over after it, or opens a gap to let it in. "Ahead" is the
     * larger `progress`, then the lower lane, so two vehicles never wait for each other. The gap
     * leaves the extra half length of the one that changes lane (mobil.ts), is stretched by the metres
     * the one that needs the change has to spare (`weavePatience`), and never asks for more than
     * comfortable braking. One that waits to move over falls back no slower than `seekMinSpeed` below
     * the lane it wants (ADV-14).
     * @returns The most acceleration this allows, in m/s squared (Infinity when it asks nothing).
     */
    private yieldForWeave(v: Vehicle): number {
        const { seekMinSpeed } = DEFAULT_PARAMS.lanes.mobil;
        const lists = this.occupancy.get(v.edge.id) ?? [];
        const mine = this.laneWantedBy(v);
        // A vehicle ahead of its own leader is the leader's to let in, not this one's.
        const upTo = v.ahead === null ? Infinity : v.ahead.progress;
        let a = Infinity;
        for (const lane of [v.lane - 1, v.lane + 1]) {
            let w = lists[lane]?.last ?? null;
            while (
                w !== null &&
                (w.progress < v.progress || (w.progress === v.progress && lane > v.lane))
            )
                w = w.ahead;
            if (lane !== mine)
                while (w !== null && w.progress < upTo && this.laneWantedBy(w) !== v.lane)
                    w = w.ahead;
            if (w === null || (lane !== mine && w.progress >= upTo)) continue;
            const wanted = this.laneWantedBy(w) === v.lane;
            // Already slower than the lane it wants: that one pulls away by itself. Following each car
            // that passes would bring it to a crawl and jam its own lane (ADV-14).
            if (lane === mine && !wanted && v.speed < w.speed - seekMinSpeed) continue;
            const spare = Math.min(
                lane === mine ? this.weavePatience(v) : Infinity,
                wanted ? this.weavePatience(w) : Infinity
            );
            const room = 0.5 * Math.max(lane === mine ? v.length : 0, wanted ? w.length : 0);
            const gap = w.progress - w.length - room - v.progress + spare;
            // Beside one that stands, and too near to stop short of the place it needs: stopping would
            // leave both waiting for good, so it drives on and the next one behind makes the room.
            const near = v.s0 + (v.speed * v.speed) / (2 * v.b);
            if (mine === -1 && w.speed < seekMinSpeed && gap < near) continue;
            a = Math.min(a, calculateIDM(v, Math.max(gap, MIN_GAP), w.speed));
        }
        return Math.max(a, -v.b);
    }

    // --- Taxi and bus stops (ADV-05; design lanes.md section 14) -------------------------------

    /** This vehicle's own stream for stop decisions, hails and dwells, so no other draw moves. */
    private stopRngOf(v: Vehicle): Rng {
        v.stopRng ??= deriveStream(this.streams.seed, `stops:${v.id}`);
        return v.stopRng;
    }

    /**
     * One step of a taxi's or bus's stop logic. Decides about stops it is coming to, and while one
     * is under way sets what the step loop needs: a stop being approached is a stationary leader
     * (`stopGap`), a vehicle standing at a stop or waiting in a bay holds still, and one that has
     * finished departs on IDM like any vehicle.
     * @returns True when it has set `v.acceleration` itself (standing, or in a bay).
     */
    private updateStop(v: Vehicle, dt: number, now: number): boolean {
        const { bayMoveSeconds } = DEFAULT_PARAMS.stops;
        v.stopGap = Infinity;
        const bayTarget = v.bayed ? 1 : 0;
        if (v.bayT !== bayTarget) {
            const step = dt / bayMoveSeconds;
            v.bayT = bayTarget > v.bayT ? Math.min(1, v.bayT + step) : Math.max(0, v.bayT - step);
        }
        let stop = v.stop;
        if (stop !== null && stop.edge !== v.edge) {
            this.endStop(v); // the road was changed under it
            stop = null;
        }
        if (stop === null) {
            this.considerStops(v, dt);
            stop = v.stop;
            if (stop === null) return false;
        }
        if (stop.phase === 'approach') return this.approachStop(v, stop, now);
        if (stop.phase === 'dwell') return this.dwellAtStop(v, stop, dt, now);
        return this.rejoinFromBay(v);
    }

    /** Gives a stop up (missed, or no longer possible): the vehicle just drives on. */
    private endStop(v: Vehicle): void {
        if (v.stop !== null && v.stop.phase === 'dwell' && !v.stop.bay) this.dwellingNow--;
        v.stop = null;
        if (v.bayed) this.leaveBay(v);
    }

    /**
     * Looks at the stops of the road ahead and, for a taxi, the hail. Starts an approach when the
     * driver decides to stop. A vehicle deals with each stop once: it decides when it is within
     * `decideDistance` of it, with a draw from its own stream for a stop that is not certain.
     */
    private considerStops(v: Vehicle, dt: number): void {
        const kind = v.stopKind;
        if (kind === null) return;
        const cfg = DEFAULT_PARAMS.stops;
        const edge = v.edge;
        const list = edge.stops;
        const length = this.getEdgeLength(edge);
        if (list !== undefined && list.length > 0) {
            if (v.stopCursorEdge !== edge) {
                v.stopCursorEdge = edge;
                v.stopCursor = 0;
            }
            while (v.stopCursor < list.length) {
                const marked: RoadStop = list[v.stopCursor];
                if (marked.s - v.progress > cfg.decideDistance) break;
                v.stopCursor++;
                if (marked.kind !== kind) continue;
                // Too near the start or the junction, or too close to stop for: not used.
                if (marked.s < cfg.minFromStart || marked.s > length - cfg.minFromLine) continue;
                if (marked.s - v.progress < brakingDistance(v.speed, v.b)) continue;
                const chance =
                    marked.pStop ??
                    (kind === 'bus' ? this.stopSettings.pStopBus : this.stopSettings.pStopTaxi);
                if (chance <= 0) continue;
                if (chance < 1 && this.stopRngOf(v).next() >= chance) continue;
                if (!this.stopPossible(v, marked.s)) continue;
                v.stop = {
                    phase: 'approach',
                    edge,
                    s: marked.s,
                    bay: marked.bay,
                    hail: false,
                    dwell: 0,
                    until: 0,
                    mean: marked.dwellMean,
                };
                return;
            }
        }
        if (kind === 'taxi') this.hail(v, dt, length);
    }

    /**
     * Whether a vehicle can stop for a stop `s` metres along its road, in the kerb lane. A taxi
     * does not pull into a lane its route cannot use (brief): if its route needs a lane other than
     * the kerb lane at the end of the road, it does not stop on this road. If it is in another
     * lane there must be room to cross to the kerb (`roomPerLane` for each lane).
     */
    private stopPossible(v: Vehicle, s: number): boolean {
        const cfg = DEFAULT_PARAMS.stops;
        if (v.edge.laneCount === 1) return true;
        if (v.lane > 0 && (!this.laneChangesEnabled || s - v.progress < v.lane * cfg.roomPerLane)) {
            return false;
        }
        this.hop(v);
        const required = v.hopRequired;
        return required === null || maskHas(required, 0);
    }

    /**
     * Hailing (brief): on a taxi route a passenger flags the taxi down as a Poisson process along the
     * road, `hailRatePerKm` a kilometre driven. When one comes the taxi stops as soon as it can do
     * so at its comfortable braking, in the kerb lane, and not in the last `minFromLine` metres of
     * a road (it waits for the next road). A taxi creeping in a queue does not act on it yet.
     */
    private hail(v: Vehicle, dt: number, length: number): void {
        const cfg = DEFAULT_PARAMS.stops;
        const rate = this.stopSettings.hailRatePerKm / 1000; // per metre
        if (rate <= 0 || !isTaxiRoute(v.edge)) return;
        const rng = this.stopRngOf(v);
        if (v.hailLeft < 0) v.hailLeft = rng.exponential(rate);
        if (!v.hailPending) {
            v.hailLeft -= v.speed * dt;
            if (v.hailLeft > 0) return;
            v.hailPending = true;
        }
        if (v.speed < cfg.hailMinSpeed) return;
        this.hop(v);
        const mouth =
            this.stopSettings.junctionMouth &&
            v.hopNext !== undefined &&
            classifyTurn(v.edge, v.hopNext) === 'left';
        const target =
            v.progress + brakingDistance(v.speed, v.b) + cfg.hailLead + v.lane * cfg.roomPerLane;
        if (target > length - (mouth ? cfg.mouthFromLine : cfg.minFromLine)) return;
        if (!this.stopPossible(v, target)) return;
        v.hailPending = false;
        v.hailLeft = rng.exponential(rate);
        v.stop = {
            phase: 'approach',
            edge: v.edge,
            s: target,
            bay: false,
            hail: true,
            dwell: 0,
            until: 0,
            mean: this.stopSettings.dwellMeanTaxi,
        };
    }

    /**
     * Approaching a stop: a stationary leader at the stop, `s0` beyond where its front is to rest,
     * so IDM brakes at its own comfortable rate. It must be in the kerb lane for that; until it is
     * it drives on, and gives the stop up if there is no longer room to brake for it. A bay stop
     * leaves the lane (and the lane lists) where braking starts, so followers are not held up.
     */
    private approachStop(v: Vehicle, stop: StopState, now: number): boolean {
        const cfg = DEFAULT_PARAMS.stops;
        const toStop = stop.s - v.progress;
        if (toStop < -cfg.overshoot) {
            this.endStop(v); // missed it
            return false;
        }
        const inKerbLane = v.lane === 0;
        if (
            inKerbLane &&
            v.laneFrom < 0 &&
            v.speed < cfg.arrivedSpeed &&
            toStop <= cfg.arrivedWithin
        ) {
            return this.startDwell(v, stop, now);
        }
        const brake = brakingDistance(v.speed, v.b);
        if (!inKerbLane) {
            if (toStop <= brake + cfg.hailLead) this.endStop(v); // could not get across in time
            return false;
        }
        if (stop.bay && !v.bayed && v.laneFrom < 0 && toStop <= brake + cfg.bayLead) {
            this.enterBay(v);
        }
        const gap = Math.max(toStop, 0) + v.s0;
        if (v.bayed) {
            v.acceleration = calculateIDM(v, Math.max(gap, MIN_GAP), 0);
            return true;
        }
        v.stopGap = gap;
        return false;
    }

    /** It has pulled up: draw the dwell, hold still, and tell the metrics. */
    private startDwell(v: Vehicle, stop: StopState, now: number): boolean {
        stop.dwell = dwellSeconds(this.stopRngOf(v), stop.mean);
        stop.until = now + stop.dwell;
        stop.phase = 'dwell';
        v.speed = 0;
        v.acceleration = 0;
        if (!stop.bay) this.dwellingNow++;
        this.metrics.onStopStarted(now, v.stopKind ?? 'taxi', stop.hail);
        return true;
    }

    /** Standing at the stop. When the dwell is over it departs (in the lane), or waits for a gap (in a bay). */
    private dwellAtStop(v: Vehicle, stop: StopState, dt: number, now: number): boolean {
        v.speed = 0;
        v.acceleration = 0;
        this.metrics.onDwell(dt, now);
        if (now < stop.until) return true;
        if (stop.bay) {
            stop.phase = 'rejoin';
            return this.rejoinFromBay(v);
        }
        this.dwellingNow--;
        v.stop = null; // departs with IDM, as from any standstill
        return false;
    }

    /** Dwell over in a bay: waits for a gap in the kerb lane, then joins it from standstill. */
    private rejoinFromBay(v: Vehicle): boolean {
        if (this.gapToRejoin(v)) {
            this.leaveBay(v);
            v.stop = null;
            return false;
        }
        v.speed = 0;
        v.acceleration = 0;
        return true;
    }

    /**
     * Whether a vehicle in a bay may pull into the kerb lane (brief): a physical gap each side
     * (`s0` plus half its length) and the follower braking no harder than `b_safe`, as for a lane
     * change (lanes.md section 12.1).
     */
    private gapToRejoin(v: Vehicle): boolean {
        const { leader, follower } = neighboursIn(this.followingContext, v, 0);
        const room = v.s0 + 0.5 * v.length;
        if (leader !== null && leader.progress - leader.length - v.progress <= room) return false;
        if (follower === null) return true;
        const gap = v.progress - v.length - follower.progress;
        if (gap <= follower.s0 + 0.5 * v.length) return false;
        return calculateIDM(follower, Math.max(gap, MIN_GAP), 0) >= -v.type.mobil.bSafe;
    }

    /** Leaves the kerb lane for the bay. Not in any lane list from here, so nobody follows it. */
    private enterBay(v: Vehicle): void {
        const occ = this.occupancy.get(v.edge.id)?.[v.lane];
        if (!occ) return;
        occupancyRemove(occ, v);
        v.bayed = true;
    }

    /** Back into the kerb lane's list, in its place by `progress`. */
    private leaveBay(v: Vehicle): void {
        const lists = this.occupancy.get(v.edge.id);
        if (lists) {
            while (lists.length <= 0) lists.push(createOccupancy());
            occupancyInsertByProgress(lists[0], v);
        }
        v.lane = 0;
        v.bayed = false;
    }

    updateVehicles(dt: number, graph: Graph): void {
        const { lookAhead } = DEFAULT_PARAMS;
        this.syncedGraph ??= graph;
        this.ensureJunctions(graph);
        this.metrics.sync(graph, this.junctions.junctions, this.merges.joins);
        this.markClearing();
        if (this.laneChangesEnabled) this.updateLaneChanges();
        const clockSeconds = this.nowMs / 1000;

        // Calculate accelerations
        for (const v of this.vehicles) {
            // A taxi or bus approaching, standing at or leaving a stop (ADV-05). Most vehicles have
            // no stop kind and skip it. It returns true when it has set the acceleration itself.
            if (v.stopKind !== null && this.updateStop(v, dt, clockSeconds)) continue;

            // The leader: the vehicle ahead on this road, or the nearest on the roads after it
            const leader = findLeader(v, this.followingContext, lookAhead);
            // Delay a stopped taxi or bus causes (ADV-05): this vehicle is stopped with one ahead of
            // it, or with another vehicle that is itself held by one. Observed only.
            if (this.dwellingNow > 0 || v.blamed) {
                const ahead = leader.vehicle;
                v.blamed =
                    v.speed < DEFAULT_PARAMS.metrics.stopSpeed &&
                    ahead !== null &&
                    (isDwelling(ahead) || ahead.blamed);
                if (v.blamed) this.metrics.onStopDelay(dt, clockSeconds);
            }
            let distanceToLeader = leader.gap;
            let leaderSpeed = leader.speed;

            // Check traffic light state
            const edgeLength = this.getEdgeLength(v.edge);
            const distanceToIntersection = edgeLength - v.progress;

            const lightState = this.trafficLights.getState(
                v.edge,
                v.route[v.routeIndex + 1],
                v.lane
            );
            if (lightState === 'green') v.amberDecision = null; // a new decision at the next amber

            // If we are close to the intersection and there's no vehicle closer than the light
            let mustStop = false;
            if (distanceToIntersection <= Math.min(distanceToLeader, lookAhead)) {
                if (lightState === 'amber' && v.amberDecision === null) {
                    v.amberDecision = this.decideOnAmber(v, distanceToIntersection);
                }
                // Red stops everyone who has not already committed to going through on amber.
                // A right turner cleared to finish its turn after the green ignores the light.
                mustStop =
                    v.clearingUntil <= clockSeconds &&
                    (lightState === 'red'
                        ? v.amberDecision !== 'go'
                        : lightState === 'amber' && v.amberDecision === 'stop');
                if (mustStop) {
                    // Treat the light as a stopped vehicle exactly at the intersection
                    distanceToLeader = distanceToIntersection;
                    leaderSpeed = 0;
                }
            }

            // In a lane its next movement does not allow (ADV-03): the line is a stopped obstacle,
            // as at a red light, until it has changed lane. It never goes through on a movement its
            // lane does not allow. Only the front of a queue is affected: the others follow it.
            if (
                !mustStop &&
                v.edge.laneCount > 1 &&
                distanceToIntersection <= Math.min(distanceToLeader, lookAhead) &&
                inWrongLane(this.allowedLanes(v), v.lane)
            ) {
                mustStop = true;
                distanceToLeader = distanceToIntersection;
                leaderSpeed = 0;
            }

            // A light that stops the vehicle takes back any permission it was given to enter on
            // green, so it asks again when the light lets it go (CORE-08).
            if (mustStop) v.committed = false;

            // Give way: a junction with no signal, an all-way stop or a right turn on green
            const yieldAt = this.giveWayDistance(v, distanceToIntersection, !mustStop);
            if (yieldAt !== null && yieldAt < distanceToLeader) {
                distanceToLeader = yieldAt;
                leaderSpeed = 0;
            }

            // The stop it is approaching is a stationary leader (ADV-05).
            if (v.stopGap < distanceToLeader) {
                distanceToLeader = v.stopGap;
                leaderSpeed = 0;
            }

            // Calculate IDM acceleration, then hold back a stopped vehicle that is only now moving off
            let wanted = Math.min(
                calculateIDM(v, Math.max(distanceToLeader, MIN_GAP), leaderSpeed),
                this.turnAcceleration(v, dt)
            );
            if (v.edge.laneCount > 1) wanted = this.laneLimited(v, wanted);
            v.acceleration = this.applyStartReaction(v, wanted);
        }

        // Apply kinematics and routing
        for (let i = this.vehicles.length - 1; i >= 0; i--) {
            const v = this.vehicles[i];

            v.speed += v.acceleration * dt;
            if (v.speed < 0) v.speed = 0; // Prevent reversing

            v.progress += v.speed * dt;
            if (v.laneFrom >= 0) {
                v.laneT += dt / DEFAULT_PARAMS.lanes.mobil.changeDuration;
                if (v.laneT >= 1) this.endLaneChange(v);
            }

            // Take the next road(s) of the route, or leave at the destination
            while (v.progress >= this.getEdgeLength(v.edge)) {
                if (!this.routeVehicle(v, graph)) break;
            }
            if (v.markedForDespawn) {
                if (!v.abandoned) {
                    this.completedJourneys++;
                    this.metrics.onCompleted(v, v.edge.endNode.id, this.nowMs / 1000);
                } else {
                    this.abandonedCount++;
                }
                this.leaveEdge(v);
                this.vehicles.splice(i, 1);
            }
        }
    }

    /**
     * A vehicle has come to the end of its road: it takes the next road of its route, carrying on
     * the distance it overshot. At the end of the route it has arrived and is removed. Vehicles
     * leave only at their own destination, never at a spawn/exit point they merely pass.
     *
     * It never steps onto a road that has no room: if the vehicle already there would be closer
     * than `minEntryGap` to its front, it waits at the end of its own road, stopped (CORE-05).
     * This is a last resort: the leader search normally slows it long before.
     * @returns True when it moved onto the next road (so the caller can check for another hop).
     */
    routeVehicle(v: Vehicle, graph: Graph): boolean {
        v.stopHoldStart = null;
        v.clearingUntil = 0;
        v.amberDecision = null; // a decision belongs to one line; the next junction decides afresh
        const nextId = v.route[v.routeIndex + 1];
        if (nextId === undefined) {
            v.markedForDespawn = true; // arrived
            return false;
        }
        const nextEdge = graph.edges.get(nextId);
        if (!nextEdge) {
            v.markedForDespawn = true; // the road was removed under it
            v.abandoned = true;
            return false;
        }
        const edgeLength = this.getEdgeLength(v.edge);
        const overshot = v.progress - edgeLength;
        const lane = this.entryLaneOnto(v, nextEdge);
        const last = this.rearInLane(nextEdge, lane);
        if (last && last.progress - last.length - overshot < DEFAULT_PARAMS.vehicle.minEntryGap) {
            v.progress = edgeLength; // wait at the end of the road
            v.speed = 0;
            return false;
        }
        const taken = this.junctions.lookup.get(v.edge.id)?.get(nextEdge.id);
        if (taken) {
            this.recordCrossing(
                this.platoonKey(taken.id, v.lane),
                taken.followUp,
                this.nowMs / 1000
            );
        }
        v.committed = false;
        v.passCap = Infinity;
        v.seeking = false;
        v.stopGap = Infinity;
        // The front crossed the line a little before the end of this step.
        const now = this.nowMs / 1000;
        this.metrics.onCrossed(
            v,
            v.edge,
            edgeLength,
            v.speed > 0 ? Math.max(now - overshot / v.speed, v.edgeEnteredAt) : now
        );
        this.leaveEdge(v);
        v.edge = nextEdge;
        v.lane = lane;
        v.routeIndex++;
        v.progress = overshot; // Transfer momentum to next edge
        v.v0 = v.desiredSpeedOn(nextEdge);
        this.enterEdge(v);
        return true;
    }
}
