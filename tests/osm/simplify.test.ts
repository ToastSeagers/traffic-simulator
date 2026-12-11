import { describe, it, expect } from 'vitest';
import { importOverpass } from '../../src/osm';
import { convertOverpass, validateResponse } from '../../src/osm/convert';
import { joinAtNode, projectedLength, splitEdgeAtPoint } from '../../src/osm/context';
import { simplifyGeometry, simplifyTopology } from '../../src/osm/simplify';
import type { ImportOptions, OverpassResponse } from '../../src/osm/types';
import { Graph } from '../../src/sim';
import type { Edge } from '../../src/sim';
import { KENILWORTH_BOX, M3_BOX, loadFixture, options, overpass } from './helpers';

const LAT = -34.005;
const LON = 18.466;
type N = [id: number, lat: number, lon: number];
const M_PER_LON = 111320 * Math.cos((LAT * Math.PI) / 180);
const M_PER_LAT = 110574;
/** A node `east` and `north` metres from the base point. */
const at = (id: number, east: number, north = 0): N => [
    id,
    LAT + north / M_PER_LAT,
    LON + east / M_PER_LON,
];
const road = { highway: 'residential', name: 'Test Road' };

/** The whole import in pieces, so a test can read the context. */
function run(json: OverpassResponse, over: Partial<ImportOptions> = {}) {
    const opts = options({ simplify: {}, ...over });
    const result = convertOverpass(validateResponse(json), opts);
    const before = { nodes: result.graph.nodes.size, edges: result.graph.edges.size };
    simplifyTopology(result.graph, result.ctx, result.summary, opts);
    simplifyGeometry(result.graph, result.ctx, result.summary, opts);
    return { ...result, before };
}

const edgeList = (g: Graph): Edge[] => [...g.edges.values()];

