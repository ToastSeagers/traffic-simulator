import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, MAP_FILE_VERSION } from '../../src/sim/graph';
import { Simulation } from '../../src/sim/simulation';
import { PhysicsEngine } from '../../src/sim/physics';
import { createRng } from '../../src/sim/rng';
import { Vehicle } from '../../src/sim/vehicle';
import { applyScenarioJSON, diffAgainstBase, listChanges } from '../../src/sim/scenario';
import type { GraphJSON } from '../../src/sim/types';
import {
    CAPE_TOWN_TYPICAL_MIX,
    CAR,
    desiredSpeed,
    isAllCars,
    normaliseMix,
    pickVehicleType,
    sameMix,
    VEHICLE_TYPES,
    vehicleType,
} from '../../src/sim/vehicleTypes';
import type { VehicleMix, VehicleTypeId } from '../../src/sim/vehicleTypes';
import { buildMap } from './junctionMap';
import { makeGraph, must, StubLights } from './helpers';

// ADV-04: vehicle types, the mix of a trip, and long vehicles in the physics.

const fixture = (name: string) =>
    readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');

const ALL_SIX: VehicleMix = {
    car: 0.4,
    taxi: 0.2,
    bus: 0.1,
    articulatedBus: 0.1,
    lightTruck: 0.1,
    heavyTruck: 0.1,
};

describe('types: the table', () => {
    it('has positive sizes and sensible driving figures for every type', () => {
        const ids = new Set<string>();
        for (const t of VEHICLE_TYPES) {
            ids.add(t.id);
            expect(t.length, t.id).toBeGreaterThan(0);
            expect(t.width, t.id).toBeGreaterThan(0);
            expect(t.width, t.id).toBeLessThan(t.length);
            expect(t.T, t.id).toBeGreaterThan(0);
            expect(t.s0, t.id).toBeGreaterThan(0);
            expect(t.a, t.id).toBeGreaterThan(0);
            expect(t.b, t.id).toBeGreaterThan(0);
            expect(t.a, `${t.id}: acceleration is gentler than braking`).toBeLessThan(t.b + 1e-9);
            expect(t.limitFactor, t.id).toBeGreaterThan(0);
            expect(t.speedCapKmh, t.id).toBeGreaterThan(0);
            expect(t.mobil.p, t.id).toBeGreaterThanOrEqual(0);
            expect(t.mobil.p, t.id).toBeLessThanOrEqual(1);
            expect(t.mobil.deltaAth, t.id).toBeGreaterThan(0);
            expect(t.mobil.bSafe, t.id).toBeGreaterThan(0);
            expect(t.label, t.id).not.toMatch(/[—–]/); // no dashes in labels
            expect(t.colourVar, t.id).toMatch(/^--vehicle-/);
        }
        expect(ids.size).toBe(VEHICLE_TYPES.length);
    });

    it('lists the car first, and the car is the old fixed vehicle', () => {
        expect(VEHICLE_TYPES[0]).toBe(CAR);
        const v = new Vehicle(
            must(
                makeGraph({
                    nodes: [
                        [0, 0],
                        [0.01, 0],
                    ],
                    edges: [[0, 1, 60]],
                }).edges[0]
            ),
            0
        );
        expect([v.length, v.s0, v.T, v.a, v.b]).toEqual([4.5, 2, 1.2, 1.5, 2]);
    });

    it('gets longer and heavier from taxi to heavy truck, and trucks are slower to accelerate', () => {
        const length = (id: VehicleTypeId) => vehicleType(id).length;
        expect(length('car')).toBeLessThan(length('taxi'));
        expect(length('taxi')).toBeLessThan(length('bus'));
        expect(length('bus')).toBeLessThan(length('articulatedBus'));
        expect(length('lightTruck')).toBeLessThan(length('heavyTruck'));
        expect(vehicleType('heavyTruck').a).toBeLessThan(vehicleType('car').a);
        expect(vehicleType('taxi').T).toBeLessThan(vehicleType('car').T);
    });
});

