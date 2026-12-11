import type { Simulation } from './simulation';
import { DEFAULT_PARAMS } from './params';
import type { Vehicle } from './vehicle';
import type { VehicleTypeId } from './vehicleTypes';

/*
 * Probes (ADV-07): the simulated side of real-world observations. A run with probes counts the
 * vehicles making given movements at given junctions, measures the queue on given approaches and
 * times vehicles between two junctions, all after the warm-up. Probes only read the traffic after
 * each step: they never change it, so a run with probes gives the same figures as one without.
 *
 * WHAT IS MEASURED (docs/calibration.md repeats this):
 *  - A count is the number of vehicles that pass from one of `inEdgeIds` to one of `outEdgeIds`
 *    at `nodeId` in the measuring window (null on either side means any road, including starting
 *    or finishing a trip at that node). A vehicle is counted at the step it moves onto the next
 *    road, which is when its front crosses the stop line.
 *  - A queue is, every simulated second, the vehicles on the approach that are slower than 1.4 m/s
 *    and within 7 m of the vehicle ahead (or of the stop line), the dashboard's definition
 *    (metrics.ts), all lanes added up. The figure is the mean, over whole cycles of the light
 *    (`cycleSeconds`, counted from the end of the warm-up), of the largest queue in each cycle:
 *    what an observer sees when they count the queue as the light turns green.
 *  - A travel time is the time from a vehicle leaving `fromNodeId` (moving onto a road that starts
 *    there, or starting its trip there) to it reaching `toNodeId` (moving off a road that ends
 *    there, or finishing there), for vehicles that reach `toNodeId` after the warm-up; the mean over them.
 */

export interface CountProbe {
    id: string;
    nodeId: string;
    inEdgeIds: string[] | null;
    outEdgeIds: string[] | null;
}

export interface QueueProbe {
    id: string;
    edgeId: string;
    /** s. The light's cycle at the end of the road, or 60 s where there is no fixed cycle. */
    cycleSeconds: number;
}

export interface TravelProbe {
    id: string;
    fromNodeId: string;
    toNodeId: string;
}

/** What to measure in a run. Plain data: it crosses the worker boundary inside a RunRequest. */
export interface ProbeSpec {
    counts: CountProbe[];
    queues: QueueProbe[];
    travels: TravelProbe[];
}

export interface ProbeResult {
    /** s. The length of the measured part of the run. */
    windowSeconds: number;
    /** Vehicles counted in the window, by probe id. */
    counts: Record<string, number>;
    /** The same counts by vehicle type. */
    countsByType: Record<string, Partial<Record<VehicleTypeId, number>>>;
    /** Mean of the largest queue in each whole cycle, by probe id (null with no whole cycle). */
    queues: Record<string, number | null>;
    /** Mean travel time and how many vehicles it is over, by probe id. */
    travels: Record<string, { mean: number | null; n: number }>;
}

/** Whether passing `nodeId` from `inId` to `outId` (null: starting or finishing there) is counted by `c`. */
export function countMatches(
    c: Pick<CountProbe, 'nodeId' | 'inEdgeIds' | 'outEdgeIds'>,
    nodeId: string,
    inId: string | null,
    outId: string | null
): boolean {
    if (c.nodeId !== nodeId) return false;
    if (c.inEdgeIds !== null && (inId === null || !c.inEdgeIds.includes(inId))) return false;
    if (c.outEdgeIds !== null && (outId === null || !c.outEdgeIds.includes(outId))) return false;
    return true;
}

/** Every node a route passes: where it starts, each road change and where it finishes. */
export function routePasses(
    route: readonly string[],
    endNodeOf: (edgeId: string) => string | null,
    startNodeOf: (edgeId: string) => string | null
): { nodeId: string; inId: string | null; outId: string | null }[] {
    const out: { nodeId: string; inId: string | null; outId: string | null }[] = [];
    if (route.length === 0) return out;
    const start = startNodeOf(route[0]);
    if (start) out.push({ nodeId: start, inId: null, outId: route[0] });
    for (let i = 0; i + 1 < route.length; i++) {
        const node = endNodeOf(route[i]);
        if (node) out.push({ nodeId: node, inId: route[i], outId: route[i + 1] });
    }
    const last = route[route.length - 1];
    const end = endNodeOf(last);
    if (end) out.push({ nodeId: end, inId: last, outId: null });
    return out;
}

