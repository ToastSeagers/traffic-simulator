/**
 * Traffic signals, stop signs and give way signs (OSM-04, docs/handoff/07-openstreetmap-import.md
 * section 7). Runs on the finished junctions, after OSM-03 has merged and joined them, and reads the
 * full OSM point lists in `ctx.edgePoints` (which thinning leaves alone) to find where on a road a
 * signal sits.
 *
 * Signals: a `highway=traffic_signals` node on a junction makes it a `traffic_light`. One on the road
 * a short way before a junction (within `CONTROLS.snap` metres along the road) moves to that junction.
 * One further away is a mid-block pedestrian signal and is ignored. Signalised junctions within
 * `CONTROLS.cluster` metres of each other (the two halves of a dual carriageway crossing) become one
 * node so one controller runs them. `crossing=traffic_signals` on its own (a footway crossing, with no
 * `highway=traffic_signals`) is never read.
 *
 * Signs: `highway=stop` and `highway=give_way` are per approach. They set `endControl` on the road that
 * ends at the junction. A junction where every road stops becomes a `stop_sign` node (all-way stop).
 * `direction=forward|backward` is relative to the OSM way, so it is matched against the way's node order.
 */
import type { Edge, Graph, Node } from '../sim';
import { CONTROLS } from './config';
import { idNumber, incomingEdges, mergeNodes } from './context';
import type { ImportContext, ImportSummary, OverpassWay } from './types';

type Travel = 'forward' | 'backward';

/** Where a signal or sign sits on a road: the road and the index into its point list. */
interface Spot {
    edge: Edge;
    index: number;
}

interface Tagged {
    id: number;
    tags: Record<string, string>;
}

/** The direction a tag limits a signal or sign to, or null for both (or none given). */
function directionOf(tags: Record<string, string>): Travel | null {
    const v = tags['traffic_signals:direction'] ?? tags.direction;
    return v === 'forward' || v === 'backward' ? v : null;
}

/** Whether travelling from point `a` to the next point `b` goes with or against the way's node order. */
function stepTravel(ways: OverpassWay[], a: number, b: number): Travel | null {
    for (const way of ways) {
        for (let i = 0; i + 1 < way.nodes.length; i++) {
            if (way.nodes[i] === a && way.nodes[i + 1] === b) return 'forward';
            if (way.nodes[i] === b && way.nodes[i + 1] === a) return 'backward';
        }
    }
    return null;
}

class Controls {
    /** Edge id to the metres along it of each of its points, built on first use. */
    private along = new Map<string, number[]>();
    private spots = new Map<number, Spot[]>();
    private wayList = new Map<number, OverpassWay[]>();

    constructor(
        private graph: Graph,
        private ctx: ImportContext
    ) {}

    /** Rebuilds the point-to-road lookup (call again after roads were removed or merged). */
    index(wanted: Set<number>): void {
        this.spots.clear();
        this.along.clear();
        for (const edge of this.graph.edges.values()) {
            const points = this.ctx.edgePoints.get(edge.id) ?? [];
            for (let i = 1; i < points.length - 1; i++) {
                if (!wanted.has(points[i])) continue;
                const list = this.spots.get(points[i]) ?? [];
                list.push({ edge, index: i });
                this.spots.set(points[i], list);
            }
        }
    }

    /** Whether a point is a bend point of some imported road. */
    onRoad(id: number): boolean {
        return (this.spots.get(id)?.length ?? 0) > 0;
    }

    private waysOf(pointId: number): OverpassWay[] {
        let list = this.wayList.get(pointId);
        if (!list) {
            list = [...this.ctx.ways.values()].filter((w) => w.nodes.includes(pointId));
            this.wayList.set(pointId, list);
        }
        return list;
    }

    private edgeWays(edge: Edge): OverpassWay[] {
        return (edge.osmWayIds ?? [])
            .map((id) => this.ctx.ways.get(id))
            .filter((w): w is OverpassWay => w !== undefined);
    }

