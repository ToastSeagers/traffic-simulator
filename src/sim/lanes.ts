/**
 * Multi-lane roads (ADV-01, design: docs/design/lanes.md). The one place that knows how lanes are
 * numbered, where they sit beside a road's line and which lanes of the next road a lane leads into,
 * so the physics and the renderer cannot disagree. Pure, no DOM.
 *
 * Lane 0 is the kerb (left) lane, numbered towards the centre line: South Africa drives on the
 * left, and slower traffic keeps left.
 */
import type { Edge } from './graph';
import type { Vehicle } from './vehicle';

/**
 * Metres, one lane. The renderer has drawn a 3.5 m lane since UX-04, so one-lane roads look as
 * they did. Nothing in the physics reads a width: it is for drawing only.
 */
export const LANE_WIDTH_METRES = 3.5;

/** The most lanes a road may have in one direction (the editor offers 1 to 4). */
export const MAX_LANES = 4;

/** A lane count read from anywhere, made a whole number from 1 to `MAX_LANES`. */
export function clampLaneCount(n: number): number {
    if (!Number.isFinite(n)) return 1;
    return Math.min(MAX_LANES, Math.max(1, Math.round(n)));
}

/** True for a whole number from 1 to `MAX_LANES`. */
export function isLaneCount(v: unknown): v is number {
    return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_LANES;
}

/**
 * How far the centre of a lane sits to the left of the road's line, in metres (negative: to the
 * right). On a two-way road the line is the centre line and the lanes fill the left side of it,
 * lane 0 at the kerb and the top lane next to the centre line. On a one-way road the lanes are
 * centred on the line, lane 0 still on the left.
 * @param lane The lane, 0 = kerb.
 * @param lanes The lanes of the road in this direction.
 * @param twoWay True when a road runs back between the same two junctions.
 * @param width Metres per lane.
 */
export function laneOffsetMetres(
    lane: number,
    lanes: number,
    twoWay: boolean,
    width: number = LANE_WIDTH_METRES
): number {
    return twoWay ? (lanes - lane - 0.5) * width : ((lanes - 1) / 2 - lane) * width;
}

/**
 * The lanes of the next road that a vehicle in `lane` (of a road with `lanesIn` lanes) may enter,
 * until ADV-03 brings a connection table: `[lo, hi]`, both included.
 *
 * - Same or fewer lanes out: only `min(lane, lanesOut - 1)`, so the lanes past the top lane of the
 *   next road all lead into its top lane (a lane drop on the right).
 * - More lanes out: lane `i` leads into lane `i`, and the top lane in may also use every extra lane.
 */
export function lanesInto(lane: number, lanesIn: number, lanesOut: number): [number, number] {
    return [connectedLane(lane, lanesOut), highestLaneInto(lane, lanesIn, lanesOut)];
}

/** The lowest lane of the next road a lane leads into (the one when there is no choice). */
export function connectedLane(lane: number, lanesOut: number): number {
    return Math.min(lane, lanesOut - 1);
}

/** The highest lane of the next road a lane leads into (`lanesInto` without the array, for the step loop). */
export function highestLaneInto(lane: number, lanesIn: number, lanesOut: number): number {
    return lanesOut > lanesIn && lane >= lanesIn - 1 ? lanesOut - 1 : Math.min(lane, lanesOut - 1);
}

/**
 * The lanes of `edge` a vehicle about to take `nextEdgeId` next may start in: `[lo, hi]`. Every
 * lane until ADV-03 (turn lanes) restricts them.
 */
export function entryLanes(edge: Edge, nextEdgeId: string | undefined): [number, number] {
    void nextEdgeId; // ADV-03: the lanes from which this turn is allowed
    return [0, edge.laneCount - 1];
}

/**
 * The lane this vehicle must be in for its next turn, or null when any lane will do. Always null
 * until ADV-03; ADV-02's mandatory lane change reads it.
 */
export function requiredLane(vehicle: Vehicle): number | null {
    void vehicle;
    return null;
}
