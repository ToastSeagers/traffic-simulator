import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, MapFileError } from '../../src/sim/graph';
import { makeGraph, must } from './helpers';
import type { ChangeReason } from '../../src/sim/graph';

function roundTrip(json: string) {
    const first = new Graph();
    first.fromJSON(json);
    const out1 = first.toJSON();
    const second = new Graph();
    second.fromJSON(out1);
    return { first, second, out1, out2: second.toJSON() };
}

describe('Graph save and load', () => {
    it('round trips a small graph with control points and a paired edge', () => {
        const { graph, edges } = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0],
                [0.01, 0.01],
            ],
            edges: [
                [0, 1, 40],
                [1, 2],
                [2, 1, 30],
            ],
        });
        edges[0].controlPoints = [
            { lat: -33.999, lng: 18.502 },
            { lat: -33.998, lng: 18.504 },
        ];
        edges[1].pairedEdgeId = edges[2].id;
        edges[2].pairedEdgeId = edges[1].id;
        must(graph.nodes.get('node_1')).type = 'traffic_light';
        must(graph.nodes.get('node_0')).inflowRate = 12;

        const { first, second, out1, out2 } = roundTrip(graph.toJSON());
        expect(out2).toBe(out1);
        expect(out1).toBe(graph.toJSON());
        expect(second.nodeCounter).toBe(3);
        expect(second.edgeCounter).toBe(3);
        expect(must(first.edges.get('edge_0')).controlPoints).toHaveLength(2);
        expect(must(second.edges.get('edge_1')).pairedEdgeId).toBe('edge_2');
    });

    it('round trips the Kenilworth example', () => {
        const text = readFileSync(
            new URL('../../examples/kenilworth-murray-road.json', import.meta.url),
            'utf8'
        );
        const original = JSON.parse(text);
        const { first, second, out1, out2 } = roundTrip(text);
        expect(out2).toBe(out1);
        expect(second.nodeCounter).toBe(original.nodeCounter);
        expect(second.edgeCounter).toBe(original.edgeCounter);
        expect(first.nodes.size).toBe(original.nodes.length);
        expect(first.edges.size).toBe(original.edges.length);
    });

    it('addEdge refuses a second edge in the same direction', () => {
        const { graph, nodes, edges } = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0],
            ],
            edges: [[0, 1]],
        });
        expect(graph.addEdge(nodes[0], nodes[1])).toBeNull();
        expect(graph.edges.size).toBe(1);
        expect(nodes[0].edges).toEqual([edges[0]]);
        // The reverse direction is allowed.
        expect(graph.addEdge(nodes[1], nodes[0])).not.toBeNull();
    });

    it('removeNode removes its edges and the entries in startNode.edges', () => {
        const { graph, nodes } = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0],
                [0.02, 0],
            ],
            edges: [
                [0, 1],
                [1, 2],
                [2, 1],
                [0, 2],
            ],
        });
        graph.removeNode(nodes[1]);
        expect(graph.nodes.has('node_1')).toBe(false);
        expect([...graph.edges.keys()]).toEqual(['edge_3']);
        expect(nodes[0].edges.map((e) => e.id)).toEqual(['edge_3']);
        expect(nodes[2].edges).toEqual([]);
    });

    it('gives a node loaded without phaseTimings an empty timings object', () => {
        const graph = new Graph();
        graph.fromJSON(
            JSON.stringify({
                nodes: [{ id: 'node_0', lat: -34, lng: 18.5, name: 'A', type: 'none' }],
                edges: [],
            })
        );
        expect(must(graph.nodes.get('node_0')).phaseTimings).toEqual({});
        expect(must(graph.nodes.get('node_0')).inflowRate).toBe(0);
    });

    it('fromJSON leaves the old map untouched when the file is invalid', () => {
        const { graph, nodes, edges } = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0],
            ],
            edges: [[0, 1]],
        });
        const before = graph.toJSON();
        const nodeMap = graph.nodes;
        for (const bad of [
            '{"foo":1}',
            'not json',
            '[]',
            '{"nodes":{},"edges":[]}',
            '{"version":99,"nodes":[],"edges":[]}',
        ]) {
            expect(() => graph.fromJSON(bad)).toThrow(MapFileError);
        }
        expect(graph.toJSON()).toBe(before);
        expect(graph.nodes).toBe(nodeMap);
        expect(graph.nodes.get('node_0')).toBe(nodes[0]);
        expect(graph.edges.get('edge_0')).toBe(edges[0]);
    });
});

const file = (extra = {}) =>
    JSON.stringify({
        nodes: [
            { id: 'node_0', lat: -34, lng: 18.5 },
            { id: 'node_1', lat: -34.01, lng: 18.5 },
        ],
        edges: [{ id: 'edge_0', startNodeId: 'node_0', endNodeId: 'node_1' }],
        ...extra,
    });

