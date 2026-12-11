/**
 * Lane groups in a signal plan (ADV-09; design docs/design/lanes.md section 13.5): which lanes of
 * the road in get green for one movement in one phase. The plan stores `PlanMovement.lanes`
 * (0-based, absent = every lane); this file works out which lanes the editor may offer, what a
 * stored group really means once the turn arrows have changed, and the words for it. Pure, no DOM.
 * Lanes are shown to people counted from the kerb: lane 0 is "lane 1".
 */
import { laneMaskFor } from './laneConnections';
import { maskHas } from './lanes';
import type { Edge } from './graph';
import type { PlanMovement } from './types';

/**
 * The lanes of `inEdge` that the connection table (the turn arrows) lets make the movement onto
 * `outEdge`, lowest first. A one-lane road offers its one lane.
 */
export function lanesOffered(inEdge: Edge, outEdge: Edge): number[] {
    const mask = laneMaskFor(inEdge, outEdge);
    const lanes: number[] = [];
    for (let lane = 0; lane < inEdge.laneCount; lane++) if (maskHas(mask, lane)) lanes.push(lane);
    return lanes;
}

/** True when the editor should show a lane picker: two or more lanes can make the movement. */
export const hasLaneChoice = (offered: readonly number[]): boolean => offered.length > 1;

/**
 * The lanes a stored group really gives green to: the group with the lanes that can no longer make
 * the movement left out (this is what the running light does too). Null means every lane that can
 * make it: no group, a group that names all of them, or a group none of whose lanes can (such a
 * group would leave the movement red for ever, so it is ignored).
 */
export function effectiveLanes(
    group: readonly number[] | undefined,
    offered: readonly number[]
): number[] | null {
    if (!group) return null;
    const kept = offered.filter((l) => group.includes(l));
    return kept.length === 0 || kept.length === offered.length ? null : kept;
}

/** The lanes of a stored group that cannot make the movement now (empty when all is well). */
export function staleLanes(group: readonly number[] | undefined, offered: readonly number[]) {
    return group ? [...group].filter((l) => !offered.includes(l)).sort((a, b) => a - b) : [];
}

/** "lane 3", "lanes 1 and 2", "lanes 1, 2 and 4" (lanes counted from the kerb, from 1). */
export function laneWords(lanes: readonly number[]): string {
    const n = lanes.map((l) => String(l + 1));
    if (n.length === 1) return `lane ${n[0]}`;
    return `lanes ${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
}

/** The summary shown after a movement's name: "lane 3 only", or an empty string for every lane. */
export function describeLaneGroup(
    group: readonly number[] | undefined,
    offered: readonly number[]
): string {
    const lanes = effectiveLanes(group, offered);
    return lanes ? `${laneWords(lanes)} only` : '';
}

/** The result of toggling one lane: the group to store (undefined = every lane), or null if refused. */
export function toggledGroup(
    group: readonly number[] | undefined,
    offered: readonly number[],
    lane: number
): { lanes: number[] | undefined } | null {
    if (!offered.includes(lane)) return null;
    const now = new Set(effectiveLanes(group, offered) ?? offered);
    if (now.has(lane)) now.delete(lane);
    else now.add(lane);
    if (now.size === 0) return null;
    const lanes = offered.filter((l) => now.has(l));
    return { lanes: lanes.length === offered.length ? undefined : lanes };
}

/** Sets or clears the lane group of a movement in a plan's phase. False when there is no such movement. */
export function setMovementLanes(
    movements: PlanMovement[],
    inEdgeId: string,
    outEdgeId: string,
    lanes: number[] | undefined
): boolean {
    const m = movements.find((x) => x.inEdgeId === inEdgeId && x.outEdgeId === outEdgeId);
    if (!m) return false;
    if (lanes) m.lanes = [...lanes];
    else delete m.lanes;
    return true;
}