    /** Metres from the start of the road to each of its points (the end of the list is its length). */
    private distances(edge: Edge): number[] {
        let d = this.along.get(edge.id);
        if (d) return d;
        const points = this.ctx.edgePoints.get(edge.id) ?? [];
        d = [0];
        let prev: { x: number; y: number } | null = null;
        let total = 0;
        for (const id of points) {
            const p = this.ctx.osmNodes.get(id);
            if (!p) continue;
            const xy = this.ctx.projection.toXY(p.lat, p.lon);
            if (prev) {
                total += Math.hypot(xy.x - prev.x, xy.y - prev.y);
                d.push(total);
            }
            prev = xy;
        }
        this.along.set(edge.id, d);
        return d;
    }

    /** Which way along the OSM way this road travels at a point, or null when it cannot be told. */
    private travelAt(spot: Spot, onWays: OverpassWay[]): Travel | null {
        const points = this.ctx.edgePoints.get(spot.edge.id) ?? [];
        const next = points[spot.index + 1];
        if (next === undefined) return null;
        const ways = onWays.filter((w) => (spot.edge.osmWayIds ?? []).includes(w.id));
        return stepTravel(ways, points[spot.index], next);
    }

    /** A signal on a road: the junction it belongs to, or null. */
    snapSignal(
        id: number,
        tags: Record<string, string>
    ): { node: Node; ambiguous: boolean } | null {
        const spots = this.spots.get(id) ?? [];
        const dir = directionOf(tags);
        const ways = this.waysOf(id);
        const usable = (n: Node): boolean => n.type !== 'inflow_outflow';
        const found = new Map<string, { node: Node; d: number }>();
        const consider = (node: Node, d: number): void => {
            const known = found.get(node.id);
            if (usable(node) && (!known || d < known.d)) found.set(node.id, { node, d });
        };
        for (const spot of spots) {
            const d = this.distances(spot.edge);
            const here = d[spot.index] ?? 0;
            const ahead = (d[d.length - 1] ?? 0) - here;
            if (dir !== null) {
                // The signal faces traffic travelling `dir`: only the road that way, only the junction ahead.
                if (this.travelAt(spot, ways) === dir) consider(spot.edge.endNode, ahead);
            } else {
                consider(spot.edge.startNode, here);
                consider(spot.edge.endNode, ahead);
            }
        }
        const near = [...found.values()]
            .filter((c) => c.d <= CONTROLS.snap)
            .sort((a, b) => a.d - b.d || idNumber(a.node.id) - idNumber(b.node.id));
        if (near.length === 0) return null;
        const ambiguous =
            dir === null && near.length > 1 && near[1].d - near[0].d <= CONTROLS.ambiguousGap;
        return { node: near[0].node, ambiguous };
    }

    /** The roads that a sign on a road marks: the one that reaches a junction ahead of the sign. */
    snapSign(id: number, tags: Record<string, string>): Edge | null {
        const dir = directionOf(tags);
        const ways = this.waysOf(id);
        let best: { edge: Edge; d: number } | null = null;
        for (const spot of this.spots.get(id) ?? []) {
            if (dir !== null && this.travelAt(spot, ways) !== dir) continue;
            if (spot.edge.endNode.type === 'inflow_outflow') continue;
            const d = this.distances(spot.edge);
            const ahead = (d[d.length - 1] ?? 0) - (d[spot.index] ?? 0);
            if (ahead > CONTROLS.snap) continue;
            if (
                !best ||
                ahead < best.d ||
                (ahead === best.d && idNumber(spot.edge.id) < idNumber(best.edge.id))
            ) {
                best = { edge: spot.edge, d: ahead };
            }
        }
        return best?.edge ?? null;
    }

