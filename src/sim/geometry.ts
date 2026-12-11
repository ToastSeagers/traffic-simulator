// Geometry helpers shared by the physics and the traffic lights.

import type { Edge } from './graph';
import type { LatLng } from './types';

/** Where a vehicle is on the ground, and which way it faces (radians anticlockwise from east). */
export interface VehiclePosition {
    lat: number;
    lng: number;
    heading: number;
}

// Haversine formula to calculate distance in metres between two lat/lng points
export function getDistanceInMetres(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
): number {
    const R = 6371e3; // metres
    const φ1 = (lat1 * Math.PI) / 180;
    const φ2 = (lat2 * Math.PI) / 180;
    const Δφ = ((lat2 - lat1) * Math.PI) / 180;
    const Δλ = ((lon2 - lon1) * Math.PI) / 180;

    const a =
        Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
        Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
}

/**
 * Direction from point 1 to point 2 on the ground, in radians, counter-clockwise from
 * east (east = 0, north = PI/2), range (-PI, PI]. This is the convention of
 * docs/design/sim-core.md section 4 (not a compass bearing).
 * One degree of longitude is shorter than one degree of latitude by cos(latitude), so the
 * longitude difference is scaled by the cosine of the mean latitude. Web Mercator is
 * conformal, so this is also the on-screen angle.
 */
export function bearingRadians(lat1: number, lng1: number, lat2: number, lng2: number): number {
    return Math.atan2(lat2 - lat1, (lng2 - lng1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180));
}

/** The points an edge's shape is set by, in order: start node, bend points, end node. */
function controlPolygon(edge: Edge): LatLng[] {
    return [edge.startNode, ...edge.controlPoints, edge.endNode];
}

/** Distance between samples along a curved road, metres (UX-15). */
export const PATH_SAMPLE_SPACING_METRES = 2.5;
/**
 * How far a sampled curve may stray from the polygon through the bend points: a fraction of the
 * shortest leg around the segment, but never less than a floor of a few metres. A long, gentle
 * bend rounds off by tens of metres at most; a short, tight one by little. Past it the spline is
 * swinging wide, so the segment is retried with less tension and then drawn straight.
 */
export const PATH_STRAY_FRACTION = 0.2;
export const PATH_STRAY_FLOOR_METRES = 5;
/**
 * How far a curve may go past the outer side of a bend (outside the lines of the two legs that
 * meet there): a fraction of the shorter of those legs, at least a floor in metres. A smooth
 * curve through a bend point has to swing a little outside the corner, so some is allowed; a
 * sharp bend on long legs would swing far, and is retried with less tension and then drawn straight.
 */
export const PATH_OVERSHOOT_FRACTION = 0.1;
export const PATH_OVERSHOOT_FLOOR_METRES = 1;
/** Most samples one segment gets, so a very long segment cannot make a huge table. */
const MAX_SAMPLES_PER_SEGMENT = 400;
const METRES_PER_DEGREE = 111_320;
/** How far the neighbouring points are pulled in on each try (1 is the plain spline). */
const TENSION_PULLS = [1, 0.5, 0.25];

/** Planar working coordinates: east scaled by cos(latitude), so one unit is one degree of latitude. */
interface Flat {
    x: number;
    y: number;
}

/** One point of a centripetal Catmull-Rom spline (Barry and Goldman's pyramid), `t` in [t1, t2]. */
function catmullRom(p0: Flat, p1: Flat, p2: Flat, p3: Flat, u: number): Flat {
    // Knots grow with the square root of the chord (alpha 0.5, "centripetal"): no loops or cusps.
    const knot = (a: Flat, b: Flat): number =>
        Math.max(Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)), 1e-9);
    const t0 = 0;
    const t1 = t0 + knot(p0, p1);
    const t2 = t1 + knot(p1, p2);
    const t3 = t2 + knot(p2, p3);
    const t = t1 + (t2 - t1) * u;
    const mix = (a: Flat, b: Flat, ta: number, tb: number): Flat => {
        const w = (t - ta) / (tb - ta);
        return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w };
    };
    const a1 = mix(p0, p1, t0, t1);
    const a2 = mix(p1, p2, t1, t2);
    const a3 = mix(p2, p3, t2, t3);
    const b1 = mix(a1, a2, t0, t2);
    const b2 = mix(a2, a3, t1, t3);
    return mix(b1, b2, t1, t2);
}

