/**
 * Bus stops and taxi ranks (OSM-08). Runs on the finished roads, after OSM-03 has simplified them,
 * and puts each stop on the road it belongs to as an ADV-05 stop (`edge.stops`).
 *
 * What counts as a stop (the query asks for these, `validateResponse` collects them):
 * - `highway=bus_stop` nodes: bus stops.
 * - `public_transport=platform` with `bus=yes` and no `highway=bus_stop`: bus stops too, unless a
 *   `highway=bus_stop` node lies within `STOP_DUPLICATE` metres (the same stop mapped twice).
 * - `amenity=taxi` nodes, and ways and areas (their `out center` point): taxi ranks. Only the formal
 *   ranks are in OpenStreetMap; most informal minibus stops are not, and are added by hand.
 *
 * Snapping: the road whose line is nearest, at most `STOP_SNAP` (25 m) away. We drive on the left,
 * so on a two-way road the stop belongs to the direction that has it on its left (the kerb side).
 * A one-way road takes it from either side. The stop's distance along that road is where the
 * nearest point of the line is, moved into the range ADV-05 allows (clear of the start and of the
 * junction). Stops closer than `MIN_STOP_GAP` on the same road are one stop: the first in order
 * (bus stops before platforms, then by OSM id) is kept and takes a name from the other if it has none.
 *
 * In-lane unless the tags say it is a bay: any `bus_bay` value other than `no` makes a bay (the tag's
 * left/right/both is not used; on the simulator's one kerb side it is just a bay). Dwell, and the
 * chance a vehicle stops, are ADV-05's defaults for the kind.
 */
import { MAX_STOPS_PER_ROAD, MIN_STOP_GAP, defaultDwellMean, sortedStops, stopRange } from '../sim';
import type { Edge, Graph, RoadStop, StopKind } from '../sim';
import {
    cachedEdgeLength,
    distanceAlongEdge,
    edgePath,
    getDistanceInMetres,
    nearestPointOnPath,
} from '../sim';
import type { ImportContext, ImportSummary, OverpassNode } from './types';

/** m. A stop further than this from every imported road is skipped. */
export const STOP_SNAP = 25;
/** m. A bus platform this close to a `highway=bus_stop` node is the same stop. */
export const STOP_DUPLICATE = 25;

interface Candidate {
    id: number;
    lat: number;
    lng: number;
    kind: StopKind;
    /** 0 for the main tag, 1 for a platform that stands in for it. */
    rank: number;
    name?: string;
    bay: boolean;
}

/** The stops in the response, with duplicate platforms folded into the bus stops they repeat. */
function candidates(nodes: OverpassNode[]): Candidate[] {
    const out: Candidate[] = [];
    for (const n of nodes) {
        const tags = n.tags ?? {};
        let kind: StopKind;
        let rank = 0;
        if (tags.highway === 'bus_stop') kind = 'bus';
        else if (tags.amenity === 'taxi') kind = 'taxi';
        else if (tags.public_transport === 'platform' && tags.bus === 'yes') {
            kind = 'bus';
            rank = 1;
        } else continue;
        const name = (tags.name ?? '').trim();
        out.push({
            id: n.id,
            lat: n.lat,
            lng: n.lon,
            kind,
            rank,
            ...(name !== '' ? { name } : {}),
            bay: kind === 'bus' && tags.bus_bay !== undefined && tags.bus_bay !== 'no',
        });
    }
    const real = out.filter((c) => c.kind === 'bus' && c.rank === 0);
    return out
        .filter(
            (c) =>
                c.rank === 0 ||
                !real.some((r) => getDistanceInMetres(c.lat, c.lng, r.lat, r.lng) <= STOP_DUPLICATE)
        )
        .sort((a, b) => a.rank - b.rank || a.id - b.id);
}

/** The nearest road to a point and how far away its line is. Ties go to the first road. */
function nearestRoad(
    graph: Graph,
    lat: number,
    lng: number
): { edge: Edge; distance: number } | null {
    let best: { edge: Edge; distance: number } | null = null;
    for (const edge of graph.edges.values()) {
        const near = nearestPointOnPath(edgePath(edge), lat, lng);
        const distance = getDistanceInMetres(lat, lng, near.lat, near.lng);
        if (best === null || distance < best.distance - 1e-6) best = { edge, distance };
    }
    return best;
}

