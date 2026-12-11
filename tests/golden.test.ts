import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, Simulation } from '../src/sim';
import { seededRandom } from './sim/helpers';

// Characterisation snapshot of the whole simulation on the Kenilworth example.
// REPO-05 (TypeScript) and REPO-09 (sim/UI split) must keep it green WITHOUT editing
// the snapshot. A task that changes behaviour on purpose runs `vitest -u` and puts
// "golden: <why>" in its commit message.

const DT_MS = 50;
const round = (n: number) => Math.round(n * 1000) / 1000;

describe('golden run: Kenilworth Murray Road', () => {
    it('matches the recorded state at 10, 30, 60 and 120 s', () => {
        // The two sources of nondeterminism are injected: a seeded random function, and the
        // simulated time that goes in as `nowMs`.
        const random = seededRandom(20261210);

        const graph = new Graph();
        graph.fromJSON(
            readFileSync(
                new URL('../examples/kenilworth-murray-road.json', import.meta.url),
                'utf8'
            )
        );
        const sim = new Simulation(graph, { random });
        sim.init();
        const { physics, trafficLights: lights } = sim;

        const snapshots: Record<string, unknown> = {};
        const marks = new Set([10, 30, 60, 120]);
        for (let step = 1; step <= (120 * 1000) / DT_MS; step++) {
            const simMs = step * DT_MS; // simulated time
            sim.step(DT_MS, simMs); // lights, then physics: same order as the app loop

            const t = simMs / 1000;
            if (simMs % 1000 === 0 && marks.has(t)) {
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
            }
        }

        expect(Object.keys(snapshots)).toHaveLength(4);
        expect(snapshots).toMatchSnapshot();
    });
});
