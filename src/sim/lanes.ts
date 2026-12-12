/**
 * Multi-lane roads (ADV-01, design: docs/design/lanes.md). The one place that knows how lanes are
 * numbered, where they sit beside a road's line and which lanes of the next road a lane leads into,
 * so the physics and the renderer cannot disagree. Pure, no DOM.
 *
 * Lane 0 is the kerb (left) lane, numbered towards the centre line: South Africa drives on the
 * left, and slower traffic keeps left.
 */
import type { TurnKind } from './routing';

/**
 * Metres, one lane. The renderer has drawn a 3.5 m lane since UX-04, so one-lane roads look as
 * they did. Nothing in the physics reads a width: it is for drawing only.
 */
export const LANE_WIDTH_METRES = 3.5;

/**
 * The most lanes a road may have in one direction (the editor offers 1 to 6). Four until ADV-09,
 * which raised it for five-lane freeways such as Hospital Bend.
 */
export const MAX_LANES = 6;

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
 * Where a road's lanes sit among the lanes that arrive side by side at a merge (ADV-09, merges.ts):
 * its lane 0 is position `offset`, and `total` lanes arrive in all.
 */
export interface LaneJoin {
    offset: number;
    total: number;
}

/**
 * The lanes of a road that serve one road out of a split (ADV-09): lanes `from` to
 * `from + size - 1`. They lead into the road out as if they were a road of `size` lanes of their own.
 */
export interface LaneBlock {
    from: number;
    size: number;
}

/**
 * `lanesInto` for every road (ADV-09; design merges.md section 4): the lanes of the next road that
 * lane `lane` of a road with `lanesIn` lanes leads into, `[lo, hi]`, both included.
 *
 * - With no `join` and no `kerbDrop` it is `lanesInto` itself.
 * - `join`: the road is one of several that arrive side by side at a merge. Lane `i` is at position
 *   `offset + i` of `total`. Same or more lanes out: position `p` leads into lane `p`, and the top
 *   position may also use the extra lanes. Fewer lanes out (`d` fewer): the kerb-side road keeps
 *   its positions and every other road moves down by `d`, so the lanes either side of the seam
 *   lead into the same lanes and the two roads take turns there (a zip between the roads, not
 *   within one); positions past the top lane out lead into the top lane.
 * - `kerbDrop` (no join): where there are `d` fewer lanes out, the kerb lanes end, so lane `i` leads
 *   into lane `max(0, i - d)` (the end of an acceleration lane).
 * - `block` (no join; wins over `kerbDrop`): at a split, the lanes that serve this road out lead into
 *   it side by side, as a road of `block.size` lanes would (`lanesInto`), so the three right-hand
 *   lanes of a five-lane road become the three lanes of the exit, not one. A lane outside the block
 *   counts as its nearest edge.
 */
export function laneSpan(
    lane: number,
    lanesIn: number,
    lanesOut: number,
    join?: LaneJoin,
    kerbDrop = false,
    block?: LaneBlock
): [number, number] {
    if (join === undefined) {
        if (block !== undefined) {
            const q = Math.min(block.size - 1, Math.max(0, lane - block.from));
            return lanesInto(q, block.size, lanesOut);
        }
        if (!kerbDrop || lanesOut >= lanesIn) return lanesInto(lane, lanesIn, lanesOut);
        const t = Math.max(0, lane - (lanesIn - lanesOut));
        return [t, t];
    }
    const p = join.offset + lane;
    if (join.total <= lanesOut) return [p, p === join.total - 1 ? lanesOut - 1 : p];
    const shift = join.offset === 0 ? 0 : join.total - lanesOut;
    const t = Math.min(lanesOut - 1, Math.max(0, p - shift));
    return [t, t];
}

/**
 * What a lane may do at the junction it ends at (ADV-03; design lanes.md section 13): the
 * arrows painted on it. A U-turn counts as `right`, because in South Africa it is made from the
 * right-most lane like a right turn.
 */
export type LaneArrow = 'left' | 'through' | 'right';

