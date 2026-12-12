import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, Simulation } from '../../src/sim';
import type { SimMetrics } from '../../src/sim';
import { Vehicle } from '../../src/sim/vehicle';
import { MetricsCollector } from '../../src/sim/metrics';
import { junctionGraph, makeGraph, must } from './helpers';

const kenilworthText = readFileSync(
    new URL('../../examples/kenilworth-murray-road.json', import.meta.url),
    'utf8'
);

/** West road, a signalised node in the middle, an exit east of it, and a side road from the south. */
function signalGraph(greenWest: number, greenSouth: number, limit = 50) {
    const made = makeGraph({
        nodes: [
            [-0.005, 0],
            [0, 0],
            [0.005, 0],
            [0, -0.005],
        ],
        edges: [
            [0, 1, limit],
            [1, 2, limit],
            [3, 1, limit],
        ],
        types: {
            0: 'inflow_outflow',
            1: 'traffic_light',
            2: 'inflow_outflow',
            3: 'inflow_outflow',
        },
    });
    must(made.nodes[1]).phaseTimings = { edge_0: greenWest, edge_2: greenSouth };
    return made;
}

/** Puts a vehicle on the first road of its route at the current sim time, at full speed. */
function inject(sim: Simulation, route: string[]): void {
    const edge = must(sim.graph.edges.get(must(route[0])));
    const vehicle = new Vehicle(edge, sim.clock.nowMs);
    vehicle.route = route;
    vehicle.speed = vehicle.v0;
    sim.physics.addVehicle(vehicle);
}

describe('delay (CORE-11)', () => {
    it('a single vehicle on an empty 60 km/h road has a delay under 0.2 s', () => {
        const { graph } = signalGraph(120, 15, 60);
        const sim = new Simulation(graph, { warmupSeconds: 0 });
        sim.init();
        inject(sim, ['edge_0', 'edge_1']);
        sim.runFor(60);
        const m = sim.getMetrics();
        const approach = must(m.approaches.find((a) => a.edgeId === 'edge_0'));
        expect(approach.served).toBe(1);
        expect(must(approach.meanDelay)).toBeLessThan(0.2);
        expect(m.window.completed).toBe(1);
    });

    /**
     * HCM uniform delay (HCM 2000 chapter 16, equation 16-11, no progression adjustment):
     *     d1 = 0.5 * C * (1 - g/C)^2 / (1 - min(1, X) * g/C)
     * C is the cycle, g the effective green and X = q / (s * g/C). The formula assumes uniform
     * arrivals, so the test feeds one vehicle every 3600 / q seconds, not Poisson arrivals.
     * Effective green = green + amber used as green (3 s) - start-up lost time. The saturation
     * flow s and the lost time are the model's own at 50 km/h, measured by physics.test.ts after
     * CORE-16: 1,718 veh/h (headway 2.10 s) and 2.1 s (SARTSM Vol 3 s6.13.5 and the HCM: about
     * 1,800 and 2 s).
     *
     * Why the tolerance is not 15% of d1 alone: d1 is a point-queue result. Cars join the queue
     * and leave it without slowing down. In the model (and on a real road) a car that stops
     * brakes over v / b seconds, which takes v / (2b) longer than the point queue allows (half
     * the time, because the car still covers ground while it brakes). Every car that meets the
     * queue pays it. The share that does is the effective red plus the time the queue takes to
     * clear, over the cycle. So the expected delay is d1 + share * v / (2b), and the test holds
     * the measured figure to 15% of that. The time lost moving off is not added: it is the
     * start-up lost time already taken out of the effective green. (Before CORE-16 the term
     * v / (2a) was added as well. The queue then left the light at 2.6 s headways, slower than
     * the HCM's, and the measured 14.9 s sat within 10% of the 16.5 s that gave. With the
     * discharge matching the HCM the same term would count the moving-off loss twice.) The
     * assertion that the measured delay exceeds d1 (it must) and stays within 45% of it guards
     * against the allowance hiding a real error.
     */
    it('matches the HCM uniform delay for a fixed-time light (plus the time lost braking)', () => {
        const green = 30;
        const sideGreen = 20;
        const amber = 3;
        const allRed = 2;
        const cycle = green + amber + allRed + sideGreen + amber + allRed;
        const effectiveGreen = green + amber - 2.1;
        const effectiveRed = cycle - effectiveGreen;
        const saturation = 1718;
        const q = 600; // veh/h
        const x = q / ((saturation * effectiveGreen) / cycle);
        const d1 =
            (0.5 * cycle * (1 - effectiveGreen / cycle) ** 2) /
            (1 - Math.min(1, x) * (effectiveGreen / cycle));

        // The time lost slowing down and moving off, for the cars that meet the queue.
        const driver = new Vehicle(must(signalGraph(30, 20).edges[0]), 0);
        const v = 50 / 3.6;
        const queueAtGreen = (q / 3600) * effectiveRed;
        const clearing = queueAtGreen / (saturation / 3600 - q / 3600);
        const shareStopping = (effectiveRed + clearing) / cycle;
        const kinematicLoss = shareStopping * (v / (2 * driver.b));
        const expected = d1 + kinematicLoss;

        const { graph } = signalGraph(green, sideGreen);
        const sim = new Simulation(graph, { warmupSeconds: 300 });
        sim.init();
        const gap = 3600 / q;
        let next = 0;
        for (let step = 0; step < 4000 * 10; step++) {
            if (sim.clock.now >= next - 1e-9) {
                inject(sim, ['edge_0', 'edge_1']);
                next += gap;
            }
            sim.step();
        }
        const approach = must(sim.getMetrics().approaches.find((a) => a.edgeId === 'edge_0'));
        const measured = must(approach.meanDelay);
        console.log(
            `CORE-11 HCM: d1 ${d1.toFixed(2)} s, expected with braking ${expected.toFixed(2)} s, measured ${measured.toFixed(2)} s`
        );
        expect(approach.served).toBeGreaterThan(500);
        expect(measured).toBeGreaterThan(d1);
        expect(measured).toBeLessThan(d1 * 1.45);
        expect(Math.abs(measured - expected) / expected).toBeLessThan(0.15);
    });
});

