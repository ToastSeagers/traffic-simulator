import { describe, it, expect } from 'vitest';
import { PhysicsEngine } from '../src/physics.js';
import { makeGraph, BASE } from './helpers.js';

const physics = () => new PhysicsEngine({ getState: () => 'green', controllers: new Map() });

describe('edge length', () => {
    it('measures 0.001 degrees of latitude as 111.19 m', () => {
        const { edges } = makeGraph({ nodes: [[0, 0], [0, 0.001]], edges: [[0, 1]] });
        expect(physics().getEdgeLength(edges[0])).toBeCloseTo(111.19, 1);
    });

    it('measures 0.01 degrees of longitude at latitude -34 as about 922 m', () => {
        // 0.01 * 111,195 * cos(34 deg) = 921.8 m
        const { edges } = makeGraph({ nodes: [[0, 0], [0.01, 0]], edges: [[0, 1]] });
        expect(physics().getEdgeLength(edges[0])).toBeCloseTo(922, 0);
    });

    it('sums three legs when there are two control points', () => {
        const { graph, nodes, edges } = makeGraph({
            nodes: [[0, 0], [0.003, 0.002]],
            edges: [[0, 1]],
        });
        const cp1 = { lat: BASE.lat + 0.001, lng: BASE.lng };
        const cp2 = { lat: BASE.lat + 0.001, lng: BASE.lng + 0.002 };
        edges[0].controlPoints = [cp1, cp2];

        // Measure each leg as its own straight edge.
        const a = graph.addNode(BASE.lat, BASE.lng);
        const b = graph.addNode(cp1.lat, cp1.lng);
        const c = graph.addNode(cp2.lat, cp2.lng);
        const legs = [graph.addEdge(a, b), graph.addEdge(b, c), graph.addEdge(c, nodes[1])];
        const p = physics();
        const sum = legs.reduce((total, e) => total + p.getEdgeLength(e), 0);
        expect(p.getEdgeLength(edges[0])).toBeCloseTo(sum, 6);
    });

    it('is 0 for a zero-length edge and getVehiclePosition is not NaN', () => {
        const { edges } = makeGraph({ nodes: [[0, 0], [0, 0]], edges: [[0, 1]] });
        const p = physics();
        expect(p.getEdgeLength(edges[0])).toBe(0);
        const pos = p.getVehiclePosition({ edge: edges[0], progress: 0 });
        expect(Number.isNaN(pos.lat)).toBe(false);
        expect(Number.isNaN(pos.lng)).toBe(false);
        expect(Number.isNaN(pos.heading)).toBe(false);
    });

    it.todo('edge length is recalculated after a control point moves'); // BUG-02
});

describe('getVehiclePosition', () => {
    const setup = () => {
        const { edges, nodes } = makeGraph({ nodes: [[0, 0], [0, 0.002]], edges: [[0, 1]] });
        const p = physics();
        return { p, edge: edges[0], nodes, length: p.getEdgeLength(edges[0]) };
    };

    it('progress 0 is the start node', () => {
        const { p, edge, nodes } = setup();
        const pos = p.getVehiclePosition({ edge, progress: 0 });
        expect(pos.lat).toBeCloseTo(nodes[0].lat, 9);
        expect(pos.lng).toBeCloseTo(nodes[0].lng, 9);
    });

    it('half the length is the midpoint (within 1 m)', () => {
        const { p, edge, nodes, length } = setup();
        const pos = p.getVehiclePosition({ edge, progress: length / 2 });
        const midLat = (nodes[0].lat + nodes[1].lat) / 2;
        // 1 m is about 9e-6 degrees of latitude.
        expect(Math.abs(pos.lat - midLat)).toBeLessThan(9e-6);
    });

    it('clamps progress beyond the length to the end node', () => {
        const { p, edge, nodes, length } = setup();
        const pos = p.getVehiclePosition({ edge, progress: length + 500 });
        expect(pos.lat).toBeCloseTo(nodes[1].lat, 9);
        expect(pos.lng).toBeCloseTo(nodes[1].lng, 9);
    });
});
