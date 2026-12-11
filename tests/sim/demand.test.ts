import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ArrivalGenerator, checkDemand } from '../../src/sim/demand';
import { Graph, MAP_FILE_VERSION } from '../../src/sim/graph';
import { RngStreams } from '../../src/sim/rng';
import { Simulation } from '../../src/sim/simulation';
import { addTrip, makeGraph, must } from './helpers';

// CORE-04: trips (origin, destination, vehicles per hour) replace the random walk.

/** A, B, C in a line, two-way, 60 km/h, all three spawn/exit points. */
function line() {
    const made = makeGraph({
        nodes: [
            [0, 0],
            [0.01, 0],
            [0.02, 0],
        ],
        edges: [
            [0, 1],
            [1, 0],
            [1, 2],
            [2, 1],
        ],
        types: { 0: 'inflow_outflow', 1: 'none', 2: 'inflow_outflow' },
    });
    return made;
}

describe('trips on a line A, B, C', () => {
    it('A to C at 600 an hour: every vehicle that finishes drove A to B to C, and about 600 do in an hour', () => {
        const { graph } = line();
        addTrip(graph, 'node_0', 'node_2', 600);
        const sim = new Simulation(graph, { seed: 1234 });
        sim.init();
        const seen = new Set<(typeof sim.physics.vehicles)[number]>();
        for (let i = 0; i < 3600 * 10; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) seen.add(v);
        }
        const finished = [...seen].filter((v) => v.markedForDespawn);
        expect(finished.length).toBe(sim.physics.completedJourneys);
        for (const v of finished) {
            expect(v.route).toEqual(['edge_0', 'edge_2']); // A to B, B to C
            expect(v.edge.id).toBe('edge_2');
            expect(v.edge.endNode.id).toBe('node_2'); // left at its destination
        }
        // Poisson: 600 give or take three standard deviations (73), less the few still driving.
        expect(Math.abs(sim.physics.generatedCount - 600)).toBeLessThanOrEqual(73);
        expect(sim.physics.completedJourneys).toBeGreaterThan(600 - 73 - 5);
    });

    it('does not remove a vehicle at a spawn/exit point it only passes', () => {
        const { graph } = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0],
                [0.02, 0],
            ],
            edges: [
                [0, 1],
                [1, 2],
            ],
            types: { 0: 'inflow_outflow', 1: 'inflow_outflow', 2: 'inflow_outflow' },
        });
        addTrip(graph, 'node_0', 'node_2', 900);
        const sim = new Simulation(graph, { seed: 9 });
        sim.init();
        let seenOnSecondRoad = false;
        for (let i = 0; i < 1800; i++) {
            sim.step();
            for (const v of sim.physics.vehicles)
                if (v.edge.id === 'edge_1') seenOnSecondRoad = true;
        }
        expect(seenOnSecondRoad).toBe(true);
        expect(sim.physics.completedJourneys).toBeGreaterThan(0);
    });

    it('sends cars both ways when trips are set both ways', () => {
        const { graph } = line();
        addTrip(graph, 'node_0', 'node_2', 300);
        addTrip(graph, 'node_2', 'node_0', 300);
        const sim = new Simulation(graph, { seed: 3 });
        sim.init();
        const routes = new Set<string>();
        for (let i = 0; i < 3000; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) routes.add(v.route.join('>'));
        }
        expect(routes).toEqual(new Set(['edge_0>edge_2', 'edge_3>edge_1']));
    });
});

