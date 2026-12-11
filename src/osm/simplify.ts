/**
 * Simplifying the imported network (OSM-03, docs/design/osm-import.md section 8). Pure and
 * deterministic: nodes and edges are walked in the graph's own order and ties break on id numbers.
 *
 * Two stages, because the controls stage (OSM-04) runs between them:
 *
 * - `simplifyTopology`: removes stubs, folds short links between real junctions into one junction,
 *   turns plain degree-2 nodes into bend points when the road on both sides is the same road, and
 *   drops pieces that are cut off from the rest. All surgery goes through context.ts so
 *   `ctx.edgePoints` still lists every OSM point of every road.
 * - `simplifyGeometry`: Ramer-Douglas-Peucker on the bend points. It only removes bend points, so it
 *   runs last. `ctx.edgePoints` is not touched: the signal and stop snap reads the full point lists.
 *
 * Roads that differ in name, class, speed, lanes or one-way shape are never joined, boundary points
 * (`inflow_outflow`) are never merged, removed or joined, and roundabouts are never collapsed.
 */
import type { Edge, Graph, LatLng, Node } from '../sim';
import { SIMPLIFY } from './config';
import type { SimplifyConfig } from './config';
import { nameNodes } from './convert';
import {
    forgetNode,
    idNumber,
    joinAtNode,
    mergeNodes,
    projectedLength,
    removeEdgeAndPair,
} from './context';
import type { ImportContext, ImportOptions, ImportSummary } from './types';

function configFor(options: ImportOptions): SimplifyConfig | null {
    if (options.simplify === false) return null;
    return { ...SIMPLIFY, ...options.simplify };
}

/** Distinct neighbours of every node, from one scan of the edges. */
function neighbourMap(graph: Graph): Map<string, Set<string>> {
    const map = new Map<string, Set<string>>();
    for (const node of graph.nodes.values()) map.set(node.id, new Set());
    for (const e of graph.edges.values()) {
        map.get(e.startNode.id)?.add(e.endNode.id);
        map.get(e.endNode.id)?.add(e.startNode.id);
    }
    return map;
}

/** A road that is part of a roundabout ring (never folded into a point). */
function onRoundabout(ctx: ImportContext, edge: Edge): boolean {
    return (edge.osmWayIds ?? []).some((id) => {
        const junction = ctx.ways.get(id)?.tags?.junction;
        return junction === 'roundabout' || junction === 'circular';
    });
}

/** Removes dead ends shorter than `stub` that hang off a junction. Returns how many went. */
function removeStubs(graph: Graph, ctx: ImportContext, cfg: SimplifyConfig): number {
    let removed = 0;
    for (const node of [...graph.nodes.values()]) {
        if (!graph.nodes.has(node.id) || node.type !== 'none') continue;
        const touching = [...graph.edges.values()].filter(
            (e) => e.startNode === node || e.endNode === node
        );
        if (touching.length === 0) continue;
        const others = new Set(
            touching.map((e) => (e.startNode === node ? e.endNode.id : e.startNode.id))
        );
        if (others.size !== 1) continue;
        const [otherId] = [...others];
        // Only a stub when what it hangs off still has a road to itself afterwards.
        const around = new Set<string>();
        for (const e of graph.edges.values()) {
            if (e.startNode.id === otherId) around.add(e.endNode.id);
            if (e.endNode.id === otherId) around.add(e.startNode.id);
        }
        if (around.size < 3) continue;
        if (touching.some((e) => onRoundabout(ctx, e))) continue;
        if (touching.some((e) => projectedLength(ctx, e) >= cfg.stub)) continue;
        for (const e of touching) removeEdgeAndPair(graph, ctx, e.id);
        forgetNode(graph, ctx, node.id);
        removed++;
    }
    return removed;
}

/**
 * Folds real junctions joined by a short road into one junction. Shortest links first, and a cluster
 * may not grow wider than `junctionSpan`. Returns how many junctions were folded away.
 */