describe('types: choosing a type', () => {
    it('gives fractions within 3 points over 5 000 spawns', () => {
        const rng = createRng(7);
        const counts = new Map<string, number>();
        for (let i = 0; i < 5000; i++) {
            const id = pickVehicleType(ALL_SIX, rng).id;
            counts.set(id, (counts.get(id) ?? 0) + 1);
        }
        for (const [id, share] of Object.entries(ALL_SIX)) {
            expect(Math.abs((counts.get(id) ?? 0) / 5000 - share), id).toBeLessThan(0.03);
        }
    });

    it('is all cars, drawing nothing, when there is no mix', () => {
        const rng = createRng(7);
        const before = createRng(7).next();
        expect(pickVehicleType(undefined, rng)).toBe(CAR);
        expect(pickVehicleType({ car: 1 }, rng)).toBe(CAR);
        expect(rng.next()).toBe(before); // nothing was drawn
    });

    it('same seed gives the same sequence, another seed another', () => {
        const run = (seed: number) => {
            const rng = createRng(seed);
            return Array.from({ length: 50 }, () => pickVehicleType(ALL_SIX, rng).id).join();
        };
        expect(run(3)).toBe(run(3));
        expect(run(3)).not.toBe(run(4));
    });

    it('normalises shares, drops junk and calls cars-only no mix at all', () => {
        expect(normaliseMix({ car: 6, taxi: 2 })).toEqual({ car: 0.75, taxi: 0.25 });
        expect(normaliseMix({ car: 1, boat: 5, taxi: -1, bus: Number.NaN })).toBeUndefined();
        expect(normaliseMix({ car: 1 })).toBeUndefined();
        expect(normaliseMix({})).toBeUndefined();
        expect(normaliseMix('lots of taxis')).toBeUndefined();
        expect(normaliseMix({ heavyTruck: 1 })).toEqual({ heavyTruck: 1 });
        expect(isAllCars(undefined)).toBe(true);
        expect(isAllCars({ car: 0.5, taxi: 0.5 })).toBe(false);
        expect(sameMix(undefined, { car: 1 })).toBe(true);
        expect(sameMix({ taxi: 0.5, car: 0.5 }, { car: 0.5, taxi: 0.5 })).toBe(true);
        expect(sameMix({ taxi: 0.5, car: 0.5 }, { car: 0.6, taxi: 0.4 })).toBe(false);
    });

    it('the Cape Town typical preset adds up to 100%', () => {
        const total = Object.values(CAPE_TOWN_TYPICAL_MIX).reduce((a, b) => a + b, 0);
        expect(total).toBeCloseTo(1, 9);
        expect(normaliseMix(CAPE_TOWN_TYPICAL_MIX)).toBeDefined();
    });
});

describe('types: desired speed', () => {
    it('free-flow speed of a truck never exceeds its cap on a 120 km/h road', () => {
        for (const id of ['bus', 'articulatedBus', 'lightTruck', 'heavyTruck'] as const) {
            const type = vehicleType(id);
            for (const driver of [0.8, 1, 1.15]) {
                expect(desiredSpeed(type, 120, driver)).toBeLessThanOrEqual(
                    type.speedCapKmh / 3.6 + 1e-12
                );
            }
        }
    });

    it('and a truck on a long empty road settles at its cap, not at the limit', () => {
        const { graph, edges } = makeGraph({
            nodes: [
                [0, 0],
                [0, 0.04],
            ],
            edges: [[0, 1, 120]],
            types: { 0: 'inflow_outflow', 1: 'inflow_outflow' },
        });
        const physics = new PhysicsEngine(new StubLights('green'));
        const edge = must(edges[0]);
        const truck = new Vehicle(edge, 0, vehicleType('heavyTruck'));
        truck.route = [edge.id];
        truck.speed = 10;
        physics.addVehicle(truck);
        let fastest = 0;
        for (let i = 1; i <= 1200; i++) {
            physics.update(100, graph, i * 100);
            fastest = Math.max(fastest, truck.speed);
        }
        expect(fastest).toBeLessThanOrEqual(80 / 3.6 + 1e-9);
        expect(fastest).toBeGreaterThan((80 / 3.6) * 0.95);
    });

    it('a taxi wants to go a little over the limit, a car as before', () => {
        expect(desiredSpeed(vehicleType('taxi'), 60, 1)).toBeCloseTo((60 / 3.6) * 1.05, 9);
        expect(desiredSpeed(CAR, 60, 1)).toBe(60 / 3.6);
        expect(desiredSpeed(CAR, 60, 0.9)).toBe((60 / 3.6) * 0.9);
    });
});