/** The road back along the same line, if `edge` is half of a two-way road. */
function reverseOf(graph: Graph, edge: Edge): Edge | null {
    const other = edge.pairedEdgeId === null ? undefined : graph.edges.get(edge.pairedEdgeId);
    return other && other.startNode === edge.endNode && other.endNode === edge.startNode
        ? other
        : null;
}

/** Positive when the point is on the left of the direction of travel at its nearest spot on the road. */
function leftness(edge: Edge, lat: number, lng: number): number {
    const path = edgePath(edge);
    const near = nearestPointOnPath(path, lat, lng);
    const a = path[near.index];
    const b = path[near.index + 1] ?? a;
    const scale = Math.cos((lat * Math.PI) / 180);
    const dx = (b.lng - a.lng) * scale;
    const dy = b.lat - a.lat;
    const vx = (lng - near.lng) * scale;
    const vy = lat - near.lat;
    return dx * vy - dy * vx;
}

/** Puts bus stops and taxi ranks on the roads. Fills `summary.stops` and adds a warning if some were left out. */
export function applyStops(graph: Graph, ctx: ImportContext, summary: ImportSummary): void {
    const stats = summary.stops;
    for (const c of candidates(ctx.extraNodes)) {
        stats.found[c.kind]++;
        const road = nearestRoad(graph, c.lat, c.lng);
        if (road === null || road.distance > STOP_SNAP) {
            stats.skipped.tooFar++;
            stats.skipped.total++;
            continue;
        }
        // Driving on the left: the direction that has the stop on its left owns it. Right of this
        // road means the other half of a two-way road owns it; on a one-way road there is no choice.
        let edge = road.edge;
        const back = reverseOf(graph, edge);
        if (back !== null) {
            const here = leftness(edge, c.lat, c.lng);
            const there = leftness(back, c.lat, c.lng);
            if (there > here + 1e-12 || (Math.abs(here - there) <= 1e-12 && back.id < edge.id)) {
                edge = back;
            }
        }
        const length = cachedEdgeLength(edge);
        const range = stopRange(length);
        if (range === null) {
            stats.skipped.tooShort++;
            stats.skipped.total++;
            continue;
        }
        const s =
            Math.round(
                Math.min(range.max, Math.max(range.min, distanceAlongEdge(edge, c.lat, c.lng))) *
                    100
            ) / 100;
        const list = edge.stops ?? [];
        const twin = list.find((x) => Math.abs(x.s - s) < MIN_STOP_GAP);
        if (twin !== undefined) {
            if (twin.name === undefined && c.name !== undefined) twin.name = c.name;
            stats.merged++;
            continue;
        }
        if (list.length >= MAX_STOPS_PER_ROAD) {
            stats.skipped.tooMany++;
            stats.skipped.total++;
            continue;
        }
        const stop: RoadStop = {
            s,
            kind: c.kind,
            dwellMean: defaultDwellMean(c.kind),
            bay: c.bay,
        };
        if (c.name !== undefined) stop.name = c.name;
        edge.stops = sortedStops([...list, stop]);
        stats.imported[c.kind]++;
        if (c.bay) stats.imported.bay++;
    }
    if (stats.skipped.total > 0) {
        const { tooFar, tooShort, tooMany } = stats.skipped;
        const why: string[] = [];
        if (tooFar > 0) why.push(`${tooFar} more than ${STOP_SNAP} m from an imported road`);
        if (tooShort > 0) why.push(`${tooShort} on a road too short for a stop`);
        if (tooMany > 0) why.push(`${tooMany} on a road that already has the most stops allowed`);
        const n = stats.skipped.total;
        summary.warnings.push({
            code: 'stops',
            message: `${n} bus ${n === 1 ? 'stop or taxi rank was' : 'stops or taxi ranks were'} not imported: ${why.join(', ')}. Add them with the Add stop tool if they matter.`,
        });
    }
}