describe('a destination nobody can reach', () => {
    /** A to B is joined; C is on its own. */
    function withIsland() {
        const made = makeGraph({
            nodes: [
                [0, 0],
                [0.01, 0],
                [0.5, 0.5],
            ],
            edges: [[0, 1]],
            types: { 0: 'inflow_outflow', 1: 'inflow_outflow', 2: 'inflow_outflow' },
        });
        return made;
    }

    it('is reported as a problem and never spawns, while the other trips still run', () => {
        const { graph } = withIsland();
        addTrip(graph, 'node_0', 'node_2', 3600); // no road leads there
        addTrip(graph, 'node_0', 'node_1', 600);
        const { usable, problems } = checkDemand(graph);
        expect(problems).toEqual([{ from: 'node_0', to: 'node_2', reason: 'no-path' }]);
        expect(usable.map((u) => u.to)).toEqual(['node_1']);

        const sim = new Simulation(graph, { seed: 5 });
        sim.init();
        sim.runFor(300);
        expect(sim.getDemandProblems()).toEqual(problems);
        const toIsland = [...sim.physics.vehicles].filter((v) => v.route.length === 0);
        expect(toIsland).toEqual([]);
        // 600 an hour for 300 s is about 50 cars: far fewer than the 300 that 3600 an hour would make.
        expect(sim.physics.generatedCount).toBeLessThan(90);
        expect(sim.physics.generatedCount).toBeGreaterThan(20);
    });

    it('reports the other ways a trip can be wrong', () => {
        const { graph } = line();
        graph.setDemand([
            { from: 'node_0', to: 'node_0', vehPerHour: 100 },
            { from: 'node_0', to: 'node_1', vehPerHour: 100 }, // B is not a spawn/exit point
            { from: 'node_0', to: 'node_2', vehPerHour: -5 },
            { from: 'node_0', to: 'node_2', vehPerHour: 20000 },
            { from: 'node_0', to: 'node_2', vehPerHour: 100 },
        ]);
        const { usable, problems } = checkDemand(graph);
        expect(problems.map((p) => p.reason)).toEqual([
            'same-node',
            'not-an-endpoint',
            'bad-rate',
            'bad-rate',
        ]);
        expect(usable).toHaveLength(1);
    });

    it('a trip whose road is cut after loading becomes a problem, not a crash', () => {
        const { graph, edges } = line();
        addTrip(graph, 'node_0', 'node_2', 600);
        const sim = new Simulation(graph, { seed: 5 });
        sim.init();
        sim.runFor(10);
        graph.removeEdge(edges[2]); // B to C is gone
        sim.runFor(10);
        expect(sim.getDemandProblems()).toEqual([
            { from: 'node_0', to: 'node_2', reason: 'no-path' },
        ]);
    });
});

describe('same seed, same trips', () => {
    const trace = (seed: number, extra = false) => {
        const { graph } = line();
        addTrip(graph, 'node_0', 'node_2', 900);
        if (extra) addTrip(graph, 'node_2', 'node_0', 900);
        const sim = new Simulation(graph, { seed });
        sim.init();
        const trips: { at: number; route: string }[] = [];
        const seen = new Set<unknown>();
        for (let i = 0; i < 1200; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) {
                if (!seen.has(v) && v.route[0] === 'edge_0') {
                    seen.add(v);
                    trips.push({ at: v.spawnTime, route: v.route.join('>') });
                }
            }
        }
        return trips;
    };

    it('repeats exactly', () => {
        const a = trace(42);
        expect(a.length).toBeGreaterThan(10);
        expect(trace(42)).toEqual(a);
    });

    it('differs for another seed', () => {
        expect(trace(43)).not.toEqual(trace(42));
    });

    it('is not disturbed by adding another trip somewhere else', () => {
        expect(trace(42, true)).toEqual(trace(42, false));
    });

    it('restarts from the beginning on reset', () => {
        const { graph } = line();
        addTrip(graph, 'node_0', 'node_2', 900);
        const sim = new Simulation(graph, { seed: 8 });
        sim.init();
        sim.runFor(60);
        const first = sim.physics.generatedCount;
        sim.reset();
        sim.runFor(60);
        expect(sim.physics.generatedCount).toBe(first);
        expect(first).toBeGreaterThan(5);
    });
});

describe('ArrivalGenerator', () => {
    it('keeps the arrival times of one pair when another pair comes and goes', () => {
        const a = { from: 'a', to: 'b', vehPerHour: 1200 };
        const c = { from: 'c', to: 'd', vehPerHour: 1200 };
        const times = (pairs: (typeof a)[]) => {
            const gen = new ArrivalGenerator(new RngStreams(7));
            gen.sync(pairs, 0);
            return gen
                .generate(120)
                .filter((x) => x.od.from === 'a')
                .map((x) => x.time);
        };
        expect(times([a, c])).toEqual(times([a]));
        expect(times([c, a])).toEqual(times([a]));
    });

    it('makes arrivals in time order and about the right number', () => {
        const gen = new ArrivalGenerator(new RngStreams(11));
        gen.sync([{ from: 'a', to: 'b', vehPerHour: 3600 }], 0);
        const arrivals = gen.generate(1000);
        for (let i = 1; i < arrivals.length; i++)
            expect(arrivals[i].time).toBeGreaterThanOrEqual(arrivals[i - 1].time);
        expect(Math.abs(arrivals.length - 1000)).toBeLessThanOrEqual(3 * Math.sqrt(1000));
    });
});

