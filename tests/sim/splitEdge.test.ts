import { describe, it, expect } from 'vitest';
import { BASE, makeGraph, must } from './helpers';
import { Graph } from '../../src/sim/graph';
import { nearestPointOnPath } from '../../src/sim/geometry';

/** A road from (0,0) to (0.01,0) with a bend point on each side of the middle. */
function bentRoad() {
    const made = makeGraph({
        nodes: [
            [0, 0],
            [0.01, 0],
        ],
        edges: [[0, 1, 40]],
    });
    const road = must(made.edges[0]);
    road.controlPoints = [
        { lat: BASE.lat + 0.001, lng: BASE.lng + 0.002 },
        { lat: BASE.lat + 0.001, lng: BASE.lng + 0.008 },
    ];
    return { ...made, road };
}

describe('Graph.splitEdge', () => {
    it('splitEdge on a one-way road creates two edges and keeps control points on the right sides', () => {
        const { graph, nodes, road } = bentRoad();
        const [a, b] = nodes;
        const [cp1, cp2] = road.controlPoints;
        // Click on the middle of the straight run between the two bend points.
        const n = graph.splitEdge(road, BASE.lat + 0.001, BASE.lng + 0.005);

        expect(graph.edges.has(road.id)).toBe(false);
        expect(graph.edges.size).toBe(2);
        const first = must(a.edges.find((e) => e.endNode === n));
        const second = must(n.edges.find((e) => e.endNode === b));
        expect(first.controlPoints).toEqual([cp1]);
        expect(second.controlPoints).toEqual([cp2]);
        expect(first.pairedEdgeId).toBeNull();
        expect(second.pairedEdgeId).toBeNull();
        // The new node sits on the road, where it was clicked.
        // (the road is a smooth curve, so within a few metres of the spot clicked)
        expect(n.lat).toBeCloseTo(BASE.lat + 0.001, 3);
        expect(n.lng).toBeCloseTo(BASE.lng + 0.005, 3);
        expect(n.type).toBe('none');
        expect(graph.nodes.get(n.id)).toBe(n);
    });

    it('splitEdge on a two-way road keeps both pairings', () => {
        const { graph, nodes, road } = bentRoad();
        const [a, b] = nodes;
        const back = must(graph.addEdge(b, a));
        graph.pairEdges(road, back);
        const [cp1, cp2] = road.controlPoints;
        const n = graph.splitEdge(road, BASE.lat + 0.001, BASE.lng + 0.005);

        expect(graph.edges.size).toBe(4);
        const aToN = must(a.edges.find((e) => e.endNode === n));
        const nToB = must(n.edges.find((e) => e.endNode === b));
        const bToN = must(b.edges.find((e) => e.endNode === n));
        const nToA = must(n.edges.find((e) => e.endNode === a));
        expect(aToN.pairedEdgeId).toBe(nToA.id);
        expect(nToA.pairedEdgeId).toBe(aToN.id);
        expect(nToB.pairedEdgeId).toBe(bToN.id);
        expect(bToN.pairedEdgeId).toBe(nToB.id);
        // Each direction has its own copy of the bend points, in its own order.
        expect(aToN.controlPoints).toEqual([cp1]);
        expect(nToB.controlPoints).toEqual([cp2]);
        expect(bToN.controlPoints).toEqual([cp2]);
        expect(nToA.controlPoints).toEqual([cp1]);
        expect(aToN.controlPoints[0]).not.toBe(nToA.controlPoints[0]);
    });

    it('splitEdge keeps speed limit', () => {
        const { graph, nodes, road } = bentRoad();
        const [a, b] = nodes;
        const back = must(graph.addEdge(b, a, 50));
        graph.pairEdges(road, back); // pairing copies the first road's limit (40)
        back.speedLimit = 50;
        const n = graph.splitEdge(road, BASE.lat, BASE.lng + 0.005);
        for (const e of graph.edges.values()) {
            const forward = e.startNode === a || e.endNode === b;
            expect(e.speedLimit).toBe(forward ? 40 : 50);
        }
        expect(n.edges).toHaveLength(2);
    });

    it('notifies the listeners once and bumps the revision', () => {
        const { graph, road } = bentRoad();
        const back = must(graph.addEdge(road.endNode, road.startNode));
        graph.pairEdges(road, back);
        let calls = 0;
        graph.onChange(() => calls++);
        const before = graph.revision;
        graph.splitEdge(road, BASE.lat, BASE.lng + 0.005);
        expect(calls).toBe(1);
        expect(graph.revision).toBe(before + 1);
    });

    it('moves green time to the road that now arrives, and drops the removed road entry', () => {
        const { graph, nodes, road } = bentRoad();
        const [a, b] = nodes;
        const back = must(graph.addEdge(b, a));
        graph.pairEdges(road, back);
        a.type = 'traffic_light';
        b.type = 'traffic_light';
        b.phaseTimings[road.id] = 33;
        a.phaseTimings[back.id] = 21;
        const n = graph.splitEdge(road, BASE.lat, BASE.lng + 0.005);
        const nToB = must(n.edges.find((e) => e.endNode === b));
        const nToA = must(n.edges.find((e) => e.endNode === a));
        expect(b.phaseTimings).toEqual({ [nToB.id]: 33 });
        expect(a.phaseTimings).toEqual({ [nToA.id]: 21 });
        expect(n.phaseTimings).toEqual({});
    });

    it('leaves trips alone and keeps the start node edge order', () => {
        const { graph, nodes, road } = bentRoad();
        const [a, b] = nodes;
        const c = graph.addNode(BASE.lat + 0.01, BASE.lng);
        must(graph.addEdge(a, c));
        a.type = 'inflow_outflow';
        b.type = 'inflow_outflow';
        graph.setDemand([{ from: a.id, to: b.id, vehPerHour: 120 }]);
        const n = graph.splitEdge(road, BASE.lat, BASE.lng + 0.005);
        expect(graph.demand).toEqual([{ from: a.id, to: b.id, vehPerHour: 120 }]);
        expect(a.edges[0].endNode).toBe(n);
        expect(a.edges[1].endNode).toBe(c);
    });

    it('survives a save and load', () => {
        const { graph, road } = bentRoad();
        graph.splitEdge(road, BASE.lat + 0.001, BASE.lng + 0.005);
        const copy = new Graph();
        copy.fromJSON(graph.toJSON());
        expect(copy.toJSON()).toBe(graph.toJSON());
    });
});

describe('nearestPointOnPath', () => {
    const path = [
        { lat: 0, lng: 0 },
        { lat: 0, lng: 0.01 },
        { lat: 0.01, lng: 0.01 },
    ];

    it('projects onto the nearest segment and says which one', () => {
        const on = nearestPointOnPath(path, 0.002, 0.005);
        expect(on.index).toBe(0);
        expect(on.lat).toBeCloseTo(0, 12);
        expect(on.lng).toBeCloseTo(0.005, 12);
        expect(nearestPointOnPath(path, 0.005, 0.012).index).toBe(1);
    });

    it('stops at the ends of the path', () => {
        const before = nearestPointOnPath(path, 0, -0.5);
        expect(before).toEqual({ index: 0, lat: 0, lng: 0 });
    });
});
