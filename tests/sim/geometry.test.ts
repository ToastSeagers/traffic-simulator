import { describe, it, expect } from 'vitest';
import { PhysicsEngine } from '../../src/sim/physics';
import { Graph } from '../../src/sim/graph';
import { makeGraph, BASE, must, StubLights, vehicleAt } from './helpers';

const physics = () => new PhysicsEngine(new StubLights('green'));

describe('edge length', () => {
    it('measures 0.001 degrees of latitude as 111.19 m', () => {
        const { edges } = makeGraph({
            nodes: [
                [0, 0],
                [0, 0.001],
            ],
            edges: [[0, 1]],
        });
        expect(physics().getEdgeLength(edges[0])).toBeCloseTo(111.19, 1);
    });

    it('measures 0.01 degrees of longitude at latitude -34 as about 922 m', () => {
        // 0.01 * 111,195 * cos(34 deg) = 921.8 m
        const { edges } = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0],
            ],
            edges: [[0, 1]],
        });
        expect(physics().getEdgeLength(edges[0])).toBeCloseTo(922, 0);
    });

    it('sums three legs when there are two control points', () => {
        const { graph, nodes, edges } = makeGraph({
            nodes: [
                [0, 0],
                [0.003, 0.002],
            ],
            edges: [[0, 1]],
        });
        const cp1 = { lat: BASE.lat + 0.001, lng: BASE.lng };
        const cp2 = { lat: BASE.lat + 0.001, lng: BASE.lng + 0.002 };
        edges[0].controlPoints = [cp1, cp2];

        // Measure each leg as its own straight edge.
        const a = graph.addNode(BASE.lat, BASE.lng);
        const b = graph.addNode(cp1.lat, cp1.lng);
        const c = graph.addNode(cp2.lat, cp2.lng);
        const legs = [
            must(graph.addEdge(a, b)),
            must(graph.addEdge(b, c)),
            must(graph.addEdge(c, nodes[1])),
        ];
        const p = physics();
        const sum = legs.reduce((total, e) => total + p.getEdgeLength(e), 0);
        // The road is a smooth curve through the bend points (UX-15): close to the sum of the legs.
        expect(Math.abs(p.getEdgeLength(edges[0]) - sum) / sum).toBeLessThan(0.03);
    });

    it('is 0 for a zero-length edge and getVehiclePosition is not NaN', () => {
        const { edges } = makeGraph({
            nodes: [
                [0, 0],
                [0, 0],
            ],
            edges: [[0, 1]],
        });
        const p = physics();
        expect(p.getEdgeLength(edges[0])).toBe(0);
        const pos = p.getVehiclePosition(vehicleAt(edges[0], 0));
        expect(Number.isNaN(pos.lat)).toBe(false);
        expect(Number.isNaN(pos.lng)).toBe(false);
        expect(Number.isNaN(pos.heading)).toBe(false);
    });

    it('edge length is recalculated after a control point moves', () => {
        const { graph, nodes, edges } = makeGraph({
            nodes: [
                [0, 0],
                [0.002, 0],
            ],
            edges: [[0, 1]],
        });
        const p = physics();
        p.getEdgeLength(edges[0]); // cache the straight length first

        const cp = { lat: BASE.lat + 0.01, lng: BASE.lng + 0.001 };
        edges[0].controlPoints = [cp];
        graph.invalidateEdge(edges[0]);

        // Expected: the two legs, each measured as its own straight edge.
        const a = graph.addNode(nodes[0].lat, nodes[0].lng);
        const b = graph.addNode(cp.lat, cp.lng);
        const legs = [must(graph.addEdge(a, b)), must(graph.addEdge(b, nodes[1]))];
        const expected = legs.reduce((total, e) => total + p.getEdgeLength(e), 0);
        // The road is a smooth curve through the bend point (UX-15), within 1% of the two legs.
        expect(Math.abs(p.getEdgeLength(edges[0]) - expected) / expected).toBeLessThan(0.01);
        expect(expected).toBeGreaterThan(p.getEdgeLength(legs[0]));
    });

    it('moving a node drops the cached length of every road touching it', () => {
        const { graph, nodes, edges } = makeGraph({
            nodes: [
                [0, 0],
                [0.001, 0],
                [0.002, 0],
            ],
            edges: [
                [0, 1],
                [1, 2],
            ],
        });
        const p = physics();
        const before = [p.getEdgeLength(edges[0]), p.getEdgeLength(edges[1])];

        nodes[1].lat = BASE.lat + 0.001; // drag the middle node north, off the straight line
        graph.invalidateNode(nodes[1]);

        const after = [p.getEdgeLength(edges[0]), p.getEdgeLength(edges[1])];
        expect(after[0]).toBeGreaterThan(before[0]);
        expect(after[1]).toBeGreaterThan(before[1]);
    });

    it('a new graph with the same edge ids gets its own lengths', () => {
        const short = makeGraph({
            nodes: [
                [0, 0],
                [0.001, 0],
            ],
            edges: [[0, 1]],
        }).graph.toJSON();
        const long = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0],
            ],
            edges: [[0, 1]],
        }).graph.toJSON();
        const p = physics(); // one engine, as in the app: it is reused across imports

        const g1 = new Graph();
        g1.fromJSON(short);
        expect(p.getEdgeLength(must(g1.edges.get('edge_0')))).toBeLessThan(200);

        const g2 = new Graph();
        g2.fromJSON(long);
        expect(p.getEdgeLength(must(g2.edges.get('edge_0')))).toBeCloseTo(922, 0);
    });
});

