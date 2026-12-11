import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph } from '../../src/sim/graph';
import type { Edge } from '../../src/sim/graph';
import { arrivalTimeUnderLimit } from '../../src/sim/junctions';
import { PhysicsEngine } from '../../src/sim/physics';
import { deriveStream } from '../../src/sim/rng';
import { Simulation } from '../../src/sim/simulation';
import { TrafficLightSystem } from '../../src/sim/signals';
import {
    accelerationUnderLimit,
    curveLimits,
    sampleSpeedFactor,
    turnSpeed,
    turnSpeedForAngle,
} from '../../src/sim/turns';
import { Vehicle } from '../../src/sim/vehicle';
import { BASE, must } from './helpers';

// CORE-14: vehicles slow down for turns and tight curves, and each driver has a desired-speed
// factor. Expected values are the ones the brief gives (about 25 km/h at a right angle, 10 km/h
// for a U-turn, v = sqrt(2 * radius) on a bend, mean factor 1.0 +- 0.02).

const M_LAT = 1 / 111194.93; // degrees of latitude per metre
const M_LNG = M_LAT / Math.cos((BASE.lat * Math.PI) / 180);
const STEP_MS = 100;
const KMH = 1 / 3.6;

/** A map from points in metres (east, north) and roads between them (both ways unless `one`). */
function build(
    points: Record<string, [number, number, ('inflow_outflow' | 'none')?]>,
    roads: [string, string, number?, boolean?][]
) {
    const graph = new Graph();
    const ids = new Map<string, string>();
    for (const [name, [x, y, type]] of Object.entries(points)) {
        const node = graph.addNode(BASE.lat + y * M_LAT, BASE.lng + x * M_LNG);
        node.type = type ?? 'none';
        ids.set(name, node.id);
    }
    const node = (name: string) => must(graph.nodes.get(must(ids.get(name))));
    for (const [a, b, speed = 60, two = true] of roads) {
        const ab = must(graph.addEdge(node(a), node(b), speed));
        if (two) {
            const ba = must(graph.addEdge(node(b), node(a), speed));
            ab.pairedEdgeId = ba.id;
            ba.pairedEdgeId = ab.id;
        }
    }
    const edge = (a: string, b: string) =>
        must(
            [...graph.edges.values()].find((e) => e.startNode === node(a) && e.endNode === node(b)),
            `road ${a} to ${b}`
        );
    return { graph, id: (name: string) => must(ids.get(name)), node, edge };
}

/** A crossroads: four 400 m arms of 60 km/h road meeting at C. */
const crossroads = () =>
    build(
        {
            C: [0, 0],
            W: [-400, 0, 'inflow_outflow'],
            E: [400, 0, 'inflow_outflow'],
            S: [0, -400, 'inflow_outflow'],
            N: [0, 400, 'inflow_outflow'],
        },
        [
            ['W', 'C'],
            ['E', 'C'],
            ['S', 'C'],
            ['N', 'C'],
        ]
    );

interface Drive {
    /** Speed in m/s at the moment the front crossed the node (last step on the approach). */
    atNode: number;
    /** Speed in m/s 100 m before the node. */
    at100: number;
    /** The hardest braking in m/s squared (positive). */
    hardest: number;
    /** Lowest speed on the approach. */
    lowest: number;
}

/** Drives one vehicle from 300 m along the first road through the node and onto the second. */
function driveThrough(from: Edge, to: Edge, graph: Graph, factor = 1): Drive {
    const physics = new PhysicsEngine(new TrafficLightSystem());
    const v = new Vehicle(from, 0);
    v.setSpeedFactor(factor);
    v.route = [from.id, to.id];
    const length = physics.getEdgeLength(from);
    v.progress = length - 300;
    v.speed = v.v0;
    physics.addVehicle(v);
    const out: Drive = { atNode: NaN, at100: NaN, hardest: 0, lowest: Infinity };
    let last = v.speed;
    let nowMs = 0;
    for (let i = 0; i < 600 && v.edge === from; i++) {
        if (Number.isNaN(out.at100) && length - v.progress <= 100) out.at100 = v.speed;
        out.atNode = v.speed;
        out.lowest = Math.min(out.lowest, v.speed);
        nowMs += STEP_MS;
        physics.update(STEP_MS, graph, nowMs);
        out.hardest = Math.max(out.hardest, (last - v.speed) / (STEP_MS / 1000));
        last = v.speed;
    }
    return out;
}