    /** The roads into a junction that a sign tagged on the junction's own OSM node applies to. */
    signApproaches(pointId: number, tags: Record<string, string>, node: Node): Edge[] {
        const incoming = incomingEdges(this.graph, node);
        if (tags.stop === 'all') return incoming;
        const onWays = this.waysOf(pointId);
        const ids = new Set(onWays.map((w) => w.id));
        const mine = incoming.filter((e) => (e.osmWayIds ?? []).some((w) => ids.has(w)));
        const dir = directionOf(tags);
        if (tags.direction === 'both') return mine;
        if (dir !== null) {
            return mine.filter((e) => {
                const points = this.ctx.edgePoints.get(e.id) ?? [];
                const last = points.length - 1;
                if (last < 1 || points[last] !== pointId) return false;
                return stepTravel(this.edgeWays(e), points[last - 1], pointId) === dir;
            });
        }
        // No direction: the only road we can be sure of is one that ends its way at this node (a side street).
        return mine.filter((e) =>
            onWays.some(
                (w) =>
                    (e.osmWayIds ?? []).includes(w.id) &&
                    (w.nodes[0] === pointId || w.nodes[w.nodes.length - 1] === pointId)
            )
        );
    }
}

/** Groups junctions that are within the cluster distance, shortest gaps first, capped in width. */
function clusters(ctx: ImportContext, nodes: Node[]): Node[][] {
    const xy = new Map(nodes.map((n) => [n.id, ctx.projection.toXY(n.lat, n.lng)]));
    const dist = (a: Node, b: Node): number => {
        const p = xy.get(a.id);
        const q = xy.get(b.id);
        return p && q ? Math.hypot(p.x - q.x, p.y - q.y) : Infinity;
    };
    const pairs: { a: Node; b: Node; d: number }[] = [];
    for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
            const d = dist(nodes[i], nodes[j]);
            if (d <= CONTROLS.cluster) pairs.push({ a: nodes[i], b: nodes[j], d });
        }
    }
    pairs.sort((p, q) => p.d - q.d || idNumber(p.a.id) - idNumber(q.a.id));
    const groupOf = new Map<string, Node[]>(nodes.map((n) => [n.id, [n]]));
    for (const { a, b } of pairs) {
        const ga = groupOf.get(a.id);
        const gb = groupOf.get(b.id);
        if (!ga || !gb || ga === gb) continue;
        const all = [...ga, ...gb];
        let widest = 0;
        for (let i = 0; i < all.length; i++)
            for (let j = i + 1; j < all.length; j++)
                widest = Math.max(widest, dist(all[i], all[j]));
        if (widest > CONTROLS.clusterSpan) continue;
        for (const n of all) groupOf.set(n.id, all);
    }
    return [...new Set(groupOf.values())].filter((g) => g.length > 1);
}

/**
 * Applies signals and signs to a converted graph. Changes node types, merges signalised clusters,
 * sets `endControl` on roads, and fills in `summary.controls` (plus a warning about default timings).
 */
/**
 * Whether a node can hold a traffic light: at least one road comes in, and roads meet there
 * (three or more neighbouring points). A dead end or a plain joint on one road is not a junction.
 */
function canHoldLight(graph: Graph, node: Node): boolean {
    if (node.type === 'inflow_outflow') return false;
    let incoming = 0;
    const neighbours = new Set<string>();
    for (const edge of graph.edges.values()) {
        if (edge.endNode === node) {
            incoming++;
            neighbours.add(edge.startNode.id);
        } else if (edge.startNode === node) neighbours.add(edge.endNode.id);
    }
    return incoming > 0 && neighbours.size >= 3;
}

