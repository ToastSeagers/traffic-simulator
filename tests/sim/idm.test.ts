import { describe, it, expect } from 'vitest';
import { PhysicsEngine } from '../../src/sim/physics';
import { Vehicle } from '../../src/sim/vehicle';
import { calculateIDM } from '../../src/sim/idm';
import { DEFAULT_PARAMS } from '../../src/sim/params';
import { TrafficLightSystem } from '../../src/sim/signals';
import { addTrip, makeGraph, StubLights, must } from './helpers';

const redLight = () => new StubLights('red');
const DT_MS = 50;
let clockMs = 0; // simulated time passed to update(), as the app passes the frame timestamp

// 300 m of due-north road: 300 / 111,195 degrees of latitude.
const METRES_300 = 300 / 111194.93;

function approachGraph(lengthDeg = METRES_300, speed = 50) {
    return makeGraph({
        nodes: [
            [0, 0],
            [0, lengthDeg],
        ],
        edges: [[0, 1, speed]],
        types: { 0: 'inflow_outflow', 1: 'inflow_outflow' },
    });
}

function withInflow(g: ReturnType<typeof approachGraph>, rate: number) {
    addTrip(g.graph, 'node_0', 'node_1', rate * 60); // rate is vehicles per minute
    return g;
}

describe('IDM at a red light', () => {
    it('stops the first car just before the light (stub red light)', () => {
        const g = withInflow(approachGraph(), 60);
        const physics = new PhysicsEngine(redLight());
        const length = physics.getEdgeLength(g.edges[0]);
        for (let i = 0; i < 90 * (1000 / DT_MS); i++)
            physics.update(DT_MS, g.graph, (clockMs += DT_MS));

        const first = physics.vehicles[0];
        expect(first.speed).toBeLessThan(0.1);
        expect(first.progress).toBeLessThan(length);
        expect(first.progress).toBeGreaterThan(length - 8);
        // The IDM stops about s0 = 2 m short (measured: 1.97 m); pin within about half a metre.
        expect(length - first.progress).toBeGreaterThan(1.5);
        expect(length - first.progress).toBeLessThan(2.5);
    });

    it('queues cars behind it without overlap (vehicle length 4.5 m)', () => {
        const g = withInflow(approachGraph(), 60);
        const physics = new PhysicsEngine(redLight());
        let worst = Infinity;
        for (let i = 0; i < 90 * (1000 / DT_MS); i++) {
            physics.update(DT_MS, g.graph, (clockMs += DT_MS));
            const sorted = [...physics.vehicles].sort((a, b) => b.progress - a.progress);
            for (let k = 1; k < sorted.length; k++) {
                worst = Math.min(worst, sorted[k - 1].progress - sorted[k].progress);
            }
        }
        expect(physics.vehicles.length).toBeGreaterThan(3);
        expect(worst).toBeGreaterThanOrEqual(4.5);
    });

    it('stops at a real light system while it is red, then goes when it turns green', () => {
        // Two approaches to one light. The side road (edge_0) is phase 0; our road
        // (edge_1) is phase 1, so it is red for the first 20 s.
        const d = 0.001;
        const g = makeGraph({
            nodes: [
                [0, 0],
                [-d, 0],
                [0, -150 / 111194.93],
                [0, 0.0003],
            ],
            edges: [
                [1, 0],
                [2, 0, 50],
                [0, 3, 50],
            ],
            types: { 0: 'traffic_light', 2: 'inflow_outflow', 3: 'inflow_outflow' },
        });
        addTrip(g.graph, 'node_2', 'node_3', 3600);
        const lights = new TrafficLightSystem();
        lights.init(g.graph);
        const physics = new PhysicsEngine(lights);
        const length = physics.getEdgeLength(g.edges[1]);
        expect(lights.getState(g.edges[1])).toBe('red');

        let first: Vehicle | undefined;
        const step = () => {
            lights.update(DT_MS);
            physics.update(DT_MS, g.graph, (clockMs += DT_MS));
            first ??= physics.vehicles[0];
        };
        for (let i = 0; i < 19.9 * (1000 / DT_MS); i++) step();
        expect(lights.getState(g.edges[1])).toBe('red');
        const car = must(first);
        expect(car.speed).toBeLessThan(0.5); // still settling: the IDM stop is asymptotic
        expect(car.progress).toBeGreaterThan(length - 8);
        expect(car.progress).toBeLessThan(length);

        for (let i = 0; i < 10 * (1000 / DT_MS); i++) step();
        expect(lights.getState(g.edges[1])).toBe('green');
        expect(physics.vehicles).not.toContain(first); // drove through and left the map
    });
});

describe('IDM on a free road', () => {
    it('accelerates towards v0, never exceeds it, and reaches 95 percent within 60 s', () => {
        // 1.5 km, no light, so the car never has to stop.
        const g = withInflow(
            makeGraph({
                nodes: [
                    [0, 0],
                    [0, 1500 / 111194.93],
                ],
                edges: [[0, 1, 50]],
                types: { 0: 'inflow_outflow', 1: 'inflow_outflow' },
            }),
            60
        );
        const physics = new PhysicsEngine(new StubLights('green'));
        let first: Vehicle | undefined;
        let reachedAt = null;
        let t = 0;
        for (let i = 0; i < 120 * (1000 / DT_MS); i++) {
            physics.update(DT_MS, g.graph, (clockMs += DT_MS));
            t += DT_MS / 1000;
            first ??= physics.vehicles[0];
            if (!first) continue;
            expect(first.speed).toBeLessThanOrEqual(first.v0 + 0.01);
            if (reachedAt === null && first.speed >= 0.95 * first.v0) reachedAt = t;
            if (first.markedForDespawn) break;
        }
        expect(reachedAt).not.toBeNull();
        expect(reachedAt).toBeLessThan(61); // spawned at about 1 s, so within 60 s of spawning
    });
});

describe('calculateIDM', () => {
    function aVehicle() {
        const g = withInflow(approachGraph(), 60);
        const physics = new PhysicsEngine(redLight());
        while (physics.vehicles.length === 0) physics.update(DT_MS, g.graph, (clockMs += DT_MS));
        return { physics, vehicle: physics.vehicles[0] };
    }

    it('is about zero at v = v0 with no leader', () => {
        const { vehicle } = aVehicle();
        vehicle.speed = vehicle.v0;
        expect(calculateIDM(vehicle, Infinity, 0)).toBeCloseTo(0, 6);
    });

    it('brakes behind a stationary leader 30 m ahead, never harder than the emergency cap', () => {
        const { vehicle } = aVehicle();
        vehicle.speed = vehicle.v0;
        const accel = calculateIDM(vehicle, 30, 0);
        expect(accel).toBeLessThan(0);
        expect(accel).toBeGreaterThanOrEqual(-DEFAULT_PARAMS.vehicle.maxDecel);
    });

    it('caps braking at maxDecel (9 m/s squared), not at 2b, when the gap is tiny', () => {
        const { vehicle } = aVehicle();
        vehicle.speed = vehicle.v0;
        expect(calculateIDM(vehicle, 1, 0)).toBe(-DEFAULT_PARAMS.vehicle.maxDecel);
    });
});