describe('simplify: topology', () => {
    it('a straight chain of five nodes becomes one edge', () => {
        // Two ways that meet at node 3: the converter keeps node 3 as a junction.
        const json = overpass({
            nodes: [at(1, 0), at(2, 10), at(3, 20), at(4, 30), at(5, 40)],
            ways: [
                [1, [1, 2, 3], road],
                [2, [3, 4, 5], road],
            ],
        });
        const { graph, before, summary } = run(json);
        expect(before).toEqual({ nodes: 3, edges: 4 });
        expect(graph.nodes.size).toBe(2);
        expect(graph.edges.size).toBe(2);
        const [forward, back] = edgeList(graph);
        expect(forward.pairedEdgeId).toBe(back.id);
        expect(back.pairedEdgeId).toBe(forward.id);
        expect(forward.osmWayIds).toEqual([1, 2]);
        expect(summary.simplify?.joined).toBe(1);
    });

    it('differing speed keeps the joint', () => {
        const json = overpass({
            nodes: [at(1, 0), at(2, 10), at(3, 20)],
            ways: [
                [1, [1, 2], road],
                [2, [2, 3], { ...road, maxspeed: '40' }],
            ],
        });
        const { graph } = run(json);
        expect(graph.nodes.size).toBe(3);
        expect(graph.edges.size).toBe(4);
    });

    it('differing name, class or one-way shape keeps the joint', () => {
        const nodes = [at(1, 0), at(2, 10), at(3, 20)];
        for (const second of [
            { ...road, name: 'Other Road' },
            { ...road, highway: 'tertiary' },
            { ...road, oneway: 'yes' },
        ]) {
            const json = overpass({
                nodes,
                ways: [
                    [1, [1, 2], road],
                    [2, [2, 3], second],
                ],
            });
            expect(run(json).graph.nodes.size).toBe(3);
        }
    });

    it('two junctions 12 m apart merge into one', () => {
        // A north-south road with a side road leaving each way, 12 m apart (a staggered crossing).
        const json = overpass({
            nodes: [
                at(1, 0, -20),
                at(2, 0, 0),
                at(3, 0, 11),
                at(4, 0, 30),
                at(5, -80, 0),
                at(6, 80, 11),
            ],
            ways: [
                [1, [1, 2, 3, 4], road],
                [2, [2, 5], { ...road, name: 'West Road' }],
                [3, [3, 6], { ...road, name: 'East Road' }],
            ],
        });
        const { graph, before, summary } = run(json);
        expect(before.nodes).toBe(6);
        expect(graph.nodes.size).toBe(5);
        expect(summary.simplify?.junctionsMerged).toBe(1);
        const hub = [...graph.nodes.values()].find((n) => n.edges.length === 4);
        expect(hub).toBeDefined();
        // The 12 m link between the two is gone and no edge has the hub at both ends.
        for (const e of graph.edges.values()) expect(e.startNode).not.toBe(e.endNode);
        expect(hub?.osmIds).toEqual([2, 3]);
    });

    it('does not merge junctions that are far apart, or a roundabout ring', () => {
        const far = overpass({
            nodes: [
                at(1, 0, -20),
                at(2, 0, 0),
                at(3, 0, 50),
                at(4, 0, 90),
                at(5, -80, 0),
                at(6, 80, 50),
            ],
            ways: [
                [1, [1, 2, 3, 4], road],
                [2, [2, 5], road],
                [3, [3, 6], road],
            ],
        });
        expect(run(far).graph.nodes.size).toBe(6);
        // A ring of four nodes about 10 m apart with an arm on each.
        const ring = overpass({
            nodes: [
                at(1, 0, 0),
                at(2, 10, 0),
                at(3, 10, 10),
                at(4, 0, 10),
                at(5, -80, 0),
                at(6, 90, 0),
                at(7, 90, 10),
                at(8, -80, 10),
            ],
            ways: [
                [1, [1, 2, 3, 4, 1], { ...road, junction: 'roundabout' }],
                [2, [1, 5], road],
                [3, [2, 6], road],
                [4, [3, 7], road],
                [5, [4, 8], road],
            ],
        });
        const { graph } = run(ring);
        expect(graph.nodes.size).toBe(8);
    });

    it('removes a short stub off a junction but keeps a long dead end', () => {
        const json = overpass({
            nodes: [at(1, -80), at(2, 0), at(3, 80), at(4, 0, 100), at(5, 0, 10), at(6, 0, -5)],
            ways: [
                [1, [1, 2, 3], road],
                [2, [2, 4], { ...road, name: 'Long Dead End' }],
                [3, [2, 5], { ...road, name: 'Stub Road' }],
                [4, [2, 6], { ...road, name: 'Other Stub' }],
            ],
        });
        // 5 is 10 m up and 6 is 5 m down: both are stubs. 4 is 100 m up: a real dead end.
        const { graph, summary } = run(json);
        expect(summary.simplify?.stubsRemoved).toBe(2);
        expect([...graph.nodes.values()].some((n) => n.osmIds?.includes(4))).toBe(true);
        expect([...graph.nodes.values()].some((n) => n.osmIds?.includes(5))).toBe(false);
    });

    it('islands are removed, but a piece with a boundary point stays', () => {
        const json = overpass({
            nodes: [
                at(1, 0),
                at(2, 100),
                at(3, 200),
                at(4, 100, 100),
                at(5, 100, -100),
                // a small cut-off road
                at(11, 300, 300),
                at(12, 340, 300),
                // a cut-off road that runs out of the box (north edge is at about +90 steps of 0.0001 * 100)
                at(21, 300, -300),
                [22, -34.0, 18.469] as N,
                [23, -33.99, 18.469] as N,
            ],
            ways: [
                [1, [1, 2, 3], { ...road, name: 'Block' }],
                [4, [2, 4], { ...road, name: 'Block' }],
                [5, [2, 5], { ...road, name: 'Block' }],
                [2, [11, 12], { ...road, name: 'Island Road' }],
                [3, [21, 22, 23], { ...road, name: 'Edge Road' }],
            ],
        });
        const { graph, summary } = run(json);
        expect(summary.simplify?.componentsDropped).toBe(1);
        const names = new Set(edgeList(graph).map((e) => e.name));
        expect(names.has('Island Road')).toBe(false);
        expect(names.has('Block')).toBe(true);
        expect(names.has('Edge Road')).toBe(true);
        expect([...graph.nodes.values()].filter((n) => n.type === 'inflow_outflow')).toHaveLength(
            1
        );
        expect(summary.warnings.some((w) => w.code === 'islands')).toBe(true);
    });

    it('a join that would create a duplicate pair is refused', () => {
        // 1-2 and 2-3 are the same road, but 1-3 is already a road of its own.
        const json = overpass({
            nodes: [at(1, 0), at(2, 40, 40), at(3, 80)],
            ways: [
                [1, [1, 2], road],
                [2, [2, 3], road],
                [3, [1, 3], { ...road, name: 'Direct Road' }],
            ],
        });
        const { graph } = run(json);
        expect(graph.nodes.size).toBe(3);
        expect(graph.edges.size).toBe(6);
    });

    it('ctx.edgePoints still lists every OSM node of a joined edge in order', () => {
        const json = overpass({
            nodes: [at(1, 0), at(2, 10), at(3, 20), at(4, 30), at(5, 40)],
            ways: [
                [1, [1, 2, 3], road],
                [2, [3, 4, 5], road],
            ],
        });
        const { graph, ctx } = run(json);
        const [forward, back] = edgeList(graph);
        expect(ctx.edgePoints.get(forward.id)).toEqual([1, 2, 3, 4, 5]);
        expect(ctx.edgePoints.get(back.id)).toEqual([5, 4, 3, 2, 1]);
        // Node 3 is no longer a graph node, and no entry points at a node that is gone.
        expect(ctx.graphNodeOf.has(3)).toBe(false);
        for (const id of ctx.graphNodeOf.values()) expect(graph.nodes.has(id)).toBe(true);
    });

    it('joins a one-way chain and keeps its direction', () => {
        const json = overpass({
            nodes: [at(1, 0), at(2, 10), at(3, 20)],
            ways: [
                [1, [1, 2], { ...road, oneway: 'yes' }],
                [2, [2, 3], { ...road, oneway: 'yes' }],
            ],
        });
        const { graph } = run(json);
        expect(graph.edges.size).toBe(1);
        const edge = edgeList(graph)[0];
        expect(edge.startNode.osmIds).toEqual([1]);
        expect(edge.endNode.osmIds).toEqual([3]);
        expect(edge.pairedEdgeId).toBeNull();
    });

    it('keeps boundary points', () => {
        // A road that runs out of the box at both ends, with a way split in the middle.
        const json = overpass({
            nodes: [
                [1, -34.02, 18.466],
                [2, -34.005, 18.466],
                [3, -33.99, 18.466],
            ],
            ways: [
                [1, [1, 2], road],
                [2, [2, 3], road],
            ],
        });
        const { graph } = run(json);
        const boundary = [...graph.nodes.values()].filter((n) => n.type === 'inflow_outflow');
        expect(boundary).toHaveLength(2);
        expect(graph.nodes.size).toBe(2);
    });
});