describe('Graph.fromJSON validation (BUG-01)', () => {
    it('rejects {"foo":1} and leaves the graph unchanged', () => {
        const { graph } = makeGraph({ nodes: [[0, 0]], edges: [] });
        const before = graph.toJSON();
        expect(() => graph.fromJSON('{"foo":1}')).toThrow(/list of nodes/);
        expect(graph.toJSON()).toBe(before);
    });

    it('rejects invalid JSON', () => {
        expect(() => new Graph().fromJSON('{nope')).toThrow(/not valid JSON/);
    });

    it('rejects nodes that is not an array', () => {
        expect(() => new Graph().fromJSON('{"nodes":"x","edges":[]}')).toThrow(MapFileError);
    });

    it('rejects a top level that is not an object, a huge file and too many nodes', () => {
        expect(() => new Graph().fromJSON('[1]')).toThrow(/top level/);
        expect(() => new Graph().fromJSON(' '.repeat(5 * 1024 * 1024 + 1))).toThrow(/too big/);
        const many = JSON.stringify({ nodes: new Array(5001).fill({}), edges: [] });
        expect(() => new Graph().fromJSON(many)).toThrow(/too big/);
    });

    it('version greater than supported is rejected, a missing version is accepted', () => {
        expect(() => new Graph().fromJSON(file({ version: 4 }))).toThrow(/newer version/);
        expect(() => new Graph().fromJSON(file({ version: 1 }))).not.toThrow();
        expect(() => new Graph().fromJSON(file({ version: 2 }))).not.toThrow();
        expect(() => new Graph().fromJSON(file())).not.toThrow();
        expect(JSON.parse(new Graph().toJSON()).version).toBe(3);
    });

    it('skips edge with missing endpoint and reports a warning', () => {
        const graph = new Graph();
        const text = JSON.stringify({
            nodes: [{ id: 'node_0', lat: -34, lng: 18.5 }],
            edges: [{ id: 'edge_0', startNodeId: 'node_0', endNodeId: 'node_9' }],
        });
        const { warnings } = graph.fromJSON(text);
        expect(graph.edges.size).toBe(0);
        expect(warnings).toHaveLength(1);
    });

    it('skips duplicate edge and self-loop', () => {
        const graph = new Graph();
        const { warnings } = graph.fromJSON(
            file({
                edges: [
                    { id: 'edge_0', startNodeId: 'node_0', endNodeId: 'node_1' },
                    { id: 'edge_1', startNodeId: 'node_0', endNodeId: 'node_1' },
                    { id: 'edge_2', startNodeId: 'node_1', endNodeId: 'node_1' },
                ],
            })
        );
        expect([...graph.edges.keys()]).toEqual(['edge_0']);
        expect(must(graph.nodes.get('node_0')).edges).toHaveLength(1);
        expect(warnings).toHaveLength(2);
    });

    it('skips nodes with bad ids, duplicate ids or out-of-range positions', () => {
        const graph = new Graph();
        const { warnings } = graph.fromJSON(
            JSON.stringify({
                nodes: [
                    { id: 'node_0', lat: -34, lng: 18.5 },
                    { id: 'node_0', lat: -34, lng: 18.6 },
                    { id: 7, lat: -34, lng: 18.5 },
                    { id: 'node_2', lat: 91, lng: 18.5 },
                    { id: 'node_3', lat: -34, lng: null },
                ],
                edges: [],
            })
        );
        expect([...graph.nodes.keys()]).toEqual(['node_0']);
        expect(warnings).toHaveLength(4);
    });

    it('unknown node type becomes none, bad names get a default, bad timings are repaired', () => {
        const graph = new Graph();
        graph.fromJSON(
            JSON.stringify({
                nodes: [
                    {
                        id: 'node_4',
                        lat: -34,
                        lng: 18.5,
                        type: 'roundabout',
                        name: 5,
                        phaseTimings: 'x',
                    },
                    { id: 'odd', lat: -34, lng: 18.5, phaseTimings: [1, 500, 20] },
                ],
                edges: [],
            })
        );
        const a = must(graph.nodes.get('node_4'));
        expect(a.type).toBe('none');
        expect(a.name).toBe('Intersection 4');
        expect(a.phaseTimings).toEqual({});
        expect(must(graph.nodes.get('odd')).name).toBe('Intersection odd');
        // Legacy positional timings with no roads to attach to: nothing to keep, and the stray 5 and 120 are reported.
        expect(must(graph.nodes.get('odd')).phaseTimings).toEqual({});
    });

    it('clamps speed limit and inflow rate', () => {
        const graph = new Graph();
        graph.fromJSON(
            JSON.stringify({
                nodes: [
                    { id: 'node_0', lat: -34, lng: 18.5, inflowRate: 900 },
                    { id: 'node_1', lat: -34.01, lng: 18.5, inflowRate: 'lots' },
                    { id: 'node_2', lat: -34.02, lng: 18.5, inflowRate: -3 },
                ],
                edges: [
                    { id: 'edge_0', startNodeId: 'node_0', endNodeId: 'node_1', speedLimit: 500 },
                    { id: 'edge_1', startNodeId: 'node_1', endNodeId: 'node_2', speedLimit: 1 },
                    {
                        id: 'edge_2',
                        startNodeId: 'node_2',
                        endNodeId: 'node_0',
                        speedLimit: 'fast',
                    },
                ],
            })
        );
        expect(must(graph.nodes.get('node_0')).inflowRate).toBe(100);
        expect(must(graph.nodes.get('node_1')).inflowRate).toBe(0);
        expect(must(graph.nodes.get('node_2')).inflowRate).toBe(0);
        expect(must(graph.edges.get('edge_0')).speedLimit).toBe(120);
        expect(must(graph.edges.get('edge_1')).speedLimit).toBe(10);
        expect(must(graph.edges.get('edge_2')).speedLimit).toBe(60);
    });

    it('replaces bad controlPoints with an empty list', () => {
        const graph = new Graph();
        graph.fromJSON(
            file({
                edges: [
                    {
                        id: 'edge_0',
                        startNodeId: 'node_0',
                        endNodeId: 'node_1',
                        controlPoints: [{ lat: 1 }],
                    },
                ],
            })
        );
        expect(must(graph.edges.get('edge_0')).controlPoints).toEqual([]);
    });

    it('derives counters so addNode after load does not reuse an id', () => {
        const graph = new Graph();
        graph.fromJSON(
            JSON.stringify({
                nodes: [0, 1, 2, 3, 4].map((i) => ({
                    id: `node_${i}`,
                    lat: -34 - i / 100,
                    lng: 18.5,
                })),
                edges: [{ id: 'edge_6', startNodeId: 'node_0', endNodeId: 'node_1' }],
            })
        );
        expect(graph.addNode(-35, 18.5).id).toBe('node_5');
        expect(
            must(graph.addEdge(must(graph.nodes.get('node_1')), must(graph.nodes.get('node_2')))).id
        ).toBe('edge_7');
    });

    it('drops pairedEdgeId when partner does not point back', () => {
        const graph = new Graph();
        graph.fromJSON(
            file({
                edges: [
                    {
                        id: 'edge_0',
                        startNodeId: 'node_0',
                        endNodeId: 'node_1',
                        pairedEdgeId: 'edge_1',
                    },
                    {
                        id: 'edge_1',
                        startNodeId: 'node_1',
                        endNodeId: 'node_0',
                        pairedEdgeId: null,
                    },
                    {
                        id: 'edge_2',
                        startNodeId: 'node_0',
                        endNodeId: 'node_1',
                        pairedEdgeId: 'edge_gone',
                    },
                ],
            })
        );
        expect(must(graph.edges.get('edge_0')).pairedEdgeId).toBeNull();
        expect(must(graph.edges.get('edge_1')).pairedEdgeId).toBeNull();
    });

    it('keeps a valid pairedEdgeId', () => {
        const graph = new Graph();
        const { warnings } = graph.fromJSON(
            file({
                edges: [
                    {
                        id: 'edge_0',
                        startNodeId: 'node_0',
                        endNodeId: 'node_1',
                        pairedEdgeId: 'edge_1',
                    },
                    {
                        id: 'edge_1',
                        startNodeId: 'node_1',
                        endNodeId: 'node_0',
                        pairedEdgeId: 'edge_0',
                    },
                ],
            })
        );
        expect(must(graph.edges.get('edge_0')).pairedEdgeId).toBe('edge_1');
        expect(warnings).toEqual([]);
    });

    it('round-trips toJSON then fromJSON', () => {
        const { graph } = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0],
            ],
            edges: [
                [0, 1, 50],
                [1, 0, 50],
            ],
        });
        graph.view = { lat: -34, lng: 18.5, zoom: 15 };
        const text = graph.toJSON();
        const copy = new Graph();
        const { warnings } = copy.fromJSON(text);
        expect(warnings).toEqual([]);
        expect(copy.toJSON()).toBe(text);
    });

    it('keeps the Graph object and its node list wiring after a load', () => {
        const graph = new Graph();
        graph.fromJSON(file());
        const edge = must(graph.edges.get('edge_0'));
        expect(must(graph.nodes.get('node_0')).edges).toEqual([edge]);
        expect(edge.startNode).toBe(must(graph.nodes.get('node_0')));
    });
});