describe('pausing and warm-up (CORE-11)', () => {
    it('pausing for 10 minutes changes no metric', () => {
        const graph = new Graph();
        graph.fromJSON(kenilworthText);
        const sim = new Simulation(graph, { seed: 3, warmupSeconds: 30 });
        sim.init();
        sim.runFor(120);
        const before = JSON.stringify(sim.getMetrics());
        const series = JSON.stringify(sim.getSeries());
        // Paused: the app runs no steps, however long the real time. Reading must not change anything.
        for (let i = 0; i < 6000; i++) sim.getMetrics();
        expect(JSON.stringify(sim.getMetrics())).toBe(before);
        expect(JSON.stringify(sim.getSeries())).toBe(series);
        sim.runFor(1);
        expect(JSON.stringify(sim.getMetrics())).not.toBe(before);
    });

    it('a 5 min warm-up plus 10 min run reports different completed counts than 15 min with none', () => {
        const run = (warmupSeconds: number) => {
            const { graph } = signalGraph(30, 20);
            graph.setDemand([{ from: 'node_0', to: 'node_2', vehPerHour: 600 }]);
            const sim = new Simulation(graph, { seed: 9, warmupSeconds });
            sim.init();
            sim.runFor(900);
            return sim.getMetrics();
        };
        const warm = run(300);
        const none = run(0);
        expect(warm.totals.completed).toBe(none.totals.completed); // same traffic either way
        expect(none.window.completed).toBe(none.totals.completed);
        expect(warm.window.completed).toBeLessThan(none.window.completed);
        expect(warm.window.seconds).toBe(600);
        expect(none.window.seconds).toBe(900);
        expect(warm.window.completed).toBeGreaterThan(50);
    });

    it('uses 10% of the run length up to 300 s when no warm-up is given', () => {
        const { graph } = signalGraph(30, 20);
        expect(new Simulation(graph).getMetrics().warmupSeconds).toBe(300);
        expect(new Simulation(graph, { durationSeconds: 1000 }).getMetrics().warmupSeconds).toBe(
            100
        );
        expect(new Simulation(graph, { durationSeconds: 9000 }).getMetrics().warmupSeconds).toBe(
            300
        );
    });
});