describe('the turn speed rule', () => {
    it('has no limit straight on and 25 km/h at a right angle, 10 km/h for a U-turn', () => {
        expect(turnSpeedForAngle(0)).toBe(Infinity);
        expect(turnSpeedForAngle(30)).toBe(Infinity);
        expect(turnSpeedForAngle(90)).toBeCloseTo(25 * KMH, 6);
        expect(turnSpeedForAngle(180)).toBeCloseTo(10 * KMH, 6);
    });

    it('never gets faster as the turn gets sharper', () => {
        let previous = Infinity;
        for (let degrees = 0; degrees <= 180; degrees += 1) {
            const speed = turnSpeedForAngle(degrees);
            expect(speed).toBeLessThanOrEqual(previous);
            previous = speed;
        }
    });

    it('is read from the road geometry: through, left, right, a back-turn and a Y', () => {
        const g = crossroads();
        const inW = g.edge('W', 'C');
        expect(turnSpeed(inW, g.edge('C', 'E'))).toBe(Infinity);
        expect(turnSpeed(inW, g.edge('C', 'N'))).toBeCloseTo(25 * KMH, 3);
        expect(turnSpeed(inW, g.edge('C', 'S'))).toBeCloseTo(25 * KMH, 3);
        expect(turnSpeed(inW, g.edge('C', 'W'))).toBeCloseTo(10 * KMH, 6);
        // A 45 degree turn sits between the through and right-angle values.
        const y = build({ C: [0, 0], A: [-400, 0], B: [300, 300], D: [400, 0] }, [
            ['A', 'C'],
            ['C', 'B'],
            ['C', 'D'],
        ]);
        const s = turnSpeed(y.edge('A', 'C'), y.edge('C', 'B'));
        expect(s).toBeGreaterThan(25 * KMH);
        expect(s).toBeLessThan(40 * KMH);
        expect(turnSpeed(y.edge('A', 'C'), y.edge('C', 'D'))).toBe(Infinity);
    });
});

describe('tight curves in a road', () => {
    it('a bend point that turns the road 90 degrees on short segments limits the speed to sqrt(2 r)', () => {
        const g = build({ A: [0, 0], B: [100, 100] }, [['A', 'B', 60, false]]);
        const road = g.edge('A', 'B');
        // A road that runs 40 m east, then 40 m north: a right angle with 40 m segments.
        road.controlPoints = [{ lat: BASE.lat + 0, lng: BASE.lng + 40 * M_LNG }];
        g.node('B').lat = BASE.lat + 40 * M_LAT;
        g.node('B').lng = BASE.lng + 40 * M_LNG;
        const limits = curveLimits(road);
        expect(limits).toHaveLength(1);
        // The road is a smooth curve now (UX-15); its radius read 20 m either side of the bend is
        // a little under the 20 m of the old fitted arc, so v is a little under sqrt(2 * 20) = 6.3 m/s.
        expect(limits[0].speed).toBeGreaterThan(5);
        expect(limits[0].speed).toBeLessThan(6.4);
        // Measured along the curve, which is a little longer than the 40 m straight run to the bend point.
        expect(limits[0].s).toBeGreaterThan(39);
        expect(limits[0].s).toBeLessThan(44);
    });

    it('a gentle bend (10 degrees on 50 m segments) needs no slowing at 60 km/h', () => {
        const g = build({ A: [0, 0], B: [100, 9] }, [['A', 'B', 60, false]]);
        const road = g.edge('A', 'B');
        road.controlPoints = [{ lat: BASE.lat + 0, lng: BASE.lng + 50 * M_LNG }];
        g.node('B').lat = BASE.lat + 8.8 * M_LAT;
        g.node('B').lng = BASE.lng + 100 * M_LNG;
        expect(curveLimits(road)).toEqual([]);
    });

    it('a vehicle slows for a tight bend in a road and recovers after it', () => {
        // A road 250 m east then 250 m north: one bend, half way.
        const graph = new Graph();
        const a = graph.addNode(BASE.lat, BASE.lng);
        const b = graph.addNode(BASE.lat + 250 * M_LAT, BASE.lng + 250 * M_LNG);
        a.type = 'inflow_outflow';
        b.type = 'inflow_outflow';
        const road = must(graph.addEdge(a, b, 60));
        road.controlPoints = [{ lat: BASE.lat, lng: BASE.lng + 250 * M_LNG }];
        const physics = new PhysicsEngine(new TrafficLightSystem());
        const v = new Vehicle(road, 0);
        v.route = [road.id];
        v.speed = v.v0;
        physics.addVehicle(v);
        const length = physics.getEdgeLength(road);
        let lowest = Infinity;
        let nowMs = 0;
        for (let i = 0; i < 1200 && v.edge === road && v.progress < length - 1; i++) {
            nowMs += STEP_MS;
            physics.update(STEP_MS, graph, nowMs);
            if (v.progress > 200 && v.progress < 300) lowest = Math.min(lowest, v.speed);
        }
        // 250 m segments make a sharper corner than the spline may swing round (UX-15 falls back
        // to straight lines), so the radius over 125 m either side is about 88 m and v = sqrt(2 * 88)
        // = 13.3 m/s, under the 16.7 limit.
        expect(lowest).toBeLessThan(14.5);
        expect(lowest).toBeGreaterThan(12);
        expect(v.speed).toBeGreaterThan(15);
    });
});

