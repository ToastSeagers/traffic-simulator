import { describe, it, expect } from 'vitest';
import { PhysicsEngine } from '../../src/sim/physics';
import { Vehicle } from '../../src/sim/vehicle';
import { makeGraph, StubLights } from './helpers';

// CORE-09: the amber decision and the start-up reaction at green.
// Expected values: SARTSM Vol 3 (2001) s6.12.2 (3.7 m/s squared for amber) and s6.13.5 (start-up
// lost time 2 s, saturation flow 1,800 veh/h/lane, i.e. a 2.0 s headway), as in sim-core.md.

const STEP_MS = 100;
const DT = STEP_MS / 1000;

/** One road of `lengthM` metres that ends at a signal. The road ends at the stop line. */
function road(lengthM = 500) {
    const g = makeGraph({
        nodes: [
            [0, 0],
            [0, lengthM / 111194.93],
        ],
        edges: [[0, 1, 50]],
        types: { 0: 'inflow_outflow', 1: 'traffic_light' },
    });
    return { ...g, edge: g.edges[0] };
}

function setup(lengthM = 500) {
    const { graph, edge } = road(lengthM);
    const lights = new StubLights('green');
    const physics = new PhysicsEngine(lights);
    const length = physics.getEdgeLength(edge);
    let clock = 0;
    const step = () => physics.update(STEP_MS, graph, (clock += STEP_MS));
    return { graph, edge, lights, physics, length, step, now: () => clock / 1000 };
}

/** A vehicle `metresBeforeLine` short of the line at `speedKmh`. */
function place(s: ReturnType<typeof setup>, metresBeforeLine: number, speedKmh: number): Vehicle {
    const v = new Vehicle(s.edge, 0);
    v.progress = s.length - metresBeforeLine;
    v.speed = speedKmh / 3.6;
    s.physics.vehicles.push(v);
    return v;
}

describe('amber decision', () => {
    it('a car at 50 km/h 10 m before the line when amber starts goes through', () => {
        const s = setup();
        const v = place(s, 10, 50);
        s.lights.state = 'amber';
        for (let i = 0; i < 30 && s.physics.vehicles.includes(v); i++) s.step();
        expect(s.physics.vehicles.includes(v)).toBe(false); // it crossed the line (and left the road)
        expect(v.amberDecision).toBeNull(); // the decision is dropped at the line
    });

    it('a car at 50 km/h 40 m before the line stops, never more than 1 m past it', () => {
        const s = setup();
        const v = place(s, 40, 50);
        s.lights.state = 'amber';
        let furthest = -Infinity;
        for (let i = 0; i < 300; i++) {
            if (i === 30) s.lights.state = 'red'; // the amber ends
            s.step();
            furthest = Math.max(furthest, v.progress - s.length);
        }
        expect(s.physics.vehicles.includes(v)).toBe(true);
        expect(furthest).toBeLessThanOrEqual(1);
        expect(v.speed).toBeLessThan(0.1);
        expect(s.length - v.progress).toBeGreaterThan(0.5); // stopped short of the line
    });

    it('decides once: a car that chose to go keeps going when the light turns red', () => {
        const s = setup();
        const v = place(s, 12, 50);
        s.lights.state = 'amber';
        s.step();
        expect(v.amberDecision).toBe('go');
        s.lights.state = 'red';
        for (let i = 0; i < 30 && s.physics.vehicles.includes(v); i++) s.step();
        expect(s.physics.vehicles.includes(v)).toBe(false);
    });

    it('on red a car always stops, even close to the line', () => {
        const s = setup();
        s.lights.state = 'red';
        const v = place(s, 30, 50);
        let furthest = -Infinity;
        for (let i = 0; i < 300; i++) {
            s.step();
            furthest = Math.max(furthest, v.progress - s.length);
        }
        expect(s.physics.vehicles.includes(v)).toBe(true);
        expect(furthest).toBeLessThanOrEqual(0);
    });

    it('a new amber after a green is a new decision', () => {
        const s = setup();
        const v = place(s, 40, 20);
        s.lights.state = 'amber';
        s.step();
        expect(v.amberDecision).toBe('stop');
        s.lights.state = 'green';
        s.step();
        expect(v.amberDecision).toBeNull();
    });
});

/** Crossing times (s after green) of a queue of `n` stopped cars released at t = 0. */
function discharge(n: number, startReactionOff = false) {
    const s = setup(300);
    s.lights.state = 'red';
    const spacing = 4.5 + 2.0; // car length plus the standstill gap s0
    const cars = Array.from({ length: n }, (_, i) => place(s, 2.0 + i * spacing, 0));
    for (let i = 0; i < 20; i++) s.step(); // settle at red: every car is holding
    if (startReactionOff) for (const c of cars) c.holding = false;
    s.lights.state = 'green';
    const startTime = s.now();
    const crossed = new Map<Vehicle, number>();
    for (let i = 0; i < 600 && crossed.size < n; i++) {
        s.step();
        for (const c of cars) {
            if (!crossed.has(c) && !s.physics.vehicles.includes(c))
                crossed.set(c, s.now() - startTime);
        }
    }
    return cars.map((c) => crossed.get(c) ?? NaN);
}

describe('start-up at green', () => {
    it('a queue of 10 discharges at a headway of 1.8 to 2.4 s from the 5th car, and loses 1 to 3 s', () => {
        const t = discharge(10);
        expect(t.every((x) => Number.isFinite(x))).toBe(true);
        // Headways between the 5th and 10th cars (t[4] .. t[9]).
        const headway = (t[9] - t[4]) / 5;
        // Start-up lost time: the time the 5th car crosses, minus five saturation headways.
        const lost = t[4] - 5 * headway;
        console.log(
            `CORE-09 discharge: headway ${headway.toFixed(2)} s, lost time ${lost.toFixed(2)} s, ` +
                `crossings ${t.map((x) => x.toFixed(1)).join(' ')}`
        );
        expect(headway).toBeGreaterThanOrEqual(1.8);
        expect(headway).toBeLessThanOrEqual(2.4);
        expect(lost).toBeGreaterThanOrEqual(1);
        expect(lost).toBeLessThanOrEqual(3);
    });

    it('the first car waits for its reaction time before moving off', () => {
        const s = setup(300);
        s.lights.state = 'red';
        const v = place(s, 2, 0);
        for (let i = 0; i < 10; i++) s.step();
        s.lights.state = 'green';
        const progress = v.progress;
        s.step();
        s.step();
        s.step(); // 0.3 s: still held
        expect(v.progress).toBe(progress);
        s.step();
        s.step();
        expect(v.speed).toBeGreaterThan(0);
    });

    it('reaction delay makes the lost time longer than without it', () => {
        const withReaction = discharge(10);
        const without = discharge(10, true); // drivers not holding react at once
        expect(withReaction[0]).toBeGreaterThan(without[0]);
    });
});
