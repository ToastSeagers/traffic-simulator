/**
 * Lane changing by MOBIL (ADV-02; design docs/design/lanes.md section 12). "Minimising Overall
 * Braking Induced by Lane changes": Kesting, Treiber and Helbing (2007), "General lane-changing
 * model MOBIL for car-following models", Transportation Research Record 1999, 86-94, sections 2.1
 * to 2.3; Treiber and Kesting, Traffic Flow Dynamics (2013), chapter 13. Pure: it reads the
 * network through a `FollowingContext` and changes nothing, so the engine applies the decision.
 *
 * The paper's "European" rules keep right and pass on the left. South Africa keeps left and
 * passes on the right, so everything is mirrored: the default lane is lane 0 (the kerb, on the
 * left) and the passing lane of lane k is lane k + 1. In the code a change "towards the kerb" is
 * the paper's left-to-right change, and "away from the kerb" its right-to-left change.
 *
 *   safety     a~_n >= -b_safe                                            (paper eq. 2)
 *   towards    a~_c(eur) - a_c + p (a~_o - a_o) > a_th - a_bias           (eq. 6, mirrored)
 *   away       a~_c - a_c(eur) + p (a~_n - a_n) > a_th + a_bias           (eq. 7, mirrored)
 *   passing    a(eur) = min(a_c, a~_c) if v_c > v_lead > v_crit, else a_c (eq. 5, mirrored)
 *
 * c is the changing vehicle, n the follower in the target lane, o the follower it leaves behind.
 * A tilde is the value after the change. The passing rule keeps a faster vehicle in lane k from
 * simply driving past a slower one in lane k + 1: it limits what it may do in lane k to what it
 * would do following that slower vehicle (`passCap`, applied each step by the engine).
 */
import { findLeader, leaderAlongRoute } from './following';
import type { FollowingContext, LeaderResult } from './following';
import { calculateIDM } from './idm';
import { maskHas } from './lanes';
import { nearestLaneIn } from './laneConnections';
import { DEFAULT_PARAMS } from './params';
import { isDwelling } from './stops';
import type { Vehicle } from './vehicle';

/** m. The smallest gap handed to IDM (the same floor the step loop uses). */
const MIN_GAP = 0.01;

/** What the evaluation of one vehicle decided. */
export interface LaneEvaluation {
    /** The lane to move into, or null for no change. */
    lane: number | null;
    /** True when the change is needed for the route (`requiredLane`), not chosen. */
    mandatory: boolean;
    /** True when a needed change is within the urgency distance and still blocked: slow and look for a gap. */
    seeking: boolean;
    /** The most acceleration the no-undertaking rule allows now (Infinity for none). */
    passCap: number;
}

/** The vehicle just ahead of and just behind a position in one lane (a vehicle changing out counts). */
interface Neighbours {
    leader: Vehicle | null;
    follower: Vehicle | null;
}

/** The vehicles in `lane` of `v`'s road just ahead of and just behind `v`, not counting `v`. */
export function neighboursIn(ctx: FollowingContext, v: Vehicle, lane: number): Neighbours {
    let leader: Vehicle | null = null;
    let follower: Vehicle | null = null;
    for (let w = ctx.occupancy(v.edge)?.[lane]?.first ?? null; w !== null; w = w.behind) {
        if (w === v) continue;
        if (w.progress > v.progress) leader = w;
        else {
            follower = w;
            break;
        }
    }
    // A vehicle changing out of this lane still takes up room in it.
    for (const c of ctx.changing) {
        if (c === v || c.edge !== v.edge || c.laneFrom !== lane) continue;
        if (c.progress > v.progress) {
            if (leader === null || c.progress < leader.progress) leader = c;
        } else if (follower === null || c.progress > follower.progress) {
            follower = c;
        }
    }
    return { leader, follower };
}