describe('braking for a turn', () => {
    const g = crossroads();
    const approach = g.edge('W', 'C');

    it('a 90 degree turn is taken at 25 km/h or less where a straight road is taken at 60 (before: 60)', () => {
        const turn = driveThrough(approach, g.edge('C', 'N'), g.graph);
        const through = driveThrough(approach, g.edge('C', 'E'), g.graph);
        const limit = 60 * KMH;
        // Before CORE-14 both were 16.7 m/s (60 km/h) at the node.
        expect(turn.atNode).toBeLessThanOrEqual(30 * KMH);
        expect(turn.atNode).toBeGreaterThan(20 * KMH);
        expect(through.atNode).toBeGreaterThan(limit * 0.99);
        expect(through.atNode).toBeLessThan(limit * 1.01);
        expect(through.lowest).toBeGreaterThan(limit * 0.99);
    });

    it('a left turn, a right turn and a U-turn each hit their own speed', () => {
        const left = driveThrough(approach, g.edge('C', 'N'), g.graph);
        const right = driveThrough(approach, g.edge('C', 'S'), g.graph);
        const back = driveThrough(approach, g.edge('C', 'W'), g.graph);
        expect(left.atNode).toBeLessThanOrEqual(30 * KMH);
        expect(right.atNode).toBeLessThanOrEqual(30 * KMH);
        expect(back.atNode).toBeLessThanOrEqual(15 * KMH);
        expect(back.atNode).toBeLessThan(left.atNode);
    });

    it('the slowing starts a braking distance before the node, and is not a sudden stop', () => {
        const turn = driveThrough(approach, g.edge('C', 'N'), g.graph);
        // 100 m out the car is still at the limit (braking 60 to 25 km/h at 2 m/s squared needs 57 m).
        expect(turn.at100).toBeGreaterThan(59 * KMH);
        // It brakes about as hard as the comfortable 2 m/s squared, never harder than 3.
        expect(turn.hardest).toBeGreaterThan(1.5);
        expect(turn.hardest).toBeLessThan(3);
    });

    it("the speed round a turn is the road's, not the driver's: fast and slow drivers both stay under 30 km/h", () => {
        const fast = driveThrough(approach, g.edge('C', 'N'), g.graph, 1.15);
        const slow = driveThrough(approach, g.edge('C', 'N'), g.graph, 0.8);
        expect(fast.atNode).toBeLessThanOrEqual(30 * KMH);
        expect(slow.atNode).toBeLessThanOrEqual(30 * KMH);
        expect(Math.abs(fast.atNode - slow.atNode)).toBeLessThan(2 * KMH);
    });

    it('a road that is already slower than the turn speed is not slowed', () => {
        const slowRoad = build({ C: [0, 0], W: [-300, 0], N: [0, 300] }, [
            ['W', 'C', 20],
            ['C', 'N', 20],
        ]);
        const drive = driveThrough(
            slowRoad.edge('W', 'C'),
            slowRoad.edge('C', 'N'),
            slowRoad.graph
        );
        expect(drive.lowest).toBeGreaterThan(19 * KMH);
    });

    it('accelerationUnderLimit: no limit gives Infinity, and it never asks more than the limit allows', () => {
        expect(accelerationUnderLimit(10, 50, Infinity, 2, 0.1)).toBe(Infinity);
        // At the braking distance it asks for about the comfortable deceleration.
        const d = (16.7 ** 2 - 7 ** 2) / (2 * 2);
        expect(accelerationUnderLimit(16.7, d - 1, 7, 2, 0.1)).toBeLessThan(-1.9);
        // Far away it lets the car speed up.
        expect(accelerationUnderLimit(10, 500, 7, 2, 0.1)).toBeGreaterThan(0);
    });

    it('time to the line is longer for a car that must slow for the turn', () => {
        const free = arrivalTimeUnderLimit(100, 16.7, 16.7, 1.5, 2, Infinity);
        const capped = arrivalTimeUnderLimit(100, 16.7, 16.7, 1.5, 2, 7);
        expect(capped).toBeGreaterThan(free + 1);
        // A stopped car that turns takes longer to cover 20 m than one that goes straight.
        expect(arrivalTimeUnderLimit(20, 0, 16.7, 1.5, 2, 7)).toBeGreaterThan(
            arrivalTimeUnderLimit(20, 0, 16.7, 1.5, 2, Infinity) - 1e-9
        );
    });
});