function mergeJunctions(
    graph: Graph,
    ctx: ImportContext,
    summary: ImportSummary,
    cfg: SimplifyConfig
): number {
    const neighbours = neighbourMap(graph);
    const real = (n: Node): boolean => n.type === 'none' && (neighbours.get(n.id)?.size ?? 0) >= 3;
    const length = new Map<string, number>();
    const incident = new Map<string, Edge[]>();
    for (const e of graph.edges.values()) {
        length.set(e.id, projectedLength(ctx, e));
        for (const n of [e.startNode, e.endNode]) {
            const list = incident.get(n.id) ?? [];
            list.push(e);
            incident.set(n.id, list);
        }
    }
    const candidates = [...graph.edges.values()]
        .filter(
            (e) =>
                e.startNode !== e.endNode &&
                real(e.startNode) &&
                real(e.endNode) &&
                (length.get(e.id) ?? Infinity) <= cfg.junctionMerge &&
                !onRoundabout(ctx, e)
        )
        .sort(
            (a, b) =>
                (length.get(a.id) ?? 0) - (length.get(b.id) ?? 0) || idNumber(a.id) - idNumber(b.id)
        );

    const groupOf = new Map<string, Node[]>();
    const groupFor = (n: Node): Node[] => {
        let g = groupOf.get(n.id);
        if (!g) {
            g = [n];
            groupOf.set(n.id, g);
        }
        return g;
    };
    const span = (nodes: Node[]): number => {
        const xy = nodes.map((n) => ctx.projection.toXY(n.lat, n.lng));
        let widest = 0;
        for (let i = 0; i < xy.length; i++) {
            for (let j = i + 1; j < xy.length; j++) {
                widest = Math.max(widest, Math.hypot(xy[i].x - xy[j].x, xy[i].y - xy[j].y));
            }
        }
        return widest;
    };
    for (const edge of candidates) {
        const a = groupFor(edge.startNode);
        const b = groupFor(edge.endNode);
        if (a === b) continue;
        // Every road between the two clusters must be a short one, or a real road would be lost.
        const inB = new Set(b);
        const allShort = a.every((n) =>
            (incident.get(n.id) ?? []).every((e) => {
                const other = e.startNode === n ? e.endNode : e.startNode;
                return !inB.has(other) || (length.get(e.id) ?? Infinity) <= cfg.junctionMerge;
            })
        );
        if (!allShort) continue;
        const joined = [...a, ...b];
        if (span(joined) > cfg.junctionSpan) continue;
        for (const n of joined) groupOf.set(n.id, joined);
    }

    let merged = 0;
    const done = new Set<Node[]>();
    for (const node of graph.nodes.values()) {
        const group = groupOf.get(node.id);
        if (!group || group.length < 2 || done.has(group)) continue;
        done.add(group);
        mergeNodes(
            graph,
            ctx,
            group.map((n) => n.id),
            summary
        );
        merged += group.length - 1;
    }
    return merged;
}

/** Turns plain degree-2 nodes into bend points. Returns how many joins were made. */
function joinPlainNodes(graph: Graph, ctx: ImportContext): number {
    let joined = 0;
    for (const node of [...graph.nodes.values()]) {
        if (graph.nodes.has(node.id) && joinAtNode(graph, ctx, node.id)) joined++;
    }
    return joined;
}

/** Keeps the largest connected piece and any piece with a boundary point; drops the rest. */
function dropIslands(
    graph: Graph,
    ctx: ImportContext
): { components: number; edges: number; nodes: number } {
    const neighbours = neighbourMap(graph);
    const seen = new Set<string>();
    const pieces: Node[][] = [];
    for (const start of graph.nodes.values()) {
        if (seen.has(start.id)) continue;
        const piece: Node[] = [];
        const queue = [start];
        seen.add(start.id);
        while (queue.length > 0) {
            const node = queue.shift() as Node;
            piece.push(node);
            for (const id of neighbours.get(node.id) ?? []) {
                const next = graph.nodes.get(id);
                if (next && !seen.has(id)) {
                    seen.add(id);
                    queue.push(next);
                }
            }
        }
        pieces.push(piece);
    }
    let largest = pieces[0];
    for (const piece of pieces) if (piece.length > (largest?.length ?? 0)) largest = piece;
    let components = 0;
    let edges = 0;
    let nodes = 0;
    for (const piece of pieces) {
        if (piece === largest || piece.some((n) => n.type === 'inflow_outflow')) continue;
        components++;
        const ids = new Set(piece.map((n) => n.id));
        for (const e of [...graph.edges.values()]) {
            if (ids.has(e.startNode.id) && graph.edges.has(e.id)) {
                edges += e.pairedEdgeId === null ? 1 : 2;
                removeEdgeAndPair(graph, ctx, e.id);
            }
        }
        for (const n of piece) {
            forgetNode(graph, ctx, n.id);
            nodes++;
        }
    }
    return { components, edges, nodes };
}

/**
 * The topology pass (see the file comment). Repeats stubs, merges and joins until nothing changes,
 * then drops cut-off pieces. Does nothing when `options.simplify` is false.
 */