/** A one-way road of `lengthM` metres that ends at a red light, to put vehicles on by hand. */
function redLightRig(lengthM = 400) {
    const { graph, edges } = makeGraph({
        nodes: [
            [0, 0],
            [0, lengthM / 111194.93],
            [0, (lengthM + 300) / 111194.93],
        ],
        edges: [
            [0, 1, 50],
            [1, 2, 50],
        ],
        types: { 0: 'inflow_outflow', 2: 'inflow_outflow' },
    });
    const approach = must(edges[0]);
    const exit = must(edges[1]);
    const physics = new PhysicsEngine(new StubLights('red'));
    const length = physics.getEdgeLength(approach);
    let nowMs = 0;
    return {
        graph,
        approach,
        physics,
        length,
        place(typeId: VehicleTypeId, toLine: number, speed: number): Vehicle {
            const v = new Vehicle(approach, 0, vehicleType(typeId));
            v.route = [approach.id, exit.id];
            v.progress = length - toLine;
            v.speed = speed;
            physics.addVehicle(v);
            return v;
        },
        run(seconds: number, each?: () => void) {
            for (let i = 0; i < seconds * 10; i++) {
                nowMs += 100;
                physics.update(100, graph, nowMs);
                each?.();
            }
        },
    };
}

describe('types: long vehicles and gaps', () => {
    it('a bus 18 m long keeps at least s0 from the car behind, measured from its own rear', () => {
        const r = redLightRig();
        const bus = r.place('articulatedBus', 2.5, 0);
        const car = r.place('car', 200, 13);
        let closest = Infinity;
        r.run(60, () => {
            closest = Math.min(closest, bus.progress - bus.length - car.progress);
        });
        expect(bus.length).toBe(18);
        expect(closest).toBeGreaterThan(0);
        expect(car.speed).toBeLessThan(0.1);
        // The car rests about its own s0 (2 m) behind the bus's rear, not 2 m behind its front.
        const rest = bus.progress - bus.length - car.progress;
        expect(rest).toBeGreaterThanOrEqual(car.s0 - 0.3);
        expect(rest).toBeLessThan(car.s0 + 2);
        expect(bus.progress - car.progress).toBeGreaterThan(18 + car.s0 - 0.3);
    });

    it('a truck queued behind a car keeps its own, larger, minimum gap', () => {
        const r = redLightRig();
        const car = r.place('car', 2, 0);
        const truck = r.place('heavyTruck', 200, 13);
        r.run(80);
        expect(truck.speed).toBeLessThan(0.1);
        const rest = car.progress - car.length - truck.progress;
        expect(rest).toBeGreaterThanOrEqual(truck.s0 - 0.3);
        expect(truck.s0).toBeGreaterThan(car.s0);
    });

    it('a queue of mixed vehicles at a red light never overlaps and comes to rest', () => {
        const r = redLightRig();
        const order: VehicleTypeId[] = [
            'bus',
            'car',
            'heavyTruck',
            'taxi',
            'lightTruck',
            'articulatedBus',
            'car',
        ];
        const queue: Vehicle[] = [];
        // The first is at rest at the line; each of the others is 50 m further back and must stop.
        order.forEach((id, i) => queue.push(r.place(id, 2 + i * 50, i === 0 ? 0 : 8)));
        let worst = Infinity;
        r.run(120, () => {
            for (let i = 1; i < queue.length; i++) {
                const leader = must(queue[i - 1]);
                const follower = must(queue[i]);
                worst = Math.min(worst, leader.progress - leader.length - follower.progress);
            }
        });
        expect(worst).toBeGreaterThan(0);
        for (const v of queue) expect(v.speed).toBeLessThan(0.1);
    });
});

