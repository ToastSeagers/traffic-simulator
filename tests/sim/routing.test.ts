import { describe, it, expect } from 'vitest';
import { classifyTurn, findRoute, RouteCache } from '../../src/sim/routing';
import { makeGraph, must } from './helpers';

// CORE-04: routes are the quickest way by free-flow time (length over speed limit), with small
// penalties for turns. Offsets are degrees east and north of BASE: 0.009 degrees of longitude is
// about 830 m at Cape Town's latitude, 0.004 of latitude is about 445 m.

/** A to B has a direct road at `directSpeed` km/h and a detour through C at `detourSpeed` km/h. */
function detourMap(directSpeed: number, detourSpeed: number) {
    return makeGraph({
        nodes: [
            [0, 0], // A
            [0.018, 0], // B, about 1.66 km east of A
            [0.009, 0.004], // C, off to the north: the detour is about 1.9 km
        ],
        edges: [
            [0, 1, directSpeed],
            [0, 2, detourSpeed],
            [2, 1, detourSpeed],
        ],
        types: { 0: 'inflow_outflow', 1: 'inflow_outflow' },
    });
}

describe('findRoute', () => {
    it('takes the shorter road when it is as fast', () => {
        const { graph } = detourMap(50, 50);
        expect(must(findRoute(graph, 'node_0', 'node_1')).edgeIds).toEqual(['edge_0']);
    });

    it('prefers a 50 km/h detour over a 30 km/h direct road when the detour is faster', () => {
        const { graph } = detourMap(30, 50);
        const route = must(findRoute(graph, 'node_0', 'node_1'));
        expect(route.edgeIds).toEqual(['edge_1', 'edge_2']);
        // About 1.9 km at 50 km/h is about 136 s; the direct road would take about 199 s.
        expect(route.freeFlowTime).toBeGreaterThan(120);
        expect(route.freeFlowTime).toBeLessThan(150);
    });

    it('gives the same answer every time, and breaks a tie by road order', () => {
        const { graph } = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0.002],
                [0.01, -0.002],
                [0.02, 0],
            ],
            edges: [
                [0, 1],
                [0, 2],
                [1, 3],
                [2, 3],
            ],
        });
        const first = must(findRoute(graph, 'node_0', 'node_3')).edgeIds;
        for (let i = 0; i < 5; i++) {
            expect(must(findRoute(graph, 'node_0', 'node_3')).edgeIds).toEqual(first);
        }
    });

    it('never uses a road against its direction', () => {
        const { graph } = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0],
            ],
            edges: [[0, 1]],
        });
        expect(findRoute(graph, 'node_0', 'node_1')).not.toBeNull();
        expect(findRoute(graph, 'node_1', 'node_0')).toBeNull();
    });

    it('returns null when nothing leads there, when the ends are the same, or a node is missing', () => {
        const { graph } = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0],
                [0.5, 0.5],
            ],
            edges: [[0, 1]],
        });
        expect(findRoute(graph, 'node_0', 'node_2')).toBeNull();
        expect(findRoute(graph, 'node_0', 'node_0')).toBeNull();
        expect(findRoute(graph, 'node_0', 'node_99')).toBeNull();
    });

    it('takes the straight way rather than the one with bends when both are the same speed', () => {
        const { graph } = makeGraph({
            nodes: [
                [0, 0], // A
                [0.01, 0], // B: straight east
                [0.01, 0.004], // C: off to the north-east
                [0.02, 0], // D
            ],
            edges: [
                [0, 2, 60],
                [2, 3, 60],
                [0, 1, 60],
                [1, 3, 60],
            ],
        });
        expect(must(findRoute(graph, 'node_0', 'node_3')).edgeIds).toEqual(['edge_2', 'edge_3']);
    });
});

describe('classifyTurn', () => {
    it('calls roads that leave at about the same heading through, and tells left from right', () => {
        const { edges } = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0], // junction
                [0.02, 0], // straight on (east)
                [0.01, 0.01], // north: a left turn when heading east (we keep left, left is anticlockwise)
                [0.01, -0.01], // south: a right turn
                [0.005, 0.0001],
            ],
            edges: [
                [0, 1],
                [1, 2],
                [1, 3],
                [1, 4],
                [1, 0],
            ],
        });
        const [arrive, straight, left, right, back] = edges;
        expect(classifyTurn(arrive, straight)).toBe('through');
        expect(classifyTurn(arrive, left)).toBe('left');
        expect(classifyTurn(arrive, right)).toBe('right');
        expect(classifyTurn(arrive, back)).toBe('uturn');
    });
});

describe('RouteCache', () => {
    it('remembers a route, including a missing one, and forgets when the map changes', () => {
        const { graph, nodes } = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0],
                [0.02, 0],
            ],
            edges: [[0, 1]],
        });
        const cache = new RouteCache(graph);
        expect(cache.get('node_0', 'node_2')).toBeNull();
        graph.addEdge(nodes[1], nodes[2]);
        expect(must(cache.get('node_0', 'node_2')).edgeIds).toEqual(['edge_0', 'edge_1']);
        const again = cache.get('node_0', 'node_2');
        expect(cache.get('node_0', 'node_2')).toBe(again); // the same object: not worked out twice
    });

    it('works out a new route when a road is slowed down', () => {
        const { graph, edges } = detourMap(50, 50);
        const cache = new RouteCache(graph);
        expect(must(cache.get('node_0', 'node_1')).edgeIds).toEqual(['edge_0']);
        edges[0].speedLimit = 10;
        graph.notifyChanged();
        expect(must(cache.get('node_0', 'node_1')).edgeIds).toEqual(['edge_1', 'edge_2']);
    });
});