export function simplifyTopology(
    graph: Graph,
    ctx: ImportContext,
    summary: ImportSummary,
    options: ImportOptions
): void {
    const cfg = configFor(options);
    if (!cfg) return;
    const stats = {
        nodesBefore: graph.nodes.size,
        edgesBefore: graph.edges.size,
        nodesAfter: 0,
        edgesAfter: 0,
        joined: 0,
        junctionsMerged: 0,
        stubsRemoved: 0,
        componentsDropped: 0,
        edgesDropped: 0,
        controlPointsDropped: 0,
    };
    for (let pass = 0; pass < cfg.maxPasses; pass++) {
        const stubs = removeStubs(graph, ctx, cfg);
        const edgesBeforeMerge = graph.edges.size;
        const merged = mergeJunctions(graph, ctx, summary, cfg);
        stats.edgesDropped += Math.max(0, edgesBeforeMerge - graph.edges.size);
        const joined = joinPlainNodes(graph, ctx);
        stats.stubsRemoved += stubs;
        stats.junctionsMerged += merged;
        stats.joined += joined;
        if (stubs + merged + joined === 0) break;
    }
    const islands = dropIslands(graph, ctx);
    stats.componentsDropped = islands.components;
    stats.edgesDropped += islands.edges;
    if (islands.components > 0) {
        summary.warnings.push({
            code: 'islands',
            message: `${islands.components} ${islands.components === 1 ? 'piece' : 'pieces'} of road that did not connect to the rest ${islands.components === 1 ? 'was' : 'were'} left out.`,
        });
    }
    nameNodes(graph, options.box);
    stats.nodesAfter = graph.nodes.size;
    stats.edgesAfter = graph.edges.size;
    summary.simplify = stats;
}

// --- Bend points (Ramer-Douglas-Peucker) -----------------------------------------------------------

interface XY {
    x: number;
    y: number;
}

function distanceToChord(p: XY, a: XY, b: XY): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
    return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / Math.sqrt(len2);
}

/** Which points to keep: both ends, and every point that bends the line by more than `tolerance`. */
function rdp(points: XY[], tolerance: number): boolean[] {
    const keep = points.map((_, i) => i === 0 || i === points.length - 1);
    const stack: Array<[number, number]> = [[0, points.length - 1]];
    while (stack.length > 0) {
        const [first, last] = stack.pop() as [number, number];
        let worst = -1;
        let worstDistance = tolerance;
        for (let i = first + 1; i < last; i++) {
            const d = distanceToChord(points[i], points[first], points[last]);
            if (d > worstDistance) {
                worstDistance = d;
                worst = i;
            }
        }
        if (worst >= 0) {
            keep[worst] = true;
            stack.push([first, worst], [worst, last]);
        }
    }
    return keep;
}

function simplifyBends(ctx: ImportContext, edge: Edge, tolerance: number): LatLng[] {
    const all: LatLng[] = [
        { lat: edge.startNode.lat, lng: edge.startNode.lng },
        ...edge.controlPoints,
        { lat: edge.endNode.lat, lng: edge.endNode.lng },
    ];
    const keep = rdp(
        all.map((p) => ctx.projection.toXY(p.lat, p.lng)),
        tolerance
    );
    return edge.controlPoints.filter((_, i) => keep[i + 1]);
}

const sameBends = (a: LatLng[], b: LatLng[]): boolean =>
    a.length === b.length && a.every((p, i) => p.lat === b[i].lat && p.lng === b[i].lng);

/**
 * Drops bend points that move the road line by less than the tolerance. The two halves of a
 * two-way road keep mirrored bend points. Does nothing when `options.simplify` is false.
 */
export function simplifyGeometry(
    graph: Graph,
    ctx: ImportContext,
    summary: ImportSummary,
    options: ImportOptions
): void {
    const cfg = configFor(options);
    if (!cfg) return;
    let dropped = 0;
    const done = new Set<string>();
    for (const edge of graph.edges.values()) {
        if (done.has(edge.id)) continue;
        done.add(edge.id);
        const before = edge.controlPoints;
        const pair = edge.pairedEdgeId === null ? undefined : graph.edges.get(edge.pairedEdgeId);
        const mirrored = pair !== undefined && sameBends([...before].reverse(), pair.controlPoints);
        edge.controlPoints = simplifyBends(ctx, edge, cfg.rdpTolerance);
        edge.lengthMetres = null;
        dropped += before.length - edge.controlPoints.length;
        if (pair) {
            done.add(pair.id);
            const pairBefore = pair.controlPoints.length;
            pair.controlPoints = mirrored
                ? [...edge.controlPoints].reverse()
                : simplifyBends(ctx, pair, cfg.rdpTolerance);
            pair.lengthMetres = null;
            dropped += pairBefore - pair.controlPoints.length;
        }
    }
    if (summary.simplify) summary.simplify.controlPointsDropped = dropped;
}
