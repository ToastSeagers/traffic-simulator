import { edgeEndHeading } from './geometry';
import type { Edge, Graph } from './graph';
import { DEFAULT_PARAMS } from './params';
import { getCardinalDirection } from './signals';
import type { Vehicle } from './vehicle';
import { VEHICLE_TYPES } from './vehicleTypes';
import type { VehicleType, VehicleTypeId } from './vehicleTypes';

/*
 * Metrics (CORE-11; design sim-core.md section 16).
 *
 * The collector only observes. The physics calls its hooks (a vehicle was generated, entered,
 * crossed a stop line, completed) and `Simulation.step` calls `afterStep`. Nothing here changes
 * how a car drives, so a run's car positions are the same with or without it.
 *
 * Time is the sim clock only (seconds). Pausing is the app not stepping, so nothing moves.
 *
 * THE DEFINITIONS (the Help text repeats them, keep the two in step):
 *
 * Warm-up. The first `warmupSeconds` of a run fill the roads with traffic and are left out of
 * every average. `warmupSeconds` is the run's own setting, or 10% of the run length up to 300 s,
 * or 300 s when the run length is not known (live running). The measuring window is
 * [warmupSeconds, now]. Totals since the start are kept separately, for the conservation check.
 *
 * Approach. A road that ends at a traffic light, a stop sign, or a junction where traffic
 * conflicts. Its stop line is the end of the road.
 *
 * Delay (per vehicle, per approach). The extra time a vehicle takes to reach the stop line over
 * what it would take at its desired speed with nobody in the way:
 *     delay = max(0, (tCross - tEnterRoad) - roadLength / min(v0, speedLimit))
 * where tEnterRoad is when its front entered the road (its entry time on a first road), tCross
 * when its front crossed the stop line, and v0 its desired speed. It counts only vehicles that
 * cross after the warm-up. Waiting to enter the map is not delay (it is shown separately). Cars slow for
 * turns (CORE-14), but that is not taken out of the free-flow time, so a turning approach shows a few
 * seconds even when empty. Mean delay is the mean over all vehicles served.
 *
 * Queue (per approach). Every 1 s of sim time, the number of vehicles on the road that are slower
 * than 1.4 m/s (5 km/h) and within 7 m of the vehicle ahead, or of the stop line if they are first.
 * Reported as the mean and the largest of those counts after the warm-up. These thresholds are this
 * project's own, not a standard.
 *
 * Stops per vehicle. A stop is counted when a vehicle's speed falls below 0.3 m/s after it was
 * at least 1.4 m/s since its last stop (entering at speed 0 is not a stop). Only stops that
 * start after the warm-up count (BUG-17), like every other figure here: a car that stopped in the
 * warm-up and then finished in the window brings only its later stops. The mean is over the
 * vehicles that complete their trip after the warm-up (the same cars as travel time), so the
 * figure is stops after the warm-up per finished car. A car that was already on the road when
 * the warm-up ended has had less of its trip to stop in, so a short warm-up or a long trip pulls
 * the mean down a little; dividing by completed cars is still the fair choice, because a stop
 * can only be credited to a car once it has finished and so is part of the measured figures.
 *
 * Travel time. For vehicles that complete in the window: completedAt - generatedAt (includes
 * waiting to enter) and completedAt - enteredAt (on the roads only). Means.
 *
 * Throughput. Vehicles completing in the window, times 3600 / window seconds, in total and per
 * exit (the destination).
 *
 * Mean speed. Distance driven by all vehicles in the window divided by the vehicle-seconds they
 * spent on the roads in the window (the space-mean speed).
 *
 * Gridlock. Set when for 300 s of sim time there are vehicles on the roads and none has crossed
 * any node or completed its trip. It stays set for the rest of the run and the averages are
 * still reported.
 *
 * By type (ADV-04). The same figures again for each vehicle type: vehicles of that type made and
 * completed in the window, the mean journey time (completedAt - generatedAt, as above) of those that
 * completed, and the mean delay over the approach crossings of that type (the delay above, so a
 * truck held to 80 km/h is not delayed by its own cap). Types that have not appeared are left out.
 *
 * Taxi and bus stops (ADV-05). Only after the warm-up, and only once a taxi or bus has pulled up at
 * a stop (a run with none has no `stops` figure at all, so its numbers are exactly as before). Stops
 * made: each time one pulls up (a taxi's hail counts as a stop; `hailed` says how many). Time
 * stopped: the vehicle-seconds taxis and buses spent standing at stops, in the lane or in a bay.
 * Delay caused: the vehicle-seconds that other vehicles spent stopped (below 0.3 m/s) with a taxi or
 * bus standing in their lane ahead of them, or with another vehicle that was itself held that way
 * ahead of them (a queue behind it). A bay stop causes none, because nobody is behind it.
 *
 * Bottleneck (the "worst approach"). The approach with the highest mean delay in the window,
 * among approaches that served at least 5 vehicles. None before that.
 */

