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

/** The points an edge runs through, in order: start node, bend points, end node. */
function edgePoints(edge: Edge): LatLng[] {
    return [edge.startNode, ...edge.controlPoints, edge.endNode];
}

/**
 * Length of an edge along its bend points.
 * @param edge The road segment.
 * @returns Length in metres.
 */
export function computeEdgeLength(edge: Edge): number {
    const points = edgePoints(edge);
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

/** Where each segment of a road ends, and how long it is, measured once (CORE-12). */
interface SegmentTable {
    /** Metres from the start of the road to the end of segment `i`. The last is the whole length. */
    ends: number[];
    /** Metres, the length of segment `i`. */
    lengths: number[];
}

const segmentTables = new WeakMap<Edge, SegmentTable>();

/** Measures the road's segments, and keeps them and its total length (`edge.lengthMetres`) in step. */
function measureEdge(edge: Edge): SegmentTable {
    const points = edgePoints(edge);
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
        length += d; // the same running sum as computeEdgeLength, so the total is identical
        lengths.push(d);
        ends.push(length);
    }
    const table = { ends, lengths };
    segmentTables.set(edge, table);
    edge.lengthMetres = length;
    return table;
}

/**
 * Finds the ground position and heading of a point a distance along an edge. The segment is
 * found by binary search over the cumulative segment lengths, which are measured once per road
 * (they are measured again whenever `edge.lengthMetres` has been cleared, which is how every map
 * edit says the shape changed).
 * @param edge The road segment.
 * @param progress Distance from the start of the edge, in metres.
 * @returns Latitude and longitude in degrees, heading in radians anticlockwise from east.
 */
export function positionAlongEdge(edge: Edge, progress: number): VehiclePosition {
    const points = edgePoints(edge);
    const { ends, lengths } =
        (edge.lengthMetres !== null ? segmentTables.get(edge) : undefined) ?? measureEdge(edge);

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
    const points = edgePoints(edge);
    return bearingRadians(points[0].lat, points[0].lng, points[1].lat, points[1].lng);
}

/** The direction a vehicle faces as it reaches the end of an edge (radians anticlockwise from east). */
export function edgeEndHeading(edge: Edge): number {
    const points = edgePoints(edge);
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