describe('turners and through traffic at the same node', () => {
    it('a turner and a through car on the same approach never overlap, and the through car keeps its speed', () => {
        const g = crossroads();
        const approach = g.edge('W', 'C');
        const physics = new PhysicsEngine(new TrafficLightSystem());
        const length = physics.getEdgeLength(approach);
        // Through car ahead, turning car 40 m behind it. Both enter at the limit.
        const through = new Vehicle(approach, 0);
        through.route = [approach.id, g.edge('C', 'E').id];
        through.progress = length - 200;
        through.speed = through.v0;
        const turner = new Vehicle(approach, 0);
        turner.route = [approach.id, g.edge('C', 'N').id];
        turner.progress = length - 240;
        turner.speed = turner.v0;
        physics.addVehicle(through);
        physics.addVehicle(turner);
        let nowMs = 0;
        let throughAtNode = NaN;
        let worstGap = Infinity;
        for (let i = 0; i < 900; i++) {
            if (through.edge === approach) throughAtNode = through.speed;
            nowMs += STEP_MS;
            physics.update(STEP_MS, g.graph, nowMs);
            for (const occ of [...physics.occupancy.values()].flat()) {
                for (let v = occ.first; v?.behind; v = v.behind) {
                    worstGap = Math.min(worstGap, v.progress - v.length - v.behind.progress);
                }
            }
        }
        expect(worstGap).toBeGreaterThan(0.5);
        expect(throughAtNode).toBeGreaterThan(60 * KMH * 0.99);
    });

    it('a through car behind a turner follows it round: no overlap, and it does not rush past', () => {
        const g = crossroads();
        const approach = g.edge('W', 'C');
        const physics = new PhysicsEngine(new TrafficLightSystem());
        const length = physics.getEdgeLength(approach);
        const turner = new Vehicle(approach, 0);
        turner.route = [approach.id, g.edge('C', 'N').id];
        turner.progress = length - 150;
        turner.speed = turner.v0;
        const through = new Vehicle(approach, 0);
        through.route = [approach.id, g.edge('C', 'E').id];
        through.progress = length - 190;
        through.speed = through.v0;
        physics.addVehicle(turner);
        physics.addVehicle(through);
        let nowMs = 0;
        let worstGap = Infinity;
        for (let i = 0; i < 900; i++) {
            nowMs += STEP_MS;
            physics.update(STEP_MS, g.graph, nowMs);
            if (turner.edge === approach && through.edge === approach) {
                worstGap = Math.min(worstGap, turner.progress - turner.length - through.progress);
            }
        }
        expect(worstGap).toBeGreaterThan(1);
    });

    it('at one node, vehicles from every approach going each way: turns slow, through traffic does not', () => {
        const g = crossroads();
        g.graph.setDemand([
            { from: g.id('W'), to: g.id('E'), vehPerHour: 300 },
            { from: g.id('E'), to: g.id('W'), vehPerHour: 300 },
            { from: g.id('S'), to: g.id('N'), vehPerHour: 200 },
            { from: g.id('W'), to: g.id('N'), vehPerHour: 150 },
            { from: g.id('N'), to: g.id('E'), vehPerHour: 150 },
            { from: g.id('E'), to: g.id('S'), vehPerHour: 150 },
        ]);
        const sim = new Simulation(g.graph, { seed: 5 });
        sim.init();
        const seen = new Map<Vehicle, { edge: Edge; speed: number }>();
        const turning: number[] = [];
        const through: number[] = [];
        let worstGap = Infinity;
        for (let i = 0; i < 6000; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) {
                const before = seen.get(v);
                if (before && before.edge !== v.edge && before.edge.endNode === v.edge.startNode) {
                    const limit = turnSpeed(before.edge, v.edge);
                    if (limit < Infinity) turning.push(before.speed);
                    else if (before.speed > 0) through.push(before.speed);
                }
                seen.set(v, { edge: v.edge, speed: v.speed });
            }
            for (const occ of [...sim.physics.occupancy.values()].flat()) {
                for (let v = occ.first; v?.behind; v = v.behind) {
                    worstGap = Math.min(worstGap, v.progress - v.length - v.behind.progress);
                }
            }
        }
        expect(worstGap).toBeGreaterThan(0);
        expect(turning.length).toBeGreaterThan(20);
        expect(through.length).toBeGreaterThan(20);
        // Right-angle turners cross the node at 30 km/h or less.
        expect(Math.max(...turning)).toBeLessThanOrEqual(30 * KMH);
        // Through cars with a clear road cross at close to the limit (some drivers go faster).
        expect(Math.max(...through)).toBeGreaterThan(55 * KMH);
        const metrics = sim.getMetrics();
        expect(metrics.gridlocked).toBe(false);
        expect(sim.physics.completedJourneys).toBeGreaterThan(50);
    });
});

