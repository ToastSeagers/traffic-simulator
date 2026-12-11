import { Edge, Node } from '../sim';
import type { Bounds, Graph } from '../sim';
import type { ImportContext, ImportSummary } from './types';

/** A flat map of a small area, in metres east and north of its centre. */
export interface Projection {
    originLat: number;
    originLng: number;
    toXY(lat: number, lng: number): { x: number; y: number };
    toLatLng(x: number, y: number): { lat: number; lng: number };
}

/** Metres in one degree of latitude, and of longitude at the equator (docs/design/sim-core.md section 4). */
export const METRES_PER_DEG_LAT = 110574;
export const METRES_PER_DEG_LNG = 111320;

/** The projection centred on a box. Good to well under a metre at the sizes the import allows. */
export function createProjection(box: Bounds): Projection {
    const originLat = (box.south + box.north) / 2;
    const originLng = (box.west + box.east) / 2;
    const kx = Math.cos((originLat * Math.PI) / 180) * METRES_PER_DEG_LNG;
    return {
        originLat,
        originLng,
        toXY: (lat, lng) => ({
            x: (lng - originLng) * kx,
            y: (lat - originLat) * METRES_PER_DEG_LAT,
        }),
        toLatLng: (x, y) => ({ lat: originLat + y / METRES_PER_DEG_LAT, lng: originLng + x / kx }),
    };
}

// --- Graph surgery (docs/design/osm-import.md section 8.1) ---------------------------------------
//
// Everything that changes the shape of an imported graph goes through these functions, so
// `ctx.edgePoints` and `ctx.graphNodeOf` never go stale. They work on the new graph directly (as
// convert.ts does), not through addNode and addEdge, whose counters and duplicate rule would get in
// the way. All of them are deterministic: they walk edges in the graph's own order.

/** The number in an id such as `node_12`. */
export function idNumber(id: string): number {
    const n = Number(id.split('_')[1]);
    return Number.isFinite(n) ? n : 0;
}

/** Edges that end at a node (the node's own `edges` list holds the ones that start there). */
export function incomingEdges(graph: Graph, node: Node): Edge[] {
    const found: Edge[] = [];
    for (const e of graph.edges.values()) if (e.endNode === node) found.push(e);
    return found;
}

/** Length of an edge in metres on the flat projection: start, bend points, end. */
export function projectedLength(ctx: ImportContext, edge: Edge): number {
    const pts = [
        { lat: edge.startNode.lat, lng: edge.startNode.lng },
        ...edge.controlPoints,
        { lat: edge.endNode.lat, lng: edge.endNode.lng },
    ].map((p) => ctx.projection.toXY(p.lat, p.lng));
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
        total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    return total;
}

/** The roads two edges must share for them to be one road: name, class, speed, lanes. */
export function sameRoad(a: Edge, b: Edge): boolean {
    return (
        a.name === b.name &&
        a.highway === b.highway &&
        a.speedLimit === b.speedLimit &&
        a.speedSource === b.speedSource &&
        a.lanes === b.lanes &&
        a.turnLanes === b.turnLanes
    );
}

function copyRoadFields(from: Edge, to: Edge): void {
    to.speedLimit = from.speedLimit;
    if (from.name !== undefined) to.name = from.name;
    if (from.highway !== undefined) to.highway = from.highway;
    if (from.lanes !== undefined) to.lanes = from.lanes;
    if (from.turnLanes !== undefined) to.turnLanes = from.turnLanes;
    if (from.speedSource !== undefined) to.speedSource = from.speedSource;
    if (from.osmWayIds !== undefined) to.osmWayIds = [...from.osmWayIds];
}

function joinPoints(a: number[], b: number[]): number[] {
    return a.length > 0 && b.length > 0 && a[a.length - 1] === b[0]
        ? [...a, ...b.slice(1)]
        : [...a, ...b];
}

function union(a: number[] | undefined, b: number[] | undefined): number[] | undefined {
    if (a === undefined && b === undefined) return undefined;
    const out = [...(a ?? [])];
    for (const id of b ?? []) if (!out.includes(id)) out.push(id);
    return out;
}

function dropEdge(graph: Graph, ctx: ImportContext, edge: Edge): void {
    graph.edges.delete(edge.id);
    const at = edge.startNode.edges.indexOf(edge);
    if (at >= 0) edge.startNode.edges.splice(at, 1);
    ctx.edgePoints.delete(edge.id);
}

/** Removes an edge and, if it has one, the edge it is paired with. */
export function removeEdgeAndPair(graph: Graph, ctx: ImportContext, edgeId: string): void {
    const edge = graph.edges.get(edgeId);
    if (!edge) return;
    const pair = edge.pairedEdgeId === null ? undefined : graph.edges.get(edge.pairedEdgeId);
    dropEdge(graph, ctx, edge);
    if (pair) dropEdge(graph, ctx, pair);
}

