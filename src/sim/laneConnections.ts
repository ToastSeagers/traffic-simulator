/**
 * Turn lanes and lane connections at junctions (ADV-03; design docs/design/lanes.md section 13).
 * For each road that ends at a junction, which lanes may make which movement. The table is kept
 * as arrows per lane (left, through, right) on `Edge.laneArrows`, only where it differs from the
 * default; a movement to a road is allowed from the lanes whose arrows include that road's turn.
 * Pure, no DOM.
 */
import { isTurnBanned } from './bannedTurns';
import {
    LANE_ARROWS,
    allLanesMask,
    arrowOfTurn,
    defaultArrows,
    lanesInto,
    maskHas,
    sortedArrows,
} from './lanes';
import type { LaneArrow } from './lanes';
import type { Edge } from './graph';
import { classifyTurn, headingChange } from './routing';
import type { Vehicle } from './vehicle';

/**
 * The roads a vehicle may take from the end of `edge`. A banned turn (OSM-09) is not a movement, and
 * a U-turn is only one at a dead end (the same rule routing and the signal plans use).
 */
function legalExits(edge: Edge): Edge[] {
    const node = edge.endNode;
    const deadEnd = node.edges.length === 1;
    return node.edges.filter(
        (out) =>
            (deadEnd || classifyTurn(edge, out) !== 'uturn') && !isTurnBanned(node, edge.id, out.id)
    );
}

/**
 * The arrow of each road out of a shallow split (ADV-13; design merges.md section 13): a road with
 * painted lanes whose exits all turn so little that `classifyTurn` calls every one "through", as on
 * most freeways. They are told apart by their order from left to right. When the lanes are painted
 * with as many kinds of arrow as there are exits, they pair up in that order (`left|right` and
 * `through|right` forks both mean what they say). Otherwise the straightest exit is "through" and the
 * others are left or right of it. Null for every other road: unpainted lanes still take any exit.
 */
export function shallowExits(edge: Edge): Map<Edge, LaneArrow> | null {
    if (edge.laneCount === 1 || edge.laneArrows === undefined) return null;
    const exits = legalExits(edge);
    if (exits.length < 2 || exits.some((out) => classifyTurn(edge, out) !== 'through')) return null;
    const turn = (out: Edge) => headingChange(edge, out);
    exits.sort((a, b) => turn(b) - turn(a) || (a.id < b.id ? -1 : 1));
    const painted = new Set<LaneArrow>();
    for (let lane = 0; lane < edge.laneCount; lane++)
        for (const arrow of paintedArrows(edge, lane)) painted.add(arrow);
    const kinds = sortedArrows(painted);
    if (kinds.length === exits.length) return new Map(exits.map((out, i) => [out, kinds[i]]));
    let straight = 0;
    exits.forEach((out, i) => {
        if (Math.abs(turn(out)) < Math.abs(turn(exits[straight]))) straight = i;
    });
    return new Map(exits.map((out, i) => [out, LANE_ARROWS[1 + Math.sign(i - straight)]]));
}

/** The arrow a lane needs for the movement from `edge` onto `out`. */
function arrowFor(edge: Edge, out: Edge): LaneArrow {
    return shallowExits(edge)?.get(out) ?? arrowOfTurn(classifyTurn(edge, out));
}

/** The arrows that have a road to go to, from the end of `edge`: those of its legal movements. */
export function availableArrows(edge: Edge): Set<LaneArrow> {
    return new Set(legalExits(edge).map((out) => arrowFor(edge, out)));
}

/** What lane `lane` of `edge` has painted on it: its own arrows, else the default for its place. */
export function paintedArrows(edge: Edge, lane: number): LaneArrow[] {
    return edge.laneArrows?.[lane] ?? defaultArrows(lane, edge.laneCount);
}

/**
 * What each lane of `edge` may really do at its junction (section 13.1): the painted arrows with
 * the ones that have no road to go to taken off. A lane left with nothing (a middle lane at a
 * T-junction, a lane painted for a turn the junction does not have) may make every movement the
 * junction has, so no lane is a dead end. One lane may make every movement.
 */
export function effectiveArrows(edge: Edge): LaneArrow[][] {
    const exist = availableArrows(edge);
    const all = sortedArrows(exist);
    const out: LaneArrow[][] = [];
    for (let lane = 0; lane < edge.laneCount; lane++) {
        if (edge.laneCount === 1) {
            out.push(all);
            continue;
        }
        const kept = paintedArrows(edge, lane).filter((a) => exist.has(a));
        out.push(kept.length > 0 ? sortedArrows(kept) : all);
    }
    return out;
}

/**
 * The lanes of `edge` that may take road `out` (bit `i` is lane `i`). Every lane when none is
 * painted for that turn, so a movement nobody serves is open to all rather than closed to all.
 */
export function laneMaskFor(edge: Edge, out: Edge): number {
    const full = allLanesMask(edge.laneCount);
    if (edge.laneCount === 1) return full;
    const arrow = arrowFor(edge, out);
    const arrows = effectiveArrows(edge);
    let mask = 0;
    for (let lane = 0; lane < arrows.length; lane++) {
        if (arrows[lane].includes(arrow)) mask |= 1 << lane;
    }
    return mask === 0 ? full : mask;
}