describe('the other metrics (CORE-11)', () => {
    const kenilworth = (seed: number) => {
        const graph = new Graph();
        graph.fromJSON(kenilworthText);
        const sim = new Simulation(graph, { seed, warmupSeconds: 60 });
        sim.init();
        return sim;
    };

    it('conserves vehicles at every step: generated = completed + on the roads + waiting', () => {
        const sim = kenilworth(5);
        for (let i = 0; i < 3000; i++) {
            sim.step();
            if (i % 50 !== 0) continue;
            const { totals } = sim.getMetrics();
            expect(totals.generated).toBe(
                totals.completed +
                    totals.inNetwork +
                    totals.waitingToEnter +
                    sim.physics.abandonedCount
            );
        }
    });

    it('is a plain object that survives a JSON round trip', () => {
        const sim = kenilworth(5);
        sim.runFor(200);
        const m = sim.getMetrics();
        expect(JSON.parse(JSON.stringify(m))).toEqual(m);
        expect(structuredClone(m)).toEqual(m);
    });

    it('is the same for the same seed and different for another', () => {
        const a = kenilworth(5);
        const b = kenilworth(5);
        const c = kenilworth(6);
        for (const sim of [a, b, c]) sim.runFor(300);
        expect(b.getMetrics()).toEqual(a.getMetrics());
        expect(b.getSeries()).toEqual(a.getSeries());
        expect(c.getMetrics()).not.toEqual(a.getMetrics());
    });

    it('measures queues, stops and the worst approach at a light', () => {
        const { graph } = signalGraph(15, 15);
        graph.setDemand([{ from: 'node_0', to: 'node_2', vehPerHour: 900 }]);
        const sim = new Simulation(graph, { seed: 2, warmupSeconds: 60 });
        sim.init();
        sim.runFor(900);
        const m: SimMetrics = sim.getMetrics();
        const west = must(m.approaches.find((a) => a.edgeId === 'edge_0'));
        expect(west.served).toBeGreaterThan(50);
        expect(must(west.meanDelay)).toBeGreaterThan(3);
        expect(west.maxQueue).toBeGreaterThanOrEqual(2);
        expect(must(west.meanQueue)).toBeGreaterThan(0);
        expect(west.label).toBe('Intersection 1, from West');
        expect(must(m.window.stopsPerVehicle)).toBeGreaterThan(0.2);
        expect(m.bottleneck?.edgeId).toBe('edge_0');
        expect(must(m.window.meanSpeed)).toBeGreaterThan(0);
        expect(m.gridlocked).toBe(false);
        const series = sim.getSeries();
        expect(series.t).toHaveLength(900);
        expect(must(series.queue['edge_0'])).toHaveLength(900);
        // The delay columns line up with the other columns and add up to the window's figures.
        expect(series.delaySum).toHaveLength(900);
        expect(series.delayCount).toHaveLength(900);
        const served = series.delayCount.reduce((x, y) => x + y, 0);
        const sum = series.delaySum.reduce((x, y) => x + y, 0);
        expect(served).toBe(m.approaches.reduce((x, ap) => x + ap.served, 0));
        expect(sum / served).toBeCloseTo(must(m.window.meanDelay), 6);
    });

    it('flags gridlock when nothing crosses a node for 300 s', () => {
        const { graph } = signalGraph(120, 15);
        const sim = new Simulation(graph, { warmupSeconds: 0 });
        sim.init();
        // A vehicle parked on the road: it never moves, so nothing ever crosses.
        inject(sim, ['edge_0', 'edge_1']);
        const stuck = must(sim.physics.vehicles[0]);
        stuck.v0 = 0.001;
        stuck.speed = 0;
        sim.runFor(290);
        expect(sim.getMetrics().gridlocked).toBe(false);
        sim.runFor(20);
        const m = sim.getMetrics();
        expect(m.gridlocked).toBe(true);
        expect(must(m.gridlockedAt)).toBeGreaterThanOrEqual(300);
    });

    it('lists exits and trips waiting to enter by place', () => {
        const graph = junctionGraph();
        const sim = new Simulation(graph, { seed: 1, warmupSeconds: 0 });
        sim.init();
        sim.runFor(300);
        const m = sim.getMetrics();
        expect(m.exits.map((e) => e.nodeId)).toEqual(['node_0', 'node_2', 'node_3']);
        const east = must(m.exits.find((e) => e.nodeId === 'node_2'));
        expect(east.completed).toBe(m.window.completed);
        expect(must(east.perHour)).toBeGreaterThan(0);
    });
});

