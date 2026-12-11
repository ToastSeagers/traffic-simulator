import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, Simulation } from '../../src/sim';
import { seededRandom } from './helpers';

// REPO-09: the simulation core runs headless. This test imports only the src/sim barrel, in the
// Node environment (no DOM, no Leaflet), builds the Kenilworth example and runs it for a minute.

const STEP_MS = 50;

function runKenilworth(seed: number, seconds: number) {
    const graph = new Graph();
    graph.fromJSON(
        readFileSync(new URL('../../examples/kenilworth-murray-road.json', import.meta.url), 'utf8')
    );
    const sim = new Simulation(graph, { random: seededRandom(seed) });
    sim.init();
    for (let step = 1; step <= (seconds * 1000) / STEP_MS; step++) {
        sim.step(STEP_MS, step * STEP_MS);
    }
    return sim;
}

describe('src/sim runs without a DOM', () => {
    it('has no browser globals in this environment', () => {
        expect(typeof document).toBe('undefined');
        expect(typeof window).toBe('undefined');
    });

    it('runs the Kenilworth example for 60 simulated seconds and reports numbers', () => {
        const sim = runKenilworth(20261210, 60);
        const metrics = sim.getMetrics();

        expect(sim.physics.vehicles.length).toBeGreaterThan(0);
        expect(metrics.vehicles).toBe(sim.physics.vehicles.length);
        expect(metrics.inflowPerMin).toBeGreaterThan(0);
        for (const value of [
            metrics.vehicles,
            metrics.inflowPerMin,
            metrics.outflowPerMin,
            metrics.avgJourneySeconds,
            metrics.waitingToEnter,
        ]) {
            expect(Number.isFinite(value)).toBe(true);
        }
        expect(typeof metrics.bottleneck).toBe('string');
    });

    it('gives the same result for the same random function', () => {
        const a = runKenilworth(7, 30).getMetrics();
        const b = runKenilworth(7, 30).getMetrics();
        expect(b).toEqual(a);
    });

    it('reset clears the traffic', () => {
        const sim = runKenilworth(20261210, 30);
        sim.reset();
        expect(sim.getMetrics()).toMatchObject({ vehicles: 0, inflowPerMin: 0, outflowPerMin: 0 });
    });
});
