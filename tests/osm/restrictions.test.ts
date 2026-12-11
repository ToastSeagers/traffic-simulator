import { describe, it, expect } from 'vitest';
import { importOverpass, mergeGraphs } from '../../src/osm';
import type { OverpassRelation, OverpassResponse } from '../../src/osm/types';
import { Graph } from '../../src/sim';
import type { Edge, Node } from '../../src/sim';
import { KENILWORTH_BOX, loadFixture, options, overpass } from './helpers';

const LAT = -34.005;
const LON = 18.466;
const M_PER_LON = 111320 * Math.cos((LAT * Math.PI) / 180);
const M_PER_LAT = 110574;
type N = [id: number, lat: number, lon: number, tags?: Record<string, string>];
const at = (id: number, east: number, north = 0): N => [
    id,
    LAT + north / M_PER_LAT,
    LON + east / M_PER_LON,
];
const road = { highway: 'residential', name: 'Test Road' };

type Member = OverpassRelation['members'][number];
const restriction = (
    id: number,
    tags: Record<string, string>,
    from: number,
    via: Member | number,
    to: number
): OverpassRelation => ({
    type: 'relation',
    id,
    tags: { type: 'restriction', ...tags },
    members: [
        { type: 'way', ref: from, role: 'from' },
        typeof via === 'number' ? { type: 'node', ref: via, role: 'via' } : via,
        { type: 'way', ref: to, role: 'to' },
    ],
});

/**
 * A crossroads with the centre at node 10 and four ways that each end there: 1 from the west, 2 to
 * the east, 3 from the south, 4 to the north. `westBend` puts a bend node (11) on the west arm.
 * Every way is two-way.
 */
function crossroads(
    relations: OverpassRelation[],
    { westBend = false }: { westBend?: boolean } = {}
): OverpassResponse {
    return overpass({
        nodes: [
            at(1, -120),
            ...(westBend ? [at(11, -60, 3)] : []),
            at(10, 0),
            at(2, 120),
            at(3, 0, -120),
            at(4, 0, 120),
        ],
        ways: [
            [1, westBend ? [1, 11, 10] : [1, 10], road],
            [2, [10, 2], road],
            [3, [3, 10], road],
            [4, [10, 4], road],
        ],
        relations,
    });
}

const centre = (g: Graph): Node => {
    const found = [...g.nodes.values()].find((n) => n.osmIds?.includes(10));
    if (!found) throw new Error('no centre node');
    return found;
};
const into = (g: Graph, node: Node, way: number): Edge => {
    const found = [...g.edges.values()].find(
        (e) => e.endNode === node && e.osmWayIds?.includes(way)
    );
    if (!found) throw new Error(`no road from way ${way}`);
    return found;
};
const out = (node: Node, way: number): Edge => {
    const found = node.edges.find((e) => e.osmWayIds?.includes(way));
    if (!found) throw new Error(`no road to way ${way}`);
    return found;
};

describe('restrictions: no_* relations', () => {
    it('restrictions: no_right_turn bans that one movement', () => {
        // Heading east on way 1, the right turn goes south (way 3).
        const { graph, summary } = importOverpass(
            crossroads([restriction(100, { restriction: 'no_right_turn' }, 1, 10, 3)]),
            options()
        );
        const c = centre(graph);
        expect(c.bannedTurns).toEqual([[into(graph, c, 1).id, out(c, 3).id]]);
        expect(summary.restrictions).toMatchObject({ found: 1, imported: 1, bans: 1 });
        expect(summary.restrictions.notImported.total).toBe(0);
        expect(summary.warnings.some((w) => w.code === 'restrictions')).toBe(false);
        // No other junction got a ban.
        const banned = [...graph.nodes.values()].filter((n) => n.bannedTurns);
        expect(banned).toEqual([c]);
    });

    it('matches after simplifying, when the from road was joined through a bend node', () => {
        const { graph, summary } = importOverpass(
            crossroads([restriction(100, { restriction: 'no_left_turn' }, 1, 10, 4)], {
                westBend: true,
            }),
            options({ simplify: {} })
        );
        const c = centre(graph);
        const from = into(graph, c, 1);
        expect(from.controlPoints.length).toBeGreaterThan(0); // the bend node became a bend point
        expect(c.bannedTurns).toEqual([[from.id, out(c, 4).id]]);
        expect(summary.restrictions.bans).toBe(1);
    });

    it('bans a U-turn back along the same way', () => {
        const { graph } = importOverpass(
            crossroads([restriction(100, { restriction: 'no_u_turn' }, 1, 10, 1)]),
            options()
        );
        const c = centre(graph);
        expect(c.bannedTurns).toEqual([[into(graph, c, 1).id, out(c, 1).id]]);
    });

    it('ignores a ban that is for another vehicle, or that excludes cars', () => {
        const { graph, summary } = importOverpass(
            crossroads([
                restriction(100, { 'restriction:bus': 'no_left_turn' }, 1, 10, 4),
                restriction(101, { restriction: 'no_left_turn', except: 'psv;motorcar' }, 1, 10, 4),
                restriction(102, { restriction: 'no_right_turn', except: 'bicycle' }, 1, 10, 3),
            ]),
            options()
        );
        expect(summary.restrictions).toMatchObject({ found: 3, notForCars: 2, bans: 1 });
        expect(centre(graph).bannedTurns).toHaveLength(1);
    });

    it('reads restriction:motorcar in place of restriction', () => {
        const { graph } = importOverpass(
            crossroads([
                restriction(
                    100,
                    { restriction: 'no_left_turn', 'restriction:motorcar': 'no_right_turn' },
                    1,
                    10,
                    3
                ),
            ]),
            options()
        );
        const c = centre(graph);
        expect(c.bannedTurns).toEqual([[into(graph, c, 1).id, out(c, 3).id]]);
    });
});