/** Forgets the point-to-node entries of a node that no longer exists. */
export function forgetNode(graph: Graph, ctx: ImportContext, nodeId: string): void {
    graph.nodes.delete(nodeId);
    for (const [point, id] of [...ctx.graphNodeOf])
        if (id === nodeId) ctx.graphNodeOf.delete(point);
}

/**
 * Joins the two edges through a degree-2 node (and their pairs). The node becomes a bend point and
 * the point lists are concatenated, so no OSM point is lost from `ctx.edgePoints`. Returns false and
 * changes nothing when the join is not allowed: the node is not plain, it does not have exactly two
 * neighbours, the roads on its two sides differ in name, class, speed, lanes or one-way shape, or the
 * join would make a loop or a second road between the same two nodes.
 */
export function joinAtNode(graph: Graph, ctx: ImportContext, nodeId: string): boolean {
    const node = graph.nodes.get(nodeId);
    if (!node || node.type !== 'none') return false;
    const outs = node.edges;
    const ins = incomingEdges(graph, node);
    const neighbours = new Map<string, Node>();
    for (const e of outs) neighbours.set(e.endNode.id, e.endNode);
    for (const e of ins) neighbours.set(e.startNode.id, e.startNode);
    if (neighbours.size !== 2 || neighbours.has(node.id)) return false;
    const [x, y] = [...neighbours.values()].sort((a, b) => idNumber(a.id) - idNumber(b.id));
    const inX = ins.find((e) => e.startNode === x);
    const inY = ins.find((e) => e.startNode === y);
    const outX = outs.find((e) => e.endNode === x);
    const outY = outs.find((e) => e.endNode === y);

    // The roads that will be joined: [first, second] for the way from `from` to `to`, per direction.
    let from: Node;
    let to: Node;
    let pairs: Array<[Edge, Edge]>;
    if (outs.length + ins.length === 4 && inX && inY && outX && outY) {
        const paired =
            inX.pairedEdgeId === outX.id &&
            outX.pairedEdgeId === inX.id &&
            inY.pairedEdgeId === outY.id &&
            outY.pairedEdgeId === inY.id;
        if (!paired) return false;
        from = x;
        to = y;
        pairs = [
            [inX, outY],
            [inY, outX],
        ];
    } else if (outs.length + ins.length === 2) {
        if (inX && outY) [from, to, pairs] = [x, y, [[inX, outY]]];
        else if (inY && outX) [from, to, pairs] = [y, x, [[inY, outX]]];
        else return false;
        if (pairs[0][0].pairedEdgeId !== null || pairs[0][1].pairedEdgeId !== null) return false;
    } else {
        return false;
    }
    if (!pairs.every(([a, b]) => sameRoad(a, b))) return false;
    for (const e of graph.edges.values()) {
        const ends = [e.startNode, e.endNode];
        if (ends.includes(from) && ends.includes(to)) return false;
    }

    const bend = { lat: node.lat, lng: node.lng };
    for (const [first, second] of pairs) {
        first.endNode = second.endNode;
        first.controlPoints = [...first.controlPoints, bend, ...second.controlPoints];
        first.osmWayIds = union(first.osmWayIds, second.osmWayIds);
        first.lengthMetres = null;
        ctx.edgePoints.set(
            first.id,
            joinPoints(ctx.edgePoints.get(first.id) ?? [], ctx.edgePoints.get(second.id) ?? [])
        );
        dropEdge(graph, ctx, second);
    }
    if (pairs.length === 2) {
        pairs[0][0].pairedEdgeId = pairs[1][0].id;
        pairs[1][0].pairedEdgeId = pairs[0][0].id;
    }
    forgetNode(graph, ctx, node.id);
    return true;
}

/**
 * Splits an edge (and its pair) at one of its bend points, which becomes a new node. `pointIndex`
 * counts bend points from the start of `edgeId`. Returns the new node's id.
 */
