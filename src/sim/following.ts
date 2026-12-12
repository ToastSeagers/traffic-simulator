import type { Edge } from './graph';
import { calculateIDM } from './idm';
import { connectedLane } from './lanes';
import type { MergeJoin } from './merges';
import type { LightState } from './types';
import type { Vehicle } from './vehicle';

/**
 * The vehicles in one lane of one road, kept in order without sorting (CORE-05, design
 * sim-core.md section 12; one list per lane since ADV-01). Nobody overtakes or changes lane, so
 * the order a vehicle joins in is the order it keeps: `first` is the front-most (largest
 * progress), `last` the one nearest the start of the road. Each vehicle points at the next one
 * ahead (`ahead`) and the next one behind (`behind`) in its lane.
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

/**
 * A vehicle joins a lane in the middle (a lane change, ADV-02), at its place by `progress`: just
 * behind the first vehicle that is ahead of it. O(n) in the lane, and only at a change.
 */
export function occupancyInsertByProgress(occ: EdgeOccupancy, v: Vehicle): void {
    let ahead = occ.last;
    while (ahead !== null && ahead.progress < v.progress) ahead = ahead.ahead;
    // `ahead` is the nearest vehicle at or past v (or null: v is the front-most).
    v.ahead = ahead;
    v.behind = ahead === null ? occ.first : ahead.behind;
    if (ahead === null) occ.first = v;
    else ahead.behind = v;
    if (v.behind === null) occ.last = v;
    else v.behind.ahead = v;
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
    /** The vehicles on a road, one list per lane (index = lane), or undefined when there are none. */
    occupancy(edge: Edge): readonly EdgeOccupancy[] | undefined;
    /**
     * The lane of `next` (the road after its own) that this vehicle will enter (ADV-01, lanes.ts):
     * the connected lane, or the emptiest where it has a choice.
     */
    entryLane(v: Vehicle, next: Edge, lane?: number): number;
    /**
     * Vehicles in the middle of a lane change (ADV-02). Each is in the list of its target lane
     * and still counts in `laneFrom`, so a follower there must look for it here.
     */
    changing: readonly Vehicle[];
    /** The vehicle nearest the start of `lane` of `edge`, one changing out of it included (ADV-02). */
    rearInLane(edge: Edge, lane: number): Vehicle | null;
    /** Length of a road in metres. */
    edgeLength(edge: Edge): number;
    /** A road by id, or undefined when it no longer exists. */
    edgeById(id: string): Edge | undefined;
    /** The signal facing traffic that leaves this road, for a lane of it when given (ADV-03). */
    lightState(edge: Edge, outEdgeId?: string, lane?: number): LightState;
    /** The hardest a vehicle can brake, in m/s squared. */
    maxDecel: number;
    /**
     * m. Where lanes merge (ADV-01), a vehicle in another lane counts with its full gap only this
     * close to the line; further back the gap is taken as longer by the extra distance.
     */
    zipZone: number;
    /**
     * The merge a road leads into (ADV-09, merges.ts), where its lanes sit among the lanes that
     * arrive side by side; undefined for a road that does not end at a marked merge.
     */
    join(edge: Edge): MergeJoin | undefined;
    /**
     * The lanes of `next` that lane `lane` of `edge` leads into, `[lo, hi]` (lanes.ts `laneSpan`:
     * `lanesInto` except at a marked merge, a kerb-side lane drop or a split after a merge).
     */
    span(edge: Edge, lane: number, next: Edge): [number, number];
    /** Is `edge` a road whose lanes lead on by `laneSpan` rather than `lanesInto` (ADV-09)? */
    special(edge: Edge): boolean;
    /**
     * Does lane `lane` of `edge` serve the road out `next`? False only at a split after a merge
     * (ADV-09) for a lane its arrows do not let make that movement: a car standing there waits to
     * change lane and is nobody's zip leader.
     */
    serves(edge: Edge, lane: number, next: Edge): boolean;
    /**
     * The vehicle still on a road before `edge` that will next enter lane `lane` of it, nearest the
     * joint, with how far its front is short of the start of `edge` in metres (ADV-10, every joint
     * since BUG-31). Null when there is none within `within` metres of the joint, or `edge` has
     * one lane.
     */
    followerBefore(
        edge: Edge,
        lane: number,
        within: number
    ): { vehicle: Vehicle; back: number } | null;
}

