/**
 * Turn restrictions (OSM-09). Runs on the finished junctions, after OSM-03 has merged and joined
 * them and OSM-04 has set the controls, and turns each `type=restriction` relation that applies to
 * cars into banned turns on the junction (`node.bannedTurns`, `[fromEdgeId, toEdgeId]`).
 *
 * Matching after simplification: a relation names a `from` way, a `via` node and a `to` way. The via
 * node is looked up in `ctx.graphNodeOf`, which context.ts keeps up to date when junctions are merged
 * or turned into bend points, so a node that is no longer a junction is "not matched". The from road
 * is the road that ends at that junction and carries the from way's id in `osmWayIds` (simplifying
 * unions the way ids of roads it joins); the to road is the road that starts there and carries the to
 * way's id. When several roads qualify, the one whose full OSM point list (`ctx.edgePoints`, which
 * thinning never touches) ends or starts on the via point wins. Still more than one, or none, and the
 * relation is not matched: guessing would ban the wrong turn.
 *
 * `no_*` bans the one movement. `only_*` bans every other road leaving that junction from the same
 * approach (a U-turn back the way the car came is already impossible away from dead ends, so it is
 * not listed). Relations that are for other vehicles only (`restriction:bus`, `except=motorcar`),
 * that use a road as the via, or that cannot be matched are counted in the summary, not imported.
 */
import type { Edge, Graph, Node } from '../sim';
import { banTurn } from '../sim';
import type { ImportContext, ImportSummary, OverpassRelation } from './types';

/** What a restriction value does: `no` bans that movement, `only` bans every other exit. */
const VALUES: Record<string, 'no' | 'only'> = {
    no_left_turn: 'no',
    no_right_turn: 'no',
    no_u_turn: 'no',
    no_straight_on: 'no',
    only_left_turn: 'only',
    only_right_turn: 'only',
    only_u_turn: 'only',
    only_straight_on: 'only',
};

const CAR_KEYS = ['restriction:motorcar', 'restriction:motor_vehicle'];

type Reason = 'viaWay' | 'unmatched' | 'unsupported';

/** Whether a relation is for cars, and the value that applies to them. */
function carValue(tags: Record<string, string>): { value: string | null; forCars: boolean } {
    const except = (tags.except ?? '').split(';').map((s) => s.trim());
    if (except.includes('motorcar') || except.includes('motor_vehicle')) {
        return { value: null, forCars: false };
    }
    for (const key of CAR_KEYS)
        if (tags[key] !== undefined) return { value: tags[key], forCars: true };
    if (tags.restriction !== undefined) return { value: tags.restriction, forCars: true };
    // Only a restriction for some other kind of vehicle (restriction:bus and so on) is left.
    const other = Object.keys(tags).some(
        (k) => k.startsWith('restriction:') && !k.endsWith(':conditional')
    );
    return { value: null, forCars: !other };
}

/** Narrows roads to the one whose OSM point list touches `point` at the given end, if that decides it. */
function narrow(ctx: ImportContext, roads: Edge[], point: number, end: 'first' | 'last'): Edge[] {
    if (roads.length < 2) return roads;
    const touching = roads.filter((e) => {
        const points = ctx.edgePoints.get(e.id) ?? [];
        return (end === 'first' ? points[0] : points[points.length - 1]) === point;
    });
    return touching.length > 0 ? touching : roads;
}

interface Parts {
    from: number;
    to: number;
    viaNode: number | null;
    viaWay: boolean;
}

function readMembers(rel: OverpassRelation): Parts | null {
    const from = rel.members.filter((m) => m.role === 'from');
    const to = rel.members.filter((m) => m.role === 'to');
    const via = rel.members.filter((m) => m.role === 'via');
    if (via.some((m) => m.type === 'way')) {
        return { from: 0, to: 0, viaNode: null, viaWay: true };
    }
    if (
        from.length !== 1 ||
        to.length !== 1 ||
        via.length !== 1 ||
        from[0].type !== 'way' ||
        to[0].type !== 'way' ||
        via[0].type !== 'node'
    ) {
        return null;
    }
    return { from: from[0].ref, to: to[0].ref, viaNode: via[0].ref, viaWay: false };
}

/** Banned turns from the restriction relations of the response. Fills `summary.restrictions`. */
export function applyRestrictions(graph: Graph, ctx: ImportContext, summary: ImportSummary): void {
    const stats = summary.restrictions;
    stats.found = ctx.relations.length;
    const fail = (reason: Reason): void => {
        stats.notImported[reason]++;
        stats.notImported.total++;
    };

    for (const rel of ctx.relations) {
        const tags = rel.tags ?? {};
        const { value, forCars } = carValue(tags);
        if (!forCars) {
            stats.notForCars++;
            continue;
        }
        const parts = readMembers(rel);
        if (parts?.viaWay) {
            fail('viaWay');
            continue;
        }
        const kind = value === null ? undefined : VALUES[value];
        if (!parts || parts.viaNode === null || kind === undefined) {
            fail('unsupported');
            continue;
        }
        const nodeId = ctx.graphNodeOf.get(parts.viaNode);
        const via: Node | undefined = nodeId === undefined ? undefined : graph.nodes.get(nodeId);
        if (!via || via.type === 'inflow_outflow') {
            fail('unmatched');
            continue;
        }
        const arriving = narrow(
            ctx,
            [...graph.edges.values()].filter(
                (e) => e.endNode === via && (e.osmWayIds ?? []).includes(parts.from)
            ),
            parts.viaNode,
            'last'
        );
        const leaving = narrow(
            ctx,
            via.edges.filter((e) => (e.osmWayIds ?? []).includes(parts.to)),
            parts.viaNode,
            'first'
        );
        if (arriving.length !== 1 || leaving.length !== 1) {
            fail('unmatched');
            continue;
        }
        const [from] = arriving;
        const [to] = leaving;
        let added = 0;
        if (kind === 'no') {
            if (banTurn(via, from.id, to.id)) added++;
        } else {
            for (const other of via.edges) {
                if (other === to) continue;
                // A U-turn is already impossible except at a dead end.
                if (other.endNode === from.startNode && via.edges.length > 1) continue;
                if (banTurn(via, from.id, other.id)) added++;
            }
        }
        stats.imported++;
        stats.bans += added;
    }

    if (stats.notImported.total > 0) {
        const parts: string[] = [];
        const { viaWay, unmatched, unsupported } = stats.notImported;
        if (viaWay > 0) parts.push(`${viaWay} use a road, not a point, as the junction`);
        if (unmatched > 0) parts.push(`${unmatched} could not be matched to the imported roads`);
        if (unsupported > 0) parts.push(`${unsupported} are of a kind the simulator does not use`);
        const n = stats.notImported.total;
        summary.warnings.push({
            code: 'restrictions',
            message: `${n} turn ${n === 1 ? 'restriction was' : 'restrictions were'} not imported: ${parts.join(', ')}. Check the junctions in question and add the bans by hand if they matter.`,
        });
    }
}