/** The run's own settings: how long to warm up, and how long the run is (when known). */
export interface RunConfig {
    warmupSeconds?: number;
    durationSeconds?: number;
}

/** Warm-up length in seconds (see the definition above). */
export function resolveWarmup(run: RunConfig): number {
    const { warmupFraction, warmupMax } = DEFAULT_PARAMS.metrics;
    if (run.warmupSeconds !== undefined) return run.warmupSeconds;
    if (run.durationSeconds !== undefined && run.durationSeconds > 0) {
        return Math.min(warmupFraction * run.durationSeconds, warmupMax);
    }
    return warmupMax;
}

export interface ApproachMetrics {
    edgeId: string;
    nodeId: string;
    /** For example "Murray Road, from North-West". */
    label: string;
    /** Vehicles that crossed the stop line after the warm-up. */
    served: number;
    /** s */
    meanDelay: number | null;
    meanQueue: number | null;
    maxQueue: number;
}

/** The figures after the warm-up for one vehicle type (ADV-04). */
export interface TypeMetrics {
    id: VehicleTypeId;
    /** Plain name, for example "Minibus taxi". */
    label: string;
    /** Made after the warm-up. */
    generated: number;
    /** Completed their trip after the warm-up. */
    completed: number;
    /** s, completedAt - generatedAt, over those that completed. */
    meanTravelTime: number | null;
    /** s, mean delay over this type's approach crossings after the warm-up. */
    meanDelay: number | null;
}

/** What the dashboard and the Fast run show. Plain numbers and text only: it crosses the worker boundary. */
export interface SimMetrics {
    /** Simulated seconds since the start of the run. */
    t: number;
    warmupSeconds: number;
    /** True once the warm-up is over. */
    measuring: boolean;
    /** Since the start, warm-up included. */
    totals: {
        generated: number;
        entered: number;
        completed: number;
        inNetwork: number;
        waitingToEnter: number;
    };
    /** After the warm-up only. */
    window: {
        seconds: number;
        generated: number;
        entered: number;
        completed: number;
        /** s, completedAt - generatedAt. */
        meanTravelTime: number | null;
        /** s, completedAt - enteredAt. */
        meanTravelTimeInNetwork: number | null;
        stopsPerVehicle: number | null;
        /**
         * Lane changes per finished vehicle (ADV-02). Left out altogether until a vehicle has
         * changed lane, so a map with one lane everywhere has exactly the figures it had before
         * (the bench digest hashes this object).
         */
        laneChangesPerVehicle?: number | null;
        /** m/s */
        meanSpeed: number | null;
        /** s, mean delay over every vehicle served at every approach. */
        meanDelay: number | null;
        /** Vehicles per hour completing their trip. */
        throughputPerHour: number | null;
    };
    /** Vehicles on the roads plus waiting to enter. */
    unfinished: number;
    /** Vehicles in a queue now, over all approaches. */
    queueNow: number;
    gridlocked: boolean;
    gridlockedAt: number | null;
    approaches: ApproachMetrics[];
    /**
     * Taxi and bus stops (ADV-05). Left out altogether until a taxi or bus has stopped, so a map
     * without them has exactly the figures it had before (the bench digest hashes this object).
     */
    stops?: StopMetrics;
    /** One entry for each vehicle type that has appeared in the run, in the order of the type table. */
    byType: TypeMetrics[];
    exits: { nodeId: string; name: string; completed: number; perHour: number | null }[];
    waitingByNode: { nodeId: string; name: string; waiting: number }[];
    bottleneck: { edgeId: string; nodeId: string; label: string; meanDelay: number } | null;
}