export interface LeaderResult {
    /** Metres from the front bumper to the leader's rear, or to the obstacle. Infinity for none. */
    gap: number;
    /** m/s of the leader (0 for an obstacle). */
    speed: number;
    /**
     * `vehicle`: a car ahead in this lane or on a later road. `merge`: a car ahead in another lane
     * of this road that leads into the same lane of the next road (ADV-01). `exit-full`: the next
     * road has no room for this car yet. `red`: a red signal on a later road. `none`: nothing within
     * reach.
     */
    kind: 'vehicle' | 'merge' | 'exit-full' | 'red' | 'none';
    /** The vehicle followed, for `vehicle` and `merge`; null for an obstacle or nothing. */
    vehicle: Vehicle | null;
}

/** m. The smallest gap handed to IDM (the same floor the step loop uses). */
const MIN_GAP = 0.01;

const NONE: LeaderResult = { gap: Infinity, speed: 0, kind: 'none', vehicle: null };

/**
 * Finds what a vehicle must follow (CORE-05): the vehicle ahead in its own lane or, if it is the
 * front-most there, the nearest one along its route on the roads after it, up to `lookAhead`
 * metres, in the lane it will take there (ADV-01, lanes.ts). The gap is bumper to bumper. The stop
 * line is the end of the road for now (no setback, CORE-15 adds one). Obstacles checked on the way:
 *
 * - `exit-full`: the road after this one has a vehicle whose rear is less than `s0` from its
 *   start, and this vehicle could no longer stop short of the line if that gap closed (its
 *   distance to the line is under its braking distance at `maxDecel` plus `s0`). It is then an
 *   obstacle at the end of its own road. A vehicle with room to stop is not held back: it follows
 *   the vehicle ahead on the next road as the ordinary leader (CORE-16; the old rule made queues
 *   leave a light 2.6 s apart instead of 2.0 s). `routeVehicle`'s `minEntryGap` is the last guard.
 * - `red`: a signal showing red at the end of a later road within reach. (The signal at the end
 *   of the vehicle's own road is the physics loop's job, because of the once-only amber decision.)
 * - `merge`: where lanes drop, a vehicle ahead in another lane that leads into the same lane
 *   (`zipLeader`). Of it and its own leader, the vehicle follows the one it must brake harder
 *   for (its IDM acceleration behind each).
 *
 * @param v The vehicle looking ahead.
 * @param ctx Network and signal lookups.
 * @param lookAhead How far to look, in metres.
 */
export function findLeader(v: Vehicle, ctx: FollowingContext, lookAhead: number): LeaderResult {
    const own: LeaderResult = v.ahead
        ? {
              gap: v.ahead.progress - v.ahead.length - v.progress,
              speed: v.ahead.speed,
              kind: 'vehicle',
              vehicle: v.ahead,
          }
        : leaderAlongRoute(v, ctx, lookAhead, v.lane);
    // One lane: nobody to merge with, unless the road joins others at a marked merge (ADV-09).
    const join = ctx.join(v.edge);
    if (v.edge.laneCount === 1 && join === undefined) return own;
    const merge = ctx.special(v.edge)
        ? sharedLaneLeader(v, ctx, lookAhead, join)
        : zipLeader(v, ctx, lookAhead);
    // The one it must brake harder for, not simply the nearer: a near vehicle in the next lane at
    // speed must not hide a slow one ahead in its own lane (BUG-30).
    const best =
        merge !== null && idmBehind(v, merge.gap, merge.speed) < idmBehind(v, own.gap, own.speed)
            ? merge
            : own;
    return ctx.changing.length === 0 && v.laneFrom < 0
        ? best
        : changingLeader(v, ctx, best, lookAhead);
}

/**
 * Lane changes (ADV-02): a vehicle that is changing counts as a leader in both its lanes. The
 * target lane's list already holds it; this finds the others. For `v`: a vehicle changing out of
 * `v`'s lane (still ahead of it there), and, when `v` is itself changing, the nearest vehicle ahead
 * in the lane it is leaving, on the roads after its own when there is none on it (BUG-31: just
 * short of a joint, a vehicle standing just past it). Returns whichever `v` must brake hardest for
 * (its IDM acceleration behind each), `best` when none is tighter. Not simply the nearest: a
 * vehicle changing behind a near one moving at its own speed must still brake for a slow one
 * further on (BUG-30).
 */
