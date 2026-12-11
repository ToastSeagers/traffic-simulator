/**
 * Pure maths for drawing the network to scale: how many pixels a metre is at a zoom level, how
 * big a car and a road are, and where the two directions of a two-way road are drawn (side by
 * side, each on the left of its own direction of travel, as South Africa drives), with its lanes
 * (ADV-01). No DOM and no map, so it can be tested. Where a lane sits beside the road's line comes
 * from `laneOffsetMetres` in the simulation core, so drawing and driving cannot disagree.
 */
import { LANE_WIDTH_METRES, laneOffsetMetres } from '../../sim';
import type { Pixel } from './curveGeometry';

/** Metres per pixel on a 256 px tile map at the equator, zoom 0. */
const EQUATOR_METRES_PER_PIXEL = 156543.03392;

/** A driving lane, in metres (the simulation core's value). */
export const LANE_WIDTH_M = LANE_WIDTH_METRES;
/** A car's width, in metres: the default. Each vehicle type has its own (vehicleTypes.ts). */
export const CAR_WIDTH_M = 1.8;

/** Cars never draw smaller than this, so they stay visible when zoomed out. */
export const MIN_CAR_LENGTH_PX = 5;
export const MIN_CAR_WIDTH_PX = 3;
/** A road line is never thinner than this. */
export const MIN_ROAD_WIDTH_PX = 4;
/** Each direction of a two-way road is never drawn closer to the middle than this. */
export const MIN_LANE_OFFSET_PX = 3;
/** Each lane of a road with several lanes is never drawn narrower than this. */
export const MIN_LANE_PX = 3;
/** Lane dividers are only drawn when lanes are at least this wide, so a zoomed-out map stays clear. */
export const MIN_DIVIDER_LANE_PX = 6;
/** Longest a corner's mitre may grow, as a multiple of the offset, so sharp bends do not spike. */
export const MAX_MITRE = 2;