export function splitEdgeAtPoint(
    graph: Graph,
    ctx: ImportContext,
    edgeId: string,
    pointIndex: number
): string {
    const edge = graph.edges.get(edgeId);
    if (!edge || pointIndex < 0 || pointIndex >= edge.controlPoints.length) {
        throw new Error(`Cannot split ${edgeId} at bend point ${pointIndex}.`);
    }
    const at = edge.controlPoints[pointIndex];
    const node = new Node(`node_${graph.nodeCounter++}`, at.lat, at.lng);
    graph.nodes.set(node.id, node);
    const points = ctx.edgePoints.get(edge.id) ?? [];
    const k = Math.min(pointIndex + 1, Math.max(points.length - 2, 0));
    const pointId = points[k];
    if (pointId !== undefined && pointId > 0) {
        node.osmIds = [pointId];
        ctx.graphNodeOf.set(pointId, node.id);
    }
    const pair = edge.pairedEdgeId === null ? undefined : graph.edges.get(edge.pairedEdgeId);
    const n = edge.controlPoints.length;

    const cut = (e: Edge, index: number): Edge => {
        const tail = new Edge(`edge_${graph.edgeCounter++}`, node, e.endNode, e.speedLimit);
        copyRoadFields(e, tail);
        tail.controlPoints = e.controlPoints.slice(index + 1);
        e.controlPoints = e.controlPoints.slice(0, index);
        e.endNode = node;
        e.lengthMetres = null;
        node.edges.push(tail);
        graph.edges.set(tail.id, tail);
        const pts = ctx.edgePoints.get(e.id) ?? [];
        const kk = Math.min(index + 1, Math.max(pts.length - 2, 0));
        ctx.edgePoints.set(e.id, pts.slice(0, kk + 1));
        ctx.edgePoints.set(tail.id, pts.slice(kk));
        return tail;
    };
    const forwardTail = cut(edge, pointIndex);
    if (pair) {
        // The pair runs the other way, so the same bend point sits at the mirrored index.
        const mirrored = Math.min(Math.max(n - 1 - pointIndex, 0), pair.controlPoints.length - 1);
        const pairTail = cut(pair, mirrored);
        // edge (start -> node) pairs with pairTail (node -> start); forwardTail (node -> end) with pair.
        edge.pairedEdgeId = pairTail.id;
        pairTail.pairedEdgeId = edge.id;
        forwardTail.pairedEdgeId = pair.id;
        pair.pairedEdgeId = forwardTail.id;
    }
    return node.id;
}

/**
 * Merges nodes into the one with the lowest id number, at their centroid. Edges between members
 * are dropped, the rest are rewired, and a directed pair that now appears twice is resolved with
 * the importer's duplicate rule (split at a middle bend point, or dropped when straight). Boundary
 * points (`inflow_outflow`) are never merged. Returns the kept node's id.
 */
export function mergeNodes(
    graph: Graph,
    ctx: ImportContext,
    nodeIds: string[],
    summary: ImportSummary
): string {
    const members = [...new Set(nodeIds)]
        .map((id) => graph.nodes.get(id))
        .filter((n): n is Node => n !== undefined && n.type !== 'inflow_outflow')
        .sort((a, b) => idNumber(a.id) - idNumber(b.id));
    if (members.length < 2) return nodeIds[0] ?? '';
    const kept = members[0];
    const set = new Set(members);

    kept.lat = members.reduce((sum, n) => sum + n.lat, 0) / members.length;
    kept.lng = members.reduce((sum, n) => sum + n.lng, 0) / members.length;
    if (members.some((n) => n.type === 'traffic_light')) kept.type = 'traffic_light';
    else if (members.some((n) => n.type === 'stop_sign')) kept.type = 'stop_sign';
    const osmIds = members.flatMap((n) => n.osmIds ?? []);
    if (osmIds.length > 0) kept.osmIds = [...new Set(osmIds)].sort((a, b) => a - b);
    kept.phaseTimings = {};

    for (const edge of [...graph.edges.values()]) {
        if (!graph.edges.has(edge.id)) continue;
        const startIn = set.has(edge.startNode);
        const endIn = set.has(edge.endNode);
        if (!startIn && !endIn) continue;
        if (startIn && endIn) {
            removeEdgeAndPair(graph, ctx, edge.id);
            continue;
        }
        if (startIn && edge.startNode !== kept) {
            edge.startNode.edges.splice(edge.startNode.edges.indexOf(edge), 1);
            edge.startNode = kept;
            kept.edges.push(edge);
        }
        if (endIn) edge.endNode = kept;
        edge.lengthMetres = null;
    }
    const gone = new Set(members.slice(1).map((n) => n.id));
    for (const member of members.slice(1)) {
        graph.nodes.delete(member.id);
        member.edges = [];
    }
    for (const [point, id] of [...ctx.graphNodeOf]) {
        if (gone.has(id)) ctx.graphNodeOf.set(point, kept.id);
    }

    // Two roads from the same neighbour now run between the same two nodes.
    const seen = new Set<string>();
    for (const edge of [...graph.edges.values()]) {
        if (!graph.edges.has(edge.id)) continue;
        if (edge.startNode !== kept && edge.endNode !== kept) continue;
        const key = `${edge.startNode.id}>${edge.endNode.id}`;
        if (!seen.has(key)) {
            seen.add(key);
            continue;
        }
        const bends = edge.controlPoints.length;
        if (bends >= 1) {
            splitEdgeAtPoint(graph, ctx, edge.id, Math.floor((bends - 1) / 2));
            summary.duplicatesSplit++;
        } else {
            removeEdgeAndPair(graph, ctx, edge.id);
            summary.duplicatesDropped++;
        }
    }
    return kept.id;
}