/**
 * When `v` has nobody behind it in `lane` on its own road: the vehicle still on the road before
 * that will enter that lane (`ctx.followerBefore`; ADV-10 where lanes end or roads merge, every
 * joint since BUG-31), with the gap from its front to `v`'s rear across the joint (metres).
 * Without it a vehicle that changed lane just past a joint, or with the rear of a long vehicle
 * still over it, cut in on that vehicle: up to about 20 m of overlap on a road drawn in pieces,
 * and about half of a lane drop's extra capacity loss (design merges.md section 10). It counts for
 * room and safety only, not for the incentive: past a junction it may be a car on a side road held
 * at the line, whose braking there says nothing about `v`, and which lane it will take on a lane
 * gain changes as `v` moves (the emptiest), so weighing it made cars swap lanes back and forth.
 * Looked for only as far back as the leader search looks ahead (`lookAhead` behind the rear), so a
 * vehicle well into its road does no extra work.
 */
function followerBefore(
    ctx: FollowingContext,
    v: Vehicle,
    lane: number
): { vehicle: Vehicle; gap: number } | null {
    const rear = v.progress - v.length;
    const within = DEFAULT_PARAMS.lookAhead - rear;
    if (within <= 0) return null;
    const before = ctx.followerBefore(v.edge, lane, within);
    return before === null ? null : { vehicle: before.vehicle, gap: rear + before.back };
}

/**
 * The distance to a signal this vehicle would stop for, as a stopped obstacle (Infinity for none),
 * so the lanes are compared with the same light in both. The same reading as the step loop's, but
 * it decides nothing and remembers nothing.
 */
function lightGap(x: Vehicle, ctx: FollowingContext): number {
    const toLine = ctx.edgeLength(x.edge) - x.progress;
    if (toLine > DEFAULT_PARAMS.lookAhead || x.committed) return Infinity;
    const state = ctx.lightState(x.edge, x.route[x.routeIndex + 1], x.lane);
    if (state === 'green') return Infinity;
    if (x.amberDecision === 'go') return Infinity;
    if (state === 'red') return toLine;
    // Amber: it stops if it can, as `decideOnAmber` says.
    if (x.amberDecision === 'stop') return toLine;
    const { amberDecel, restMargin } = DEFAULT_PARAMS.signal;
    return (x.speed * x.speed) / (2 * amberDecel) <= toLine - restMargin ? toLine : Infinity;
}

/** IDM acceleration of `x` behind something `gap` metres ahead moving at `speed`, with the light counted. */
function accel(x: Vehicle, ctx: FollowingContext, gap: number, speed: number): number {
    const light = lightGap(x, ctx);
    if (light < gap) return calculateIDM(x, Math.max(light, MIN_GAP), 0);
    return calculateIDM(x, Math.max(gap, MIN_GAP), speed);
}

/** The acceleration `x` has now, from the leader it really has. */
function currentAccel(x: Vehicle, ctx: FollowingContext): number {
    const lead = findLeader(x, ctx, DEFAULT_PARAMS.lookAhead);
    return accel(x, ctx, lead.gap, lead.speed);
}

/** m/s. Below this speed a lane ahead counts as congested and the passing rule does not apply. */
function congestedSpeed(v: Vehicle): number {
    const { congestedKmh, congestedLimitFraction } = DEFAULT_PARAMS.lanes.mobil;
    return Math.min(congestedKmh / 3.6, (v.edge.speedLimit / 3.6) * congestedLimitFraction);
}

/** What `v` would have as the first vehicle ahead of it in `lane`: a vehicle on this road, else along the route. */
function leaderInLane(
    v: Vehicle,
    lane: number,
    leader: Vehicle | null,
    ctx: FollowingContext
): LeaderResult {
    if (leader) {
        return {
            gap: leader.progress - leader.length - v.progress,
            speed: leader.speed,
            kind: 'vehicle',
            vehicle: leader,
        };
    }
    return leaderAlongRoute(v, ctx, DEFAULT_PARAMS.lookAhead, lane);
}

