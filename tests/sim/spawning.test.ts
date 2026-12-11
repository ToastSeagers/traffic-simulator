import { describe, it, expect } from 'vitest';
import { PhysicsEngine } from '../../src/sim/physics';
import { RngStreams } from '../../src/sim/rng';
import { addTrip, makeGraph, StubLights } from './helpers';

const green = () => new StubLights('green');
const DT_MS = 50;

/** One 60 km/h road of `lengthM` metres from a spawn/exit node to another, with one trip on it. */
function road(lengthM: number, vehPerHour: number) {
    const g = makeGraph({
        nodes: [
            [0, 0],
            [0, lengthM / 111194.93],
        ],
        edges: [[0, 1, 60]],
        types: { 0: 'inflow_outflow', 1: 'inflow_outflow' },
    });
    addTrip(g.graph, 'node_0', 'node_1', vehPerHour);
    return g;
}

/** An engine with its own clock, so a test never depends on another test's time. */
function engine(seed = 5) {
    const physics = new PhysicsEngine(green(), { streams: new RngStreams(seed) });
    let clockMs = 0;
    return {
        physics,
        step(graph: Parameters<PhysicsEngine['update']>[1]) {
            physics.update(DT_MS, graph, (clockMs += DT_MS));
        },
    };
}

describe('spawning from trips', () => {
    it('makes about the trip rate of vehicles an hour (Poisson: 600 over 20 min, give or take 3 sigma)', () => {
        const g = road(2000, 1800); // 600 expected in 20 minutes, sigma about 24.5
        const { physics, step } = engine();
        for (let i = 0; i < 1200 * (1000 / DT_MS); i++) step(g.graph);
        expect(Math.abs(physics.generatedCount - 600)).toBeLessThanOrEqual(3 * Math.sqrt(600));
    });

    it('makes nothing for a trip of 0 vehicles an hour, or when there is no trip', () => {
        const none = road(500, 0);
        const { physics, step } = engine();
        for (let i = 0; i < 600; i++) step(none.graph);
        expect(physics.generatedCount).toBe(0);
        expect(physics.vehicles).toHaveLength(0);
    });

    // 1,800 an hour is about 30 a minute, so 10 s of blocking gives about 5 waiting.
    const BLOCK_S = 10;

    it('queues blocked entries, releases them once clear, and keeps vehicles apart', () => {
        const g = road(2000, 1800);
        const { physics, step } = engine();
        const edge = g.edges[0];
        const check = () => {
            step(g.graph);
            const onEdge = physics.vehicles
                .filter((v) => v.edge === edge)
                .map((v) => v.progress)
                .sort((a, b) => a - b);
            for (let i = 1; i < onEdge.length; i++) {
                expect(onEdge[i] - onEdge[i - 1]).toBeGreaterThanOrEqual(4.5);
            }
        };

        // Let the first vehicle in, then hold it still near the start.
        let guard = 0;
        while (physics.vehicles.length === 0 && guard++ < 2000) check();
        const blocker = physics.vehicles[0];
        for (let i = 0; i < BLOCK_S * 20; i++) {
            blocker.progress = 3;
            blocker.speed = 0;
            check();
        }
        expect(physics.getVehiclesWaitingToEnter()).toBeGreaterThanOrEqual(2);
        expect(physics.getVehiclesWaitingToEnter()).toBeLessThanOrEqual(12);

        // Remove the blocker: the backlog clears.
        physics.removeVehicle(blocker);
        let cleared = false;
        for (let i = 0; i < 400; i++) {
            check();
            if (physics.getVehiclesWaitingToEnter() === 0) cleared = true;
        }
        expect(cleared).toBe(true);
    });

    it('lets one vehicle in per step at most, and none while the entry is blocked', () => {
        const g = road(500, 7200);
        const { physics, step } = engine();
        let guard = 0;
        while (physics.vehicles.length === 0 && guard++ < 2000) step(g.graph);
        const blocker = physics.vehicles[0];
        for (let i = 0; i < 100; i++) {
            blocker.progress = 3; // its rear is less than s0 from the start
            blocker.speed = 0;
            step(g.graph);
        }
        expect(physics.vehicles).toHaveLength(1);
        expect(physics.getVehiclesWaitingToEnter()).toBeGreaterThan(3);

        blocker.progress = 40; // clear again
        const before = physics.vehicles.length;
        step(g.graph);
        expect(physics.vehicles.length).toBe(before + 1);
    });

    it('enters at the speed limit on an empty road, and slower behind a slow leader', () => {
        const g = road(2000, 3600);
        const { physics, step } = engine();
        let guard = 0;
        while (physics.vehicles.length === 0 && guard++ < 2000) step(g.graph);
        const first = physics.vehicles[0];
        expect(first.speed).toBeGreaterThan(first.v0 - 0.2);

        // A slow leader just beyond the minimum gap: the next vehicle enters slower than v0.
        first.progress = 4.5 + 6;
        first.speed = 2;
        const count = physics.vehicles.length;
        for (let i = 0; i < 100 && physics.vehicles.length === count; i++) {
            first.progress = 4.5 + 6;
            first.speed = 2;
            step(g.graph);
        }
        const entered = physics.vehicles[physics.vehicles.length - 1];
        expect(entered).not.toBe(first);
        expect(entered.speed).toBeLessThan(entered.v0);
    });

    it('removes a vehicle at its destination and counts the journey', () => {
        const g = road(60, 3600);
        const { physics, step } = engine();
        for (let i = 0; i < 40 * (1000 / DT_MS) && physics.completedJourneys === 0; i++)
            step(g.graph);
        expect(physics.completedJourneys).toBeGreaterThanOrEqual(1);
        expect(physics.vehicles.every((v) => !v.markedForDespawn)).toBe(true);
    });

    it('keeps count: generated = completed + on the roads + waiting', () => {
        const g = road(300, 5000);
        const { physics, step } = engine();
        for (let i = 0; i < 300 * (1000 / DT_MS); i++) {
            step(g.graph);
            expect(physics.generatedCount).toBe(
                physics.completedJourneys +
                    physics.abandonedCount +
                    physics.vehicles.length +
                    physics.getVehiclesWaitingToEnter()
            );
        }
        expect(physics.completedJourneys).toBeGreaterThan(10);
    });
});

describe('PhysicsEngine.reset', () => {
    it('clears vehicles, queues, journey totals and throughput windows', () => {
        const g = road(100, 3600);
        const { physics, step } = engine();
        for (let i = 0; i < 1200; i++) step(g.graph);
        expect(physics.completedJourneys).toBeGreaterThan(0);
        const totals = physics.metrics.getMetrics({
            t: physics.nowMs / 1000,
            graph: g.graph,
            inNetwork: physics.vehicles.length,
            entryQueues: physics.entryQueues,
        }).totals;
        expect(totals.entered).toBeGreaterThan(0);
        expect(totals.completed).toBe(physics.completedJourneys);

        physics.reset();

        expect(physics.vehicles).toHaveLength(0);
        expect(physics.entryQueues.size).toBe(0);
        expect(physics.generatedCount).toBe(0);
        expect(physics.completedJourneys).toBe(0);
        const after = physics.metrics.getMetrics({
            t: 0,
            graph: g.graph,
            inNetwork: 0,
            entryQueues: physics.entryQueues,
        });
        expect(after.totals).toEqual({
            generated: 0,
            entered: 0,
            completed: 0,
            inNetwork: 0,
            waitingToEnter: 0,
        });
        expect(after.bottleneck).toBeNull();
    });
});