describe('the desired-speed factor of each driver', () => {
    const draws = (seed: number, name = 'driver:a>b') => {
        const rng = deriveStream(seed, name);
        return Array.from({ length: 200 }, () => sampleSpeedFactor(rng));
    };

    it('averages 1.0 within 0.02 over 200 drivers, and stays within 0.8 and 1.15', () => {
        for (const seed of [1, 2, 3, 7, 20261210]) {
            const factors = draws(seed);
            const mean = factors.reduce((a, b) => a + b, 0) / factors.length;
            expect(Math.abs(mean - 1)).toBeLessThan(0.02);
            for (const f of factors) {
                expect(f).toBeGreaterThanOrEqual(0.8);
                expect(f).toBeLessThanOrEqual(1.15);
            }
            const spread = Math.sqrt(
                factors.reduce((a, f) => a + (f - mean) ** 2, 0) / factors.length
            );
            expect(spread).toBeGreaterThan(0.06);
            expect(spread).toBeLessThan(0.1);
        }
    });

    it('the same seed gives identical drivers; another seed does not', () => {
        expect(draws(5)).toEqual(draws(5));
        expect(draws(5)).not.toEqual(draws(6));
    });

    it('vehicles of a run get their factor from the driver stream, the same every time', () => {
        const run = (seed: number) => {
            const g = crossroads();
            g.graph.setDemand([{ from: g.id('W'), to: g.id('E'), vehPerHour: 600 }]);
            const sim = new Simulation(g.graph, { seed });
            sim.init();
            sim.runFor(120);
            return sim.physics.vehicles.map((v) => v.speedFactor);
        };
        const a = run(9);
        expect(a.length).toBeGreaterThan(5);
        expect(run(9)).toEqual(a);
        expect(new Set(a).size).toBeGreaterThan(1); // not a uniform stream
        expect(run(10)).not.toEqual(a);
    });

    it('a vehicle takes its factor onto every road: desired speed = limit * factor', () => {
        const g = crossroads();
        const v = new Vehicle(g.edge('W', 'C'), 0);
        v.setSpeedFactor(0.9);
        expect(v.v0).toBeCloseTo(60 * KMH * 0.9, 9);
    });
});