describe('types: the mix in the simulation', () => {
    function junctionRun(mix: VehicleMix | undefined, seconds: number, seed = 5) {
        const graph = new Graph();
        graph.fromJSON(fixture('two-junctions.json'));
        graph.setDemand([
            { from: 'node_0', to: 'node_3', vehPerHour: 400, ...(mix ? { mix } : {}) },
            { from: 'node_3', to: 'node_0', vehPerHour: 400 },
            { from: 'node_4', to: 'node_7', vehPerHour: 200 },
        ]);
        const sim = new Simulation(graph, { seed, warmupSeconds: 0, durationSeconds: seconds });
        sim.init();
        return sim;
    }

    /** Every vehicle the run makes, in the order it makes them, as it is when first seen. */
    function observe(sim: Simulation, seconds: number) {
        const seen = new Set<Vehicle>();
        const made: Vehicle[] = [];
        const look = (v: Vehicle) => {
            if (!seen.has(v)) {
                seen.add(v);
                made.push(v);
            }
        };
        for (let i = 0; i < seconds * 10; i++) {
            sim.step();
            for (const queue of sim.physics.entryQueues.values()) queue.forEach(look);
            sim.physics.vehicles.forEach(look);
        }
        return made;
    }

    it('with no mix every vehicle is a car', () => {
        const made = observe(junctionRun(undefined, 120), 120);
        expect(made.length).toBeGreaterThan(20);
        for (const v of made) expect(v.type).toBe(CAR);
    });

    it('honours the mix within a tolerance over many spawns', () => {
        const sim = junctionRun(ALL_SIX, 1800);
        const made = observe(sim, 1800).filter((v) => v.route[0] === 'edge_0');
        expect(made.length).toBeGreaterThan(150);
        for (const [id, share] of Object.entries(ALL_SIX)) {
            const got = made.filter((v) => v.type.id === id).length / made.length;
            expect(Math.abs(got - share), id).toBeLessThan(0.08);
        }
    });

    it('same seed gives the same mix, another seed a different one', () => {
        const kinds = (seed: number) =>
            observe(junctionRun(ALL_SIX, 300, seed), 300)
                .map((v) => v.type.id)
                .join();
        expect(kinds(9)).toBe(kinds(9));
        expect(kinds(9)).not.toBe(kinds(10));
    });

    it('a mix does not move the arrival times or the drivers (separate streams)', () => {
        const plain = observe(junctionRun(undefined, 600), 600);
        const mixed = observe(junctionRun(ALL_SIX, 600), 600);
        const key = (v: Vehicle) => `${v.route[0]}@${v.generatedAt}`;
        // Every trip, mixed or not, is made at exactly the same moments...
        expect(mixed.map((v) => v.generatedAt).sort((a, b) => a - b)).toEqual(
            plain.map((v) => v.generatedAt).sort((a, b) => a - b)
        );
        // ...and the trip without a mix is driven by the same drivers.
        const factors = (vs: Vehicle[]) =>
            vs
                .filter((v) => v.route[0] !== 'edge_0')
                .map((v) => `${key(v)}:${v.speedFactor}`)
                .sort();
        expect(factors(mixed).length).toBeGreaterThan(20);
        expect(factors(mixed)).toEqual(factors(plain));
        // The mixed trip's drivers are the same too: the type changes the vehicle, not the driver.
        const ownFactors = (vs: Vehicle[]) =>
            vs
                .filter((v) => v.route[0] === 'edge_0')
                .map((v) => v.speedFactor)
                .sort((a, b) => a - b);
        expect(ownFactors(mixed)).toEqual(ownFactors(plain));
    });

    it('all cars with an explicit car-only mix is the same run as no mix', () => {
        const state = (sim: Simulation) => {
            observe(sim, 200);
            return sim.physics.vehicles.map((v) => `${v.id}|${v.edge.id}|${v.progress}|${v.speed}`);
        };
        const a = state(junctionRun(undefined, 200));
        const b = state(junctionRun({ car: 1 }, 200));
        expect(a.length).toBeGreaterThan(0);
        expect(b).toEqual(a);
    });
});