function changingLeader(
    v: Vehicle,
    ctx: FollowingContext,
    best: LeaderResult,
    lookAhead: number
): LeaderResult {
    let result = best;
    let worst = idmBehind(v, best.gap, best.speed);
    const consider = (w: Vehicle, gap: number): void => {
        const a = idmBehind(v, gap, w.speed);
        if (a < worst) {
            worst = a;
            result = { gap, speed: w.speed, kind: 'vehicle', vehicle: w };
        }
    };
    const from = v.laneFrom;
    for (const c of ctx.changing) {
        if (c === v || c.edge !== v.edge || c.progress <= v.progress) continue;
        if (c.laneFrom !== v.lane && c.laneFrom !== from) continue;
        consider(c, c.progress - c.length - v.progress);
    }
    if (from >= 0) {
        // Nearest vehicle ahead in the lane being left: walk from its rear until one is ahead.
        let w = ctx.occupancy(v.edge)?.[from]?.last ?? null;
        while (w !== null && w.progress <= v.progress) w = w.ahead;
        if (w !== null) consider(w, w.progress - w.length - v.progress);
        else {
            const along = leaderAlongRoute(v, ctx, lookAhead, from);
            if (along.vehicle !== null) consider(along.vehicle, along.gap);
        }
    }
    return result;
}

/** IDM acceleration of `v` behind something `gap` metres ahead at `speed`, with the step loop's gap floor. */
function idmBehind(v: Vehicle, gap: number, speed: number): number {
    return calculateIDM(v, Math.max(gap, MIN_GAP), speed);
}

/**
 * The front vehicle's leader on the roads after its own (see `findLeader`), as if it drove in
 * `startLane` (ADV-02 asks it of a lane it might change to).
 */
export function leaderAlongRoute(
    v: Vehicle,
    ctx: FollowingContext,
    lookAhead: number,
    startLane: number
): LeaderResult {
    let dist = ctx.edgeLength(v.edge) - v.progress;
    let lane = startLane;
    let prev = v.edge;
    for (let idx = v.routeIndex + 1; dist < lookAhead; idx++) {
        const edgeId = v.route[idx];
        const edge = edgeId === undefined ? undefined : ctx.edgeById(edgeId);
        if (!edge) break; // the end of the route
        // The next road: the lane it will really take. Further on: the connected lane.
        lane =
            idx === v.routeIndex + 1
                ? ctx.entryLane(v, edge, startLane)
                : laterLane(ctx, prev, lane, edge);
        prev = edge;
        const last = ctx.rearInLane(edge, lane);
        if (last) {
            if (
                idx === v.routeIndex + 1 &&
                last.progress < last.length + v.s0 &&
                dist < (v.speed * v.speed) / (2 * ctx.maxDecel) + v.s0
            ) {
                return { gap: dist, speed: 0, kind: 'exit-full', vehicle: null };
            }
            return {
                gap: dist + last.progress - last.length,
                speed: last.speed,
                kind: 'vehicle',
                vehicle: last,
            };
        }
        dist += ctx.edgeLength(edge);
        if (ctx.lightState(edge, v.route[idx + 1], lane) === 'red')
            return { gap: dist, speed: 0, kind: 'red', vehicle: null };
    }
    return NONE;
}

/**
 * The lane of `edge` that lane `lane` of `prev`, the road before it, leads into, for the leader
 * search beyond the next road: the connected lane (lanes.ts), or on a road that leads on by
 * `laneSpan` (ADV-09) the lowest lane it gives.
 */
function laterLane(ctx: FollowingContext, prev: Edge, lane: number, edge: Edge): number {
    return ctx.special(prev) ? ctx.span(prev, lane, edge)[0] : connectedLane(lane, edge.laneCount);
}

/**
 * The zip merge where lanes drop (ADV-01, design lanes.md section 5.3). When several lanes of this
 * road lead into one lane of the next road, each vehicle in them (not only the front one) also
 * follows the nearest vehicle ahead of it in the others that takes the same next road, as if they
 * shared a lane, so they leave one by one in order of position and neither lane is starved. "Ahead" is a larger `progress`, or the same and a
 * lower lane, so two vehicles never wait for each other. Only within `lookAhead` of the line; the
 * gap counts in full within `ctx.zipZone` of it and is taken as longer by the extra distance
 * further back, so a vehicle falls in behind gently rather than braking hard far from the merge.
 * @returns The merge leader, or null when there is none.
 */
