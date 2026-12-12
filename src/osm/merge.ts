/**
 * Adding an import to a map that is already there (OSM-07). Pure: it takes two graphs and returns a
 * third, the existing map plus the imported roads, and never touches either input.
 *
 * What it promises:
 * - Everything in the existing map keeps its id, so trips, scenarios and timings that name its
 *   junctions and roads still work. The new nodes and roads are numbered after the old ones.
 * - An imported junction within `MERGE.join` metres of an existing junction becomes that junction.
 *   One within that distance of the middle of an existing road splits the road there and joins it.
 *   Two imported junctions never collapse into one existing junction.
 * - A road that is already there (same two junctions) is not added twice, and neither is one that
 *   runs along an existing road between junctions it has joined.
 * - Banned turns (OSM-09) of imported junctions come along with the new ids of their roads.
 * - Bus stops and taxi ranks (OSM-08) of imported roads come along, and the stops already on your roads
 *   stay. An imported road that is already there gives its stops to the road in your map, except
 *   ones within `MIN_STOP_GAP` of a stop you have (so adding the same area twice adds nothing).
 * - An imported boundary point that lands on the existing map stops being a boundary point: the edge
 *   of the box is no longer an edge of the map. The existing junction keeps its own type, and picks
 *   up an imported traffic light or stop sign only when it had no control of its own.
 */
import {
    Graph,
    MIN_STOP_GAP,
    MAX_STOPS_PER_ROAD,
    banTurn,
    cachedEdgeLength,
    clampStopPosition,
    cloneStops,
    copyOsmFields,
    nearestPointOnPath,
    sortedStops,
} from '../sim';
import type { Edge, LatLng, Node } from '../sim';
import { MAX_IMPORT_EDGES, MAX_IMPORT_NODES } from './config';
import { createProjection } from './context';
import type { Projection } from './context';
import { OsmImportError } from './types';

export const MERGE = {
    /** An imported junction this close to an existing one, or to the middle of an existing road, joins it. */
    join: 10,
    /** A cut at a road this close to one of its own ends joins that end instead (no tiny stub). */
    endSnap: 6,
    /** An imported road whose every sample is this close to existing roads, between joined junctions, is already there. */
    overlap: 8,
    /** Spacing of the samples along an imported road for that check. */
    sampleStep: 10,
};

export interface MergeSummary {
    /** Junctions and boundary points that were new. */
    nodesAdded: number;
    /** Imported junctions that became an existing junction. */
    nodesJoined: number;
    /** Existing roads cut in two so an imported junction could join them. */
    roadsSplit: number;
    /** Roads (one way each) that were new. */
    edgesAdded: number;
    /** The same, counting a two-way road once. */
    roadsAdded: number;
    /** Imported roads that were already in the map (same two junctions). */
    edgesAlreadyThere: number;
    /** Imported roads that ran along an existing road and were left out. */
    edgesOverlapping: number;
    /** Imported roads that shrank to nothing because both ends joined the same junction. */
    edgesCollapsed: number;
    /** New boundary points (cars can start or leave there). */
    boundaryAdded: number;
    /** Imported boundary points that landed on the existing map and are no longer boundary points. */
    boundaryJoined: number;
    /** Bus stops and taxi ranks added to the map (on new roads, or on roads that were already there). */
    stopsAdded: number;
    /** Existing junctions that took an imported traffic light or stop sign. */
    controlsTaken: number;
}

export interface MergeResult {
    graph: Graph;
    summary: MergeSummary;
    /**
     * Existing roads that were cut in two, by their old id: the roads that now cover the same ground
     * in the same direction. Scenarios that name an old road are rewritten with this.
     */
    replaced: Record<string, string[]>;
}

interface Segment {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
}

const CELL = 20;

/** A grid of line segments in metres, to ask "what is near this spot" without scanning everything. */
class SegmentGrid {
    private cells = new Map<string, Segment[]>();

    private key(cx: number, cy: number): string {
        return `${cx},${cy}`;
    }