describe('simplify: geometry', () => {
    it('RDP keeps a right-angle bend and drops the points on straight legs', () => {
        const json = overpass({
            nodes: [
                at(1, 0),
                at(2, 20),
                at(3, 40),
                at(4, 60),
                at(5, 60, 20),
                at(6, 60, 40),
                at(7, 60, 60),
            ],
            ways: [[1, [1, 2, 3, 4, 5, 6, 7], road]],
        });
        const { graph, summary } = run(json);
        const [forward, back] = edgeList(graph);
        expect(forward.controlPoints).toHaveLength(1);
        expect(forward.controlPoints[0].lat).toBeCloseTo(LAT, 9);
        expect(forward.controlPoints[0].lng).toBeCloseTo(LON + 60 / M_PER_LON, 9);
        // The reverse edge mirrors it.
        expect(back.controlPoints).toEqual(forward.controlPoints);
        expect(summary.simplify?.controlPointsDropped).toBe(2 * 4);
    });

    it('keeps a bend that moves the line by more than 1.5 m and drops a smaller one', () => {
        const kept = overpass({
            nodes: [at(1, 0), at(2, 50, 3.3), at(3, 100)],
            ways: [[1, [1, 2, 3], road]],
        });
        // 3.3 m off the line.
        expect(edgeList(run(kept).graph)[0].controlPoints).toHaveLength(1);
        const dropped = overpass({
            nodes: [at(1, 0), at(2, 50, 1.1), at(3, 100)],
            ways: [[1, [1, 2, 3], road]],
        });
        expect(edgeList(run(dropped).graph)[0].controlPoints).toHaveLength(0);
    });
});

describe('simplify: surgery', () => {
    it('splitEdgeAtPoint splits both halves of a two-way road and keeps them paired', () => {
        const json = overpass({
            nodes: [at(1, 0), at(2, 20, 5), at(3, 40, -5), at(4, 60, 5), at(5, 80)],
            ways: [[1, [1, 2, 3, 4, 5], road]],
        });
        const { graph, ctx } = run(json, { simplify: false });
        const [forward] = edgeList(graph);
        const newNode = splitEdgeAtPoint(graph, ctx, forward.id, 1);
        expect(graph.nodes.get(newNode)?.osmIds).toEqual([3]);
        expect(graph.edges.size).toBe(4);
        for (const e of graph.edges.values()) {
            const pair = graph.edges.get(e.pairedEdgeId ?? '');
            expect(pair?.pairedEdgeId).toBe(e.id);
            expect(pair?.startNode).toBe(e.endNode);
            expect(pair?.endNode).toBe(e.startNode);
            expect(pair?.controlPoints).toEqual([...e.controlPoints].reverse());
            expect(projectedLength(ctx, e)).toBeGreaterThan(0);
        }
        expect(new Graph().fromJSON(graph.toJSON()).warnings).toEqual([]);
    });
});