/** Distance in degrees-of-latitude units from a point to a segment. */
function flatDistanceToSegment(p: Flat, a: Flat, b: Flat): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSq = dx * dx + dy * dy;
    const t =
        lengthSq === 0
            ? 0
            : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * The road as a polyline: a centripetal Catmull-Rom spline through the start node, the bend
 * points and the end node, sampled about every 2.5 m. It passes through every bend point and
 * both nodes exactly (those are the saved data, the file does not change). A road with no bend
 * points is the two nodes, a straight line, as it always was.
 * @returns the points and, for each point of the control polygon, its index in the points.
 */
function samplePath(edge: Edge): { points: LatLng[]; controlIndex: number[] } {
    const poly = controlPolygon(edge);
    if (poly.length === 2) return { points: poly, controlIndex: [0, 1] };

    const cosLat = Math.cos((poly[0].lat * Math.PI) / 180);
    const flat: Flat[] = poly.map((p) => ({ x: p.lng * cosLat, y: p.lat }));
    const at = (i: number): Flat => {
        if (i < 0) return { x: 2 * flat[0].x - flat[1].x, y: 2 * flat[0].y - flat[1].y };
        if (i >= flat.length) {
            const n = flat.length;
            return { x: 2 * flat[n - 1].x - flat[n - 2].x, y: 2 * flat[n - 1].y - flat[n - 2].y };
        }
        return flat[i];
    };
    const floor = PATH_STRAY_FLOOR_METRES / METRES_PER_DEGREE;
    const overshootFloor = PATH_OVERSHOOT_FLOOR_METRES / METRES_PER_DEGREE;
    const legLength = (j: number): number =>
        j < 0 || j >= flat.length - 1
            ? Infinity
            : Math.hypot(flat[j + 1].x - flat[j].x, flat[j + 1].y - flat[j].y);
    const cross = (a: Flat, b: Flat, c: Flat): number =>
        (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    /** Which way the road turns at bend point `j` (+1 left, -1 right, 0 none). */
    const turn = (j: number): number =>
        j < 1 || j > flat.length - 2 ? 0 : Math.sign(cross(flat[j - 1], flat[j], flat[j + 1]));

    const points: LatLng[] = [poly[0]];
    const controlIndex: number[] = [0];
    for (let i = 0; i < poly.length - 1; i++) {
        const chord = getDistanceInMetres(
            poly[i].lat,
            poly[i].lng,
            poly[i + 1].lat,
            poly[i + 1].lng
        );
        const n = Math.min(MAX_SAMPLES_PER_SEGMENT, Math.ceil(chord / PATH_SAMPLE_SPACING_METRES));
        const strayLimit = Math.max(
            floor,
            PATH_STRAY_FRACTION * Math.min(legLength(i - 1), legLength(i), legLength(i + 1))
        );
        // Try the spline as it comes; if it swings too wide, pull the neighbouring points in
        // (a lower tension) and try again; if it still does, this segment is a straight line.
        let inner: LatLng[] = [];
        for (const pull of TENSION_PULLS) {
            const p1 = at(i);
            const p2 = at(i + 1);
            const before = at(i - 1);
            const after = at(i + 2);
            const p0 = { x: p1.x + (before.x - p1.x) * pull, y: p1.y + (before.y - p1.y) * pull };
            const p3 = { x: p2.x + (after.x - p2.x) * pull, y: p2.y + (after.y - p2.y) * pull };
            const tried: LatLng[] = [];
            let wild = false;
            for (let k = 1; k < n && !wild; k++) {
                const f = catmullRom(p0, p1, p2, p3, k / n);
                // How far from the control polygon (this segment and its two neighbours)?
                let stray = Infinity;
                for (let j = Math.max(0, i - 1); j <= Math.min(flat.length - 2, i + 1); j++) {
                    stray = Math.min(stray, flatDistanceToSegment(f, flat[j], flat[j + 1]));
                }
                if (stray > strayLimit) wild = true;
                // No bulge outside a bend: near each end of the segment, stay on the inner side
                // (the side the road turns towards) of the line of each leg at that bend point.
                const near = k / n >= 0.5 ? i + 1 : i;
                const sign = turn(near);
                if (sign !== 0) {
                    const own = -sign * cross(flat[i], flat[i + 1], f);
                    const beyond =
                        near === i + 1
                            ? -sign * cross(flat[i + 1], flat[i + 2], f)
                            : -sign * cross(flat[i - 1], flat[i], f);
                    const other = legLength(near === i + 1 ? i + 1 : i - 1);
                    const allowed = Math.max(
                        overshootFloor,
                        PATH_OVERSHOOT_FRACTION * Math.min(legLength(i), other)
                    );
                    if (own > allowed * legLength(i) || beyond > allowed * other) wild = true;
                }
                tried.push({ lat: f.y, lng: f.x / cosLat });
            }
            if (!wild) {
                inner = tried;
                break;
            }
        }
        points.push(...inner);
        points.push(poly[i + 1]);
        controlIndex.push(points.length - 1);
    }
    return { points, controlIndex };
}

/** A road's sampled path with its cumulative lengths, measured once (CORE-12, UX-15). */
interface PathTable {
    points: LatLng[];
    /** Index in `points` of each point of the control polygon (start node, bend points, end node). */
    controlIndex: number[];
    /** Metres from the start of the road to the end of segment `i`. The last is the whole length. */
    ends: number[];
    /** Metres, the length of segment `i`. */
    lengths: number[];
}

const pathTables = new WeakMap<Edge, PathTable>();

/** Samples the road and measures it, and keeps the table and the total length (`edge.lengthMetres`) in step. */
function measureEdge(edge: Edge): PathTable {
    const { points, controlIndex } = samplePath(edge);
    const ends: number[] = [];
    const lengths: number[] = [];
    let length = 0;
    for (let i = 0; i < points.length - 1; i++) {
        const d = getDistanceInMetres(
            points[i].lat,
            points[i].lng,
            points[i + 1].lat,
            points[i + 1].lng
        );
        length += d; // a road with no bend points is one segment: the same sum as ever
        lengths.push(d);
        ends.push(length);
    }
    const table = { points, controlIndex, ends, lengths };
    pathTables.set(edge, table);
    edge.lengthMetres = length;
    return table;
}

/** The table, measured again whenever `edge.lengthMetres` has been cleared (how every map edit says the shape changed). */
function tableOf(edge: Edge): PathTable {
    return (edge.lengthMetres !== null ? pathTables.get(edge) : undefined) ?? measureEdge(edge);
}

/**
 * The road as drawn and driven (UX-15): a polyline in lat/lng sampled from a smooth curve through
 * the bend points. Drawing, picking, vehicle positions, the road's length and its headings all
 * read this one path. Cached with the road's length, so it is rebuilt when a bend point or a node
 * moves (the edit clears `edge.lengthMetres`). Do not change the returned array.
 */
export function edgePath(edge: Edge): readonly LatLng[] {
    return tableOf(edge).points;
}

/** For each point of the road's control polygon (start node, bend points, end node), its index in `edgePath`. */
export function edgeControlIndices(edge: Edge): readonly number[] {
    return tableOf(edge).controlIndex;
}

/** Which control segment (the one a new bend point would be spliced into) a segment of `edgePath` belongs to. */
export function controlSegmentOfPath(edge: Edge, pathSegment: number): number {
    const idx = tableOf(edge).controlIndex;
    let seg = 0;
    while (seg < idx.length - 2 && idx[seg + 1] <= pathSegment) seg++;
    return seg;
}

/** The point half way (by length) along one control segment of the road, on the drawn curve. */
export function controlSegmentMidpoint(edge: Edge, segment: number): LatLng {
    const { points, controlIndex, ends } = tableOf(edge);
    const from = controlIndex[segment];
    const to = controlIndex[segment + 1];
    const startAt = from === 0 ? 0 : ends[from - 1];
    const target = (startAt + ends[to - 1]) / 2;
    for (let i = from; i < to; i++) {
        if (target <= ends[i]) {
            const before = i === 0 ? 0 : ends[i - 1];
            const len = ends[i] - before;
            const r = len === 0 ? 0 : (target - before) / len;
            return {
                lat: points[i].lat + (points[i + 1].lat - points[i].lat) * r,
                lng: points[i].lng + (points[i + 1].lng - points[i].lng) * r,
            };
        }
    }
    return { lat: points[to].lat, lng: points[to].lng };
}

/** Metres from the start of the road to a point of its control polygon (0 is the start node). */
export function controlPointDistance(edge: Edge, index: number): number {
    const { controlIndex, ends } = tableOf(edge);
    const at = controlIndex[index];
    return at === 0 ? 0 : ends[at - 1];
}

/** Metres from the start of the road to the point of it nearest `lat`, `lng` (where a click on the road lands). */
export function distanceAlongEdge(edge: Edge, lat: number, lng: number): number {
    const { points, ends, lengths } = tableOf(edge);
    const near = nearestPointOnPath(points, lat, lng);
    const before = near.index === 0 ? 0 : ends[near.index - 1];
    const a = points[near.index];
    return (
        before +
        Math.min(lengths[near.index], getDistanceInMetres(a.lat, a.lng, near.lat, near.lng))
    );
}

/**
 * Length of an edge along its path (the smooth curve through its bend points).
 * @param edge The road segment.
 * @returns Length in metres.
 */
export function computeEdgeLength(edge: Edge): number {
    const { points } = samplePath(edge);
    let length = 0;
    for (let i = 0; i < points.length - 1; i++) {
        length += getDistanceInMetres(
            points[i].lat,
            points[i].lng,
            points[i + 1].lat,
            points[i + 1].lng
        );
    }
    return length;
}

/**
 * Finds the ground position and heading of a point a distance along an edge. The segment is
 * found by binary search over the cumulative segment lengths of the sampled path, measured once
 * per road.
 * @param edge The road segment.
 * @param progress Distance from the start of the edge, in metres.
 * @returns Latitude and longitude in degrees, heading in radians anticlockwise from east.
 */
export function positionAlongEdge(edge: Edge, progress: number): VehiclePosition {
    const { points, ends, lengths } = tableOf(edge);

    // The first segment whose end is at or beyond `progress`.
    let lo = 0;
    let hi = ends.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (progress <= ends[mid]) hi = mid;
        else lo = mid + 1;
    }
    if (lo < ends.length) {
        const p1 = points[lo];
        const p2 = points[lo + 1];
        const segDist = lengths[lo];
        const ratio = segDist === 0 ? 0 : (progress - (lo === 0 ? 0 : ends[lo - 1])) / segDist;
        return {
            lat: p1.lat + (p2.lat - p1.lat) * ratio,
            lng: p1.lng + (p2.lng - p1.lng) * ratio,
            heading: bearingRadians(p1.lat, p1.lng, p2.lat, p2.lng),
        };
    }

    // Off the end (shouldn't happen often if we handle routing correctly)
    const lastP = points[points.length - 1];
    const prevP = points[points.length - 2];
    return {
        lat: lastP.lat,
        lng: lastP.lng,
        heading: bearingRadians(prevP.lat, prevP.lng, lastP.lat, lastP.lng),
    };
}