describe('restrictions: only_* relations', () => {
    it('restrictions: only_straight_on bans every other exit', () => {
        const { graph, summary } = importOverpass(
            crossroads([restriction(100, { restriction: 'only_straight_on' }, 1, 10, 2)]),
            options()
        );
        const c = centre(graph);
        const from = into(graph, c, 1);
        // Left (north) and right (south) are banned; straight on (east) is not. The U-turn back
        // west is impossible at a crossroads already, so it is not listed.
        expect(c.bannedTurns).toEqual(
            expect.arrayContaining([
                [from.id, out(c, 4).id],
                [from.id, out(c, 3).id],
            ])
        );
        expect(c.bannedTurns).toHaveLength(2);
        expect(summary.restrictions).toMatchObject({ imported: 1, bans: 2 });
    });

    it('only_right_turn bans straight on and left', () => {
        const { graph } = importOverpass(
            crossroads([restriction(100, { restriction: 'only_right_turn' }, 1, 10, 3)]),
            options()
        );
        const c = centre(graph);
        const from = into(graph, c, 1);
        expect(c.bannedTurns).toEqual(
            expect.arrayContaining([
                [from.id, out(c, 2).id],
                [from.id, out(c, 4).id],
            ])
        );
        expect(c.bannedTurns).toHaveLength(2);
    });
});

describe('restrictions: not imported', () => {
    it('a via-way relation is reported as not imported', () => {
        const viaWay: Member = { type: 'way', ref: 2, role: 'via' };
        const { graph, summary } = importOverpass(
            crossroads([restriction(100, { restriction: 'no_left_turn' }, 1, viaWay, 4)]),
            options()
        );
        expect(summary.restrictions.notImported).toMatchObject({ total: 1, viaWay: 1 });
        expect(summary.restrictions.bans).toBe(0);
        expect(centre(graph).bannedTurns).toBeUndefined();
        const warning = summary.warnings.find((w) => w.code === 'restrictions');
        expect(warning?.message).toMatch(/1 turn restriction was not imported/);
    });

    it('a relation that names a way that was not imported is "could not be matched"', () => {
        const { summary } = importOverpass(
            crossroads([restriction(100, { restriction: 'no_left_turn' }, 99, 10, 4)]),
            options()
        );
        expect(summary.restrictions.notImported).toMatchObject({ total: 1, unmatched: 1 });
    });

    it('a restriction we do not use (no_entry) is counted, not guessed', () => {
        const { summary } = importOverpass(
            crossroads([restriction(100, { restriction: 'no_entry' }, 1, 10, 4)]),
            options()
        );
        expect(summary.restrictions.notImported).toMatchObject({ total: 1, unsupported: 1 });
    });

    it('a restriction at a point that stopped being a junction is not matched', () => {
        // Node 11 only bends way 1, so simplifying turns it into a bend point.
        const { summary } = importOverpass(
            crossroads([restriction(100, { restriction: 'no_left_turn' }, 1, 11, 4)], {
                westBend: true,
            }),
            options({ simplify: {} })
        );
        expect(summary.restrictions.notImported.unmatched).toBe(1);
    });
});

describe('restrictions: real data and adding to a map', () => {
    it('the Kenilworth fixture accounts for every relation', () => {
        const { summary } = importOverpass(loadFixture('overpass-kenilworth'), {
            ...options({ box: KENILWORTH_BOX, simplify: {} }),
        });
        const r = summary.restrictions;
        expect(r.found).toBeGreaterThan(0);
        expect(r.imported + r.notImported.total + r.notForCars).toBe(r.found);
    });

    it('Add to my map carries the bans across with the new road ids', () => {
        const incoming = importOverpass(
            crossroads([restriction(100, { restriction: 'no_right_turn' }, 1, 10, 3)]),
            options()
        ).graph;
        const empty = new Graph();
        const base = empty.addNode(LAT - 0.01, LON - 0.01); // far away, so nothing joins
        base.type = 'inflow_outflow';
        const { graph } = mergeGraphs(empty, incoming);
        const c = [...graph.nodes.values()].find((n) => n.osmIds?.includes(10));
        if (!c) throw new Error('no centre');
        expect(c.bannedTurns).toHaveLength(1);
        const [fromId, toId] = (c.bannedTurns ?? [])[0];
        expect(graph.edges.get(fromId)?.endNode).toBe(c);
        expect(graph.edges.get(toId)?.startNode).toBe(c);
        expect(graph.edges.get(fromId)?.osmWayIds).toContain(1);
        expect(graph.edges.get(toId)?.osmWayIds).toContain(3);
        // The saved file keeps them.
        const again = new Graph();
        again.fromJSON(graph.toJSON());
        expect(again.nodes.get(c.id)?.bannedTurns).toEqual(c.bannedTurns);
    });
});