/** The three arrows in the order the editor shows them. */
export const LANE_ARROWS: readonly LaneArrow[] = ['left', 'through', 'right'];

export function isLaneArrow(v: unknown): v is LaneArrow {
    return v === 'left' || v === 'through' || v === 'right';
}

/** The arrow a movement needs: its turn kind, with a U-turn counted as a right turn. */
export function arrowOfTurn(kind: TurnKind): LaneArrow {
    return kind === 'uturn' ? 'right' : kind;
}

/**
 * What lane `lane` of a road with `lanes` lanes may do when nobody has painted it (design lanes.md
 * section 13.1). South Africa drives on the left, so a left turn is made from the kerb lane and
 * crosses nothing, and a right turn from the right-most lane and crosses oncoming traffic.
 *
 * - One lane: everything.
 * - Lane 0 (kerb): left or through.
 * - The top lane: through or right.
 * - A middle lane: through only.
 *
 * `laneConnections.ts` then drops the arrows the junction has no road for.
 */
export function defaultArrows(lane: number, lanes: number): LaneArrow[] {
    if (lanes <= 1) return ['left', 'through', 'right'];
    if (lane <= 0) return ['left', 'through'];
    if (lane >= lanes - 1) return ['through', 'right'];
    return ['through'];
}

/** The arrows as one number (left 1, through 2, right 4), for fast comparison. */
export function arrowBits(arrows: readonly LaneArrow[]): number {
    let bits = 0;
    for (const a of arrows) bits |= a === 'left' ? 1 : a === 'through' ? 2 : 4;
    return bits;
}

/** The arrows in the order of `LANE_ARROWS`, without repeats. */
export function sortedArrows(arrows: Iterable<LaneArrow>): LaneArrow[] {
    const set = new Set(arrows);
    return LANE_ARROWS.filter((a) => set.has(a));
}

/** OpenStreetMap's words for the direction of a lane, as the arrow they mean (design section 13.4). */
const OSM_ARROWS: Record<string, LaneArrow> = {
    left: 'left',
    slight_left: 'left',
    sharp_left: 'left',
    through: 'through',
    right: 'right',
    slight_right: 'right',
    sharp_right: 'right',
    reverse: 'right',
};

/**
 * Reads OpenStreetMap's `turn:lanes` text (`left|through|through;right`, one group per lane, the
 * left-most lane first, which is lane 0 here). Returns one entry per lane: the arrows painted on
 * it, or null where the lane is not marked (empty, `none`, `merge_to_*` or words it does not
 * know), so the default applies. A lane whose arrows are the same as the default is also null:
 * only differences are kept. Returns null for the whole road when the text does not have one group
 * for each of its `lanes` lanes, or when no lane differs from the default.
 */
export function arrowsFromTurnLanes(
    text: string | undefined,
    lanes: number
): (LaneArrow[] | null)[] | null {
    if (text === undefined || lanes < 2) return null;
    const groups = text.split('|');
    if (groups.length !== lanes) return null;
    const out: (LaneArrow[] | null)[] = groups.map((group, lane) => {
        const found: LaneArrow[] = [];
        for (const word of group.split(';')) {
            const arrow = OSM_ARROWS[word.trim()];
            if (arrow !== undefined) found.push(arrow);
        }
        if (found.length === 0) return null;
        const arrows = sortedArrows(found);
        return arrowBits(arrows) === arrowBits(defaultArrows(lane, lanes)) ? null : arrows;
    });
    return trimArrows(out);
}

/** A list of per-lane arrows with the unset lanes at the end taken off; null when none are set. */
export function trimArrows(list: readonly (LaneArrow[] | null)[]): (LaneArrow[] | null)[] | null {
    let end = list.length;
    while (end > 0 && list[end - 1] === null) end--;
    return end === 0 ? null : list.slice(0, end);
}

/** A lane mask (bit `i` is lane `i`) with every lane of a road of `lanes` lanes set. */
export const allLanesMask = (lanes: number): number => (1 << lanes) - 1;

/** Does the mask include this lane? */
export const maskHas = (mask: number, lane: number): boolean => ((mask >> lane) & 1) === 1;
