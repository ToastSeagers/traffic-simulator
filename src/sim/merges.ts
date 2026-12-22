import type { Edge, Graph, Node } from './graph';
import { cachedEdgeLength } from './geometry';
import { shallowExits } from './laneConnections';
import type { LaneJoin } from './lanes';
import { DEFAULT_PARAMS } from './params';
import { headingChange } from './routing';

/**
 * Freeway merges (ADV-09; design docs/design/merges.md). A junction marked `merge` where two or
 * more roads come in and one goes out is a place where carriageways join side by side: nobody gives
 * way, the lanes of the roads in are laid across the road out kerb side first, and lanes that lead
 * into the same lane take turns (`sharedLaneLeader` in following.ts). Pure, no DOM.
 */

/** One road into a merge: where its lanes sit among all the lanes that arrive there. */
export interface MergeJoin extends LaneJoin {
    node: Node;
    /** The road out. */
    out: Edge;
    /** Every road in, kerb side first. */
    roads: readonly Edge[];
}

/** The merges of a map, built with the junction table whenever the map changes. */
export interface MergeTable {
    /** By the id of a road into a merge. */
    joins: Map<string, MergeJoin>;
    /**
     * The roads of the weave zones (design section 7): the roads into a merge and those reached from
     * its road out through junctions with one road out, up to the road that ends at a split.
     */
    weave: Set<string>;
    /**
     * The roads of `weave` that end at a split (two or more roads out), and every road that ends at a
     * shallow split with painted lanes, after a merge or not (`shallowExits`, ADV-13). Their lanes lead
     * into each road out side by side, by the block of lanes that serves it (`LaneBlock`, section 7).
     */
    splits: Set<string>;
    /**
     * The roads where vehicles make room for each other's needed lane changes (ADV-13, section 13):
     * those that end at a painted shallow split (`shallowExits`) and those that lead only to one,
     * back to `weaveReach` before it. By road id, the length of the weaving section in metres:
     * from the first merge in that stretch to the split, or `sortLength` when there is none.
     */
    yields: Map<string, number>;
}

export const EMPTY_MERGES: MergeTable = {
    joins: new Map(),
    weave: new Set(),
    splits: new Set(),
    yields: new Map(),
};

/** Does a junction marked `merge` count as one? A plain junction with two or more roads in and one out. */
export function mergeApplies(node: Node, roadsIn: number): boolean {
    return node.merge === true && node.type === 'none' && roadsIn >= 2 && node.edges.length === 1;
}

/**
 * Why a junction's merge setting does nothing, in words for the editor, or null when it works (or
 * is not set). Counts the roads in from the map.
 */
export function mergeProblem(graph: Graph, node: Node): string | null {
    if (node.merge !== true) return null;
    if (node.type !== 'none')
        return 'Only a junction with no light, stop sign or spawn point can be a merge.';
    let roadsIn = 0;
    for (const e of graph.edges.values()) if (e.endNode === node) roadsIn++;
    if (roadsIn < 2) return 'A merge needs two or more roads coming in.';
    if (node.edges.length !== 1) return 'A merge needs exactly one road going out.';
    return null;
}

/**
 * The roads into a merge in order across the road out, kerb side first (design section 4). With
 * traffic on the left the road that turns most to the left onto the road out arrives from the left,
 * the kerb side; on the right it is mirrored. Ties go to the road id, so the order never depends on
 * map order.
 */
export function mergeOrder(
    roadsIn: readonly Edge[],
    out: Edge,
    drivingSide: 'left' | 'right' = DEFAULT_PARAMS.drivingSide
): Edge[] {
    const sign = drivingSide === 'left' ? -1 : 1;
    const keyed = roadsIn.map((e) => ({
        e,
        turn: Math.round(((headingChange(e, out) * 180) / Math.PI) * 1000),
    }));
    keyed.sort(
        (a, b) => sign * (a.turn - b.turn) || (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0)
    );
    return keyed.map((k) => k.e);
}

