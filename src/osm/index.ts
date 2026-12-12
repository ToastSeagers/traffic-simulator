/**
 * The OpenStreetMap import (OSM-02). `importOverpass` turns a response into a new Graph; the live
 * map is never touched. Network and cache code lives in overpass.ts and is not exported from here,
 * so this file stays pure.
 */
import { arrowsFromTurnLanes, clampLaneCount } from '../sim';
import type { Edge, Graph } from '../sim';
import { convertOverpass, validateResponse } from './convert';
import { EDGE_CONFIRM, MAX_IMPORT_EDGES, MAX_IMPORT_NODES } from './config';
import { applyControls } from './controls';
import { applyRestrictions } from './restrictions';
import { applyStops } from './stops';
import { simplifyGeometry, simplifyTopology } from './simplify';
import { OsmImportError } from './types';
import type { ImportContext, ImportOptions, ImportResult, ImportSummary } from './types';

export { convertOverpass, validateResponse } from './convert';
export { applyControls } from './controls';
export { applyRestrictions } from './restrictions';
export { applyStops, STOP_SNAP } from './stops';
export { simplifyGeometry, simplifyTopology } from './simplify';
export { mergeGraphs, MERGE } from './merge';
export type { MergeSummary, MergeResult } from './merge';
export {
    ROAD_KINDS,
    AREA_CHOICES,
    NO_KINDS_MESSAGE,
    classesForKinds,
    defaultKinds,
    isAreaChoice,
} from './filters';
export type { RoadKind, RoadKindId, AreaChoice } from './filters';
export { buildQuery, boxAreaKm2, cacheKey, checkBox, roundBox } from './query';
export type { BoxCheck } from './query';
export { OsmImportError } from './types';
export type { ImportOptions, ImportResult, ImportSummary, ImportWarning, Bounds } from './types';
export * from './config';

/** Counts from the finished graph, the size checks, and the credit that must travel with it. */
/** The road classes whose junctions with one road out are freeway merges (ADV-09). */
const MERGE_CLASSES: ReadonlySet<string> = new Set([
    'motorway',
    'motorway_link',
    'trunk',
    'trunk_link',
]);

/**
 * Marks the freeway merges of an import (ADV-09; design merges.md section 3): a plain junction
 * with two or more roads in and one out, where every one of them is a motorway or trunk road (or
 * their slip roads) and no road in has a stop or give way sign. Returns how many.
 */
export function markMerges(graph: Graph): number {
    const roadsIn = new Map<string, Edge[]>();
    for (const e of graph.edges.values()) {
        const list = roadsIn.get(e.endNode.id);
        if (list) list.push(e);
        else roadsIn.set(e.endNode.id, [e]);
    }
    const freeway = (e: Edge) => e.highway !== undefined && MERGE_CLASSES.has(e.highway);
    let count = 0;
    for (const node of graph.nodes.values()) {
        const list = roadsIn.get(node.id) ?? [];
        if (node.type !== 'none' || list.length < 2 || node.edges.length !== 1) continue;
        if (!freeway(node.edges[0]) || !list.every((e) => freeway(e) && e.endControl === undefined))
            continue;
        node.merge = true;
        count++;
    }
    return count;
}

function finish(
    graph: Graph,
    _ctx: ImportContext,
    summary: ImportSummary,
    options: ImportOptions
): void {
    if (graph.nodes.size > MAX_IMPORT_NODES || graph.edges.size > MAX_IMPORT_EDGES) {
        throw new OsmImportError(
            'This area has too many roads to import. Zoom in and try a smaller area.'
        );
    }
    summary.nodes = graph.nodes.size;
    summary.edges = graph.edges.size;
    // The lanes the simulation drives (ADV-01): OpenStreetMap's count for this direction, at most
    // 6 (4 before ADV-09); one where it is not tagged (a guess of more would overstate what the road carries).
    const multiLane = new Set<string>();
    const painted = new Set<string>();
    for (const edge of graph.edges.values()) {
        edge.laneCount = edge.lanes === undefined ? 1 : clampLaneCount(edge.lanes);
        // The arrows of its lanes (ADV-03), where `turn:lanes` has a group for each of them and
        // says something other than the default.
        delete edge.laneArrows;
        const arrows = arrowsFromTurnLanes(edge.turnLanes, edge.laneCount);
        if (arrows) edge.laneArrows = arrows;
        // A two-way road counts once, under the smaller id of its two halves.
        const pair = edge.pairedEdgeId;
        const road = pair !== null && pair < edge.id ? pair : edge.id;
        if (edge.laneCount > 1) multiLane.add(road);
        if (arrows) painted.add(road);
    }
    summary.lanes.multiLane = multiLane.size;
    summary.lanes.turnArrows = painted.size;
    summary.lanes.merges = markMerges(graph);
    let boundaryNodes = 0;
    let deadEnds = 0;
    let oneWay = 0;
    let twoWay = 0;
    const neighbours = new Map<string, Set<string>>();
    for (const edge of graph.edges.values()) {
        if (edge.pairedEdgeId === null) oneWay++;
        else twoWay++;
        for (const [a, b] of [
            [edge.startNode.id, edge.endNode.id],
            [edge.endNode.id, edge.startNode.id],
        ]) {
            const set = neighbours.get(a) ?? new Set<string>();
            set.add(b);
            neighbours.set(a, set);
        }
    }
    for (const node of graph.nodes.values()) {
        if (node.type === 'inflow_outflow') boundaryNodes++;
        else if ((neighbours.get(node.id)?.size ?? 0) <= 1) deadEnds++;
    }
    summary.boundaryNodes = boundaryNodes;
    summary.deadEnds = deadEnds;
    // Every point that is not a boundary point: meetings of roads, bends and dead ends. Same meaning as
    // the merge count (nodesAdded - boundaryAdded), so the two lines in the import box agree.
    summary.junctions = graph.nodes.size - boundaryNodes;
    summary.oneWayEdges = oneWay;
    summary.twoWayRoads = twoWay / 2;
    summary.needsConfirmation = graph.edges.size > EDGE_CONFIRM;
    graph.sources.push({
        kind: 'overpass',
        endpoint: options.source.endpoint,
        osmTimestamp: options.source.osmTimestamp,
        fetchedAt: options.source.fetchedAt,
        box: { ...options.box },
        classes: [...options.classes],
    });
}

/**
 * Converts an Overpass response into a new Graph with a summary. Throws OsmImportError (message
 * safe to show) for a response that is not usable or a result that is too big to load.
 */
export function importOverpass(json: unknown, options: ImportOptions): ImportResult {
    const response = validateResponse(json);
    const { graph, ctx, summary } = convertOverpass(response, options);
    simplifyTopology(graph, ctx, summary, options); // OSM-03: stubs, junction clusters, degree-2 joins, islands
    applyControls(graph, ctx, summary); // OSM-04: signals and signs, on the junctions that remain
    applyRestrictions(graph, ctx, summary); // OSM-09: banned turns, on the junctions that remain
    simplifyGeometry(graph, ctx, summary, options); // OSM-03: bend points last, it only drops points
    applyStops(graph, ctx, summary); // OSM-08: bus stops and taxi ranks, measured along the final roads
    finish(graph, ctx, summary, options);
    return { graph, summary };
}