describe('old files: node inflow rates become trips', () => {
    const load = (name: string) => {
        const graph = new Graph();
        const { warnings } = graph.fromJSON(
            readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')
        );
        return { graph, warnings };
    };

    it('spreads each rate evenly over the other spawn/exit points it can reach, and warns', () => {
        const { graph, warnings } = load('two-junctions.json');
        // node_0 had 12 a minute (720 an hour) and can reach the five other spawn/exit points.
        const fromZero = graph.demand.filter((d) => d.from === 'node_0');
        expect(fromZero).toHaveLength(5);
        for (const d of fromZero) expect(d.vehPerHour).toBeCloseTo(144, 5);
        // node_4 had 8 a minute: 480 an hour over five.
        expect(graph.demand.filter((d) => d.from === 'node_4')[0].vehPerHour).toBeCloseTo(96, 5);
        expect(graph.demand.every((d) => d.from !== d.to)).toBe(true);
        expect(warnings.some((w) => w.startsWith('Demand was converted'))).toBe(true);
        expect(checkDemand(graph).problems).toEqual([]);
    });

    it('drops an inflow that has nowhere to go, with a warning', () => {
        const graph = new Graph();
        const { warnings } = graph.fromJSON(
            JSON.stringify({
                nodes: [
                    { id: 'node_0', lat: -34, lng: 18.5, type: 'inflow_outflow', inflowRate: 10 },
                    { id: 'node_1', lat: -34.01, lng: 18.5, type: 'inflow_outflow', inflowRate: 0 },
                ],
                edges: [{ id: 'edge_0', startNodeId: 'node_1', endNodeId: 'node_0' }],
            })
        );
        expect(graph.demand).toEqual([]);
        expect(warnings.some((w) => /no road leads/.test(w))).toBe(true);
    });

    it('a file with no inflow rates loads with no trips and no demand warning', () => {
        const graph = new Graph();
        const { warnings } = graph.fromJSON(JSON.stringify({ nodes: [], edges: [] }));
        expect(graph.demand).toEqual([]);
        expect(warnings).toEqual([]);
    });

    it('saves as version 5 with the trips, and loads back the same, fractions included', () => {
        const { graph } = load('two-junctions.json');
        graph.setDemand([{ from: 'node_0', to: 'node_3', vehPerHour: 0.5 }]);
        const text = graph.toJSON();
        const data = JSON.parse(text);
        expect(data.version).toBe(MAP_FILE_VERSION);
        expect(data.demand).toEqual([{ from: 'node_0', to: 'node_3', vehPerHour: 0.5 }]);
        expect(data.nodes[0]).not.toHaveProperty('inflowRate');
        const again = new Graph();
        const { warnings } = again.fromJSON(text);
        expect(warnings).toEqual([]);
        expect(again.demand).toEqual(graph.demand);
        expect(again.toJSON()).toBe(text);
    });
});

describe('trips in a version 4 file are checked, all or nothing', () => {
    const nodes = [
        { id: 'node_0', lat: -34, lng: 18.5, type: 'inflow_outflow' },
        { id: 'node_1', lat: -34.01, lng: 18.5, type: 'inflow_outflow' },
    ];
    const edges = [{ id: 'edge_0', startNodeId: 'node_0', endNodeId: 'node_1' }];
    const file = (demand: unknown) => JSON.stringify({ version: 4, nodes, edges, demand });

    it('skips bad trips with a warning each and keeps the good one', () => {
        const graph = new Graph();
        const { warnings } = graph.fromJSON(
            file([
                { from: 'node_0', to: 'node_1', vehPerHour: 120 },
                { from: 'node_0', to: 'node_1', vehPerHour: 60 }, // listed twice
                { from: 'node_0', to: 'node_9', vehPerHour: 60 }, // missing node
                { from: 'node_0', to: 'node_0', vehPerHour: 60 },
                { from: 'node_0', to: 'node_1', vehPerHour: 'lots' },
                'nonsense',
            ])
        );
        expect(graph.demand).toEqual([{ from: 'node_0', to: 'node_1', vehPerHour: 120 }]);
        expect(warnings).toHaveLength(5);
    });

    it('ignores trips that are not a list, with a warning', () => {
        const graph = new Graph();
        const { warnings } = graph.fromJSON(file({ from: 'a' }));
        expect(graph.demand).toEqual([]);
        expect(warnings).toHaveLength(1);
    });

    it('keeps the current trips when the file is refused', () => {
        const graph = new Graph();
        graph.fromJSON(file([{ from: 'node_0', to: 'node_1', vehPerHour: 120 }]));
        expect(() => graph.fromJSON('{ not json')).toThrow();
        expect(graph.demand).toHaveLength(1);
    });

    it('removing a node removes its trips', () => {
        const graph = new Graph();
        graph.fromJSON(file([{ from: 'node_0', to: 'node_1', vehPerHour: 120 }]));
        graph.removeNode(must(graph.nodes.get('node_1')));
        expect(graph.demand).toEqual([]);
    });
});