/** Builds the merge table of a map. Empty (and cheap) with no marked junction and no painted shallow split. */
export function buildMerges(
    graph: Graph,
    drivingSide: 'left' | 'right' = DEFAULT_PARAMS.drivingSide
): MergeTable {
    let marked = false;
    for (const node of graph.nodes.values()) if (node.merge === true) marked = true;
    const shallow = [...graph.edges.values()].filter((e) => shallowExits(e) !== null);
    if (!marked && shallow.length === 0) return EMPTY_MERGES;
    const incoming = new Map<string, Edge[]>();
    for (const e of graph.edges.values()) {
        const list = incoming.get(e.endNode.id);
        if (list) list.push(e);
        else incoming.set(e.endNode.id, [e]);
    }
    const joins = new Map<string, MergeJoin>();
    const weave = new Set<string>();
    const starts: Edge[] = [];
    for (const node of graph.nodes.values()) {
        const roadsIn = incoming.get(node.id) ?? [];
        if (!mergeApplies(node, roadsIn.length)) continue;
        const out = node.edges[0];
        const roads = mergeOrder(roadsIn, out, drivingSide);
        const total = roads.reduce((n, e) => n + e.laneCount, 0);
        let offset = 0;
        for (const e of roads) {
            joins.set(e.id, { node, out, roads, offset, total });
            offset += e.laneCount;
            weave.add(e.id);
        }
        starts.push(out);
    }
    // The weave zone runs on from each road out through junctions with one road out.
    for (const start of starts) {
        for (let e: Edge | undefined = start; e !== undefined && !weave.has(e.id);) {
            weave.add(e.id);
            const end: Node = e.endNode;
            e = end.edges.length === 1 && end.type !== 'inflow_outflow' ? end.edges[0] : undefined;
        }
    }
    const splits = new Set<string>();
    for (const id of weave) {
        const e = graph.edges.get(id);
        if (e !== undefined && e.endNode.edges.length >= 2) splits.add(id);
    }
    const yields = new Map<string, number>();
    const { weaveReach, sortLength } = DEFAULT_PARAMS.lanes;
    for (const split of shallow) {
        splits.add(split.id);
        // Back from the split, road by road; `start` is how far before the split's line each begins.
        const stretch = new Map([[split, cachedEdgeLength(split)]]);
        let merge = 0;
        for (const [road, start] of stretch) {
            const before = incoming.get(road.startNode.id) ?? [];
            if (mergeApplies(road.startNode, before.length)) merge = Math.max(merge, start);
            if (start >= weaveReach || road.startNode.edges.length !== 1) continue;
            for (const e of before)
                if (!stretch.has(e)) stretch.set(e, start + cachedEdgeLength(e));
        }
        const section = merge || sortLength;
        for (const road of stretch.keys()) {
            weave.add(road.id);
            yields.set(road.id, Math.max(section, yields.get(road.id) ?? 0));
        }
    }
    return { joins, weave, splits, yields };
}

/**
 * Every road with two or more lanes, with the roads that lead into it (the way back, a U-turn,
 * aside), for the lane-change check just past a joint (`followerBefore` in physics.ts). A vehicle
 * that changes lane a few metres into a road must not cut in on the vehicle still on the road
 * before that will enter that lane. ADV-10 checked this only where lanes end or roads merge (design
 * merges.md section 10); BUG-31 found the same overlaps at every joint, for example on a long road
 * drawn in pieces, so it is now every road. A road with one lane is left out: nobody changes lane
 * on it, so a map where every road has one lane runs as before.
 */
export function roadsBeforeJoints(graph: Graph): Map<string, Edge[]> {
    const into = new Map<string, Edge[]>();
    for (const e of graph.edges.values()) {
        const list = into.get(e.endNode.id);
        if (list) list.push(e);
        else into.set(e.endNode.id, [e]);
    }
    const result = new Map<string, Edge[]>();
    for (const edge of graph.edges.values()) {
        if (edge.laneCount < 2) continue;
        const before = (into.get(edge.startNode.id) ?? []).filter(
            (e) => e.id !== edge.pairedEdgeId
        );
        if (before.length > 0) result.set(edge.id, before);
    }
    return result;
}