describe('real maps with turns', () => {
    const load = (name: string, seed: number) => {
        const graph = new Graph();
        graph.fromJSON(readFileSync(new URL(name, import.meta.url), 'utf8'));
        const sim = new Simulation(graph, { seed });
        sim.init();
        return sim;
    };

    for (const [name, file] of [
        ['two junctions', '../fixtures/two-junctions.json'],
        ['Kenilworth', '../../examples/kenilworth-murray-road.json'],
    ] as const) {
        it(`${name}: 600 s with turn slowing has no overlaps, no gridlock, and traffic still arrives at the end`, () => {
            for (const seed of [1, 5]) {
                const sim = load(file, seed);
                let worstGap = Infinity;
                let completedAt400 = 0;
                const turnSpeeds: number[] = [];
                const seen = new Map<Vehicle, { edge: Edge; speed: number }>();
                for (let i = 0; i < 6000; i++) {
                    sim.step();
                    if (i === 4000) completedAt400 = sim.physics.completedJourneys;
                    for (const v of sim.physics.vehicles) {
                        const before = seen.get(v);
                        if (before && before.edge !== v.edge) {
                            const limit = turnSpeed(before.edge, v.edge);
                            // A right angle or sharper, from a road fast enough to need slowing.
                            if (limit <= 25 * KMH + 1e-9) turnSpeeds.push(before.speed);
                        }
                        seen.set(v, { edge: v.edge, speed: v.speed });
                    }
                    for (const occ of [...sim.physics.occupancy.values()].flat()) {
                        for (let v = occ.first; v?.behind; v = v.behind) {
                            worstGap = Math.min(
                                worstGap,
                                v.progress - v.length - v.behind.progress
                            );
                        }
                    }
                }
                expect(worstGap).toBeGreaterThan(0);
                expect(sim.getMetrics().gridlocked).toBe(false);
                expect(sim.physics.completedJourneys).toBeGreaterThan(completedAt400);
                // Every driver crosses a right-angle turn at 30 km/h or less.
                for (const speed of turnSpeeds) expect(speed).toBeLessThanOrEqual(30 * KMH);
            }
        });
    }
});

describe('what a vehicle remembers about the end of its road (CORE-12)', () => {
    // The physics keeps the next road and the turn speed on the vehicle so a step does not look
    // them up again. It must notice when the route, the road or the map changes underneath.
    const setup = () => {
        const { graph, edge } = crossroads();
        const sim = new Simulation(graph, { seed: 1 });
        sim.init();
        sim.step(); // the engine learns the graph
        const straight = edge('W', 'C');
        const lineSpeed = (v: Vehicle) =>
            (sim.physics as unknown as { lineSpeed(v: Vehicle): number }).lineSpeed(v);
        return { graph, sim, edge, straight, lineSpeed };
    };

    it('follows a route that is replaced on a vehicle that stays on the same road', () => {
        const { sim, edge, straight, lineSpeed } = setup();
        const v = new Vehicle(straight, 0);
        // Left turn onto C to S (south), or straight on to C to E.
        v.route = [straight.id, edge('C', 'E').id];
        expect(lineSpeed(v)).toBe(Infinity); // W to C to E is straight on
        sim.physics.addVehicle(v);
        v.route = [straight.id, edge('C', 'N').id];
        const turn = lineSpeed(v);
        expect(turn).toBeLessThan(40 * KMH); // a right angle is far under the limit
        v.route = [straight.id, edge('C', 'E').id];
        expect(lineSpeed(v)).toBe(Infinity);
    });

    it('moves to the new road when the vehicle takes the next one', () => {
        const { sim, edge, lineSpeed } = setup();
        const first = edge('W', 'C');
        const second = edge('C', 'N');
        const v = new Vehicle(first, 0);
        v.route = [first.id, second.id];
        sim.physics.addVehicle(v);
        expect(lineSpeed(v)).toBeLessThan(40 * KMH);
        sim.physics.routeVehicle(v, sim.graph);
        // On the last road of its route there is no turn left to make.
        expect(lineSpeed(v)).toBe(Infinity);
    });

    it('forgets the answer when the map changes', () => {
        const { graph, sim, edge, straight, lineSpeed } = setup();
        const v = new Vehicle(straight, 0);
        v.route = [straight.id, edge('C', 'N').id];
        sim.physics.addVehicle(v);
        const before = lineSpeed(v);
        expect(before).toBeLessThan(Infinity);
        // Take the road it was going to turn onto away: the route now ends at the node.
        graph.removeEdge(edge('C', 'N'));
        sim.step();
        expect(lineSpeed(v)).toBe(Infinity);
    });
});