interface Tracked {
    index: number;
    seenAt: number;
}

/** Watches one run. Call `afterStep` after every `sim.step()` and `result()` at the end. */
export class Probe {
    private readonly tracked = new Map<Vehicle, Tracked>();
    private step = 0;
    private readonly counts = new Map<string, number>();
    private readonly byType = new Map<string, Partial<Record<VehicleTypeId, number>>>();
    private readonly countsAt = new Map<string, CountProbe[]>();
    private readonly queueEdges = new Map<string, QueueProbe[]>();
    private readonly queueNow = new Map<string, number>();
    private readonly queueMaxes = new Map<string, number[]>();
    private readonly queueCurrent = new Map<string, number>();
    private readonly queueCycle = new Map<string, number>();
    private readonly travelFrom = new Map<string, TravelProbe[]>();
    private readonly travelTo = new Map<string, TravelProbe[]>();
    /** Per vehicle: when it left each node that starts a travel route. */
    private readonly departures = new Map<Vehicle, Map<string, number>>();
    private readonly travelSums = new Map<string, { sum: number; n: number }>();
    private lastSecond = -1;

    constructor(
        private readonly spec: ProbeSpec,
        private readonly windowStart: number
    ) {
        for (const c of spec.counts) {
            this.counts.set(c.id, 0);
            this.byType.set(c.id, {});
            const list = this.countsAt.get(c.nodeId) ?? [];
            list.push(c);
            this.countsAt.set(c.nodeId, list);
        }
        for (const q of spec.queues) {
            const list = this.queueEdges.get(q.edgeId) ?? [];
            list.push(q);
            this.queueEdges.set(q.edgeId, list);
            this.queueMaxes.set(q.id, []);
            this.queueCurrent.set(q.id, 0);
        }
        for (const t of spec.travels) {
            this.travelSums.set(t.id, { sum: 0, n: 0 });
            const from = this.travelFrom.get(t.fromNodeId) ?? [];
            from.push(t);
            this.travelFrom.set(t.fromNodeId, from);
            const to = this.travelTo.get(t.toNodeId) ?? [];
            to.push(t);
            this.travelTo.set(t.toNodeId, to);
        }
    }

    /** A vehicle passed `nodeId` from road `inId` (null: it started there) to `outId` (null: it finished). */
    private pass(
        v: Vehicle,
        nodeId: string,
        inId: string | null,
        outId: string | null,
        t: number
    ): void {
        const measuring = t >= this.windowStart - 1e-9;
        if (measuring) {
            for (const c of this.countsAt.get(nodeId) ?? []) {
                if (!countMatches(c, nodeId, inId, outId)) continue;
                this.counts.set(c.id, (this.counts.get(c.id) ?? 0) + 1);
                const types = this.byType.get(c.id) ?? {};
                types[v.type.id] = (types[v.type.id] ?? 0) + 1;
                this.byType.set(c.id, types);
            }
        }
        if (inId !== null && measuring) {
            const left = this.departures.get(v);
            if (left) {
                for (const tp of this.travelTo.get(nodeId) ?? []) {
                    const start = left.get(tp.fromNodeId);
                    if (start === undefined) continue;
                    const s = this.travelSums.get(tp.id);
                    if (s) {
                        s.sum += t - start;
                        s.n++;
                    }
                }
            }
        }
        if (outId !== null && this.travelFrom.has(nodeId)) {
            let left = this.departures.get(v);
            if (!left) {
                left = new Map();
                this.departures.set(v, left);
            }
            left.set(nodeId, t);
        }
    }

