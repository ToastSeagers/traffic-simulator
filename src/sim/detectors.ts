import type { EdgeOccupancy } from './following';
import type { Edge } from './graph';

/**
 * Vehicle detectors for actuated signals (ADV-06), like the loops cut into a road. A detector
 * covers a short stretch of one lane, `DETECTOR_LENGTH` metres long, centred `distance` metres
 * before the stop line. It is occupied while any part of a vehicle (its front to its rear) is over
 * that stretch. Detectors only read the lane lists the physics keeps; they never change a vehicle.
 */
export const DETECTOR_LENGTH = 4;

/** What one road's detectors see this step, one flag per lane (index = lane, 0 is the kerb lane). */
export interface ApproachDetectors {
    edge: Edge;
    /** The detector at the stop line. */
    stopLine: boolean[];
    /** The detector further back, which sees traffic arriving. */
    advance: boolean[];
}

export function createApproachDetectors(edge: Edge): ApproachDetectors {
    return {
        edge,
        stopLine: new Array<boolean>(edge.laneCount).fill(false),
        advance: new Array<boolean>(edge.laneCount).fill(false),
    };
}

/** True when a vehicle in this lane covers any of the stretch `distance` metres before the line. */
export function laneOccupied(
    occupancy: EdgeOccupancy | undefined,
    edgeLength: number,
    distance: number
): boolean {
    if (!occupancy) return false;
    const lo = edgeLength - distance - DETECTOR_LENGTH / 2;
    const hi = edgeLength - distance + DETECTOR_LENGTH / 2;
    // The lane list runs from the front-most vehicle back; stop once a front is behind the zone.
    for (let v = occupancy.first; v; v = v.behind) {
        if (v.progress < lo) return false;
        if (v.progress - v.length <= hi) return true;
    }
    return false;
}

/** Reads every lane of one road for both detectors. */
export function senseApproach(
    into: ApproachDetectors,
    lanes: readonly EdgeOccupancy[] | undefined,
    edgeLength: number,
    stopLine: number,
    advance: number
): void {
    for (let lane = 0; lane < into.stopLine.length; lane++) {
        const occ = lanes?.[lane];
        into.stopLine[lane] = laneOccupied(occ, edgeLength, stopLine);
        into.advance[lane] = laneOccupied(occ, edgeLength, advance);
    }
}

/**
 * Is any detector on this road occupied? With a lane mask (bit `i` is lane `i`), only the lanes in
 * it count: a phase that serves one lane is not called by a car in another (ADV-03).
 */
export function approachOccupied(d: ApproachDetectors, lanes: number = -1): boolean {
    for (let lane = 0; lane < d.stopLine.length; lane++) {
        if (((lanes >> lane) & 1) === 0) continue;
        if (d.stopLine[lane] || d.advance[lane]) return true;
    }
    return false;
}