    add(s: Segment): void {
        const x0 = Math.floor(Math.min(s.x1, s.x2) / CELL);
        const x1 = Math.floor(Math.max(s.x1, s.x2) / CELL);
        const y0 = Math.floor(Math.min(s.y1, s.y2) / CELL);
        const y1 = Math.floor(Math.max(s.y1, s.y2) / CELL);
        for (let cx = x0; cx <= x1; cx++) {
            for (let cy = y0; cy <= y1; cy++) {
                const k = this.key(cx, cy);
                const list = this.cells.get(k);
                if (list) list.push(s);
                else this.cells.set(k, [s]);
            }
        }
    }

    /** Distance from a point to the nearest segment, or Infinity when none is within `reach`. */
    nearest(x: number, y: number, reach: number): number {
        const r = Math.ceil(reach / CELL);
        const cx = Math.floor(x / CELL);
        const cy = Math.floor(y / CELL);
        let best = Infinity;
        for (let i = cx - r; i <= cx + r; i++) {
            for (let j = cy - r; j <= cy + r; j++) {
                for (const s of this.cells.get(this.key(i, j)) ?? []) {
                    best = Math.min(best, distanceToSegment(x, y, s));
                }
            }
        }
        return best;
    }
}

function distanceToSegment(x: number, y: number, s: Segment): number {
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const lengthSq = dx * dx + dy * dy;
    const t =
        lengthSq === 0
            ? 0
            : Math.max(0, Math.min(1, ((x - s.x1) * dx + (y - s.y1) * dy) / lengthSq));
    return Math.hypot(x - (s.x1 + t * dx), y - (s.y1 + t * dy));
}

const pathOf = (edge: Edge): LatLng[] => [
    { lat: edge.startNode.lat, lng: edge.startNode.lng },
    ...edge.controlPoints,
    { lat: edge.endNode.lat, lng: edge.endNode.lng },
];

/** Points along a path about `step` metres apart, ends included. */
function samples(
    points: readonly { x: number; y: number }[],
    step: number
): { x: number; y: number }[] {
    const out = [points[0]];
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        const n = Math.floor(length / step);
        for (let k = 1; k <= n; k++) {
            const t = (k * step) / length;
            if (t < 1) out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
        }
        out.push(b);
    }
    return out;
}

const DEFAULT_NAME = /^Intersection \d+$/;

const emptySummary = (): MergeSummary => ({
    nodesAdded: 0,
    nodesJoined: 0,
    roadsSplit: 0,
    edgesAdded: 0,
    roadsAdded: 0,
    edgesAlreadyThere: 0,
    edgesOverlapping: 0,
    edgesCollapsed: 0,
    boundaryAdded: 0,
    boundaryJoined: 0,
    controlsTaken: 0,
    stopsAdded: 0,
});

function cloneGraph(g: Graph): Graph {
    const copy = new Graph();
    copy.fromJSON(g.toJSON());
    return copy;
}

/**
 * Returns a new Graph holding `base` plus the roads of `incoming`. Throws OsmImportError (message
 * safe to show) when the result would be too big to load.
 */