/** Length of an edge in metres, cached on the edge (dropped with it when the road changes). */
export function cachedEdgeLength(edge: Edge): number {
    if (edge.lengthMetres === null) measureEdge(edge);
    return edge.lengthMetres as number;
}

/** The direction a vehicle faces as it leaves the start of an edge (radians anticlockwise from east). */
export function edgeStartHeading(edge: Edge): number {
    const points = edgePath(edge);
    return bearingRadians(points[0].lat, points[0].lng, points[1].lat, points[1].lng);
}

/** The direction a vehicle faces as it reaches the end of an edge (radians anticlockwise from east). */
export function edgeEndHeading(edge: Edge): number {
    const points = edgePath(edge);
    const a = points[points.length - 2];
    const b = points[points.length - 1];
    return bearingRadians(a.lat, a.lng, b.lat, b.lng);
}

/** The point on a path nearest to a spot, and which segment of the path it lies on. */
export interface NearestOnPath {
    /** Segment number: the point lies between `points[index]` and `points[index + 1]`. */
    index: number;
    lat: number;
    lng: number;
}

/**
 * The point on a path (a list of points joined by straight lines) that is nearest to a spot.
 * Over the length of a road a degree of longitude is shorter than a degree of latitude by the
 * cosine of the latitude, so the longitude difference is scaled by it before measuring.
 * @param points The path, at least two points.
 * @param lat Latitude of the spot, degrees.
 * @param lng Longitude of the spot, degrees.
 * @returns The nearest point (degrees) and its segment number; ties go to the earlier segment.
 */
export function nearestPointOnPath(
    points: readonly LatLng[],
    lat: number,
    lng: number
): NearestOnPath {
    const scale = Math.cos((lat * Math.PI) / 180);
    let best: NearestOnPath = { index: 0, lat: points[0].lat, lng: points[0].lng };
    let bestDistance = Infinity;
    for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        const dx = (b.lng - a.lng) * scale;
        const dy = b.lat - a.lat;
        const lengthSq = dx * dx + dy * dy;
        const t =
            lengthSq === 0
                ? 0
                : Math.max(
                      0,
                      Math.min(1, ((lng - a.lng) * scale * dx + (lat - a.lat) * dy) / lengthSq)
                  );
        const pLat = a.lat + t * (b.lat - a.lat);
        const pLng = a.lng + t * (b.lng - a.lng);
        const distance = Math.hypot((lng - pLng) * scale, lat - pLat);
        if (distance < bestDistance) {
            bestDistance = distance;
            best = { index: i, lat: pLat, lng: pLng };
        }
    }
    return best;
}
