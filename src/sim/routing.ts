import { isTurnBanned } from './bannedTurns';
import { cachedEdgeLength, edgeEndHeading, edgeStartHeading } from './geometry';
import type { Edge, Graph } from './graph';
import { DEFAULT_PARAMS } from './params';

/** The routing values from `DEFAULT_PARAMS` (or a test's own). */
export type RoutingParams = { readonly [K in keyof typeof DEFAULT_PARAMS.routing]: number };

/** A chosen path from one spawn/exit node to another. */
export interface Route {
    from: string;
    to: string;
    /** The roads to drive, in order. */
    edgeIds: string[];
    /** Seconds to drive it at the speed limits, without the turn penalties. */
    freeFlowTime: number;
}

export type TurnKind = 'through' | 'left' | 'right' | 'uturn';

/** Radians, -pi to pi: the heading change from the end of `e` to the start of `f`, left positive. */
export function headingChange(e: Edge, f: Edge): number {
    let delta = edgeStartHeading(f) - edgeEndHeading(e);
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta <= -Math.PI) delta += 2 * Math.PI;
    return delta;
}

/**
 * How a vehicle turns going from road `e` onto road `f` (which starts where `e` ends). Convention:
 * headings are radians anticlockwise from east, so a positive change is a turn to the left. A
 * change within `throughAngleDegrees` of straight is through. Going straight back to the node
 * `e` came from is a U-turn, whatever the angles.
 */
export function classifyTurn(
    e: Edge,
    f: Edge,
    throughAngleDegrees: number = DEFAULT_PARAMS.routing.throughAngleDegrees
): TurnKind {
    if (f.endNode === e.startNode) return 'uturn';
    const delta = headingChange(e, f);
    const limit = (throughAngleDegrees * Math.PI) / 180;
    if (delta > limit) return 'left';
    if (delta < -limit) return 'right';
    return 'through';
}

/** Seconds to drive a road end to end at its speed limit. */
export function freeFlowSeconds(edge: Edge): number {
    return cachedEdgeLength(edge) / (edge.speedLimit / 3.6);
}

/** A small binary min-heap ordered by cost, then by edge index, so ties break the same way every time. */
class EdgeHeap {
    private readonly items: { cost: number; index: number; edge: Edge }[] = [];

    get size(): number {
        return this.items.length;
    }

    private less(a: number, b: number): boolean {
        const x = this.items[a];
        const y = this.items[b];
        return x.cost < y.cost || (x.cost === y.cost && x.index < y.index);
    }

    private swap(a: number, b: number): void {
        const t = this.items[a];
        this.items[a] = this.items[b];
        this.items[b] = t;
    }

    push(cost: number, index: number, edge: Edge): void {
        this.items.push({ cost, index, edge });
        let i = this.items.length - 1;
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (!this.less(i, parent)) break;
            this.swap(i, parent);
            i = parent;
        }
    }

    pop(): { cost: number; index: number; edge: Edge } | undefined {
        const top = this.items[0];
        const last = this.items.pop();
        if (top === undefined || last === undefined) return undefined;
        if (this.items.length > 0) {
            this.items[0] = last;
            let i = 0;
            for (;;) {
                const l = 2 * i + 1;
                const r = l + 1;
                let m = i;
                if (l < this.items.length && this.less(l, m)) m = l;
                if (r < this.items.length && this.less(r, m)) m = r;
                if (m === i) break;
                this.swap(i, m);
                i = m;
            }
        }
        return top;
    }
}

/**
 * The quickest route from one node to another, by free-flow time (road length over speed limit)
 * plus a small penalty at each turn. Dijkstra over roads, not nodes, so a turn's cost depends on
 * the road you arrived by. A road is never driven against its direction. A U-turn is allowed only
 * at a dead end. A turn banned at a junction (`bannedTurns`, OSM-09) is never used. Ties break by the order of the roads in the map, so the answer is repeatable.
 * @returns The route, or null when there is no way to get there (or `from` is `to`).
 */
export function findRoute(
    graph: Graph,
    from: string,
    to: string,
    params: RoutingParams = DEFAULT_PARAMS.routing
): Route | null {
    const origin = graph.nodes.get(from);
    const target = graph.nodes.get(to);
    if (!origin || !target || origin === target) return null;

    const order = new Map<string, number>();
    for (const id of graph.edges.keys()) order.set(id, order.size);
    const indexOf = (e: Edge): number => order.get(e.id) ?? Number.MAX_SAFE_INTEGER;

    const best = new Map<string, number>();
    const previous = new Map<string, Edge | null>();
    const heap = new EdgeHeap();
    for (const e of origin.edges) {
        const cost = freeFlowSeconds(e);
        if (cost < (best.get(e.id) ?? Infinity)) {
            best.set(e.id, cost);
            previous.set(e.id, null);
            heap.push(cost, indexOf(e), e);
        }
    }

    const penalty = (kind: TurnKind): number =>
        kind === 'left'
            ? params.leftTurnPenalty
            : kind === 'right'
              ? params.rightTurnPenalty
              : kind === 'uturn'
                ? params.uTurnPenalty
                : 0;

    for (let top = heap.pop(); top; top = heap.pop()) {
        const { cost, edge } = top;
        if (cost > (best.get(edge.id) ?? Infinity)) continue; // an older, dearer entry
        if (edge.endNode === target) {
            const edgeIds: string[] = [];
            let freeFlowTime = 0;
            for (let e: Edge | null = edge; e; e = previous.get(e.id) ?? null) {
                edgeIds.push(e.id);
                freeFlowTime += freeFlowSeconds(e);
            }
            edgeIds.reverse();
            return { from, to, edgeIds, freeFlowTime };
        }
        const here = edge.endNode;
        for (const next of here.edges) {
            if (isTurnBanned(here, edge.id, next.id)) continue; // a turn that is not allowed (OSM-09)
            const kind = classifyTurn(edge, next, params.throughAngleDegrees);
            if (kind === 'uturn' && here.edges.length > 1) continue; // only at a dead end
            const total = cost + penalty(kind) + freeFlowSeconds(next);
            if (total < (best.get(next.id) ?? Infinity)) {
                best.set(next.id, total);
                previous.set(next.id, edge);
                heap.push(total, indexOf(next), next);
            }
        }
    }
    return null;
}

/**
 * Routes remembered per origin and destination. The memory is dropped on its own when the map
 * changes (`Graph.revision` moves on with every change).
 */
export class RouteCache {
    private readonly routes = new Map<string, Route | null>();
    private revision: number;

    constructor(
        private readonly graph: Graph,
        private readonly params: RoutingParams = DEFAULT_PARAMS.routing
    ) {
        this.revision = graph.revision;
    }

    get(from: string, to: string): Route | null {
        if (this.revision !== this.graph.revision) this.clear();
        const key = `${from}>${to}`;
        if (!this.routes.has(key))
            this.routes.set(key, findRoute(this.graph, from, to, this.params));
        return this.routes.get(key) ?? null;
    }

    clear(): void {
        this.routes.clear();
        this.revision = this.graph.revision;
    }
}