/** Ground metres covered by one screen pixel at a latitude and zoom level. */
export function metresPerPixel(lat: number, zoom: number): number {
    return (EQUATOR_METRES_PER_PIXEL * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
}

/** Screen pixels in one ground metre. */
export function pixelsPerMetre(lat: number, zoom: number): number {
    return 1 / metresPerPixel(lat, zoom);
}

/**
 * The size a vehicle is drawn at: to scale, but never below the minimum. The width is the
 * vehicle's own (a bus is wider than a car); it defaults to a car's.
 */
export function carSizePx(
    lengthMetres: number,
    ppm: number,
    widthMetres: number = CAR_WIDTH_M
): { length: number; width: number } {
    return {
        length: Math.max(MIN_CAR_LENGTH_PX, lengthMetres * ppm),
        width: Math.max(MIN_CAR_WIDTH_PX, widthMetres * ppm),
    };
}

/**
 * How a road is drawn: how far the middle of its band sits to the left of the road's line, how
 * thick the band is, and how wide one lane is, in pixels. A one-lane road is as before UX-04's
 * offset: one-way on the middle with a full lane's width, each direction of a two-way road half a
 * lane out. A road with several lanes (ADV-01) is `lanes` lanes wide, on its own side of a two-way
 * road (a pixel from the middle) or centred on a one-way road.
 */
export function roadStyle(
    ppm: number,
    twoWay: boolean,
    lanes: number = 1
): { offset: number; width: number; lanePx: number } {
    const lane = LANE_WIDTH_M * ppm;
    if (lanes > 1) {
        const lanePx = Math.max(MIN_LANE_PX, lane);
        const width = lanes * lanePx;
        return { offset: twoWay ? width / 2 + 0.5 : 0, width, lanePx };
    }
    if (!twoWay) return { offset: 0, width: Math.max(MIN_ROAD_WIDTH_PX, lane), lanePx: lane };
    const offset = Math.max(MIN_LANE_OFFSET_PX, lane / 2);
    // The two lines sit side by side: leave a pixel between them rather than overlap.
    return { offset, width: Math.max(2, Math.min(lane, 2 * offset - 1)), lanePx: lane };
}

/**
 * Pixels to the left of the road's line of the centre of one lane (lane 0 is the kerb lane, the
 * furthest left). On a one-lane road this is `roadStyle(...).offset`, where cars have always been
 * drawn.
 */
export function laneCentrePx(ppm: number, twoWay: boolean, lanes: number, lane: number): number {
    if (lanes <= 1) return roadStyle(ppm, twoWay).offset;
    const lanePx = Math.max(MIN_LANE_PX, LANE_WIDTH_M * ppm);
    return (twoWay ? 0.5 : 0) + laneOffsetMetres(lane, lanes, twoWay, lanePx);
}

/**
 * Pixels to the left of the road's line of the lines between the lanes, from the kerb side in
 * (none for one lane, or when lanes are too narrow on screen to show them).
 */
export function laneDividersPx(ppm: number, twoWay: boolean, lanes: number): number[] {
    if (lanes <= 1) return [];
    const { offset, lanePx } = roadStyle(ppm, twoWay, lanes);
    if (lanePx < MIN_DIVIDER_LANE_PX) return [];
    const out: number[] = [];
    for (let i = 1; i < lanes; i++) out.push(offset + (lanes / 2 - i) * lanePx);
    return out;
}

/** The left-hand normal of a screen direction (y points down): going north gives west. */
export function leftNormal(dx: number, dy: number): Pixel {
    const length = Math.hypot(dx, dy);
    if (length === 0) return { x: 0, y: 0 };
    return { x: dy / length, y: -dx / length };
}

/** Moves a point `distance` pixels to the left of a heading (radians anticlockwise from east). */
export function offsetLeftOfHeading(at: Pixel, heading: number, distance: number): Pixel {
    // Screen direction is (cos h, -sin h), so its left normal is (-sin h, -cos h).
    return { x: at.x - Math.sin(heading) * distance, y: at.y - Math.cos(heading) * distance };
}

/**
 * Shifts a pixel path `distance` pixels to the left of its direction of travel. Each vertex moves
 * along the mitre of its two segments (the average of their normals), stretched so the line stays
 * `distance` from both, with the stretch clamped to MAX_MITRE. The result has the same number of
 * points, so segment i of the result matches segment i of the input.
 */
export function offsetPath(path: readonly Pixel[], distance: number): Pixel[] {
    if (distance === 0 || path.length < 2) return path.map((p) => ({ x: p.x, y: p.y }));

    // The normal of each segment; a zero-length segment borrows from its neighbour.
    const normals: (Pixel | null)[] = [];
    for (let i = 0; i < path.length - 1; i++) {
        const dx = path[i + 1].x - path[i].x;
        const dy = path[i + 1].y - path[i].y;
        normals.push(dx === 0 && dy === 0 ? null : leftNormal(dx, dy));
    }
    const fallback = normals.find((n) => n !== null) ?? { x: 0, y: 0 };
    for (let i = 0; i < normals.length; i++) {
        normals[i] ??= (i > 0 ? normals[i - 1] : null) ?? fallback;
    }
    const segment = (i: number): Pixel => normals[i] ?? fallback;

    return path.map((p, i) => {
        const before = i > 0 ? segment(i - 1) : segment(0);
        const after = i < normals.length ? segment(i) : segment(normals.length - 1);
        let mx = before.x + after.x;
        let my = before.y + after.y;
        const length = Math.hypot(mx, my);
        if (length < 1e-9) {
            // The road doubles back on itself: no sensible mitre, so use the plain normal.
            return { x: p.x + before.x * distance, y: p.y + before.y * distance };
        }
        mx /= length;
        my /= length;
        // cos of the half angle between the two normals: the mitre must be 1 / cos long.
        const cosHalf = mx * before.x + my * before.y;
        const scale = Math.min(MAX_MITRE, 1 / Math.max(cosHalf, 1e-6));
        return { x: p.x + mx * distance * scale, y: p.y + my * distance * scale };
    });
}
