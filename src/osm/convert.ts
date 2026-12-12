/**
 * Turns an Overpass response into a road graph (docs/design/osm-import.md section 7). Pure: no
 * network, no DOM, no clock, no randomness. The same response and options always give the same graph.
 */
import { Edge, Graph, Node } from '../sim';
import { HIGHWAY_CLASSES } from './config';
import type { HighwayClass } from './config';
import { createProjection } from './context';
import { boxAreaKm2 } from './query';
import {
    highwayClass,
    lanesFor,
    parseDirection,
    roadName,
    speedFor,
    turnLanesFor,
    wayVerdict,
} from './tags';
import type { DirectionWarning, Tags } from './tags';
import { OsmImportError } from './types';
import type {
    ImportContext,
    ImportOptions,
    ImportSummary,
    ImportWarning,
    OverpassNode,
    OverpassRelation,
    OverpassWay,
} from './types';

/** A response that passed validateResponse: de-duplicated, with ways in id order. */
export interface ParsedResponse {
    nodes: Map<number, OverpassNode>;
    ways: OverpassWay[];
    relations: OverpassRelation[];
    /** Bus stops and taxi ranks (nodes, and the centres of mapped areas), in id order. */
    extraNodes: OverpassNode[];
    osmTimestamp: string | null;
}

const FAILURE_REMARK = /error|timed out|out of memory/i;
const EDGE_TOLERANCE = 1e-9; // degrees: a point this close to the box edge counts as on it
const T_EPS = 1e-12;

const isRecord = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function readTags(v: unknown): Tags | undefined {
    if (!isRecord(v)) return undefined;
    const tags: Tags = {};
    for (const key of Object.keys(v)) {
        const value = v[key];
        if (typeof value === 'string') tags[key] = value;
    }
    return tags;
}

function isStop(tags: Tags): boolean {
    return (
        tags.highway === 'bus_stop' ||
        (tags.public_transport === 'platform' && tags.bus === 'yes') ||
        tags.amenity === 'taxi'
    );
}

/**
 * Checks the response and puts it in a fixed order, so the order Overpass printed it in never
 * affects the result. Throws OsmImportError with a message that is safe to show.
 */
export function validateResponse(json: unknown): ParsedResponse {
    if (!isRecord(json) || !Array.isArray(json.elements)) {
        throw new OsmImportError('This is not an OpenStreetMap response.');
    }
    if (typeof json.remark === 'string' && FAILURE_REMARK.test(json.remark)) {
        throw new OsmImportError(
            'OpenStreetMap could not finish this request. Try a smaller area.'
        );
    }
    const nodes = new Map<number, OverpassNode>();
    const ways = new Map<number, OverpassWay>();
    const relations = new Map<number, OverpassRelation>();
    const centres: OverpassNode[] = [];
    const merge = <T extends { tags?: Tags }>(map: Map<number, T>, id: number, item: T): void => {
        const first = map.get(id);
        if (!first) map.set(id, item);
        else if (first.tags === undefined && item.tags !== undefined) first.tags = item.tags;
    };
    for (const el of json.elements) {
        if (!isRecord(el) || !isFiniteNumber(el.id)) continue;
        const tags = readTags(el.tags);
        const centre =
            isRecord(el.center) && isFiniteNumber(el.center.lat) && isFiniteNumber(el.center.lon)
                ? { lat: el.center.lat, lon: el.center.lon }
                : undefined;
        if (el.type === 'node') {
            if (!isFiniteNumber(el.lat) || !isFiniteNumber(el.lon)) continue;
            merge(nodes, el.id, { type: 'node', id: el.id, lat: el.lat, lon: el.lon, tags });
        } else if (el.type === 'way') {
            if (!Array.isArray(el.nodes) || !el.nodes.every(isFiniteNumber)) continue;
            merge(ways, el.id, {
                type: 'way',
                id: el.id,
                nodes: [...el.nodes],
                tags,
                center: centre,
            });
            if (centre && tags && !tags.highway && isStop(tags)) {
                centres.push({ type: 'node', id: el.id, lat: centre.lat, lon: centre.lon, tags });
            }
        } else if (el.type === 'relation') {
            if (!Array.isArray(el.members)) continue;
            const members: OverpassRelation['members'] = [];
            for (const m of el.members as unknown[]) {
                if (!isRecord(m) || !isFiniteNumber(m.ref)) continue;
                if (m.type !== 'node' && m.type !== 'way' && m.type !== 'relation') continue;
                members.push({
                    type: m.type,
                    ref: m.ref,
                    role: typeof m.role === 'string' ? m.role : '',
                });
            }
            merge(relations, el.id, { type: 'relation', id: el.id, members, tags });
            if (centre && tags && isStop(tags)) {
                centres.push({ type: 'node', id: el.id, lat: centre.lat, lon: centre.lon, tags });
            }
        }
    }
    const byId = <T extends { id: number }>(a: T, b: T): number => a.id - b.id;
    const stops = [...nodes.values()].filter((n) => n.tags && isStop(n.tags));
    const osm3s = isRecord(json.osm3s) ? json.osm3s : {};
    return {
        nodes,
        ways: [...ways.values()].sort(byId),
        relations: [...relations.values()].filter((r) => r.tags?.type === 'restriction').sort(byId),
        extraNodes: [...stops, ...centres].sort(byId),
        osmTimestamp:
            typeof osm3s.timestamp_osm_base === 'string' ? osm3s.timestamp_osm_base : null,
    };
}

