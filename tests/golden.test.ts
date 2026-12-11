import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, Simulation } from '../src/sim';

// Characterisation snapshot of the whole simulation on the Kenilworth example.
// REPO-05 (TypeScript) and REPO-09 (sim/UI split) must keep it green WITHOUT editing
// the snapshot. A task that changes behaviour on purpose runs `vitest -u` and puts
// "golden: <why>" in its commit message.

/** The golden run's seed. Changing it changes every number in the snapshot. */
const GOLDEN_SEED = 20261210;

const round = (n: number) => Math.round(n * 1000) / 1000;

describe('golden run: Kenilworth Murray Road', () => {
    it('matches the recorded state at 10, 30, 60 and 120 s', () => {
        const graph = new Graph();
        graph.fromJSON(
            readFileSync(
                new URL('../examples/kenilworth-murray-road.json', import.meta.url),
                'utf8'
            )
        );
        const sim = new Simulation(graph, { seed: GOLDEN_SEED });
        sim.init();
        const { physics, trafficLights: lights } = sim;

        const snapshots: Record<string, unknown> = {};
        let done = 0;
        for (const t of [10, 30, 60, 120]) {
            sim.runFor(t - sim.clock.now); // fixed 0.1 s steps on the sim clock
            snapshots[`t=${t}s`] = {
                vehicleCount: physics.vehicles.length,
                vehicles: physics.vehicles.map((v) => ({
                    edge: v.edge.id,
                    progress: round(v.progress),
                    speed: round(v.speed),
                })),
                completedJourneys: physics.completedJourneys,
                lights: Object.fromEntries(
                    [...graph.edges.values()].map((e) => [e.id, lights.getState(e)])
                ),
            };
            done++;
        }
        expect(done).toBe(4);

        expect(Object.keys(snapshots)).toHaveLength(4);
        expect(snapshots).toMatchSnapshot();
    });
});
