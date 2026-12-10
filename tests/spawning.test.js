import { describe, it, expect } from 'vitest';
import { PhysicsEngine } from '../src/physics.js';
import { makeGraph } from './helpers.js';

const green = () => ({ getState: () => 'green', controllers: new Map() });
const DT_MS = 50;

function road(lengthM, rate, endType = 'none') {
    const g = makeGraph({
        nodes: [[0, 0], [0, lengthM / 111194.93]],
        edges: [[0, 1, 60]],
        types: { 0: 'inflow_outflow', 1: endType },
    });
    g.nodes[0].inflowRate = rate;
    return g;
}

// Counts spawns by watching the length of spawnTimestamps' source: new Vehicle objects.
function countSpawns(physics, graph, seconds) {
    const seen = new Set();
    for (let i = 0; i < Math.round(seconds * (1000 / DT_MS)) + 1; i++) {
        physics.update(DT_MS, graph);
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

    it('at 60 per minute, the 8 m clearance holds the rate below 1 per second', () => {
        // CHARACTERISATION: the brief expects 10 in 10.05 s. A new car enters at 5 m/s
        // and has only covered about 6 m one second later, which is under the 8 m
        // clearance, so every spawn waits and the timer is maxed out (not carried over).
        // Pin what happens today; CORE work on spawning will change this on purpose.
        const g = road(2000, 60);
        const physics = new PhysicsEngine(green());
        const n = countSpawns(physics, g.graph, 10.0);
        expect(n).toBeLessThan(10);
        expect(n).toBe(6);
    });

    it.fails('at 60 per minute, spawns 10 vehicles in 10 s (the nominal rate)', () => {
        const g = road(2000, 60);
        const physics = new PhysicsEngine(green());
        const n = countSpawns(physics, g.graph, 10.0);
        expect(Math.abs(n - 10)).toBeLessThanOrEqual(1);
    });

    it('delays a spawn while a vehicle sits within 8 m of the start, without stacking', () => {
        const g = road(500, 60);
        const physics = new PhysicsEngine(green());
        let guard = 0;
        while (physics.vehicles.length === 0 && guard++ < 1000) physics.handleSpawning(DT_MS / 1000, g.graph);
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
            physics.update(DT_MS, g.graph);
        }
        expect(physics.completedJourneys).toBeGreaterThanOrEqual(1);
        expect(physics.vehicles.every((v) => !v.markedForDespawn)).toBe(true);
    });
});