/**
 * Remembers `laneMaskFor` by road pair, so the step loop does not redo the geometry. The engine
 * empties it whenever the map changes (with the turn speeds).
 */
export class LaneConnections {
    private readonly masks = new Map<string, Map<string, number>>();

    /**
     * The lanes the junction's signal plan gives green to for a movement in some phase (ADV-09),
     * as a mask, or null when the plan has no lane group for it (every lane). Set by the engine;
     * the answers are remembered like the rest, so `clear` after the plans change.
     */
    planLanes: ((edge: Edge, out: Edge) => number | null) | null = null;

    /**
     * The lanes of `next` that lane `lane` of `edge` leads into, where that is not `lanesInto`: at
     * a marked merge, a kerb-side lane drop or a split after a merge (ADV-09, lanes.ts `laneSpan`).
     * Set by the engine; read live, not remembered, so it needs no `clear`.
     */
    spanOf: ((edge: Edge, lane: number, next: Edge) => [number, number]) | null = null;

    clear(): void {
        this.masks.clear();
    }

    /** `laneMaskFor(edge, out)`, remembered. */
    mask(edge: Edge, out: Edge): number {
        let row = this.masks.get(edge.id);
        if (!row) {
            row = new Map();
            this.masks.set(edge.id, row);
        }
        let mask = row.get(out.id);
        if (mask === undefined) {
            mask = laneMaskFor(edge, out);
            // A lane that never gets green for this movement is not a lane to choose for it: its
            // cars would wait at a red that never comes. No lane left means the arrows alone.
            const plan = this.planLanes?.(edge, out);
            if (plan !== null && plan !== undefined && (mask & plan) !== 0) mask &= plan;
            row.set(out.id, mask);
        }
        return mask;
    }
}

/**
 * The lanes of `edge` a vehicle about to take `next` may be in when it reaches the line, as a mask.
 * Every lane when there is no next road (the trip ends here).
 */
export function entryLanes(edge: Edge, next: Edge | undefined, table?: LaneConnections): number {
    if (next === undefined || edge.laneCount === 1) return allLanesMask(edge.laneCount);
    return table ? table.mask(edge, next) : laneMaskFor(edge, next);
}

/**
 * The lanes of `edge` whose connection onto `next` leads into one of the lanes in `target` (a mask
 * of lanes of `next`), by the rule of `lanesInto`, or of `span` where it differs (ADV-09:
 * `LaneConnections.spanOf`).
 */
export function lanesLeadingInto(
    edge: Edge,
    next: Edge,
    target: number,
    span?: (lane: number) => [number, number]
): number {
    let mask = 0;
    for (let lane = 0; lane < edge.laneCount; lane++) {
        const [lo, hi] = span ? span(lane) : lanesInto(lane, edge.laneCount, next.laneCount);
        for (let out = lo; out <= hi; out++) {
            if (maskHas(target, out)) {
                mask |= 1 << lane;
                break;
            }
        }
    }
    return mask;
}

/**
 * The lanes a vehicle should be in on `edge` to make its next movement `next` and, where it can,
 * the one after it (`after`), as a mask (section 13.3). The movement onto `next` comes first: if no
 * lane both allows it and leads into a lane that allows the movement after, the second is dropped.
 * It lets a driver on a road before a turn lane pick the lane that carries it into the turn lane,
 * as a driver who knows the road does. Every lane when there is no next road.
 */
export function preferredLanes(
    edge: Edge,
    next: Edge | undefined,
    after: Edge | undefined,
    table?: LaneConnections
): number {
    const now = entryLanes(edge, next, table);
    if (next === undefined || after === undefined || edge.laneCount === 1) return now;
    const later =
        next.laneCount === 1 ? 1 : table ? table.mask(next, after) : laneMaskFor(next, after);
    const spanOf = table?.spanOf;
    const span = spanOf ? (lane: number) => spanOf(edge, lane, next) : undefined;
    const both = now & lanesLeadingInto(edge, next, later, span);
    return both !== 0 ? both : now;
}

/**
 * The lanes the vehicle's next movements need it in, as a mask, or null when any lane will do (one
 * lane, no next road, or every lane suits). ADV-02's needed-change path reads it: a vehicle in a
 * lane outside the mask changes towards it, one lane at a time, before the junction.
 */
export function requiredLane(
    vehicle: Vehicle,
    next: Edge | undefined,
    after?: Edge,
    table?: LaneConnections
): number | null {
    const edge = vehicle.edge;
    if (edge.laneCount === 1 || next === undefined) return null;
    const mask = preferredLanes(edge, next, after, table);
    return mask === allLanesMask(edge.laneCount) ? null : mask;
}

/** True when the vehicle is in a lane its next movement does not allow. */
export function inWrongLane(mask: number | null, lane: number): boolean {
    return mask !== null && !maskHas(mask, lane);
}

/** The lane in `mask` nearest to `lane` (ties to the lower one), or `lane` when the mask is empty. */
export function nearestLaneIn(mask: number, lane: number, lanes: number): number {
    let best = lane;
    let bestDistance = Infinity;
    for (let i = 0; i < lanes; i++) {
        if (!maskHas(mask, i)) continue;
        const d = Math.abs(i - lane);
        if (d < bestDistance) {
            best = i;
            bestDistance = d;
        }
    }
    return best;
}