export function mergeGraphs(base: Graph, incoming: Graph): MergeResult {
    const out = cloneGraph(base);
    const summary = emptySummary();
    const bounds = incoming.getBounds();
    if (!bounds || incoming.nodes.size === 0) return { graph: out, summary, replaced: {} };
    const proj: Projection = createProjection(bounds);
    const xy = (p: LatLng): { x: number; y: number } => proj.toXY(p.lat, p.lng);

    // The existing roads as they are now (cutting a road later does not change where it runs).
    const grid = new SegmentGrid();
    const roadIds: string[] = [];
    for (const edge of out.edges.values()) {
        const pts = pathOf(edge).map(xy);
        for (let i = 1; i < pts.length; i++) {
            grid.add({ x1: pts[i - 1].x, y1: pts[i - 1].y, x2: pts[i].x, y2: pts[i].y });
        }
        // A two-way road is one line: look at it once.
        if (edge.pairedEdgeId === null || edge.id < edge.pairedEdgeId) roadIds.push(edge.id);
    }

    // --- 1. Imported junctions that sit on an existing junction (nearest pairs first) ----------
    const placed = new Map<string, Node>(); // imported node id -> node in the result
    const baseNodes = [...out.nodes.values()];
    const nodeGrid = new Map<string, Node[]>();
    const cellOf = (x: number, y: number): string =>
        `${Math.floor(x / MERGE.join)},${Math.floor(y / MERGE.join)}`;
    for (const n of baseNodes) {
        const p = xy(n);
        const k = cellOf(p.x, p.y);
        const list = nodeGrid.get(k);
        if (list) list.push(n);
        else nodeGrid.set(k, [n]);
    }
    const pairs: { d: number; inc: Node; base: Node }[] = [];
    for (const inc of incoming.nodes.values()) {
        const p = xy(inc);
        const cx = Math.floor(p.x / MERGE.join);
        const cy = Math.floor(p.y / MERGE.join);
        for (let i = cx - 1; i <= cx + 1; i++) {
            for (let j = cy - 1; j <= cy + 1; j++) {
                for (const b of nodeGrid.get(`${i},${j}`) ?? []) {
                    const q = xy(b);
                    const d = Math.hypot(p.x - q.x, p.y - q.y);
                    if (d <= MERGE.join) pairs.push({ d, inc, base: b });
                }
            }
        }
    }
    pairs.sort(
        (a, b) =>
            a.d - b.d || a.inc.id.localeCompare(b.inc.id) || a.base.id.localeCompare(b.base.id)
    );
    const taken = new Set<string>();
    for (const pair of pairs) {
        if (placed.has(pair.inc.id) || taken.has(pair.base.id)) continue;
        placed.set(pair.inc.id, pair.base);
        taken.add(pair.base.id);
    }

    // --- 2. Imported junctions on the middle of an existing road: cut the road there -----------
    const onExisting = new Set(baseNodes.map((n) => n.id)); // junctions that lie on the existing map
    const replacedBy = new Map<string, string[]>(); // a road that was cut -> the pieces
    const alive = (id: string): Edge[] => {
        const edge = out.edges.get(id);
        if (edge) return [edge];
        return (replacedBy.get(id) ?? []).flatMap(alive);
    };
    const roadGrid = new Map<string, string[]>();
    for (const id of roadIds) {
        const edge = out.edges.get(id);
        if (!edge) continue;
        const pts = pathOf(edge).map(xy);
        const keys = new Set<string>();
        for (let i = 1; i < pts.length; i++) {
            const x0 = Math.floor((Math.min(pts[i - 1].x, pts[i].x) - MERGE.join) / CELL);
            const x1 = Math.floor((Math.max(pts[i - 1].x, pts[i].x) + MERGE.join) / CELL);
            const y0 = Math.floor((Math.min(pts[i - 1].y, pts[i].y) - MERGE.join) / CELL);
            const y1 = Math.floor((Math.max(pts[i - 1].y, pts[i].y) + MERGE.join) / CELL);
            for (let cx = x0; cx <= x1; cx++)
                for (let cy = y0; cy <= y1; cy++) keys.add(`${cx},${cy}`);
        }
        for (const k of keys) {
            const list = roadGrid.get(k);
            if (list) list.push(id);
            else roadGrid.set(k, [id]);
        }
    }
    for (const inc of incoming.nodes.values()) {
        if (placed.has(inc.id)) continue;
        const p = xy(inc);
        const candidates = new Set(
            roadGrid.get(`${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`) ?? []
        );
        let best: { edge: Edge; d: number; at: LatLng } | null = null;
        for (const id of [...candidates].sort()) {
            for (const edge of alive(id)) {
                const at = nearestPointOnPath(pathOf(edge), inc.lat, inc.lng);
                const q = xy(at);
                const d = Math.hypot(p.x - q.x, p.y - q.y);
                if (d <= MERGE.join && (!best || d < best.d)) best = { edge, d, at };
            }
        }
        if (!best) continue;
        // Too close to one end of that road (and that end is free): join the end, not a stub.
        const atXY = xy(best.at);
        const ends = [best.edge.startNode, best.edge.endNode].filter((n) => !taken.has(n.id));
        const near = ends.find((n) => {
            const q = xy(n);
            return Math.hypot(atXY.x - q.x, atXY.y - q.y) <= MERGE.endSnap;
        });
        if (near) {
            placed.set(inc.id, near);
            taken.add(near.id);
            continue;
        }
        const { id: original, startNode, endNode, pairedEdgeId: mateId } = best.edge;
        const cutNode = out.splitEdge(best.edge, inc.lat, inc.lng);
        summary.roadsSplit++;
        // Remember what replaced each direction of the road: the next cut on it needs the right
        // piece, and scenarios that name the old road need to find the new ones.
        const piece = (from: Node, to: Node): string[] =>
            from.edges.filter((e) => e.endNode === to).map((e) => e.id);
        replacedBy.set(original, [...piece(startNode, cutNode), ...piece(cutNode, endNode)]);
        if (mateId)
            replacedBy.set(mateId, [...piece(endNode, cutNode), ...piece(cutNode, startNode)]);
        placed.set(inc.id, cutNode);
        taken.add(cutNode.id);
        onExisting.add(cutNode.id);
    }

    // --- 3. The rest of the imported junctions are new -----------------------------------------
    for (const inc of incoming.nodes.values()) {
        if (placed.has(inc.id)) {
            const target = placed.get(inc.id);
            if (!target) continue;
            if (inc.type === 'inflow_outflow') summary.boundaryJoined++;
            if (
                target.type === 'none' &&
                (inc.type === 'traffic_light' || inc.type === 'stop_sign')
            ) {
                target.type = inc.type;
                summary.controlsTaken++;
            }
            if (inc.osmIds && inc.osmIds.length > 0) {
                const ids = new Set([...(target.osmIds ?? []), ...inc.osmIds]);
                target.osmIds = [...ids].sort((a, b) => a - b);
            }
            summary.nodesJoined++;
            continue;
        }
        const node = out.addNode(inc.lat, inc.lng);
        node.type = inc.type;
        if (!DEFAULT_NAME.test(inc.name)) node.name = inc.name;
        if (inc.osmIds && inc.osmIds.length > 0) node.osmIds = [...inc.osmIds];
        if (inc.merge === true) node.merge = true; // a freeway merge the import marked (ADV-09)
        placed.set(inc.id, node);
        summary.nodesAdded++;
        if (node.type === 'inflow_outflow') summary.boundaryAdded++;
    }

    // --- 4. Roads ---------------------------------------------------------------------------------
    const added = new Map<string, Edge>(); // imported road id -> road in the result
    const matchedExisting = new Map<string, Edge>(); // imported road id -> the road already there
    const originalNodes = new Set(baseNodes.map((n) => n.id));
    const alongExisting = (edge: Edge): boolean => {
        const pts = samples(pathOf(edge).map(xy), MERGE.sampleStep);
        return pts.every((p) => grid.nearest(p.x, p.y, MERGE.overlap) <= MERGE.overlap);
    };
    for (const e of incoming.edges.values()) {
        const a = placed.get(e.startNode.id);
        const b = placed.get(e.endNode.id);
        if (!a || !b) continue;
        if (a === b) {
            summary.edgesCollapsed++;
            continue;
        }
        const there = a.edges.find((x) => x.endNode === b);
        if (there) {
            summary.edgesAlreadyThere++;
            matchedExisting.set(e.id, there);
            continue;
        }
        // Only a road between two junctions that are on the existing map can lie along a road that is.
        if (onExisting.has(a.id) && onExisting.has(b.id) && alongExisting(e)) {
            summary.edgesOverlapping++;
            continue;
        }
        const made = out.addEdge(a, b, e.speedLimit);
        if (!made) {
            summary.edgesAlreadyThere++;
            continue;
        }
        made.controlPoints = e.controlPoints.map((p) => ({ lat: p.lat, lng: p.lng }));
        copyOsmFields(e, made);
        if (e.stops !== undefined && e.stops.length > 0) {
            made.stops = cloneStops(e.stops);
            summary.stopsAdded += e.stops.length;
        }
        if (e.endControl !== undefined) made.endControl = e.endControl;
        added.set(e.id, made);
        summary.edgesAdded++;
    }
    // A road that was already there takes the imported stops it has no stop near (OSM-08), with
    // their place along it scaled to its own length in case the two lines differ a little.
    for (const [id, existing] of matchedExisting) {
        const incomingStops = incoming.edges.get(id)?.stops;
        if (incomingStops === undefined || incomingStops.length === 0) continue;
        const theirLength = cachedEdgeLength(incoming.edges.get(id) as Edge);
        const ratio = theirLength > 0 ? cachedEdgeLength(existing) / theirLength : 1;
        for (const stop of incomingStops) {
            const list = existing.stops ?? [];
            const s = clampStopPosition(stop.s * ratio, cachedEdgeLength(existing));
            if (s === null || list.length >= MAX_STOPS_PER_ROAD) continue;
            if (list.some((x) => Math.abs(x.s - s) < MIN_STOP_GAP)) continue;
            existing.stops = sortedStops([...list, { ...stop, s: Math.round(s * 100) / 100 }]);
            summary.stopsAdded++;
        }
    }
    // Two-way roads: pair the halves that were both added, or the new half with an unpaired old one.
    for (const [id, made] of added) {
        const incomingEdge = incoming.edges.get(id);
        const mateId = incomingEdge?.pairedEdgeId ?? null;
        if (mateId === null || made.pairedEdgeId !== null) continue;
        const mate = added.get(mateId);
        if (mate && mate.pairedEdgeId === null) {
            made.pairedEdgeId = mate.id;
            mate.pairedEdgeId = made.id;
            continue;
        }
        const old = matchedExisting.get(mateId);
        if (old && old.pairedEdgeId === null) {
            made.controlPoints = old.controlPoints
                .map((p) => ({ lat: p.lat, lng: p.lng }))
                .reverse();
            made.pairedEdgeId = old.id;
            old.pairedEdgeId = made.id;
        }
    }
    for (const made of added.values()) {
        if (made.pairedEdgeId === null || made.id < made.pairedEdgeId) summary.roadsAdded++;
    }
    // Green times follow the roads to their new ids (only on junctions that took an imported light).
    for (const inc of incoming.nodes.values()) {
        const target = placed.get(inc.id);
        if (!target || target.type !== 'traffic_light') continue;
        for (const [roadId, seconds] of Object.entries(inc.phaseTimings)) {
            const made = added.get(roadId);
            if (made && made.endNode === target) target.phaseTimings[made.id] = seconds;
        }
    }

    // Banned turns follow the roads to their new ids (OSM-09). A road that was already there counts
    // too, so a ban on the imported side still lands on the road it was meant for.
    const roadIn = (id: string): Edge | undefined => added.get(id) ?? matchedExisting.get(id);
    for (const inc of incoming.nodes.values()) {
        const target = placed.get(inc.id);
        if (!target) continue;
        for (const [fromId, toId] of inc.bannedTurns ?? []) {
            const from = roadIn(fromId);
            const to = roadIn(toId);
            if (from && to && from.endNode === target && to.startNode === target) {
                banTurn(target, from.id, to.id);
            }
        }
    }

    // --- 5. Tidy: new junctions left with no road at all go -----------------------------------
    const used = new Set<string>();
    for (const edge of out.edges.values()) {
        used.add(edge.startNode.id);
        used.add(edge.endNode.id);
    }
    for (const node of [...out.nodes.values()]) {
        if (originalNodes.has(node.id) || used.has(node.id)) continue;
        if (node.type === 'inflow_outflow') summary.boundaryAdded--;
        out.nodes.delete(node.id);
        summary.nodesAdded--;
    }

    for (const source of incoming.sources) {
        out.sources.push({ ...source, box: { ...source.box }, classes: [...source.classes] });
    }
    if (out.nodes.size > MAX_IMPORT_NODES || out.edges.size > MAX_IMPORT_EDGES) {
        throw new OsmImportError(
            'The map would have too many roads after adding these. Zoom in and try a smaller area.'
        );
    }
    const replaced: Record<string, string[]> = {};
    for (const id of [...replacedBy.keys()].sort()) {
        if (!out.edges.has(id)) replaced[id] = alive(id).map((e) => e.id);
    }
    return { graph: out, summary, replaced };
}
