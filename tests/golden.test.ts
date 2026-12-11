import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph } from '../src/graph';
import { PhysicsEngine } from '../src/physics';
import { TrafficLightSystem } from '../src/trafficLights';
import { seededRandom } from './helpers';

// Characterisation snapshot of the whole simulation on the Kenilworth example.
// REPO-05 (TypeScript) and REPO-09 (sim/UI split) must keep it green WITHOUT editing
// the snapshot. A task that changes behaviour on purpose runs `vitest -u` and puts
// "golden: <why>" in its commit message.

const DT_MS = 50;
const round = (n: number) => Math.round(n * 1000) / 1000;

afterEach(() => vi.restoreAllMocks());

describe('golden run: Kenilworth Murray Road', () => {
    it('matches the recorded state at 10, 30, 60 and 120 s', () => {
        // Freeze the two sources of nondeterminism.
        const random = seededRandom(20261210);
        vi.spyOn(Math, 'random').mockImplementation(random);
        let simMs = 0;
        vi.spyOn(performance, 'now').mockImplementation(() => simMs);

        const graph = new Graph();
        graph.fromJSON(
            readFileSync(
                new URL('../examples/kenilworth-murray-road.json', import.meta.url),
                'utf8'
            )
        );
        const lights = new TrafficLightSystem();
        lights.init(graph);
        const physics = new PhysicsEngine(lights);

        const snapshots: Record<string, unknown> = {};
        const marks = new Set([10, 30, 60, 120]);
        for (let step = 1; step <= (120 * 1000) / DT_MS; step++) {
            simMs = step * DT_MS; // advance the mocked clock with simulated time
            lights.update(DT_MS); // same order as Engine.loop
            physics.update(DT_MS, graph);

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