interface WayInfo {
    id: number;
    tags: Tags;
    highway: HighwayClass;
    dir: 'forward' | 'both';
    /** The node list was reversed (oneway=-1), so the travelling direction is the way's "backward". */
    reversed: boolean;
}

interface Run {
    way: WayInfo;
    points: number[];
    startBoundary: boolean;
    endBoundary: boolean;
}

interface Segment {
    way: WayInfo;
    points: number[];
}

export interface Rect {
    south: number;
    west: number;
    north: number;
    east: number;
}

/** Liang-Barsky: the part of a segment inside the (slightly widened) box, as [t0, t1], or null. */
function clipSegment(
    a: { lat: number; lon: number },
    b: { lat: number; lon: number },
    box: Rect
): [number, number] | null {
    const dx = b.lon - a.lon;
    const dy = b.lat - a.lat;
    let t0 = 0;
    let t1 = 1;
    const checks: Array<[number, number]> = [
        [-dx, a.lon - (box.west - EDGE_TOLERANCE)],
        [dx, box.east + EDGE_TOLERANCE - a.lon],
        [-dy, a.lat - (box.south - EDGE_TOLERANCE)],
        [dy, box.north + EDGE_TOLERANCE - a.lat],
    ];
    for (const [p, q] of checks) {
        if (p === 0) {
            if (q < 0) return null;
        } else {
            const r = q / p;
            if (p < 0) {
                if (r > t1) return null;
                if (r > t0) t0 = r;
            } else {
                if (r < t0) return null;
                if (r < t1) t1 = r;
            }
        }
    }
    if (t1 <= t0 || (t1 - t0) * Math.hypot(dx, dy) < EDGE_TOLERANCE) return null;
    return [t0, t1];
}

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/**
 * Builds the graph (stage OSM-02: clip, junctions, segments, edges, names). Later stages (OSM-03
 * and on) take the returned context and summary; counts that depend on the final graph are filled
 * in by `finish` in index.ts.
 */
