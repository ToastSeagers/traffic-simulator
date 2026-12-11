import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { Graph, Simulation } from '../../src/sim';
import { addTrip, BASE, must } from './helpers';

// CORE-03: a seed makes a run repeatable, and named streams keep unrelated parts of a map from
// disturbing each other.

const kenilworth = () => {
    const graph = new Graph();
    graph.fromJSON(
        readFileSync(new URL('../../examples/kenilworth-murray-road.json', import.meta.url), 'utf8')
    );
    return graph;
};

/** Everything observable about a run: vehicles in order, counters and metrics. */
function snapshot(sim: Simulation) {
    return {
        vehicles: sim.physics.vehicles.map((v) => ({
            edge: v.edge.id,
            progress: v.progress,
            speed: v.speed,
            spawnTime: v.spawnTime,
        })),
        completed: sim.physics.completedJourneys,
        metrics: sim.getMetrics(),
    };
}

function run(seed: number, seconds: number) {
    const sim = new Simulation(kenilworth(), { seed });
    sim.init();
    sim.runFor(seconds);
    return sim;
}

describe('seeded runs', () => {
    it('the same seed gives an identical snapshot after 120 s', () => {
        const a = snapshot(run(42, 120));
        const b = snapshot(run(42, 120));
        expect(a.vehicles.length).toBeGreaterThan(0);
        expect(b).toEqual(a);
    });

    it('a different seed gives a different snapshot', () => {
        expect(snapshot(run(43, 120))).not.toEqual(snapshot(run(42, 120)));
    });

    it('reset() repeats the run and reset(seed) starts another', () => {
        const sim = run(42, 120);
        const first = snapshot(sim);
        sim.reset();
        sim.runFor(120);
        expect(snapshot(sim)).toEqual(first);

        sim.reset(43);
        expect(sim.seed).toBe(43);
        sim.runFor(120);
        expect(snapshot(sim)).toEqual(snapshot(run(43, 120)));
    });

    it('the seed is not the run: the same seed after a different history still repeats', () => {
        const sim = run(7, 50);
        sim.reset(42);
        sim.runFor(120);
        expect(snapshot(sim)).toEqual(snapshot(run(42, 120)));
    });
});

/** Builds a Y: node_0 (entry) with two roads out. `extra` adds a separate road far away. */
function yMap(extra: boolean) {
    const g = new Graph();
    const at = (dx: number, dy: number) => g.addNode(BASE.lat + dy, BASE.lng + dx);
    const origin = at(0, 0);
    const up = at(0.004, 0.004);
    const down = at(0.004, -0.004);
    origin.type = 'inflow_outflow';
    up.type = 'inflow_outflow';
    down.type = 'inflow_outflow';
    g.addEdge(origin, up, 50);
    g.addEdge(origin, down, 50);
    addTrip(g, origin.id, up.id, 600);
    addTrip(g, origin.id, down.id, 600);
    if (extra) {
        const far = at(0.5, 0.5);
        const farEnd = at(0.504, 0.5);
        far.type = 'inflow_outflow';
        farEnd.type = 'inflow_outflow';
        g.addEdge(far, farEnd, 60);
        addTrip(g, far.id, farEnd.id, 1800);
    }
    return g;
}

describe('named streams', () => {
    it('adding an unrelated road does not change the first vehicles of the existing one', () => {
        const trace = (extra: boolean) => {
            const sim = new Simulation(yMap(extra), { seed: 99 });
            sim.init();
            sim.runFor(90);
            return sim.physics.vehicles
                .filter((v) => v.edge.id === 'edge_0' || v.edge.id === 'edge_1')
                .map((v) => ({
                    edge: v.edge.id,
                    progress: v.progress,
                    speed: v.speed,
                    spawnTime: v.spawnTime,
                }));
        };
        const alone = trace(false);
        expect(alone.length).toBeGreaterThan(3);
        expect(new Set(alone.map((v) => v.edge)).size).toBe(2); // both roads were drawn
        expect(trace(true)).toEqual(alone);
    });

    it('every example map keeps loading and gets the default seed', () => {
        const dir = new URL('../../examples/', import.meta.url);
        const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
        expect(files.length).toBeGreaterThan(0);
        for (const f of files) {
            const graph = new Graph();
            graph.fromJSON(readFileSync(new URL(f, dir), 'utf8'));
            expect(must(graph.run).seed).toBe(1);
        }
    });
});