describe('types: save, load and scenarios', () => {
    const twoTrips = (): Graph => {
        const graph = new Graph();
        graph.fromJSON(fixture('two-junctions.json'));
        graph.setDemand([
            { from: 'node_0', to: 'node_3', vehPerHour: 300, mix: { car: 0.7, taxi: 0.3 } },
            { from: 'node_3', to: 'node_0', vehPerHour: 300 },
        ]);
        return graph;
    };

    it('writes the current version and keeps the mix through save and load', () => {
        const file = JSON.parse(twoTrips().toJSON()) as GraphJSON;
        expect(file.version).toBe(MAP_FILE_VERSION);
        expect(MAP_FILE_VERSION).toBe(11);
        expect(file.demand?.[0]?.mix).toEqual({ car: 0.7, taxi: 0.3 });
        expect(file.demand?.[1]).toEqual({ from: 'node_3', to: 'node_0', vehPerHour: 300 }); // no field

        const again = new Graph();
        const { warnings } = again.fromJSON(twoTrips().toJSON());
        expect(warnings).toEqual([]);
        expect(again.demand[0]?.mix).toEqual({ car: 0.7, taxi: 0.3 });
        expect(again.demand[1]?.mix).toBeUndefined();
    });

    it('old files load unchanged, as all cars', () => {
        const old = JSON.parse(twoTrips().toJSON()) as GraphJSON;
        old.version = 8;
        for (const d of old.demand ?? []) delete d.mix;
        const graph = new Graph();
        const { warnings } = graph.fromJSON(JSON.stringify(old));
        expect(warnings).toEqual([]);
        expect(graph.demand.map((d) => d.mix)).toEqual([undefined, undefined]);
        // The fixture itself is a version 1 file.
        const v1 = new Graph();
        v1.fromJSON(fixture('two-junctions.json'));
        expect(v1.demand.every((d) => d.mix === undefined)).toBe(true);
    });

    it('scales a mix that does not add up and says nothing bad about it', () => {
        const file = JSON.parse(twoTrips().toJSON()) as GraphJSON;
        must(file.demand?.[0]).mix = { car: 6, taxi: 2 };
        const graph = new Graph();
        const { warnings } = graph.fromJSON(JSON.stringify(file));
        expect(graph.demand[0]?.mix).toEqual({ car: 0.75, taxi: 0.25 });
        expect(warnings).toEqual([]);
    });

    it('drops a mix it cannot read, with a warning, and keeps the trip', () => {
        const file = JSON.parse(twoTrips().toJSON()) as GraphJSON;
        (must(file.demand?.[0]) as { mix: unknown }).mix = { hovercraft: 1 };
        const graph = new Graph();
        const { warnings } = graph.fromJSON(JSON.stringify(file));
        expect(graph.demand[0]?.vehPerHour).toBe(300);
        expect(graph.demand[0]?.mix).toBeUndefined();
        expect(warnings.some((w) => w.includes('vehicle mix'))).toBe(true);
    });

    it('a mix change is a scenario override, and applying it gives the mix back', () => {
        const base = twoTrips();
        const live = new Graph();
        live.fromJSON(base.toJSON());
        live.setDemand([
            { from: 'node_0', to: 'node_3', vehPerHour: 300, mix: { heavyTruck: 1 } },
            { from: 'node_3', to: 'node_0', vehPerHour: 300 },
        ]);
        const baseFile = JSON.parse(base.toJSON()) as GraphJSON;
        const diff = diffAgainstBase(baseFile, JSON.parse(live.toJSON()) as GraphJSON);
        expect(diff.ok).toBe(true);
        if (!diff.ok) return;
        expect(diff.overrides.demand).toEqual([
            { from: 'node_0', to: 'node_3', vehPerHour: 300, mix: { heavyTruck: 1 } },
        ]);
        const lines = listChanges(baseFile, diff.overrides).map((l) => l.text);
        expect(lines.some((t) => t.includes('different vehicle mix'))).toBe(true);

        const applied = applyScenarioJSON(baseFile, { overrides: diff.overrides });
        expect(applied.demand?.find((d) => d.from === 'node_0')?.mix).toEqual({ heavyTruck: 1 });
        expect(applied.demand?.find((d) => d.from === 'node_3')?.mix).toBeUndefined();
    });

    it('back to all cars is also a change', () => {
        const base = twoTrips();
        const live = new Graph();
        live.fromJSON(base.toJSON());
        live.setDemand([
            { from: 'node_0', to: 'node_3', vehPerHour: 300 },
            { from: 'node_3', to: 'node_0', vehPerHour: 300 },
        ]);
        const baseFile = JSON.parse(base.toJSON()) as GraphJSON;
        const diff = diffAgainstBase(baseFile, JSON.parse(live.toJSON()) as GraphJSON);
        expect(diff.ok).toBe(true);
        if (!diff.ok) return;
        expect(diff.overrides.demand).toEqual([{ from: 'node_0', to: 'node_3', vehPerHour: 300 }]);
        const applied = applyScenarioJSON(baseFile, { overrides: diff.overrides });
        expect(applied.demand?.find((d) => d.from === 'node_0')?.mix).toBeUndefined();
    });
});