/** The taxi and bus stop figures after the warm-up (ADV-05). */
export interface StopMetrics {
    /** Times a taxi or bus pulled up at a stop. */
    made: number;
    /** Of those, taxis stopping for a hail rather than at a marked stop. */
    hailed: number;
    /** Of those, buses. */
    byBus: number;
    /** s. Vehicle-seconds taxis and buses spent standing at stops. */
    dwellSeconds: number;
    /** s. Vehicle-seconds other vehicles spent stopped behind a stopped taxi or bus. */
    delayCausedSeconds: number;
}

/** One entry per sim second, as arrays (cheap to post). Keeps the latest `MAX_SERIES_SAMPLES`. */
export interface MetricSeries {
    t: number[];
    inNetwork: number[];
    waitingToEnter: number[];
    /** Vehicles that completed in that second. */
    completed: number[];
    /** m/s over the vehicles present in that second. */
    meanSpeed: (number | null)[];
    /** s, the total delay of the vehicles served in that second (after the warm-up; 0 before). */
    delaySum: number[];
    /** How many vehicles were served in that second. With `delaySum` it gives a rolling mean delay. */
    delayCount: number[];
    /** Approach road id to its queue count each second. */
    queue: Record<string, number[]>;
}

export const MAX_SERIES_SAMPLES = 3600;

/** What `getMetrics` needs to know that the collector does not keep itself. */
export interface MetricsView {
    /** Sim seconds. */
    t: number;
    graph: Graph;
    inNetwork: number;
    /** Entry road id to the vehicles waiting there. */
    entryQueues: ReadonlyMap<string, readonly unknown[]>;
}

/** What is added up for one vehicle type. */
interface TypeSums {
    appeared: boolean;
    generated: number;
    completed: number;
    travelSum: number;
    delaySum: number;
    served: number;
}

const newTypeSums = (): TypeSums[] =>
    VEHICLE_TYPES.map(() => ({
        appeared: false,
        generated: 0,
        completed: 0,
        travelSum: 0,
        delaySum: 0,
        served: 0,
    }));

interface Approach {
    edge: Edge;
    /** The label with the direction only, "Light 2, from South". Several roads can share it. */
    baseLabel: string;
    label: string;
    served: number;
    delaySum: number;
    queueSum: number;
    queueSamples: number;
    queueMax: number;
    /** Queue at the latest sample, whether or not it was after the warm-up. */
    queueNow: number;
}

const { queueSpeed, queueGap, stopSpeed, restartSpeed, gridlockSeconds, bottleneckMinServed } =
    DEFAULT_PARAMS.metrics;

const NO_MERGE_ROADS: ReadonlyMap<string, unknown> = new Map();

export class MetricsCollector {
    private run: RunConfig;
    private warmup: number;

    private approaches: Map<string, Approach> = new Map();
    private syncedGraph: Graph | null = null;
    private syncedRevision = -1;
    private syncedJunctions: ReadonlyMap<string, unknown> | null = null;
    private syncedMergeRoads: ReadonlyMap<string, unknown> | null = null;

    // Totals since the start
    private generated = 0;
    private entered = 0;
    private completed = 0;
    // The window
    private wGenerated = 0;
    private wEntered = 0;
    private wCompleted = 0;
    private travelSum = 0;
    private travelNetSum = 0;
    private stopsSum = 0;
    private laneChangesSum = 0;
    private stopsMade = 0;
    private stopsHailed = 0;
    private stopsByBus = 0;
    private stopDwell = 0;
    private stopDelay = 0;
    private stopSeen = false;
    private distance = 0;
    private vehicleSeconds = 0;
    private delaySum = 0;
    private served = 0;
    private exitCounts: Map<string, number> = new Map();
    private typeSums: TypeSums[] = newTypeSums();

    private lastProgressAt = 0;
    private gridlockedAt: number | null = null;

    private series: MetricSeries = emptySeries();
    private lastSampleSecond = 0;
    private completedThisSecond = 0;
    private delaySumThisSecond = 0;
    private delayCountThisSecond = 0;

    constructor(run: RunConfig = {}) {
        this.run = { ...run };
        this.warmup = resolveWarmup(this.run);
    }

    /** Sets the run's warm-up and length. Call before the run starts (or after `reset`). */
    setRun(run: RunConfig): void {
        this.run = { ...run };
        this.warmup = resolveWarmup(this.run);
    }