describe('Graph map view (BUG-01)', () => {
    it('saves and restores the view, and leaves it out when unset', () => {
        const graph = new Graph();
        expect(JSON.parse(graph.toJSON()).view).toBeUndefined();
        graph.view = { lat: -33.9, lng: 18.4, zoom: 14 };
        const copy = new Graph();
        copy.fromJSON(graph.toJSON());
        expect(copy.view).toEqual({ lat: -33.9, lng: 18.4, zoom: 14 });
    });

    it('ignores an invalid view with a warning, and a missing view gives null', () => {
        const graph = new Graph();
        const { warnings } = graph.fromJSON(file({ view: { lat: 'x', lng: 18, zoom: 5 } }));
        expect(graph.view).toBeNull();
        expect(warnings).toHaveLength(1);
        graph.fromJSON(file());
        expect(graph.view).toBeNull();
    });

    it('getBounds covers every node, or is null for an empty map', () => {
        expect(new Graph().getBounds()).toBeNull();
        const graph = new Graph();
        graph.fromJSON(file());
        expect(graph.getBounds()).toEqual({ south: -34.01, west: 18.5, north: -34, east: 18.5 });
    });
});

describe('Graph.onChange (BUG-04)', () => {
    it('graph.onChange fires for addNode, addEdge, removeEdge, removeNode and fromJSON', () => {
        const graph = new Graph();
        const reasons: ChangeReason[] = [];
        graph.onChange((reason) => reasons.push(reason));

        const a = graph.addNode(-34, 18.5);
        const b = graph.addNode(-34.001, 18.5);
        expect(reasons).toEqual(['edit', 'edit']);

        const edge = must(graph.addEdge(a, b));
        expect(reasons.length).toBe(3);
        graph.addEdge(a, b); // duplicate: nothing was added
        expect(reasons.length).toBe(3);

        graph.removeEdge(edge);
        expect(reasons.length).toBe(4);

        graph.addEdge(a, b);
        reasons.length = 0;
        graph.removeNode(a); // one notice, after the node and its roads are gone
        expect(reasons).toEqual(['edit']);
        expect(graph.nodes.has(a.id)).toBe(false);

        reasons.length = 0;
        graph.fromJSON(new Graph().toJSON());
        expect(reasons).toEqual(['import']);

        reasons.length = 0;
        graph.notifyChanged();
        expect(reasons).toEqual(['edit']);
    });

    it('onChange does not fire when fromJSON throws', () => {
        const graph = new Graph();
        let calls = 0;
        graph.onChange(() => calls++);
        expect(() => graph.fromJSON('not json')).toThrow(MapFileError);
        expect(() => graph.fromJSON('{"nodes": 1, "edges": []}')).toThrow(MapFileError);
        expect(calls).toBe(0);
    });
});