describe('stops per car and the warm-up (BUG-17)', () => {
    /** Steps a car at 10 m/s, then standing, once: one stop that starts at `t`. */
    function stopAt(
        collector: MetricsCollector,
        car: Vehicle,
        t: number,
        length: (edge: Vehicle['edge']) => number
    ): void {
        car.speed = 10;
        collector.afterStep(t - 1, 1, (t - 1) * 1000, [car], length, 0);
        car.speed = 0;
        collector.afterStep(t, 1, t * 1000, [car], length, 0);
    }

    it('counts only the stops that start after the warm-up', () => {
        const { graph, edges } = makeGraph({
            nodes: [
                [0, 0],
                [0.005, 0],
            ],
            edges: [[0, 1, 50]],
        });
        expect(graph.edges.size).toBe(1);
        const edge = must(edges[0]);
        const length = () => 100;
        const collector = new MetricsCollector({ warmupSeconds: 100, durationSeconds: 400 });
        const car = new Vehicle(edge, 0);
        collector.onGenerated(0);
        collector.onEntered(car, 0);
        stopAt(collector, car, 50, length); // before the warm-up ends: not counted
        stopAt(collector, car, 150, length); // after: counted
        collector.onCompleted(car, 'node_1', 200);
        // The figure is per car that finished after the warm-up, here one car with one stop.
        expect(car.stops).toBe(2);
        expect(
            must(
                collector.getMetrics({ t: 200, graph, inNetwork: 0, entryQueues: new Map() }).window
                    .stopsPerVehicle
            )
        ).toBe(1);
    });
});

describe('approach labels (BUG-29)', () => {
    /** A light with a road in from the west, two from the south (side by side) and one out east. */
    function twoSouthRoads(names: [string | undefined, string | undefined]) {
        const made = makeGraph({
            nodes: [
                [-0.005, 0],
                [0, 0],
                [0.005, 0],
                [-0.0003, -0.005],
                [0.0003, -0.005],
            ],
            edges: [
                [0, 1],
                [1, 2],
                [3, 1],
                [4, 1],
            ],
            types: {
                0: 'inflow_outflow',
                1: 'traffic_light',
                2: 'inflow_outflow',
                3: 'inflow_outflow',
                4: 'inflow_outflow',
            },
        });
        const [a, b] = names;
        if (a !== undefined) must(made.edges[2]).name = a;
        if (b !== undefined) must(made.edges[3]).name = b;
        const sim = new Simulation(made.graph, { warmupSeconds: 0 });
        sim.init();
        sim.runFor(1);
        const labels = new Map(sim.getMetrics().approaches.map((x) => [x.edgeId, x.label]));
        return labels;
    }

    it('tells a named road from an unnamed one at the same side of a junction', () => {
        const labels = twoSouthRoads(['Rhodes Drive', undefined]);
        expect(labels.get('edge_0')).toBe('Intersection 1, from West');
        expect(labels.get('edge_2')).toBe('Intersection 1, from South (Rhodes Drive)');
        expect(labels.get('edge_3')).toBe('Intersection 1, from South');
        expect(new Set(labels.values()).size).toBe(labels.size);
    });

    it('uses both road names when both have one, and numbers two unnamed roads', () => {
        const named = twoSouthRoads(['Rhodes Drive', 'Settlers Way']);
        expect(named.get('edge_2')).toBe('Intersection 1, from South (Rhodes Drive)');
        expect(named.get('edge_3')).toBe('Intersection 1, from South (Settlers Way)');
        const plain = twoSouthRoads([undefined, undefined]);
        expect(plain.get('edge_2')).toBe('Intersection 1, from South, road 1');
        expect(plain.get('edge_3')).toBe('Intersection 1, from South, road 2');
    });

    it('leaves the labels of a normal four-arm junction alone', () => {
        const graph = junctionGraph();
        const sim = new Simulation(graph, { warmupSeconds: 0 });
        sim.init();
        sim.runFor(1);
        const labels = sim.getMetrics().approaches.map((x) => x.label);
        expect(labels.length).toBeGreaterThan(0);
        for (const label of labels) expect(label).toMatch(/^.+, from [A-Za-z-]+$/);
        expect(new Set(labels).size).toBe(labels.length);
    });
});