    /** Forgets everything measured, keeping the run settings. */
    reset(): void {
        this.approaches.clear();
        this.syncedGraph = null;
        this.syncedRevision = -1;
        this.syncedJunctions = null;
        this.syncedMergeRoads = null;
        this.generated = this.entered = this.completed = 0;
        this.wGenerated = this.wEntered = this.wCompleted = 0;
        this.travelSum = this.travelNetSum = this.stopsSum = this.laneChangesSum = 0;
        this.stopsMade = this.stopsHailed = this.stopsByBus = 0;
        this.stopDwell = this.stopDelay = 0;
        this.stopSeen = false;
        this.distance = this.vehicleSeconds = 0;
        this.delaySum = this.served = 0;
        this.exitCounts.clear();
        this.typeSums = newTypeSums();
        this.lastProgressAt = 0;
        this.gridlockedAt = null;
        this.series = emptySeries();
        this.lastSampleSecond = 0;
        this.completedThisSecond = 0;
        this.delaySumThisSecond = this.delayCountThisSecond = 0;
    }

    get warmupSeconds(): number {
        return this.warmup;
    }

    /**
     * Finds the approaches of the map. Cheap when nothing changed. An approach is a road that ends
     * at a traffic light, a stop sign, or a junction in the conflict table, or a road into a freeway
     * merge (ADV-09; `mergeRoads`, by road id), where queues form too.
     */
    sync(
        graph: Graph,
        junctions: ReadonlyMap<string, unknown>,
        mergeRoads: ReadonlyMap<string, unknown> = NO_MERGE_ROADS
    ): void {
        if (
            this.syncedGraph === graph &&
            this.syncedRevision === graph.revision &&
            this.syncedJunctions === junctions &&
            this.syncedMergeRoads === mergeRoads
        ) {
            return;
        }
        this.syncedGraph = graph;
        this.syncedRevision = graph.revision;
        this.syncedJunctions = junctions;
        this.syncedMergeRoads = mergeRoads;
        const next: Map<string, Approach> = new Map();
        for (const edge of graph.edges.values()) {
            const node = edge.endNode;
            const isApproach =
                node.type === 'traffic_light' ||
                node.type === 'stop_sign' ||
                junctions.has(node.id) ||
                mergeRoads.has(edge.id);
            if (!isApproach) continue;
            const kept = this.approaches.get(edge.id);
            if (kept && kept.edge === edge) {
                next.set(edge.id, kept);
                continue;
            }
            // The arm lies behind the direction of travel.
            const armDegrees = (((edgeEndHeading(edge) + Math.PI) * 180) / Math.PI + 360) % 360;
            next.set(edge.id, {
                edge,
                baseLabel: `${node.name}, from ${getCardinalDirection(armDegrees)}`,
                label: `${node.name}, from ${getCardinalDirection(armDegrees)}`,
                served: 0,
                delaySum: 0,
                queueSum: 0,
                queueSamples: 0,
                queueMax: 0,
                queueNow: 0,
            });
        }
        this.approaches = next;
        this.separateLabels();
    }

    /**
     * Gives roads that would share a label (two roads into one junction from the same compass
     * direction) different ones; every other label stays "Light 2, from South". Roads with a name
     * that no other road of the group has add it: "Light 2, from South (Rhodes Drive)". Of the rest,
     * a lone one keeps the plain label, and several are numbered in road id order: "Light 2, from
     * South, road 2".
     */
    private separateLabels(): void {
        const groups = new Map<string, Approach[]>();
        for (const a of this.approaches.values()) {
            a.label = a.baseLabel;
            const key = `${a.edge.endNode.id}|${a.baseLabel}`;
            const group = groups.get(key);
            if (group) group.push(a);
            else groups.set(key, [a]);
        }
        for (const group of groups.values()) {
            if (group.length < 2) continue;
            group.sort((x, y) => (x.edge.id < y.edge.id ? -1 : x.edge.id > y.edge.id ? 1 : 0));
            const nameCount = new Map<string, number>();
            for (const a of group) {
                const name = a.edge.name?.trim() ?? '';
                if (name !== '') nameCount.set(name, (nameCount.get(name) ?? 0) + 1);
            }
            const rest: Approach[] = [];
            for (const a of group) {
                const name = a.edge.name?.trim() ?? '';
                if (name !== '' && nameCount.get(name) === 1) a.label = `${a.baseLabel} (${name})`;
                else rest.push(a);
            }
            if (rest.length < 2) continue;
            rest.forEach((a, i) => {
                a.label = `${a.baseLabel}, road ${i + 1}`;
            });
        }
    }

