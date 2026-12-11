import type { Graph, Node } from './graph';
import { DEFAULT_PARAMS } from './params';
import type { Rng, RngStreams } from './rng';
import { RouteCache } from './routing';
import type { DemandEntry } from './types';
import { normaliseMix } from './vehicleTypes';

export type { DemandEntry } from './types';

/** Why a trip cannot run. */
export type DemandProblemReason = 'same-node' | 'not-an-endpoint' | 'no-path' | 'bad-rate';

export interface DemandProblem {
    from: string;
    to: string;
    reason: DemandProblemReason;
}

/**
 * Name of the random stream that times the arrivals of one origin and destination pair. Names are
 * part of the contract: renaming one changes every seeded result.
 */
export const demandStream = (from: string, to: string): string => `demand:${from}>${to}`;

/** A copy of a trip with its own mix object (and no `mix` field when it is all cars). */
export function cloneTrip(d: DemandEntry): DemandEntry {
    const out: DemandEntry = { from: d.from, to: d.to, vehPerHour: d.vehPerHour };
    const mix = normaliseMix(d.mix);
    if (mix) out.mix = mix;
    return out;
}

/** The key of a pair, used to find it again. */
export const pairKey = (from: string, to: string): string => `${from}>${to}`;

/** Whether a trip rate is usable: a finite number from 0 to the limit. */
export function isValidRate(rate: unknown): rate is number {
    return (
        typeof rate === 'number' &&
        Number.isFinite(rate) &&
        rate >= 0 &&
        rate <= DEFAULT_PARAMS.demand.maxVehPerHour
    );
}

/**
 * Splits the trips into those that can run and those that cannot, and says why. A trip with no
 * road to follow is a problem, not a crash: it never spawns anything.
 */
export function validateDemand(
    graph: Graph,
    routes: RouteCache,
    demand: readonly DemandEntry[]
): { usable: DemandEntry[]; problems: DemandProblem[] } {
    const usable: DemandEntry[] = [];
    const problems: DemandProblem[] = [];
    const seen = new Set<string>();
    for (const entry of demand) {
        const { from, to } = entry;
        const problem = (reason: DemandProblemReason): void => {
            problems.push({ from, to, reason });
        };
        if (!isValidRate(entry.vehPerHour)) problem('bad-rate');
        else if (from === to) problem('same-node');
        else if (
            graph.nodes.get(from)?.type !== 'inflow_outflow' ||
            graph.nodes.get(to)?.type !== 'inflow_outflow'
        )
            problem('not-an-endpoint');
        else if (seen.has(pairKey(from, to)))
            continue; // a repeated pair counts once
        else if (routes.get(from, to) === null) problem('no-path');
        else {
            seen.add(pairKey(from, to));
            usable.push(entry);
        }
    }
    return { usable, problems };
}

/** Convenience for the app: validate a graph's own demand with a fresh route cache. */
export function checkDemand(graph: Graph): { usable: DemandEntry[]; problems: DemandProblem[] } {
    return validateDemand(graph, new RouteCache(graph), graph.demand);
}

/**
 * Turns the old per-node inflow rates (vehicles per minute, version 3 and older) into trips: each
 * rate becomes vehicles per hour spread evenly over the other spawn/exit nodes reachable from that
 * node along the roads. A node that can reach none is dropped, with a warning.
 * @param rates Old inflow rate by node id, only for nodes that had one above 0.
 */
export function migrateInflowRates(
    rates: ReadonlyMap<string, number>,
    nodes: ReadonlyMap<string, Node>,
    warnings: string[]
): DemandEntry[] {
    const demand: DemandEntry[] = [];
    for (const [id, perMinute] of rates) {
        const origin = nodes.get(id);
        if (!origin) continue;
        const reached = new Set<Node>([origin]);
        const queue: Node[] = [origin];
        for (let i = 0; i < queue.length; i++) {
            for (const edge of queue[i].edges) {
                if (!reached.has(edge.endNode)) {
                    reached.add(edge.endNode);
                    queue.push(edge.endNode);
                }
            }
        }
        const targets = [...nodes.values()].filter(
            (n) => n !== origin && n.type === 'inflow_outflow' && reached.has(n)
        );
        if (targets.length === 0) {
            warnings.push(
                `Node "${id}" had traffic coming in but no road leads from it to another spawn or exit point, so that traffic was dropped.`
            );
            continue;
        }
        const share = Math.round(((perMinute * 60) / targets.length) * 100) / 100;
        for (const target of targets) demand.push({ from: id, to: target.id, vehPerHour: share });
    }
    return demand;
}

/** One trip that has just started. */
export interface Arrival {
    /** Seconds on the sim clock. */
    time: number;
    od: DemandEntry;
}

interface PairState {
    rng: Rng;
    rate: number;
    /** Seconds of the next arrival, or Infinity for a rate of 0. */
    next: number;
}

/**
 * Makes the arrival times of every origin and destination pair: exponential gaps (a Poisson
 * stream) with mean 3600 / vehPerHour seconds, each pair drawing from its own stream. So the k-th
 * arrival of a pair is at the same time whatever else is on the map, or what the signals do.
 */
export class ArrivalGenerator {
    private readonly pairs = new Map<string, PairState>();
    private order: string[] = [];
    private entries: DemandEntry[] = [];

    constructor(private readonly streams: RngStreams) {}

    /**
     * Brings the set of pairs up to date. A pair that is already running keeps its next arrival;
     * a new one starts counting from `nowSeconds`; one that has gone is forgotten.
     */
    sync(usable: readonly DemandEntry[], nowSeconds: number): void {
        const keep = new Set<string>();
        this.order = [];
        for (const entry of usable) {
            const key = pairKey(entry.from, entry.to);
            keep.add(key);
            this.order.push(key);
            let state = this.pairs.get(key);
            if (!state) {
                state = {
                    rng: this.streams.get(demandStream(entry.from, entry.to)),
                    rate: entry.vehPerHour,
                    next: Infinity,
                };
                this.pairs.set(key, state);
                state.next = this.gap(state) + nowSeconds;
            } else if (state.rate !== entry.vehPerHour) {
                state.rate = entry.vehPerHour;
                if (state.rate <= 0) state.next = Infinity;
                else if (!Number.isFinite(state.next)) state.next = nowSeconds + this.gap(state);
            }
        }
        for (const key of [...this.pairs.keys()]) if (!keep.has(key)) this.pairs.delete(key);
        this.entries = usable.map((e) => e);
    }

    private gap(state: PairState): number {
        return state.rate > 0 ? state.rng.exponential(state.rate / 3600) : Infinity;
    }

    /** Every arrival up to and including `tEnd` seconds, sorted by time, then by the pair's order. */
    generate(tEnd: number): Arrival[] {
        const out: { time: number; index: number; od: DemandEntry }[] = [];
        this.order.forEach((key, index) => {
            const state = this.pairs.get(key);
            const od = this.entries[index];
            if (!state || !od) return;
            while (state.next <= tEnd) {
                out.push({ time: state.next, index, od });
                state.next += this.gap(state);
            }
        });
        out.sort((a, b) => a.time - b.time || a.index - b.index);
        return out.map(({ time, od }) => ({ time, od }));
    }

    /** Forgets every pair, as at the start of a run. */
    reset(): void {
        this.pairs.clear();
        this.order = [];
        this.entries = [];
    }
}