describe('run seed in the map file (CORE-03)', () => {
    const withRun = (run: unknown) =>
        JSON.stringify({ version: 3, nodes: [], edges: [], nodeCounter: 0, edgeCounter: 0, run });

    it('saves the seed and loads it back', () => {
        const graph = new Graph();
        graph.run = { seed: 4000000000 };
        const out = JSON.parse(graph.toJSON());
        expect(out.run).toEqual({ seed: 4000000000 });
        const back = new Graph();
        expect(back.fromJSON(graph.toJSON()).warnings).toEqual([]);
        expect(back.run.seed).toBe(4000000000);
    });

    it('an older file without a run loads with seed 1 and no warning', () => {
        const graph = new Graph();
        graph.run = { seed: 55 };
        const { warnings } = graph.fromJSON(
            JSON.stringify({ version: 2, nodes: [], edges: [], nodeCounter: 0, edgeCounter: 0 })
        );
        expect(warnings).toEqual([]);
        expect(graph.run.seed).toBe(1);
    });

    it('accepts seed 0 and the largest seed, and ignores other keys in run', () => {
        const graph = new Graph();
        expect(graph.fromJSON(withRun({ seed: 0 })).warnings).toEqual([]);
        expect(graph.run.seed).toBe(0);
        expect(graph.fromJSON(withRun({ seed: 4294967295, warmupSeconds: 60 })).warnings).toEqual(
            []
        );
        expect(graph.run.seed).toBe(4294967295);
    });

    it('a bad seed falls back to 1 with a warning instead of refusing the map', () => {
        for (const bad of [{ seed: -1 }, { seed: 1.5 }, { seed: '7' }, { seed: 4294967296 }, 5]) {
            const graph = new Graph();
            graph.run = { seed: 9 };
            const { warnings } = graph.fromJSON(withRun(bad));
            expect(warnings.some((w) => /run number/.test(w))).toBe(true);
            expect(graph.run.seed).toBe(1);
        }
    });

    it('a rejected file leaves the current seed alone', () => {
        const graph = new Graph();
        graph.run = { seed: 9 };
        expect(() => graph.fromJSON('{"nodes":5}')).toThrow(MapFileError);
        expect(graph.run.seed).toBe(9);
    });
});