    private measuring(t: number): boolean {
        return t >= this.warmup;
    }

    // --- Hooks, called by the physics -------------------------------------------------------

    /** A trip was made and joined its entry queue. */
    onGenerated(t: number, type?: VehicleType): void {
        this.generated++;
        if (this.measuring(t)) this.wGenerated++;
        const sums = this.sumsFor(type);
        sums.appeared = true;
        if (this.measuring(t)) sums.generated++;
    }

    /** The running totals of a type (cars when none is given). */
    private sumsFor(type: VehicleType | undefined): TypeSums {
        const index = type === undefined ? 0 : typeIndex(type);
        return this.typeSums[index];
    }

    /** A vehicle came onto the roads. */
    onEntered(v: Vehicle, t: number): void {
        v.enteredAt = t;
        v.edgeEnteredAt = t;
        this.entered++;
        if (this.measuring(t)) this.wEntered++;
    }

    /**
     * The vehicle's front crossed the end of `edge` (the stop line of an approach) at time `t`
     * and is about to be on the next road.
     */
    onCrossed(v: Vehicle, edge: Edge, edgeLength: number, t: number): void {
        this.lastProgressAt = t;
        const approach = this.approaches.get(edge.id);
        if (approach && this.measuring(t)) {
            const freeSeconds = edgeLength / Math.min(v.v0, edge.speedLimit / 3.6);
            const delay = Math.max(0, t - v.edgeEnteredAt - freeSeconds);
            approach.served++;
            approach.delaySum += delay;
            this.served++;
            this.delaySum += delay;
            this.delaySumThisSecond += delay;
            this.delayCountThisSecond++;
            const sums = this.sumsFor(v.type);
            sums.delaySum += delay;
            sums.served++;
        }
        v.edgeEnteredAt = t;
    }

    /** A taxi or bus pulled up at a stop at time `t` (ADV-05). */
    onStopStarted(t: number, kind: 'taxi' | 'bus', hailed: boolean): void {
        this.stopSeen = true;
        if (!this.measuring(t)) return;
        this.stopsMade++;
        if (hailed) this.stopsHailed++;
        if (kind === 'bus') this.stopsByBus++;
    }

    /** A taxi or bus stood at a stop for a step of `dt` seconds. */
    onDwell(dt: number, t: number): void {
        if (this.measuring(t)) this.stopDwell += dt;
    }

    /** A vehicle stood stopped behind a stopped taxi or bus for a step of `dt` seconds. */
    onStopDelay(dt: number, t: number): void {
        if (this.measuring(t)) this.stopDelay += dt;
    }

    /** The vehicle arrived at its destination, `destinationId`. */
    onCompleted(v: Vehicle, destinationId: string, t: number): void {
        this.lastProgressAt = t;
        this.completed++;
        this.completedThisSecond++;
        if (!this.measuring(t)) return;
        this.wCompleted++;
        this.travelSum += t - v.generatedAt;
        const sums = this.sumsFor(v.type);
        sums.completed++;
        sums.travelSum += t - v.generatedAt;
        this.travelNetSum += t - v.enteredAt;
        this.stopsSum += v.stopsMeasured;
        this.laneChangesSum += v.laneChanges;
        this.exitCounts.set(destinationId, (this.exitCounts.get(destinationId) ?? 0) + 1);
    }

    // --- Once per step ----------------------------------------------------------------------

    /**
     * Called after the traffic has moved. Counts stops, distance and time, takes the 1 s sample
     * and checks for gridlock.
     * @param t Sim seconds after this step.
     * @param dt Length of the step in seconds.
     * @param nowMs Sim clock milliseconds after this step.
     */
    afterStep(
        t: number,
        dt: number,
        nowMs: number,
        vehicles: readonly Vehicle[],
        edgeLength: (edge: Edge) => number,
        waitingToEnter: number
    ): void {
        const measuring = this.measuring(t);
        for (const v of vehicles) {
            if (v.speed >= restartSpeed) v.hasMoved = true;
            else if (v.speed < stopSpeed && v.hasMoved) {
                v.stops++;
                if (measuring) v.stopsMeasured++;
                v.hasMoved = false;
            }
            if (measuring) {
                this.distance += v.speed * dt;
                this.vehicleSeconds += dt;
            }
        }

        if (vehicles.length === 0) this.lastProgressAt = t;
        else if (this.gridlockedAt === null && t - this.lastProgressAt >= gridlockSeconds) {
            this.gridlockedAt = t;
        }

        const second = Math.floor(nowMs / 1000 + 1e-9);
        if (second > this.lastSampleSecond) {
            this.lastSampleSecond = second;
            this.sample(second, measuring, vehicles, edgeLength, waitingToEnter);
        }
    }