export function applyControls(graph: Graph, ctx: ImportContext, summary: ImportSummary): void {
    const sig = summary.controls.signals;
    const stp = summary.controls.stops;
    const signals: Tagged[] = [];
    const signs: Tagged[] = [];
    for (const [id, p] of [...ctx.osmNodes].sort((a, b) => a[0] - b[0])) {
        if (id <= 0) continue;
        const h = p.tags.highway;
        if (h === 'traffic_signals') signals.push({ id, tags: p.tags });
        else if (h === 'stop' || h === 'give_way') signs.push({ id, tags: p.tags });
    }
    sig.osm = signals.length;
    stp.osm = signs.length;
    if (signals.length === 0 && signs.length === 0) return;

    const controls = new Controls(graph, ctx);
    const wanted = new Set([...signals, ...signs].map((t) => t.id));
    const junctionOf = (id: number): Node | undefined => {
        const nodeId = ctx.graphNodeOf.get(id);
        return nodeId === undefined ? undefined : graph.nodes.get(nodeId);
    };

    // --- Signals: on a junction, or snapped to the one just ahead ---
    controls.index(wanted);
    const lit = new Map<string, Node>();
    for (const { id, tags } of signals) {
        const at = junctionOf(id);
        if (at) {
            sig.onRoads++;
            if (!canHoldLight(graph, at)) sig.ignored++;
            else {
                sig.atJunction++;
                lit.set(at.id, at);
            }
            continue;
        }
        if (!controls.onRoad(id)) continue;
        sig.onRoads++;
        const snap = controls.snapSignal(id, tags);
        if (!snap || !canHoldLight(graph, snap.node)) {
            sig.ignored++;
            continue;
        }
        sig.snapped++;
        if (snap.ambiguous) sig.ambiguous++;
        lit.set(snap.node.id, snap.node);
    }
    for (const node of lit.values()) node.type = 'traffic_light';

    // --- Cluster: one controller for the two sides of a dual carriageway ---
    for (const group of clusters(
        ctx,
        [...lit.values()].sort((a, b) => idNumber(a.id) - idNumber(b.id))
    )) {
        mergeNodes(
            graph,
            ctx,
            group.map((n) => n.id),
            summary
        );
        sig.merged += group.length - 1;
    }
    sig.lights = [...graph.nodes.values()].filter((n) => n.type === 'traffic_light').length;

    // --- Signs: per approach, then all-way stops ---
    controls.index(wanted);
    for (const { id, tags } of signs) {
        const kind = tags.highway === 'stop' ? 'stop' : 'give_way';
        const at = junctionOf(id);
        let roads: Edge[] = [];
        let onRoads = false;
        if (at) {
            onRoads = true;
            if (at.type === 'none') roads = controls.signApproaches(id, tags, at);
        } else if (controls.onRoad(id)) {
            onRoads = true;
            const road = controls.snapSign(id, tags);
            if (road && road.endNode.type === 'none') roads = [road];
        }
        if (!onRoads) continue;
        stp.onRoads++;
        if (roads.length === 0) {
            stp.ignored++;
            continue;
        }
        for (const road of roads) {
            if (kind === 'stop' && road.endControl !== 'stop') {
                road.endControl = 'stop';
                stp.stopApproaches++;
            } else if (kind === 'give_way' && road.endControl === undefined) {
                road.endControl = 'give_way';
                stp.giveWayApproaches++;
            }
        }
    }
    for (const node of graph.nodes.values()) {
        if (node.type !== 'none') continue;
        const incoming = incomingEdges(graph, node);
        if (incoming.length >= 2 && incoming.every((e) => e.endControl === 'stop')) {
            node.type = 'stop_sign';
            stp.allWayStops++;
        }
    }

    if (sig.lights > 0) {
        summary.warnings.push({
            code: 'signalTimings',
            message: `${sig.lights} traffic light${sig.lights === 1 ? '' : 's'} imported with the default timings (15 s green, no right-turn arrows, no offsets): OpenStreetMap does not hold the real phasing. Please check them, and set a plan in the light's panel where it matters.`,
        });
    }
    if (sig.ambiguous > 0) {
        summary.warnings.push({
            code: 'signalAmbiguous',
            message: `${sig.ambiguous} traffic signal${sig.ambiguous === 1 ? ' sits' : 's sit'} about halfway between two junctions with no direction given; the nearer junction was used. Please check ${sig.ambiguous === 1 ? 'it' : 'them'}.`,
        });
    }
}