describe('getVehiclePosition', () => {
    const setup = () => {
        const { edges, nodes } = makeGraph({
            nodes: [
                [0, 0],
                [0, 0.002],
            ],
            edges: [[0, 1]],
        });
        const p = physics();
        return { p, edge: edges[0], nodes, length: p.getEdgeLength(edges[0]) };
    };

    it('progress 0 is the start node', () => {
        const { p, edge, nodes } = setup();
        const pos = p.getVehiclePosition(vehicleAt(edge, 0));
        expect(pos.lat).toBeCloseTo(nodes[0].lat, 9);
        expect(pos.lng).toBeCloseTo(nodes[0].lng, 9);
    });

    it('half the length is the midpoint (within 1 m)', () => {
        const { p, edge, nodes, length } = setup();
        const pos = p.getVehiclePosition(vehicleAt(edge, length / 2));
        const midLat = (nodes[0].lat + nodes[1].lat) / 2;
        // 1 m is about 9e-6 degrees of latitude.
        expect(Math.abs(pos.lat - midLat)).toBeLessThan(9e-6);
    });

    it('clamps progress beyond the length to the end node', () => {
        const { p, edge, nodes, length } = setup();
        const pos = p.getVehiclePosition(vehicleAt(edge, length + 500));
        expect(pos.lat).toBeCloseTo(nodes[1].lat, 9);
        expect(pos.lng).toBeCloseTo(nodes[1].lng, 9);
    });
});

describe('getVehiclePosition on a road with bend points (CORE-12)', () => {
    // An L: 0.001 degrees north, then 0.001 degrees east.
    const setup = () => {
        const { edges, nodes, graph } = makeGraph({
            nodes: [
                [0, 0],
                [0.001, 0.001],
            ],
            edges: [[0, 1]],
        });
        const edge = edges[0];
        edge.controlPoints = [{ lat: BASE.lat + 0.001, lng: BASE.lng }];
        edge.lengthMetres = null;
        return { p: physics(), edge, nodes, graph };
    };

    it('finds the right segment and heading on either side of the bend', () => {
        const { p, edge } = setup();
        const first = p.getEdgeLength(edge) * 0.25;
        const second = p.getEdgeLength(edge) * 0.75;
        const a = p.getVehiclePosition(vehicleAt(edge, first));
        const b = p.getVehiclePosition(vehicleAt(edge, second));
        expect(Math.abs(a.heading - Math.PI / 2)).toBeLessThan(0.2); // north (a smooth curve)
        expect(a.lng).toBeCloseTo(BASE.lng, 3);
        expect(Math.abs(b.heading)).toBeLessThan(0.15); // east (the road is a smooth curve now)
        expect(b.lat).toBeCloseTo(BASE.lat + 0.001, 3);
        expect(b.lng).toBeGreaterThan(BASE.lng);
    });

    it('measures the road again after its length has been cleared by an edit', () => {
        const { p, edge } = setup();
        const before = p.getVehiclePosition(vehicleAt(edge, 150));
        // Move the bend point: the road is longer, and clearing the length is how edits say so.
        edge.controlPoints = [{ lat: BASE.lat + 0.003, lng: BASE.lng }];
        edge.lengthMetres = null;
        const after = p.getVehiclePosition(vehicleAt(edge, 150));
        expect(after.lat).not.toBeCloseTo(before.lat, 6);
        expect(after.lng).toBeCloseTo(BASE.lng, 3); // still on the first, northward, stretch
        expect(p.getEdgeLength(edge)).toBeGreaterThan(400);
    });
});