/** Smallest gap between any two vehicles that follow each other on the same or the next road. */
function smallestGap(sim: Simulation): number {
    let smallest = Infinity;
    const physics = sim.physics;
    for (const v of physics.vehicles) {
        if (v.ahead) {
            smallest = Math.min(smallest, v.ahead.progress - v.ahead.length - v.progress);
        } else {
            const next = v.route[v.routeIndex + 1];
            const last = next === undefined ? undefined : physics.occupancy.get(next)?.[0]?.last;
            // Only a vehicle that came off this very road is ahead of it: one that came from
            // another arm of the junction is crossing or merging, which the junction rules handle.
            if (last && last.route[last.routeIndex - 1] === v.edge.id) {
                const toEnd = physics.getEdgeLength(v.edge) - v.progress;
                smallest = Math.min(smallest, toEnd + last.progress - last.length);
            }
        }
    }
    return smallest;
}

describe('types: a busy network with heavy vehicles', () => {
    it('runs 10 minutes over two junctions, one with a light: no overlaps, no gridlock, every type gets home', () => {
        const graph = new Graph();
        graph.fromJSON(fixture('two-junctions.json'));
        const mix: VehicleMix = {
            car: 0.3,
            taxi: 0.2,
            bus: 0.1,
            articulatedBus: 0.1,
            lightTruck: 0.1,
            heavyTruck: 0.2,
        };
        graph.setDemand([
            { from: 'node_0', to: 'node_3', vehPerHour: 500, mix },
            { from: 'node_3', to: 'node_0', vehPerHour: 500, mix },
            { from: 'node_4', to: 'node_7', vehPerHour: 300, mix },
            { from: 'node_5', to: 'node_6', vehPerHour: 300, mix },
            { from: 'node_6', to: 'node_0', vehPerHour: 200, mix },
        ]);
        const sim = new Simulation(graph, { seed: 11, warmupSeconds: 0, durationSeconds: 600 });
        sim.init();
        expect(graph.nodes.get('node_1')?.type).toBe('traffic_light');
        let smallest = Infinity;
        for (let i = 0; i < 6000; i++) {
            sim.step();
            const gap = smallestGap(sim);
            smallest = Math.min(smallest, gap);
        }
        expect(smallest).toBeGreaterThan(0);
        const m = sim.getMetrics();
        expect(m.gridlocked).toBe(false);
        expect(m.window.completed).toBeGreaterThan(60);
        expect(m.byType.map((t) => t.id)).toEqual(VEHICLE_TYPES.map((t) => t.id));
        for (const t of m.byType) {
            expect(t.completed, `${t.id} completed`).toBeGreaterThan(3);
            expect(t.meanTravelTime, `${t.id} journey time`).toBeGreaterThan(0);
            expect(t.meanDelay, `${t.id} delay`).not.toBeNull();
        }
        // The breakdown adds up to the whole.
        expect(m.byType.reduce((n, t) => n + t.completed, 0)).toBe(m.window.completed);
        expect(m.byType.reduce((n, t) => n + t.generated, 0)).toBe(m.window.generated);
    });

    it('with no mix the breakdown is cars only', () => {
        const graph = new Graph();
        graph.fromJSON(fixture('two-junctions.json'));
        graph.setDemand([{ from: 'node_0', to: 'node_3', vehPerHour: 400 }]);
        const sim = new Simulation(graph, { seed: 2, warmupSeconds: 0, durationSeconds: 300 });
        sim.init();
        sim.runFor(300);
        const m = sim.getMetrics();
        expect(m.byType).toHaveLength(1);
        expect(m.byType[0]?.id).toBe('car');
        expect(m.byType[0]?.completed).toBe(m.window.completed);
        expect(m.byType[0]?.meanTravelTime).toBeCloseTo(m.window.meanTravelTime ?? -1, 9);
        expect(m.byType[0]?.meanDelay).toBeCloseTo(m.window.meanDelay ?? -1, 9);
    });
});