export function convertOverpass(
    response: ParsedResponse,
    options: ImportOptions
): { graph: Graph; ctx: ImportContext; summary: ImportSummary } {
    const { box } = options;
    const classes = options.classes;
    const warnings: ImportWarning[] = [];
    const warn = (code: string, message: string): void => {
        if (!warnings.some((w) => w.message === message)) warnings.push({ code, message });
    };
    const summary: ImportSummary = {
        box: { ...box },
        areaKm2: boxAreaKm2(box).areaKm2,
        osmTimestamp: options.source.osmTimestamp ?? response.osmTimestamp,
        ways: {
            received: 0,
            used: 0,
            skipped: {
                wrongClass: 0,
                area: 0,
                serviceKind: 0,
                busOnly: 0,
                private: 0,
                noAccess: 0,
                badGeometry: 0,
                outsideBox: 0,
            },
        },
        nodes: 0,
        edges: 0,
        junctions: 0,
        boundaryNodes: 0,
        deadEnds: 0,
        oneWayEdges: 0,
        twoWayRoads: 0,
        roundabouts: 0,
        duplicatesSplit: 0,
        duplicatesDropped: 0,
        loopsSplit: 0,
        speeds: { fromTag: 0, defaulted: 0, suspect: 0, clamped: 0 },
        lanes: { tagged: 0, oddSplit: 0, multiLane: 0, turnArrows: 0, merges: 0 },
        needsConfirmation: false,
        controls: {
            signals: {
                osm: 0,
                onRoads: 0,
                atJunction: 0,
                snapped: 0,
                ignored: 0,
                ambiguous: 0,
                merged: 0,
                lights: 0,
            },
            stops: {
                osm: 0,
                onRoads: 0,
                stopApproaches: 0,
                giveWayApproaches: 0,
                ignored: 0,
                allWayStops: 0,
            },
        },
        restrictions: {
            found: 0,
            imported: 0,
            bans: 0,
            notForCars: 0,
            notImported: { total: 0, viaWay: 0, unmatched: 0, unsupported: 0 },
        },
        stops: {
            found: { bus: 0, taxi: 0 },
            imported: { bus: 0, taxi: 0, bay: 0 },
            merged: 0,
            skipped: { total: 0, tooFar: 0, tooShort: 0, tooMany: 0 },
        },
        warnings,
    };

    const ctx: ImportContext = {
        projection: createProjection(box),
        osmNodes: new Map(),
        ways: new Map(),
        relations: response.relations,
        extraNodes: response.extraNodes,
        graphNodeOf: new Map(),
        edgePoints: new Map(),
    };
    for (const id of [...response.nodes.keys()].sort((a, b) => a - b)) {
        const n = response.nodes.get(id);
        if (n) ctx.osmNodes.set(id, { lat: n.lat, lon: n.lon, tags: n.tags ?? {} });
    }

    // --- Which ways, and which way they run (7.2, 7.3) ---
    const dirWarnings: Record<DirectionWarning, number> = {
        reversible: 0,
        roundaboutTwoWay: 0,
        unknownOneway: 0,
    };
    const infos: Array<{ info: WayInfo; nodes: number[]; original: OverpassWay }> = [];
    for (const way of response.ways) {
        const tags = way.tags ?? {};
        if (tags.highway === undefined) continue; // not a road (a mapped taxi area, for example)
        summary.ways.received++;
        const verdict = wayVerdict(tags, classes);
        if (verdict !== 'use') {
            summary.ways.skipped[verdict]++;
            continue;
        }
        const highway = highwayClass(tags);
        const nodes = way.nodes.filter((id, i) => i === 0 || id !== way.nodes[i - 1]);
        if (!highway || nodes.length < 2 || !nodes.every((id) => ctx.osmNodes.has(id))) {
            summary.ways.skipped.badGeometry++;
            continue;
        }
        const { dir, warn: dirWarn } = parseDirection(tags);
        if (dirWarn) dirWarnings[dirWarn]++;
        const reversed = dir === 'backward';
        infos.push({
            info: { id: way.id, tags, highway, dir: dir === 'both' ? 'both' : 'forward', reversed },
            nodes: reversed ? [...nodes].reverse() : nodes,
            original: way,
        });
    }
    if (dirWarnings.reversible > 0) {
        warn(
            'reversible',
            `${dirWarnings.reversible} ${plural(dirWarnings.reversible, 'road is', 'roads are')} tagged as reversible one-way in OpenStreetMap and ${plural(dirWarnings.reversible, 'was', 'were')} imported as two-way.`
        );
    }
    if (dirWarnings.roundaboutTwoWay > 0) {
        warn(
            'roundaboutTwoWay',
            `${dirWarnings.roundaboutTwoWay} ${plural(dirWarnings.roundaboutTwoWay, 'roundabout is', 'roundabouts are')} tagged two-way in OpenStreetMap and ${plural(dirWarnings.roundaboutTwoWay, 'was', 'were')} imported as two-way.`
        );
    }
    if (dirWarnings.unknownOneway > 0) {
        warn(
            'unknownOneway',
            `${dirWarnings.unknownOneway} ${plural(dirWarnings.unknownOneway, 'road has', 'roads have')} a one-way tag the importer does not know, so the usual rule for ${plural(dirWarnings.unknownOneway, 'its', 'their')} road type was used.`
        );
    }

    // --- Clipping to the box (7.6) ---
    let nextCut = -1;
    const cut = (
        a: { lat: number; lon: number },
        b: { lat: number; lon: number },
        t: number
    ): number => {
        const lat = Math.min(box.north, Math.max(box.south, a.lat + (b.lat - a.lat) * t));
        const lon = Math.min(box.east, Math.max(box.west, a.lon + (b.lon - a.lon) * t));
        const id = nextCut--;
        ctx.osmNodes.set(id, { lat, lon, tags: {} });
        return id;
    };
    const runs: Run[] = [];
    for (const { info, nodes, original } of infos) {
        const wayRuns: Run[] = [];
        let cur: Run | null = null;
        const close = (endBoundary: boolean): void => {
            if (cur && cur.points.length >= 2 && cur.points.some((p) => p !== cur?.points[0])) {
                cur.endBoundary = endBoundary;
                wayRuns.push(cur);
            }
            cur = null;
        };
        for (let i = 0; i + 1 < nodes.length; i++) {
            const a = ctx.osmNodes.get(nodes[i]);
            const b = ctx.osmNodes.get(nodes[i + 1]);
            if (!a || !b) continue;
            const clip = clipSegment(a, b, box);
            if (!clip) {
                close(true);
                continue;
            }
            const [t0, t1] = clip;
            if (t0 > T_EPS && cur) close(true);
            if (!cur) {
                cur =
                    t0 <= T_EPS
                        ? {
                              way: info,
                              points: [nodes[i]],
                              startBoundary: i > 0,
                              endBoundary: false,
                          }
                        : {
                              way: info,
                              points: [cut(a, b, t0)],
                              startBoundary: true,
                              endBoundary: false,
                          };
            }
            if (t1 >= 1 - T_EPS) {
                cur.points.push(nodes[i + 1]);
            } else {
                cur.points.push(cut(a, b, t1));
                close(true);
            }
        }
        close(false);
        if (wayRuns.length === 0) {
            summary.ways.skipped.outsideBox++;
            continue;
        }
        summary.ways.used++;
        ctx.ways.set(info.id, original);
        const tags = info.tags;
        if (tags.junction === 'roundabout' || tags.junction === 'circular') summary.roundabouts++;
        runs.push(...wayRuns);
    }
    if (summary.roundabouts > 0) {
        warn(
            'roundabouts',
            'Roundabouts were imported as one-way rings. A road joining a ring gives way as at any junction without a light (the faster, then the straighter road goes first), which usually favours the ring, but the simulator has no roundabout rule of its own, so check each entry.'
        );
    }

    // --- Junctions and segments (7.7) ---
    const boundary = new Set<number>();
    const useCount = new Map<number, number>();
    const junction = new Set<number>();
    for (const run of runs) {
        const seen = new Set<number>();
        for (const id of run.points) {
            if (seen.has(id)) junction.add(id);
            else {
                seen.add(id);
                useCount.set(id, (useCount.get(id) ?? 0) + 1);
            }
        }
        junction.add(run.points[0]);
        junction.add(run.points[run.points.length - 1]);
        if (run.startBoundary) boundary.add(run.points[0]);
        if (run.endBoundary) boundary.add(run.points[run.points.length - 1]);
    }
    for (const [id, n] of useCount) if (n >= 2) junction.add(id);

    const pieces: Segment[] = [];
    for (const run of runs) {
        let start = 0;
        for (let i = 1; i < run.points.length; i++) {
            if (junction.has(run.points[i]) || i === run.points.length - 1) {
                pieces.push({ way: run.way, points: run.points.slice(start, i + 1) });
                start = i;
            }
        }
    }

    const claimed = new Set<string>();
    const segments: Segment[] = [];
    const admit = (seg: Segment): void => {
        const a = seg.points[0];
        const b = seg.points[seg.points.length - 1];
        const twoWay = seg.way.dir === 'both';
        const clash = a === b || claimed.has(`${a}>${b}`) || (twoWay && claimed.has(`${b}>${a}`));
        if (!clash) {
            claimed.add(`${a}>${b}`);
            if (twoWay) claimed.add(`${b}>${a}`);
            segments.push(seg);
            return;
        }
        const interior = seg.points.length - 2;
        if (interior < 1) {
            summary.duplicatesDropped++;
            return;
        }
        const at = 1 + Math.floor((interior - 1) / 2);
        if (a === b) summary.loopsSplit++;
        else summary.duplicatesSplit++;
        junction.add(seg.points[at]);
        admit({ way: seg.way, points: seg.points.slice(0, at + 1) });
        admit({ way: seg.way, points: seg.points.slice(at) });
    };
    for (const piece of pieces) admit(piece);

    // --- Ids, nodes and edges (7.7 items 4 to 6) ---
    const graph = new Graph();
    const nodeOf = new Map<number, Node>();
    const nodeFor = (pointId: number): Node => {
        let node = nodeOf.get(pointId);
        if (!node) {
            const p = ctx.osmNodes.get(pointId);
            node = new Node(`node_${graph.nodeCounter++}`, p?.lat ?? 0, p?.lon ?? 0);
            if (pointId > 0) node.osmIds = [pointId];
            if (boundary.has(pointId)) node.type = 'inflow_outflow';
            nodeOf.set(pointId, node);
            graph.nodes.set(node.id, node);
            ctx.graphNodeOf.set(pointId, node.id);
        }
        return node;
    };
    const suspectNames: string[] = [];
    const oddWays = new Set<number>();
    const makeEdge = (seg: Segment, points: number[], suffix: 'forward' | 'backward'): Edge => {
        const { tags, highway } = seg.way;
        const edge = new Edge(
            `edge_${graph.edgeCounter++}`,
            nodeFor(points[0]),
            nodeFor(points[points.length - 1]),
            60
        );
        const sp = speedFor(tags, highway, suffix, options.area);
        edge.speedLimit = sp.speed;
        edge.speedSource = sp.source;
        if (sp.source === 'tag') summary.speeds.fromTag++;
        else summary.speeds.defaulted++;
        if (sp.clamped) summary.speeds.clamped++;
        const name = roadName(tags);
        if (sp.suspect !== null) {
            summary.speeds.suspect++;
            const label = name ?? 'An unnamed road';
            if (!suspectNames.includes(label)) {
                suspectNames.push(label);
                warn(
                    'speedSuspect',
                    `${label} is tagged ${sp.suspect} km/h in OpenStreetMap, which looks wrong; ${sp.speed} km/h was used. Please check it.`
                );
            }
        }
        const lanes = lanesFor(tags, seg.way.dir, suffix);
        if (lanes.lanes !== undefined) {
            edge.lanes = lanes.lanes;
            summary.lanes.tagged++;
        }
        if (lanes.oddSplit && !oddWays.has(seg.way.id)) {
            oddWays.add(seg.way.id);
            summary.lanes.oddSplit++;
        }
        const turn = turnLanesFor(tags, seg.way.dir, suffix);
        if (turn !== undefined) edge.turnLanes = turn;
        if (name !== null) edge.name = name;
        edge.highway = highway;
        edge.osmWayIds = [seg.way.id];
        edge.controlPoints = points.slice(1, -1).map((id) => {
            const p = ctx.osmNodes.get(id);
            return { lat: p?.lat ?? 0, lng: p?.lon ?? 0 };
        });
        edge.startNode.edges.push(edge);
        graph.edges.set(edge.id, edge);
        ctx.edgePoints.set(edge.id, points);
        return edge;
    };
    for (const seg of segments) {
        const forwardSuffix = seg.way.reversed ? 'backward' : 'forward';
        const forward = makeEdge(seg, seg.points, forwardSuffix);
        if (seg.way.dir === 'both') {
            const back = makeEdge(seg, [...seg.points].reverse(), 'backward');
            forward.pairedEdgeId = back.id;
            back.pairedEdgeId = forward.id;
        }
    }

    if (summary.speeds.defaulted > 0) {
        warn(
            'speedDefault',
            "Speed limits that were not in OpenStreetMap were guessed. Check the main roads: Cape Town's signed limits are often lower."
        );
    }

    nameNodes(graph, box);
    return { graph, ctx, summary };
}