export function zipLeader(
    v: Vehicle,
    ctx: FollowingContext,
    lookAhead: number
): LeaderResult | null {
    const toLine = ctx.edgeLength(v.edge) - v.progress;
    if (toLine >= lookAhead) return null;
    const nextId = v.route[v.routeIndex + 1];
    const next = nextId === undefined ? undefined : ctx.edgeById(nextId);
    if (!next) return null;
    const lanesIn = v.edge.laneCount;
    const lanesOut = next.laneCount;
    // Only lanes at or past the top lane out share a lane of the next road.
    if (lanesOut >= lanesIn || v.lane < lanesOut - 1) return null;
    const lists = ctx.occupancy(v.edge);
    if (!lists) return null;
    let best: Vehicle | null = null;
    let bestRear = Infinity;
    const top = Math.min(lanesIn, lists.length);
    // A lane group (ADV-09) can hold one lane at red while another has green for the same movement.
    // A car waiting at that red is not going anywhere, so it is not a leader to a car that may go.
    const mine = ctx.lightState(v.edge, nextId, v.lane);
    for (let j = lanesOut - 1; j < top; j++) {
        if (j === v.lane) continue;
        if (mine !== 'red' && ctx.lightState(v.edge, nextId, j) === 'red') continue;
        for (let w = lists[j]?.first ?? null; w !== null; w = w.behind) {
            const ahead = w.progress > v.progress || (w.progress === v.progress && j < v.lane);
            if (!ahead) break;
            const rear = w.progress - w.length;
            if (w.route[w.routeIndex + 1] === nextId && rear < bestRear) {
                best = w;
                bestRear = rear;
            }
        }
    }
    if (best === null) return null;
    return {
        gap: bestRear - v.progress + Math.max(0, toLine - ctx.zipZone),
        speed: best.speed,
        kind: 'merge',
        vehicle: best,
    };
}

/**
 * The zip where lanes share a lane of the next road, at a marked merge or at the end of a lane on
 * the kerb side (ADV-09; design merges.md sections 5 and 6). `zipLeader` across every road into the
 * merge: a vehicle in a lane that leads into one lane only also follows the nearest vehicle ahead of
 * it, in any lane of any road in that leads into the same lane and takes the same next road. "Ahead"
 * is nearer the line, then the lower position across the merge (kerb side first), so the order is
 * total and two vehicles never wait for each other. The gap is measured as if they shared a lane,
 * stretched beyond `ctx.zipZone` as `zipLeader` does.
 * @returns The merge leader, or null when there is none.
 */
export function sharedLaneLeader(
    v: Vehicle,
    ctx: FollowingContext,
    lookAhead: number,
    join: MergeJoin | undefined
): LeaderResult | null {
    const toLine = ctx.edgeLength(v.edge) - v.progress;
    if (toLine >= lookAhead) return null;
    const nextId = v.route[v.routeIndex + 1];
    const next = nextId === undefined ? undefined : ctx.edgeById(nextId);
    if (!next) return null;
    if (!ctx.serves(v.edge, v.lane, next)) return null; // held at the line until it changes lane
    const [target, hi] = ctx.span(v.edge, v.lane, next);
    if (target !== hi) return null; // a lane with a choice of lanes out shares none
    const myPos = (join?.offset ?? 0) + v.lane;
    const mine = ctx.lightState(v.edge, nextId, v.lane);
    let best: Vehicle | null = null;
    let bestRear = -Infinity; // metres from the line back to the rear of the best one
    for (const road of join?.roads ?? [v.edge]) {
        const lists = ctx.occupancy(road);
        if (!lists) continue;
        const roadJoin = road === v.edge ? join : ctx.join(road);
        const length = ctx.edgeLength(road);
        const top = Math.min(road.laneCount, lists.length);
        for (let j = 0; j < top; j++) {
            if (road === v.edge && j === v.lane) continue;
            if (!ctx.serves(road, j, next)) continue;
            const [lo, up] = ctx.span(road, j, next);
            if (lo !== target || up !== target) continue;
            if (mine !== 'red' && ctx.lightState(road, nextId, j) === 'red') continue;
            const pos = (roadJoin?.offset ?? 0) + j;
            for (let w = lists[j]?.first ?? null; w !== null; w = w.behind) {
                const wToLine = length - w.progress;
                const ahead = wToLine < toLine || (wToLine === toLine && pos < myPos);
                if (!ahead) break;
                const rear = wToLine + w.length;
                if (w.route[w.routeIndex + 1] === nextId && rear > bestRear) {
                    best = w;
                    bestRear = rear;
                }
            }
        }
    }
    if (best === null) return null;
    return {
        gap: toLine - bestRear + Math.max(0, toLine - ctx.zipZone),
        speed: best.speed,
        kind: 'merge',
        vehicle: best,
    };
}
