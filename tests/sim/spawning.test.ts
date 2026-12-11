import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Graph } from '../../src/sim/graph';
import type { NodeType } from '../../src/sim/types';
import { PhysicsEngine } from '../../src/sim/physics';
import { Vehicle } from '../../src/sim/vehicle';
import { makeGraph, StubLights } from './helpers';

const green = () => new StubLights('green');
const DT_MS = 50;
let clockMs = 0; // simulated time passed to update(), as the app passes the frame timestamp

function road(lengthM: number, rate: number, endType: NodeType = 'none') {
    const g = makeGraph({
        nodes: [
            [0, 0],
            [0, lengthM / 111194.93],
        ],
        edges: [[0, 1, 60]],
        types: { 0: 'inflow_outflow', 1: endType },
    });
    g.nodes[0].inflowRate = rate;
    return g;
}

// Counts spawns by watching the length of spawnTimestamps' source: new Vehicle objects.
function countSpawns(physics: PhysicsEngine, graph: Graph, seconds: number) {
    const seen = new Set<Vehicle>();
    for (let i = 0; i < Math.round(seconds * (1000 / DT_MS)) + 1; i++) {
        physics.update(DT_MS, graph, (clockMs += DT_MS));
        for (const v of physics.vehicles) seen.add(v);
    }
    return seen.size;
}

describe('spawning', () => {
    it('spawns about one vehicle every 2 s at 30 per minute on an open road', () => {
        const g = road(2000, 30);
        const physics = new PhysicsEngine(green());
        const n = countSpawns(physics, g.graph, 10.0); // 201 steps: spawns at 2, 4, 6, 8, 10 s
        expect(Math.abs(n - 5)).toBeLessThanOrEqual(1);
    });

    it('at 60 per minute, spawns 10 vehicles in 10 s (the nominal rate)', () => {
        const g = road(2000, 60);
        const physics = new PhysicsEngine(green());
        const n = countSpawns(physics, g.graph, 10.0);
        expect(Math.abs(n - 10)).toBeLessThanOrEqual(1);
    });

    // 60 per minute is more than one 60 km/h lane can carry with the current car-following
    // model (about 35 per minute), so a backlog could never clear at that rate. 30 per minute
    // and a 10 s block gives the same 5 waiting vehicles and a backlog that can clear.
    const RATE = 30;
    const BLOCK_S = 10;

    it('queues blocked entries, releases them once clear, and keeps vehicles apart', () => {
        const g = road(2000, RATE);
        const physics = new PhysicsEngine(green());
        const edge = g.edges[0];
        const step = () => {
            physics.update(DT_MS, g.graph, (clockMs += DT_MS));
            const onEdge = physics.vehicles
                .filter((v) => v.edge === edge)
                .map((v) => v.progress)
                .sort((a, b) => a - b);
            for (let i = 1; i < onEdge.length; i++) {
                expect(onEdge[i] - onEdge[i - 1]).toBeGreaterThanOrEqual(4.5);
            }
        };

        // Let the first vehicle in, then hold it still near the start for 5 s.
        let guard = 0;
        while (physics.vehicles.length === 0 && guard++ < 1000) step();
        const blocker = physics.vehicles[0];
        for (let i = 0; i < BLOCK_S * 20; i++) {
            blocker.progress = 3;
            blocker.speed = 0;
            step();
        }
        expect(Math.abs(physics.getVehiclesWaitingToEnter() - 5)).toBeLessThanOrEqual(1);

        // Remove the blocker: the backlog clears within 10 s.
        physics.vehicles = physics.vehicles.filter((v) => v !== blocker);
        let cleared = false;
        for (let i = 0; i < 200; i++) {
            step();
            if (physics.getVehiclesWaitingToEnter() === 0) cleared = true;
        }
        expect(cleared).toBe(true);
    });

    it('delays a spawn while a vehicle sits within 8 m of the start, without stacking', () => {
        const g = road(500, 60);
        const physics = new PhysicsEngine(green());
        let guard = 0;
        while (physics.vehicles.length === 0 && guard++ < 1000)
            physics.handleSpawning(DT_MS / 1000, g.graph);
        expect(physics.vehicles).toHaveLength(1);

        const blocker = physics.vehicles[0];
        blocker.progress = 3;
        blocker.speed = 0;
        for (let i = 0; i < 100; i++) physics.handleSpawning(DT_MS / 1000, g.graph); // 5 s blocked
        expect(physics.vehicles).toHaveLength(1);

        blocker.progress = 20; // clear again
        physics.handleSpawning(DT_MS / 1000, g.graph);
        expect(physics.vehicles).toHaveLength(2); // one vehicle, not five
        physics.handleSpawning(DT_MS / 1000, g.graph);
        expect(physics.vehicles).toHaveLength(2);
    });

    it('removes a vehicle that reaches an inflow_outflow node and counts the journey', () => {
        const g = road(60, 60, 'inflow_outflow');
        const physics = new PhysicsEngine(green());
        for (let i = 0; i < 40 * (1000 / DT_MS) && physics.completedJourneys === 0; i++) {
            physics.update(DT_MS, g.graph, (clockMs += DT_MS));
        }
        expect(physics.completedJourneys).toBeGreaterThanOrEqual(1);
        expect(physics.vehicles.every((v) => !v.markedForDespawn)).toBe(true);
    });
});

describe('PhysicsEngine.reset', () => {
    afterEach(() => vi.restoreAllMocks());

    it('clears vehicles, journey totals and throughput windows', () => {
        let simMs = 0;
        const { graph } = road(100, 60, 'inflow_outflow');
        const physics = new PhysicsEngine(green());
        for (let i = 0; i < 1200; i++) {
            simMs += DT_MS;
            physics.update(DT_MS, graph, simMs);
        }
        expect(physics.completedJourneys).toBeGreaterThan(0);
        expect(physics.totalJourneyTimesMs).toBeGreaterThan(0);
        expect(physics.getSystemInflow()).toBeGreaterThan(0);
        expect(physics.getSystemOutflow()).toBeGreaterThan(0);

        physics.reset();

        expect(physics.vehicles).toHaveLength(0);
        expect(physics.spawnTimers.size).toBe(0);
        expect(physics.entryQueues.size).toBe(0);
        expect(physics.totalJourneyTimesMs).toBe(0);
        expect(physics.completedJourneys).toBe(0);
        expect(physics.getSystemInflow()).toBe(0);
        expect(physics.getSystemOutflow()).toBe(0);
        expect(physics.currentBottleneckName).toBe('None');
    });
});