describe('types: a long truck clears a junction before a crossing vehicle enters', () => {
    it('no car crosses the line while a truck still has its body over the junction', () => {
        const g = buildMap(
            {
                C: [0, 0],
                W: [-300, 0, 'inflow_outflow'],
                E: [300, 0, 'inflow_outflow'],
                N: [0, 300, 'inflow_outflow'],
                S: [0, -300, 'inflow_outflow'],
            },
            [
                ['W', 'C', 60, false],
                ['C', 'E', 60, false],
                ['S', 'C', 40, false],
                ['C', 'N', 40, false],
            ]
        );
        g.graph.setDemand([
            { from: g.id('W'), to: g.id('E'), vehPerHour: 300, mix: { heavyTruck: 1 } },
            { from: g.id('S'), to: g.id('N'), vehPerHour: 360 },
        ]);
        const sim = new Simulation(g.graph, { seed: 21, warmupSeconds: 0 });
        sim.init();

        const trucksEast = g.edge('C', 'E');
        const southIn = g.edge('S', 'C');
        const northOut = g.edge('C', 'N');
        const onSouth = new Set<Vehicle>();
        let crossings = 0;
        let worstOverlap = 0;
        const seenTrucks = new Set<Vehicle>();
        for (let i = 0; i < 6000; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) {
                if (v.edge === trucksEast && v.type.id === 'heavyTruck') seenTrucks.add(v);
                if (v.edge === southIn) onSouth.add(v);
                if (v.edge === northOut && onSouth.has(v)) {
                    onSouth.delete(v);
                    crossings++;
                    // The car has just come over the line. No truck may have its front past the
                    // junction with its rear still short of it (its body across the crossing).
                    for (const w of sim.physics.vehicles) {
                        if (w.edge === trucksEast && w.type.id === 'heavyTruck') {
                            worstOverlap = Math.max(worstOverlap, w.length - w.progress);
                        }
                    }
                }
            }
        }
        for (const t of seenTrucks) expect(t.length).toBe(22);
        expect(seenTrucks.size).toBeGreaterThan(15);
        expect(crossings).toBeGreaterThan(15);
        expect(worstOverlap).toBeLessThanOrEqual(0);
    });
});
