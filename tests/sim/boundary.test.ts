import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, Simulation } from '../../src/sim';

// REPO-09: the simulation core runs headless. This test imports only the src/sim barrel, in the
// Node environment (no DOM, no Leaflet), builds the Kenilworth example and runs it for a minute.

function runKenilworth(seed: number, seconds: number) {
    const graph = new Graph();
    graph.fromJSON(
        readFileSync(new URL('../../examples/kenilworth-murray-road.json', import.meta.url), 'utf8')
    );
    const sim = new Simulation(graph, { seed });
    sim.init();
    sim.runFor(seconds);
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
        expect(metrics.totals.inNetwork).toBe(sim.physics.vehicles.length);
        expect(metrics.totals.entered).toBeGreaterThan(0);
        for (const value of [
            metrics.t,
            metrics.totals.generated,
            metrics.totals.completed,
            metrics.totals.waitingToEnter,
            metrics.queueNow,
        ]) {
            expect(Number.isFinite(value)).toBe(true);
        }
        expect(metrics.measuring).toBe(false); // still inside the default 300 s warm-up
    });

    it('gives the same result for the same seed', () => {
        const a = runKenilworth(7, 30).getMetrics();
        const b = runKenilworth(7, 30).getMetrics();
        expect(b).toEqual(a);
    });

    it('reset clears the traffic', () => {
        const sim = runKenilworth(20261210, 30);
        sim.reset();
        expect(sim.getMetrics()).toMatchObject({
            t: 0,
            totals: { entered: 0, inNetwork: 0, completed: 0 },
        });
    });
});
