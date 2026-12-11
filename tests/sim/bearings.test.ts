import { describe, it, expect } from 'vitest';
import { bearingRadians, getDistanceInMetres } from '../../src/sim/geometry';
import type { Edge } from '../../src/sim/graph';
import { PhysicsEngine } from '../../src/sim/physics';
import { groupEdgesIntoPhases } from '../../src/sim/signals';
import { makeGraph, StubLights, vehicleAt } from './helpers';

const COS_LAT = Math.cos((34 * Math.PI) / 180);
const deg = (r: number) => (r * 180) / Math.PI;

// Node offsets (raw degrees) that put a point about 0.001 degrees of latitude away on the ground at a true
// angle (degrees, 0 = east, counter-clockwise).
const trueOffset = (angleDeg: number, size = 0.001): [number, number] => {
    const r = (angleDeg * Math.PI) / 180;
    return [(Math.cos(r) * size) / COS_LAT, Math.sin(r) * size];
};

describe('bearingRadians', () => {
    it('for a true 45 degree ground bearing at -34 degrees latitude is pi/4', () => {
        const lat1 = -34;
        const lng1 = 18.5;
        const dLat = 0.001;
        const dLng = 0.001 / COS_LAT;
        expect(
            Math.abs(bearingRadians(lat1, lng1, lat1 + dLat, lng1 + dLng) - Math.PI / 4)
        ).toBeLessThan(1e-3);
        // The raw lat/lng angle is the bug: it is about 5 degrees out here.
        expect(Math.abs(Math.atan2(dLat, dLng) - Math.PI / 4)).toBeGreaterThan(0.05);
    });

    it('is 0 due east and pi/2 due north', () => {
        expect(bearingRadians(-34, 18.5, -34, 18.6)).toBeCloseTo(0, 6);
        expect(bearingRadians(-34, 18.5, -33.9, 18.5)).toBeCloseTo(Math.PI / 2, 6);
        expect(bearingRadians(-34, 18.5, -34, 18.4)).toBeCloseTo(Math.PI, 6);
    });
});

describe('getDistanceInMetres', () => {
    it('is unchanged by the move to geo.js (0.001 degrees of latitude is 111.19 m)', () => {
        expect(getDistanceInMetres(0, 0, 0.001, 0)).toBeCloseTo(111.19, 1);
    });
});

describe('vehicle heading', () => {
    it('is pi/4 on a road that is truly north-east on the ground', () => {
        const [dx, dy] = trueOffset(45);
        const { edges } = makeGraph({
            nodes: [
                [0, 0],
                [dx, dy],
            ],
            edges: [[0, 1]],
        });
        const physics = new PhysicsEngine(new StubLights('green'));
        const pos = physics.getVehiclePosition(vehicleAt(edges[0], 10));
        expect(Math.abs(pos.heading - Math.PI / 4)).toBeLessThan(1e-3);
    });
});

describe('groupEdgesIntoPhases with ground bearings', () => {
    it('pairs two roads that are truly opposite in ground terms even though their raw lat/lng angles differ by more than 45 degrees', () => {
        // Roads arrive heading true 45 and true 268 degrees. On the ground they are 43
        // degrees from exactly opposite (inside the 45 degree tolerance). Their raw
        // lat/lng angles are 39.7 and 267.6, which is 47.9 from opposite (outside it).
        const heads = [45, 268];
        const nodes: [number, number][] = [[0, 0]];
        const edges: [number, number][] = [];
        heads.forEach((h, i) => {
            const [dx, dy] = trueOffset(h);
            nodes.push([-dx, -dy]);
            edges.push([i + 1, 0]);
        });
        const made = makeGraph({ nodes, edges, types: { 0: 'traffic_light' } });

        const rawAngle = (e: Edge) =>
            deg(Math.atan2(e.endNode.lat - e.startNode.lat, e.endNode.lng - e.startNode.lng));
        const raw = made.edges.map((e) => ((rawAngle(e) % 360) + 360) % 360);
        expect(Math.abs(raw[1] - ((raw[0] + 180) % 360))).toBeGreaterThan(45);

        const phases = groupEdgesIntoPhases(made.edges);
        expect(phases).toHaveLength(1);
        expect(phases[0].edges).toHaveLength(2);
    });
});
