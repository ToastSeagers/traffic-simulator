/**
 * Pure pixel geometry for editing a road's bend points. No DOM and no map, so it can be tested.
 * A road is a list of pixel points: the start node, each bend point, the end node. Segment i
 * runs from points[i] to points[i + 1], and a new bend point on segment i is spliced into the
 * bendPoints array at index i.
 */

export interface Pixel {
    x: number;
    y: number;
}

/** Shortest distance in pixels from point (x, y) to the segment (x1, y1)-(x2, y2). */
export function pointToSegmentDistance(
    x: number,
    y: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number
): number {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSq = dx * dx + dy * dy;
    const t =
        lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / lengthSq));
    return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

/**
 * The index of the segment nearest to a point. It equals the index to splice a new bend point
 * into the road's bendPoints array. Ties go to the earlier segment. Returns 0 for fewer than
 * two points.
 */
export function nearestSegmentIndex(points: readonly Pixel[], target: Pixel): number {
    let best = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < points.length - 1; i++) {
        const d = pointToSegmentDistance(
            target.x,
            target.y,
            points[i].x,
            points[i].y,
            points[i + 1].x,
            points[i + 1].y
        );
        if (d < bestDistance) {
            bestDistance = d;
            best = i;
        }
    }
    return best;
}

/** A "+" handle in the middle of one segment. Dragging it adds a bend point at splice `index`. */
export interface MidpointHandle {
    index: number;
    x: number;
    y: number;
}

/** Segments shorter than this (pixels) get no handle: it would sit on top of its neighbours. */
export const MIN_HANDLE_SEGMENT_PX = 30;

/** The midpoint handles of a road, one per segment that is long enough (at the chord's middle unless `mids` says where). */
export function midpointHandles(
    points: readonly Pixel[],
    minLengthPx: number = MIN_HANDLE_SEGMENT_PX,
    mids?: readonly Pixel[]
): MidpointHandle[] {
    const handles: MidpointHandle[] = [];
    for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        if (Math.hypot(b.x - a.x, b.y - a.y) < minLengthPx) continue;
        // `mids` puts the handle somewhere else (on a curved road, on the curve).
        const at = mids?.[i] ?? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        handles.push({ index: i, x: at.x, y: at.y });
    }
    return handles;
}

/** The handle under a point, nearest first, or null. */
export function handleAt(
    handles: readonly MidpointHandle[],
    target: Pixel,
    radiusPx: number
): MidpointHandle | null {
    let best: MidpointHandle | null = null;
    let bestDistance = radiusPx;
    for (const h of handles) {
        const d = Math.hypot(h.x - target.x, h.y - target.y);
        if (d <= bestDistance) {
            bestDistance = d;
            best = h;
        }
    }
    return best;
}

/** Index of a bend point on the road coming back, which holds the same points in reverse. */
export function pairedBendIndex(count: number, index: number): number {
    return count - 1 - index;
}