const rankOf = (highway: HighwayClass | undefined): number =>
    highway === undefined ? HIGHWAY_CLASSES.length : HIGHWAY_CLASSES.indexOf(highway);

/** Names every junction after the roads that meet there, and boundary points after their side (7.7 item 7). */
export function nameNodes(graph: Graph, box: Rect): void {
    const touching = new Map<string, Edge[]>();
    for (const edge of graph.edges.values()) {
        for (const node of [edge.startNode, edge.endNode]) {
            const list = touching.get(node.id) ?? [];
            list.push(edge);
            touching.set(node.id, list);
        }
    }
    for (const node of graph.nodes.values()) {
        const edges = touching.get(node.id) ?? [];
        const best = new Map<string, number>();
        for (const e of edges) {
            if (e.name === undefined) continue;
            const rank = rankOf(e.highway);
            best.set(e.name, Math.min(best.get(e.name) ?? Infinity, rank));
        }
        const names = [...best.entries()]
            .sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
            .map(([name]) => name);
        if (node.type === 'inflow_outflow') {
            const sides: Array<[string, number]> = [
                ['north', Math.abs(node.lat - box.north)],
                ['south', Math.abs(node.lat - box.south)],
                ['east', Math.abs(node.lng - box.east)],
                ['west', Math.abs(node.lng - box.west)],
            ];
            let side = sides[0];
            for (const s of sides) if (s[1] < side[1]) side = s;
            node.name = `${names[0] ?? 'Unnamed road'} (${side[0]} edge)`;
        } else if (names.length > 0) {
            node.name = names.slice(0, 3).join(' / ');
        }
    }
}
