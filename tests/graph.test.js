import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph } from '../src/graph.js';
import { makeGraph } from './helpers.js';

function roundTrip(json) {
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
            nodes: [[0, 0], [0.01, 0], [0.01, 0.01]],
            edges: [[0, 1, 40], [1, 2], [2, 1, 30]],
        });
        edges[0].controlPoints = [
            { lat: -33.999, lng: 18.502 },
            { lat: -33.998, lng: 18.504 },
        ];
        edges[1].pairedEdgeId = edges[2].id;
        edges[2].pairedEdgeId = edges[1].id;
        graph.nodes.get('node_1').type = 'traffic_light';
        graph.nodes.get('node_0').inflowRate = 12;

        const { first, second, out1, out2 } = roundTrip(graph.toJSON());
        expect(out2).toBe(out1);
        expect(out1).toBe(graph.toJSON());
        expect(second.nodeCounter).toBe(3);
        expect(second.edgeCounter).toBe(3);
        expect(first.edges.get('edge_0').controlPoints).toHaveLength(2);
        expect(second.edges.get('edge_1').pairedEdgeId).toBe('edge_2');
    });

    it('round trips the Kenilworth example', () => {
        const text = readFileSync(new URL('../examples/kenilworth-murray-road.json', import.meta.url), 'utf8');
        const original = JSON.parse(text);
        const { first, second, out1, out2 } = roundTrip(text);
        expect(out2).toBe(out1);
        expect(second.nodeCounter).toBe(original.nodeCounter);
        expect(second.edgeCounter).toBe(original.edgeCounter);
        expect(first.nodes.size).toBe(original.nodes.length);
        expect(first.edges.size).toBe(original.edges.length);
    });

    it('addEdge refuses a second edge in the same direction', () => {
        const { graph, nodes, edges } = makeGraph({ nodes: [[0, 0], [0.01, 0]], edges: [[0, 1]] });
        expect(graph.addEdge(nodes[0], nodes[1])).toBeNull();
        expect(graph.edges.size).toBe(1);
        expect(nodes[0].edges).toEqual([edges[0]]);
        // The reverse direction is allowed.
        expect(graph.addEdge(nodes[1], nodes[0])).not.toBeNull();
    });

    it('removeNode removes its edges and the entries in startNode.edges', () => {
        const { graph, nodes } = makeGraph({
            nodes: [[0, 0], [0.01, 0], [0.02, 0]],
            edges: [[0, 1], [1, 2], [2, 1], [0, 2]],
        });
        graph.removeNode(nodes[1]);
        expect(graph.nodes.has('node_1')).toBe(false);
        expect([...graph.edges.keys()]).toEqual(['edge_3']);
        expect(nodes[0].edges.map((e) => e.id)).toEqual(['edge_3']);
        expect(nodes[2].edges).toEqual([]);
    });

    it('gives a node loaded without phaseTimings the default [15,15,15,15]', () => {
        const graph = new Graph();
        graph.fromJSON(
            JSON.stringify({
                nodes: [{ id: 'node_0', lat: -34, lng: 18.5, name: 'A', type: 'none' }],
                edges: [],
            })
        );
        expect(graph.nodes.get('node_0').phaseTimings).toEqual([15, 15, 15, 15]);
        expect(graph.nodes.get('node_0').inflowRate).toBe(0);
    });

    it.todo('fromJSON leaves the old map untouched when the file is invalid'); // BUG-01
});