/**
 * True while `v` may not choose to go back to `returnLane` (section 12.7): the vehicle it pulled
 * out for is still ahead of it (on this road, or on a later one) and the cap time is not up.
 */
function returnHeld(v: Vehicle, now: number): boolean {
    const ref = v.returnRef;
    if (ref === null || now >= v.returnUntil || v.returnEdge !== v.edge) return false;
    if (ref.markedForDespawn) return false;
    return ref.edge !== v.edge || ref.progress > v.progress;
}

/**
 * Weighs up a lane change for `v` (call it every `evalInterval` seconds, once the cooldown is
 * over). Discretionary changes follow the incentive criterion above; if `requiredLane` is set the
 * choice is replaced by a needed change towards it, which needs only the safety criterion, with a
 * higher safe braking limit the nearer the line (urgency).
 * @param v The vehicle, on a road with more than one lane and not already changing.
 * @param ctx Network and signal lookups (`changing` included).
 * @param required The lanes its next movement allows, as a mask (bit `i` is lane `i`), or null for
 *   any (`requiredLane` in laneConnections.ts).
 * @param allowChange False during the cooldown: only the passing-rule cap is worked out.
 * @param now Sim seconds, for the hold on returning to the lane it just left.
 * @param needBy Metres to the line by which a needed change must be made: the end of its road
 *   (the default), or further on for a weave (ADV-09). Urgency and slowing to find a gap use it.
 * @param checkOwnBraking A needed change must also leave `v` itself braking no harder than the
 *   safe limit behind its new leader (ADV-10: leaving a lane that ends). A stop approach always
 *   checks it (BUG-30).
 */