describe('simplify: the fixtures', () => {
    const fixtures = [
        ['overpass-kenilworth', KENILWORTH_BOX],
        ['overpass-m3-newlands', M3_BOX],
    ] as const;

    for (const [name, box] of fixtures) {
        it(`${name} has fewer edges than before and every edge has positive length`, () => {
            const raw = importOverpass(loadFixture(name), options({ box }));
            const { graph, ctx, summary } = run(loadFixture(name) as OverpassResponse, { box });
            // The plain conversion, before simplifying and before signals are applied (OSM-04).
            const base = convertOverpass(
                validateResponse(loadFixture(name)),
                options({ box })
            ).graph;
            expect(summary.simplify?.nodesBefore).toBe(base.nodes.size);
            expect(graph.edges.size).toBeLessThan(base.edges.size);
            expect(graph.nodes.size).toBeLessThan(base.nodes.size);
            for (const e of graph.edges.values()) {
                expect(projectedLength(ctx, e)).toBeGreaterThan(0);
                expect(e.startNode).not.toBe(e.endNode);
            }
            // Boundary points all survive.
            const result = importOverpass(loadFixture(name), options({ box, simplify: {} }));
            expect(result.summary.boundaryNodes).toBe(raw.summary.boundaryNodes);
        });

        it(`${name} stays a valid map: no repeated directed pair, mirrored pairs, loads with no warnings`, () => {
            const { graph } = importOverpass(loadFixture(name), options({ box, simplify: {} }));
            const keys = edgeList(graph).map((e) => `${e.startNode.id}>${e.endNode.id}`);
            expect(new Set(keys).size).toBe(keys.length);
            for (const e of graph.edges.values()) {
                if (e.pairedEdgeId === null) continue;
                const pair = graph.edges.get(e.pairedEdgeId);
                expect(pair?.pairedEdgeId).toBe(e.id);
                expect(pair?.startNode).toBe(e.endNode);
                expect(pair?.endNode).toBe(e.startNode);
                expect(pair?.controlPoints).toEqual([...e.controlPoints].reverse());
            }
            expect(new Graph().fromJSON(graph.toJSON()).warnings).toEqual([]);
            for (const n of graph.nodes.values()) {
                expect(n.lat).toBeGreaterThanOrEqual(box.south - 1e-9);
                expect(n.lat).toBeLessThanOrEqual(box.north + 1e-9);
                expect(n.lng).toBeGreaterThanOrEqual(box.west - 1e-9);
                expect(n.lng).toBeLessThanOrEqual(box.east + 1e-9);
            }
        });

        it(`${name} has nothing left to join, and every kept joint has a reason`, () => {
            const { graph, ctx } = run(loadFixture(name) as OverpassResponse, { box });
            const before = graph.toJSON();
            let joints = 0;
            for (const node of [...graph.nodes.values()]) {
                // joinAtNode checks name, class, speed, lanes and one-way shape itself: it must refuse every one.
                expect(joinAtNode(graph, ctx, node.id), node.id).toBe(false);
                const around = edgeList(graph).filter(
                    (e) => e.startNode === node || e.endNode === node
                );
                const others = new Set(
                    around.map((e) => (e.startNode === node ? e.endNode.id : e.startNode.id))
                );
                if (node.type === 'none' && others.size === 2) joints++;
            }
            expect(graph.toJSON()).toBe(before);
            expect(joints).toBeGreaterThan(0);
        });

        it(`${name} gives byte-identical files whatever the element order`, () => {
            const json = loadFixture(name) as { elements: unknown[] };
            const a = importOverpass(json, options({ box, simplify: {} })).graph.toJSON();
            const b = importOverpass(json, options({ box, simplify: {} })).graph.toJSON();
            const reversed = { ...json, elements: [...json.elements].reverse() };
            const c = importOverpass(reversed, options({ box, simplify: {} })).graph.toJSON();
            expect(b).toBe(a);
            expect(c).toBe(a);
        });
    }
});