    private sample(
        second: number,
        measuring: boolean,
        vehicles: readonly Vehicle[],
        edgeLength: (edge: Edge) => number,
        waitingToEnter: number
    ): void {
        for (const a of this.approaches.values()) a.queueNow = 0;
        let speedSum = 0;
        for (const v of vehicles) {
            speedSum += v.speed;
            if (v.speed >= queueSpeed) continue;
            const approach = this.approaches.get(v.edge.id);
            if (!approach) continue;
            const gap =
                v.ahead !== null
                    ? v.ahead.progress - v.ahead.length - v.progress
                    : edgeLength(v.edge) - v.progress;
            if (gap <= queueGap) approach.queueNow++;
        }
        for (const a of this.approaches.values()) {
            if (measuring) {
                a.queueSum += a.queueNow;
                a.queueSamples++;
                if (a.queueNow > a.queueMax) a.queueMax = a.queueNow;
            }
        }

        const s = this.series;
        const length = s.t.length;
        s.t.push(second);
        s.inNetwork.push(vehicles.length);
        s.waitingToEnter.push(waitingToEnter);
        s.completed.push(this.completedThisSecond);
        s.meanSpeed.push(vehicles.length > 0 ? speedSum / vehicles.length : null);
        s.delaySum.push(this.delaySumThisSecond);
        s.delayCount.push(this.delayCountThisSecond);
        this.completedThisSecond = 0;
        this.delaySumThisSecond = this.delayCountThisSecond = 0;
        for (const [id, a] of this.approaches) {
            let column = s.queue[id];
            if (!column) {
                column = new Array<number>(length).fill(0);
                s.queue[id] = column;
            }
            column.push(a.queueNow);
        }
        for (const id of Object.keys(s.queue)) {
            const column = s.queue[id];
            if (column && column.length === length) column.push(0); // road no longer an approach
        }
        if (s.t.length > 2 * MAX_SERIES_SAMPLES) this.trimSeries();
    }

    private trimSeries(): void {
        const s = this.series;
        const cut = s.t.length - MAX_SERIES_SAMPLES;
        s.t.splice(0, cut);
        s.inNetwork.splice(0, cut);
        s.waitingToEnter.splice(0, cut);
        s.completed.splice(0, cut);
        s.meanSpeed.splice(0, cut);
        s.delaySum.splice(0, cut);
        s.delayCount.splice(0, cut);
        for (const column of Object.values(s.queue)) column.splice(0, cut);
    }

    // --- Reading ----------------------------------------------------------------------------

    /** A copy of the one-second series (the latest `MAX_SERIES_SAMPLES` seconds at most). */
    getSeries(): MetricSeries {
        const s = this.series;
        const from = Math.max(0, s.t.length - MAX_SERIES_SAMPLES);
        return {
            t: s.t.slice(from),
            inNetwork: s.inNetwork.slice(from),
            waitingToEnter: s.waitingToEnter.slice(from),
            completed: s.completed.slice(from),
            meanSpeed: s.meanSpeed.slice(from),
            delaySum: s.delaySum.slice(from),
            delayCount: s.delayCount.slice(from),
            queue: Object.fromEntries(
                Object.entries(s.queue).map(([id, column]) => [id, column.slice(from)])
            ),
        };
    }