    afterStep(sim: Simulation): void {
        this.step++;
        const t = sim.clock.now;
        const edges = sim.graph.edges;
        const endOf = (id: string | undefined): string | null =>
            id === undefined ? null : (edges.get(id)?.endNode.id ?? null);
        for (const v of sim.physics.vehicles) {
            let rec = this.tracked.get(v);
            if (!rec) {
                rec = { index: v.routeIndex, seenAt: this.step };
                this.tracked.set(v, rec);
                // Its first road: it started its trip at the start of that road.
                const firstId = v.route[0] ?? v.edge.id;
                const first = edges.get(firstId);
                if (first) this.pass(v, first.startNode.id, null, firstId, t);
                for (let i = 0; i < v.routeIndex; i++) {
                    const node = endOf(v.route[i]);
                    if (node) this.pass(v, node, v.route[i], v.route[i + 1], t);
                }
            } else {
                for (let i = rec.index; i < v.routeIndex; i++) {
                    const node = endOf(v.route[i]);
                    if (node) this.pass(v, node, v.route[i], v.route[i + 1], t);
                }
                rec.index = v.routeIndex;
                rec.seenAt = this.step;
            }
        }
        // Vehicles that left the roads: those on the last road of their route finished there.
        for (const [v, rec] of this.tracked) {
            if (rec.seenAt === this.step) continue;
            if (rec.index === v.route.length - 1) {
                const last = v.route[rec.index];
                const node = endOf(last);
                if (node && last !== undefined) this.pass(v, node, last, null, t);
            }
            this.tracked.delete(v);
            this.departures.delete(v);
        }

        if (this.spec.queues.length > 0) this.sampleQueues(sim, t);
    }

    private sampleQueues(sim: Simulation, t: number): void {
        const second = Math.floor(t + 1e-9);
        if (second <= this.lastSecond) return;
        this.lastSecond = second;
        if (t < this.windowStart - 1e-9) return;
        const { queueSpeed, queueGap } = DEFAULT_PARAMS.metrics;
        for (const id of this.queueEdges.keys()) this.queueNow.set(id, 0);
        for (const v of sim.physics.vehicles) {
            if (v.speed >= queueSpeed || !this.queueEdges.has(v.edge.id)) continue;
            const gap =
                v.ahead !== null
                    ? v.ahead.progress - v.ahead.length - v.progress
                    : sim.physics.getEdgeLength(v.edge) - v.progress;
            if (gap <= queueGap) {
                this.queueNow.set(v.edge.id, (this.queueNow.get(v.edge.id) ?? 0) + 1);
            }
        }
        const elapsed = t - this.windowStart;
        for (const [edgeId, probes] of this.queueEdges) {
            const now = this.queueNow.get(edgeId) ?? 0;
            for (const q of probes) {
                const cycle = Math.max(1, q.cycleSeconds);
                // Close the cycle when this second belongs to a later one.
                const index = Math.floor(elapsed / cycle + 1e-9);
                if (index > (this.queueCycle.get(q.id) ?? 0)) {
                    this.queueMaxes.get(q.id)?.push(this.queueCurrent.get(q.id) ?? 0);
                    this.queueCurrent.set(q.id, 0);
                    this.queueCycle.set(q.id, index);
                }
                if (now > (this.queueCurrent.get(q.id) ?? 0)) this.queueCurrent.set(q.id, now);
            }
        }
    }

    result(sim: Simulation): ProbeResult {
        const windowSeconds = Math.max(0, sim.clock.now - this.windowStart);
        const queues: Record<string, number | null> = {};
        for (const q of this.spec.queues) {
            const maxes = this.queueMaxes.get(q.id) ?? [];
            queues[q.id] =
                maxes.length === 0 ? null : maxes.reduce((a, b) => a + b, 0) / maxes.length;
        }
        const travels: Record<string, { mean: number | null; n: number }> = {};
        for (const tp of this.spec.travels) {
            const s = this.travelSums.get(tp.id) ?? { sum: 0, n: 0 };
            travels[tp.id] = { mean: s.n > 0 ? s.sum / s.n : null, n: s.n };
        }
        return {
            windowSeconds,
            counts: Object.fromEntries(this.counts),
            countsByType: Object.fromEntries(this.byType),
            queues,
            travels,
        };
    }
}
