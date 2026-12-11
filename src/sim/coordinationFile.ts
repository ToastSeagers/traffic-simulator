import type { Edge, Node } from './graph';
import type { CoordinationGroup, CoordinationMember } from './types';
import { LIMITS } from './validate';

/**
 * Reading and copying coordination groups (ADV-06) for the map file and for undo. Kept apart from
 * `coordination.ts`, which does the sums, so the map file code can use it without a cycle.
 */

export const MAX_GROUPS = 20;
const MAX_NAME_CHARS = 40;

const isObject = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v);

/** A copy that shares nothing with the group. */
export function cloneGroup(g: CoordinationGroup): CoordinationGroup {
    return {
        id: g.id,
        name: g.name,
        cycle: g.cycle,
        members: g.members.map((m) => ({ ...m })),
        route: [...g.route],
    };
}

/** Keeps a time inside one cycle (0 up to, not including, the cycle). */
export function wrapSeconds(value: number, cycle: number): number {
    const r = value % cycle;
    return Math.round((r < 0 ? r + cycle : r) * 1000) / 1000;
}

/**
 * Reads the coordination groups of a saved map. A group whose road list does not run end to end,
 * or that has fewer than two lights left, is dropped with a line in `warnings`.
 */
export function readCoordination(
    raw: unknown,
    nodes: ReadonlyMap<string, Node>,
    edges: ReadonlyMap<string, Edge>,
    warnings: string[]
): CoordinationGroup[] {
    if (!Array.isArray(raw)) {
        warnings.push('The saved coordination groups were not a list, so they were ignored.');
        return [];
    }
    const groups: CoordinationGroup[] = [];
    const ids = new Set<string>();
    raw.forEach((item, i) => {
        const label = `Coordination group ${i + 1}`;
        if (groups.length >= MAX_GROUPS || !isObject(item)) {
            warnings.push(`${label} could not be used, so it was dropped.`);
            return;
        }
        const id = typeof item.id === 'string' && item.id !== '' ? item.id : `group_${i + 1}`;
        if (ids.has(id)) {
            warnings.push(`${label} had the same id as another group, so it was dropped.`);
            return;
        }
        const cycleRaw =
            typeof item.cycle === 'number' && Number.isFinite(item.cycle) ? item.cycle : 60;
        const cycle = Math.min(
            LIMITS.groupCycle.max,
            Math.max(LIMITS.groupCycle.min, Math.round(cycleRaw))
        );
        const route: string[] = [];
        for (const e of Array.isArray(item.route) ? item.route : []) {
            if (typeof e === 'string') route.push(e);
        }
        let joined = route.length > 0;
        route.forEach((edgeId, k) => {
            const edge = edges.get(edgeId);
            const nextEdge = edges.get(route[k + 1] ?? '');
            if (!edge) joined = false;
            else if (k + 1 < route.length && (!nextEdge || nextEdge.startNode !== edge.endNode)) {
                joined = false;
            }
        });
        if (!joined) {
            warnings.push(
                `${label} follows roads that are no longer joined up, so it was dropped.`
            );
            return;
        }
        const onRoute = new Set(route.map((e) => edges.get(e)?.endNode.id));
        const members: CoordinationMember[] = [];
        for (const m of Array.isArray(item.members) ? item.members : []) {
            if (!isObject(m) || typeof m.nodeId !== 'string') continue;
            const node = nodes.get(m.nodeId);
            if (!node || node.type !== 'traffic_light' || !onRoute.has(node.id)) continue;
            if (members.some((x) => x.nodeId === node.id)) continue;
            const offset =
                typeof m.offset === 'number' && Number.isFinite(m.offset)
                    ? wrapSeconds(m.offset, cycle)
                    : 0;
            members.push({
                nodeId: node.id,
                offset,
                referencePhaseId: typeof m.referencePhaseId === 'string' ? m.referencePhaseId : '',
            });
        }
        if (members.length < 2) {
            warnings.push(`${label} has fewer than two lights left, so it was dropped.`);
            return;
        }
        // Keep the lights in the order the roads reach them.
        const order = (nodeId: string): number =>
            route.findIndex((e) => edges.get(e)?.endNode.id === nodeId);
        members.sort((a, b) => order(a.nodeId) - order(b.nodeId));
        const name =
            typeof item.name === 'string' && item.name.trim() !== ''
                ? item.name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_CHARS)
                : `Group ${groups.length + 1}`;
        ids.add(id);
        groups.push({ id, name, cycle, members, route });
    });
    return groups;
}
