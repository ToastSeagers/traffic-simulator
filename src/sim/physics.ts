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
import { connectedLane, highestLaneInto, maskHas } from './lanes';
import { LaneConnections, inWrongLane, preferredLanes, requiredLane } from './laneConnections';
import { evaluateLaneChange } from './mobil';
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
import { RngStreams } from './rng';
import { RouteCache } from './routing';
import type { TrafficLightController, TrafficLightSystem } from './signals';
import { accelerationUnderLimit, sampleSpeedFactor, TurnLimits } from './turns';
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

    /**
     * Calibrated driver behaviour (ADV-07, behaviour.ts), read from the map with the trips. The
     * defaults (and the table's own car) when the map carries none, so such a run is unchanged.
     */
    behaviour: Behaviour = DEFAULT_BEHAVIOUR;
    private carType = CAR;

    /** The junctions with no signal and their movements, rebuilt when `graph.revision` changes (CORE-06). */
    junctions: JunctionTable = EMPTY_TABLE;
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
        { streams = new RngStreams() }: PhysicsOptions = {}
    ) {
        this.trafficLights = trafficLights;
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
        const lo = connectedLane(fromLane, lanesOut);
        const hi = highestLaneInto(fromLane, v.edge.laneCount, lanesOut);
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
        v.hopRequired = requiredLane(v, next, after, this.laneTable);
        v.hopAllowed = requiredLane(v, next, undefined, this.laneTable);
        v.hopCurves = limits.curve(v.edge);
        v.hopEdge = v.edge;
        v.hopRoute = v.route;
        v.hopIndex = v.routeIndex;
        v.hopEpoch = limits.epoch;
    }

    /**
     * The lanes this vehicle's next movement needs it in (ADV-03), as a mask, or null for any
     * lane. Kept with the other `hop` answers, so it is looked up once per road, not every step.
     */
    private requiredLanes(v: Vehicle): number | null {
        if (v.edge.laneCount === 1) return null;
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
            if (v.edge.laneCount < 2 || v.laneFrom >= 0 || now < v.nextLaneEval) continue;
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
            const evaluation = evaluateLaneChange(v, this.followingContext, required, allow, now);
            v.passCap = evaluation.passCap;
            v.seeking = evaluation.seeking;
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
        if (this.junctionGraph === graph && this.junctions.revision === graph.revision) return;
        this.junctions = buildJunctions(graph);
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
     * slower vehicle in the lane to its right, and a gentle slowing while a needed change is
     * blocked near the line, to find a gap.
     */
    private laneLimited(v: Vehicle, wanted: number): number {
        const mobil = DEFAULT_PARAMS.lanes.mobil;
        let a = wanted;
        if (v.passCap < a) a = v.passCap;
        if (v.seeking && v.speed > mobil.seekMinSpeed) {
            a = Math.min(a, -mobil.seekDecelFraction * v.b);
        }
        return a;
    }

    updateVehicles(dt: number, graph: Graph): void {
        const { lookAhead } = DEFAULT_PARAMS;
        this.syncedGraph ??= graph;
        this.ensureJunctions(graph);
        this.metrics.sync(graph, this.junctions.junctions);
        this.markClearing();
        if (this.laneChangesEnabled) this.updateLaneChanges();
        const clockSeconds = this.nowMs / 1000;

        // Calculate accelerations
        for (const v of this.vehicles) {
            // The leader: the vehicle ahead on this road, or the nearest on the roads after it
            const leader = findLeader(v, this.followingContext, lookAhead);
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