    /** The figures now. A plain object: no Maps, no class instances, no NaN. */
    getMetrics(view: MetricsView): SimMetrics {
        const { t, graph } = view;
        const windowSeconds = Math.max(0, t - this.warmup);
        const perHour = (count: number): number | null =>
            windowSeconds > 0 ? (count * 3600) / windowSeconds : null;
        const mean = (sum: number, count: number): number | null =>
            count > 0 ? sum / count : null;

        let waitingToEnter = 0;
        const waitingByNode = new Map<string, number>();
        for (const [edgeId, queue] of view.entryQueues) {
            waitingToEnter += queue.length;
            const edge = graph.edges.get(edgeId);
            if (edge && queue.length > 0) {
                waitingByNode.set(
                    edge.startNode.id,
                    (waitingByNode.get(edge.startNode.id) ?? 0) + queue.length
                );
            }
        }

        const approaches: ApproachMetrics[] = [];
        let queueNow = 0;
        let worst: ApproachMetrics | null = null;
        for (const [edgeId, a] of this.approaches) {
            const entry: ApproachMetrics = {
                edgeId,
                nodeId: a.edge.endNode.id,
                label: a.label,
                served: a.served,
                meanDelay: mean(a.delaySum, a.served),
                meanQueue: mean(a.queueSum, a.queueSamples),
                maxQueue: a.queueMax,
            };
            approaches.push(entry);
            queueNow += a.queueNow;
            if (
                entry.meanDelay !== null &&
                a.served >= bottleneckMinServed &&
                (worst === null || entry.meanDelay > (worst.meanDelay ?? 0))
            ) {
                worst = entry;
            }
        }

        const exits = [...graph.nodes.values()]
            .filter((n) => n.type === 'inflow_outflow')
            .map((n) => {
                const completed = this.exitCounts.get(n.id) ?? 0;
                return { nodeId: n.id, name: n.name, completed, perHour: perHour(completed) };
            });

        return {
            t,
            warmupSeconds: this.warmup,
            measuring: this.measuring(t),
            totals: {
                generated: this.generated,
                entered: this.entered,
                completed: this.completed,
                inNetwork: view.inNetwork,
                waitingToEnter,
            },
            window: {
                seconds: windowSeconds,
                generated: this.wGenerated,
                entered: this.wEntered,
                completed: this.wCompleted,
                meanTravelTime: mean(this.travelSum, this.wCompleted),
                meanTravelTimeInNetwork: mean(this.travelNetSum, this.wCompleted),
                stopsPerVehicle: mean(this.stopsSum, this.wCompleted),
                ...(this.laneChangesSum > 0
                    ? { laneChangesPerVehicle: mean(this.laneChangesSum, this.wCompleted) }
                    : {}),
                meanSpeed: mean(this.distance, this.vehicleSeconds),
                meanDelay: mean(this.delaySum, this.served),
                throughputPerHour: perHour(this.wCompleted),
            },
            unfinished: view.inNetwork + waitingToEnter,
            queueNow,
            gridlocked: this.gridlockedAt !== null,
            gridlockedAt: this.gridlockedAt,
            approaches,
            ...(this.stopSeen
                ? {
                      stops: {
                          made: this.stopsMade,
                          hailed: this.stopsHailed,
                          byBus: this.stopsByBus,
                          dwellSeconds: this.stopDwell,
                          delayCausedSeconds: this.stopDelay,
                      },
                  }
                : {}),
            byType: VEHICLE_TYPES.flatMap((type, i) => {
                const sums = this.typeSums[i];
                if (!sums.appeared) return [];
                return [
                    {
                        id: type.id,
                        label: type.label,
                        generated: sums.generated,
                        completed: sums.completed,
                        meanTravelTime: mean(sums.travelSum, sums.completed),
                        meanDelay: mean(sums.delaySum, sums.served),
                    },
                ];
            }),
            exits,
            waitingByNode: [...waitingByNode].map(([nodeId, waiting]) => ({
                nodeId,
                name: graph.nodes.get(nodeId)?.name ?? nodeId,
                waiting,
            })),
            bottleneck:
                worst !== null && worst.meanDelay !== null
                    ? {
                          edgeId: worst.edgeId,
                          nodeId: worst.nodeId,
                          label: worst.label,
                          meanDelay: worst.meanDelay,
                      }
                    : null,
        };
    }
}

const TYPE_INDEX = new Map(VEHICLE_TYPES.map((t, i) => [t.id, i]));

function typeIndex(type: VehicleType): number {
    return TYPE_INDEX.get(type.id) ?? 0;
}

function emptySeries(): MetricSeries {
    return {
        t: [],
        inNetwork: [],
        waitingToEnter: [],
        completed: [],
        meanSpeed: [],
        delaySum: [],
        delayCount: [],
        queue: {},
    };
}
