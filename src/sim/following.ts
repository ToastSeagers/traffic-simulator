import type { Edge } from './graph';
import type { LightState } from './types';
import type { Vehicle } from './vehicle';

/**
 * The vehicles on one road, kept in order without sorting (CORE-05, design sim-core.md section
 * 12). A road has one lane and nobody overtakes, so the order a vehicle joins in is the order it
 * keeps: `first` is the front-most (largest progress), `last` the one nearest the start of the
 * road. Each vehicle points at the next one ahead (`ahead`) and the next one behind (`behind`).
 */
export interface EdgeOccupancy {
    first: Vehicle | null;
    last: Vehicle | null;
    count: number;
}

export function createOccupancy(): EdgeOccupancy {
    return { first: null, last: null, count: 0 };
}

/** A vehicle joins at the start of the road, as the new `last`. O(1). */
export function occupancyInsertAtStart(occ: EdgeOccupancy, v: Vehicle): void {
    v.ahead = occ.last;
    v.behind = null;
    if (occ.last) occ.last.behind = v;
    else occ.first = v;
    occ.last = v;
    occ.count++;
}

/** A vehicle leaves the road, from any position. O(1). */
export function occupancyRemove(occ: EdgeOccupancy, v: Vehicle): void {
    if (v.ahead) v.ahead.behind = v.behind;
    else occ.first = v.behind;
    if (v.behind) v.behind.ahead = v.ahead;
    else occ.last = v.ahead;
    v.ahead = null;
    v.behind = null;
    occ.count--;
}

/** What the leader search needs to know about the network and the signals. */
export interface FollowingContext {
    /** The vehicles on a road, or undefined when there are none. */
    occupancy(edge: Edge): EdgeOccupancy | undefined;
    /** Length of a road in metres. */
    edgeLength(edge: Edge): number;
    /** A road by id, or undefined when it no longer exists. */
    edgeById(id: string): Edge | undefined;
    /** The signal facing traffic that leaves this road. */
    lightState(edge: Edge, outEdgeId?: string): LightState;
    /** The hardest a vehicle can brake, in m/s squared. */
    maxDecel: number;
}

export interface LeaderResult {
    /** Metres from the front bumper to the leader's rear, or to the obstacle. Infinity for none. */
    gap: number;
    /** m/s of the leader (0 for an obstacle). */
    speed: number;
    /**
     * `vehicle`: a car ahead on this road or a later one. `exit-full`: the next road has no room
     * for this car yet. `red`: a red signal on a later road. `none`: nothing within reach.
     */
    kind: 'vehicle' | 'exit-full' | 'red' | 'none';
}

const NONE: LeaderResult = { gap: Infinity, speed: 0, kind: 'none' };

/**
 * Finds what a vehicle must follow (CORE-05): the vehicle ahead on its own road or, if it is the
 * front-most there, the nearest one along its route on the roads after it, up to `lookAhead`
 * metres. The gap is bumper to bumper. The stop line is the end of the road for now (no setback,
 * CORE-15 adds one). Two obstacles are checked on the way:
 *
 * - `exit-full`: the road after this one has a vehicle whose rear is less than `s0` from its
 *   start, and this vehicle could no longer stop short of the line if that gap closed (its
 *   distance to the line is under its braking distance at `maxDecel` plus `s0`). It is then an
 *   obstacle at the end of its own road. A vehicle with room to stop is not held back: it follows
 *   the vehicle ahead on the next road as the ordinary leader (CORE-16; the old rule made queues
 *   leave a light 2.6 s apart instead of 2.0 s). `routeVehicle`'s `minEntryGap` is the last guard.
 * - `red`: a signal showing red at the end of a later road within reach. (The signal at the end
 *   of the vehicle's own road is the physics loop's job, because of the once-only amber decision.)
 *
 * @param v The vehicle looking ahead.
 * @param ctx Network and signal lookups.
 * @param lookAhead How far to look, in metres.
 */
export function findLeader(v: Vehicle, ctx: FollowingContext, lookAhead: number): LeaderResult {
    if (v.ahead) {
        return {
            gap: v.ahead.progress - v.ahead.length - v.progress,
            speed: v.ahead.speed,
            kind: 'vehicle',
        };
    }
    let dist = ctx.edgeLength(v.edge) - v.progress;
    for (let idx = v.routeIndex + 1; dist < lookAhead; idx++) {
        const edgeId = v.route[idx];
        const edge = edgeId === undefined ? undefined : ctx.edgeById(edgeId);
        if (!edge) break; // the end of the route
        const last = ctx.occupancy(edge)?.last;
        if (last) {
            if (
                idx === v.routeIndex + 1 &&
                last.progress < last.length + v.s0 &&
                dist < (v.speed * v.speed) / (2 * ctx.maxDecel) + v.s0
            ) {
                return { gap: dist, speed: 0, kind: 'exit-full' };
            }
            return { gap: dist + last.progress - last.length, speed: last.speed, kind: 'vehicle' };
        }
        dist += ctx.edgeLength(edge);
        if (ctx.lightState(edge, v.route[idx + 1]) === 'red')
            return { gap: dist, speed: 0, kind: 'red' };
    }
    return NONE;
}