export function evaluateLaneChange(
    v: Vehicle,
    ctx: FollowingContext,
    required: number | null,
    allowChange = true,
    now = 0,
    needBy?: number,
    checkOwnBraking = false
): LaneEvaluation {
    const mobil = DEFAULT_PARAMS.lanes.mobil;
    const { p, deltaAth, bSafe } = v.type.mobil;
    const lanes = v.edge.laneCount;
    const toLine = needBy ?? ctx.edgeLength(v.edge) - v.progress;
    const vCrit = congestedSpeed(v);

    const lead = findLeader(v, ctx, DEFAULT_PARAMS.lookAhead);
    const aC = accel(v, ctx, lead.gap, lead.speed);
    const here = neighboursIn(ctx, v, v.lane);
    const o = here.follower;
    // The old follower: what it has now, and what it would have with c's leader in front of it.
    let dO = 0;
    if (o) {
        const gapToC = v.progress - v.length - o.progress;
        const gapToLead = lead.gap + (v.progress - o.progress);
        const before = accel(o, ctx, gapToC, v.speed);
        const after = accel(o, ctx, gapToLead, lead.speed);
        dO = after - before;
    }

    // What lies in each lane next to it, and the no-undertaking cap from the lane away from the kerb.
    let passCap = Infinity;
    let bestLane: number | null = null;
    let bestMargin = 0;
    let seeking = false;
    // A needed change (ADV-03): the lane is outside the set its next movement allows, so it moves
    // one lane at a time towards the nearest lane in the set.
    const mandatoryLane =
        required !== null && !maskHas(required, v.lane)
            ? v.lane + Math.sign(nearestLaneIn(required, v.lane, lanes) - v.lane)
            : null;
    const urgency =
        mandatoryLane === null ? 0 : Math.min(1, Math.max(0, 1 - toLine / mobil.urgencyDistance));
    const safeBraking =
        mandatoryLane === null ? bSafe : bSafe + Math.max(0, mobil.urgentBSafe - bSafe) * urgency;

    for (const target of [v.lane - 1, v.lane + 1]) {
        if (target < 0 || target >= lanes) continue;
        const away = target > v.lane; // away from the kerb
        const next = neighboursIn(ctx, v, target);
        const ahead = leaderInLane(v, target, next.leader, ctx);
        const aNew = accel(v, ctx, ahead.gap, ahead.speed);

        // The passing rule on lane k (the kerb side of the pair) caps what it may do there.
        if (away) {
            const slower = next.leader !== null && v.speed > ahead.speed && ahead.speed > vCrit;
            if (slower && aNew < aC) passCap = aNew;
        }

        // In a lane its next movement allows, it never moves into one it does not.
        if (mandatoryLane === null && required !== null && !maskHas(required, target)) continue;
        const discretionary = mandatoryLane === null;
        if (!discretionary && target !== mandatoryLane) continue;
        // Two extra rules for chosen changes only (lanes.md section 12.7), neither in the paper.
        if (discretionary) {
            // Not from a near standstill: queues would swap cars between lanes. The exception is a
            // taxi or bus standing in the lane ahead (ADV-05): that is a reason to go round it, and
            // a car that has slowed to a stop behind it would otherwise be held for the whole dwell.
            if (
                v.speed < mobil.minChangeSpeed &&
                !(lead.vehicle !== null && isDwelling(lead.vehicle))
            ) {
                continue;
            }
            // Not straight back into the lane it just left, until it has passed who it pulled out for.
            if (target === v.returnLane && returnHeld(v, now)) continue;
        }

        // Physical room: a gap each side of at least s0 plus half this vehicle's length.
        const before = next.follower === null ? followerBefore(ctx, v, target) : null;
        const n = before?.vehicle ?? next.follower;
        const gapN =
            before !== null
                ? before.gap
                : n === null
                  ? Infinity
                  : v.progress - v.length - n.progress;
        const room =
            ahead.gap > v.s0 + 0.5 * v.length && (n === null || gapN > n.s0 + 0.5 * v.length);
        // Safety (eq. 2): the new follower, with v now its leader, brakes no harder than the limit.
        let safe = room;
        // A taxi or bus crossing to the kerb for a stop (ADV-05) checks its own braking too: the
        // vehicle it would follow there may be slow or standing at the stop (BUG-30). So does a
        // vehicle leaving a lane that ends (ADV-10): it may be moving fast beside a queue, and if it
        // cannot slow for the queue it stays and zips at the end. A chosen change needs no such
        // check, as its incentive already weighs the new leader.
        if (
            safe &&
            !discretionary &&
            (checkOwnBraking || (v.stop !== null && v.stop.phase === 'approach'))
        ) {
            safe = aNew >= -safeBraking;
        }
        let dN = 0;
        if (safe && n) {
            const after = accel(n, ctx, gapN, v.speed);
            if (after < -safeBraking) safe = false;
            // A follower still on the road before counts for safety only (`followerBefore`).
            else if (before === null) dN = after - currentAccel(n, ctx);
        }
        if (!safe) {
            if (!discretionary && toLine < mobil.urgencyDistance) seeking = true;
            continue;
        }
        if (!discretionary) {
            bestLane = target;
            bestMargin = Infinity;
            continue;
        }

        let margin: number;
        if (away) {
            // Eq. 7: it gains in the new lane; it weighs only the follower it would get in front of.
            const passing = next.leader !== null && v.speed > ahead.speed && ahead.speed > vCrit;
            const aEur = passing ? Math.min(aC, aNew) : aC;
            margin = aNew - aEur + p * dN - (deltaAth + mobil.bias);
        } else {
            // Eq. 6: it never gains from a faster kerb lane while it is faster than the car it follows.
            const passing = lead.vehicle !== null && v.speed > lead.speed && lead.speed > vCrit;
            const aEur = passing ? Math.min(aNew, aC) : aNew;
            margin = aEur - aC + p * dO - (deltaAth - mobil.bias);
        }
        if (margin > bestMargin) {
            bestMargin = margin;
            bestLane = target;
        }
    }
    if (!allowChange) bestLane = null;
    return {
        lane: bestLane,
        mandatory: mandatoryLane !== null && bestLane !== null,
        seeking: mandatoryLane !== null && bestLane === null && seeking,
        passCap,
    };
}
