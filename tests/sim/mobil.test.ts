import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph } from '../../src/sim/graph';
import type { Edge, Node } from '../../src/sim/graph';
import { PhysicsEngine } from '../../src/sim/physics';
import { Simulation } from '../../src/sim/simulation';
import { Vehicle } from '../../src/sim/vehicle';
import { CAPE_TOWN_TYPICAL_MIX, CAR, VEHICLE_TYPES, vehicleType } from '../../src/sim/vehicleTypes';
import type { VehicleType } from '../../src/sim/vehicleTypes';
import { DEFAULT_PARAMS } from '../../src/sim/params';
import { BASE, makeGraph, must, StubLights } from './helpers';

// ADV-02: lane changing by MOBIL. Design: docs/design/lanes.md section 12. Every run is seeded.

const STEP_MS = 100;
const M_LAT = 1 / 111194.93; // degrees of latitude per metre

/** One straight road north of `lengthM` metres with `lanes` lanes, spawn point to exit point. */
function road(lanes: number, lengthM: number, kmh = 80) {
    const made = makeGraph({
        nodes: [
            [0, 0],
            [0, lengthM * M_LAT],
        ],
        edges: [[0, 1, kmh]],
        types: { 0: 'inflow_outflow', 1: 'inflow_outflow' },
    });
    const a = must(made.edges[0]);
    a.laneCount = lanes;
    return { ...made, a };
}

/** Two roads end to end with a plain node between (for the mandatory change). */
function corridor(lanesA: number, lanesB: number, lengthM: number, kmh = 60) {
    const made = makeGraph({
        nodes: [
            [0, 0],
            [0, lengthM * M_LAT],
            [0, 2 * lengthM * M_LAT],
        ],
        edges: [
            [0, 1, kmh],
            [1, 2, kmh],
        ],
        types: { 0: 'inflow_outflow', 2: 'inflow_outflow' },
    });
    const [a, b] = [must(made.edges[0]), must(made.edges[1])];
    a.laneCount = lanesA;
    b.laneCount = lanesB;
    return { ...made, a, b };
}

/** Puts a vehicle on `edge` in `lane` and returns it. */
function place(
    physics: PhysicsEngine,
    edge: Edge,
    route: string[],
    lane: number,
    progress: number,
    speed: number,
    type: VehicleType = CAR
): Vehicle {
    const v = new Vehicle(edge, 0, type);
    v.route = route;
    v.lane = lane;
    v.progress = progress;
    v.speed = speed;
    physics.addVehicle(v);
    return v;
}

/** Steps the engine for `seconds`, calling `each` after every step. */
function run(
    physics: PhysicsEngine,
    graph: Graph,
    seconds: number,
    each: (t: number) => void = () => {},
    startMs = 0
): number {
    let nowMs = startMs;
    for (let i = 0; i < seconds * 10; i++) {
        nowMs += STEP_MS;
        physics.update(STEP_MS, graph, nowMs);
        each(nowMs / 1000);
    }
    return nowMs;
}

/**
 * The smallest gap between any two vehicles that share a lane of the same road, bumper to bumper
 * with each one's own length. A vehicle in the middle of a change shares both its lanes. Every
 * pair, not only neighbours. Negative means an overlap.
 */
function minGap(physics: PhysicsEngine): number {
    let worst = Infinity;
    const byEdge = new Map<Edge, Vehicle[]>();
    for (const v of physics.vehicles) {
        const list = byEdge.get(v.edge);
        if (list) list.push(v);
        else byEdge.set(v.edge, [v]);
    }
    for (const list of byEdge.values()) {
        for (let i = 0; i < list.length; i++) {
            for (let j = i + 1; j < list.length; j++) {
                const x = list[i];
                const y = list[j];
                const share =
                    x.lane === y.lane ||
                    x.lane === y.laneFrom ||
                    x.laneFrom === y.lane ||
                    (x.laneFrom >= 0 && x.laneFrom === y.laneFrom);
                if (!share) continue;
                const [front, back] = x.progress >= y.progress ? [x, y] : [y, x];
                worst = Math.min(worst, front.progress - front.length - back.progress);
            }
        }
    }
    return worst;
}

/** Every lane's list runs from the front-most vehicle to the rearmost, and each vehicle is in the list of its own lane. */
function listsAreOrdered(physics: PhysicsEngine): boolean {
    for (const lanes of physics.occupancy.values()) {
        for (let lane = 0; lane < lanes.length; lane++) {
            let count = 0;
            for (let v = lanes[lane].first; v !== null; v = v.behind) {
                count++;
                if (v.lane !== lane) return false;
                if (v.behind && v.behind.progress > v.progress) return false;
                if (v.behind && v.behind.ahead !== v) return false;
            }
            if (count !== lanes[lane].count) return false;
        }
    }
    return true;
}

describe('mobil: bookkeeping', () => {
    it('draws a changing vehicle part way between its lanes, and in one lane otherwise', () => {
        const { a } = road(2, 500);
        const v = new Vehicle(a, 0);
        v.lane = 1;
        expect(v.lanePosition).toBe(1);
        v.laneFrom = 0;
        v.laneT = 0;
        expect(v.lanePosition).toBe(0);
        v.laneT = 0.5;
        expect(v.lanePosition).toBeCloseTo(0.5);
        v.laneT = 1;
        expect(v.lanePosition).toBe(1);
    });

    it('reports lane changes per car only once cars have changed lane', () => {
        const run1 = (lanes: number) => {
            const { graph } = road(lanes, 1500, 100);
            graph.setDemand([
                {
                    from: must(graph.nodes.get('node_0')).id,
                    to: must(graph.nodes.get('node_1')).id,
                    vehPerHour: 1500,
                    mix: { car: 0.9, heavyTruck: 0.1 },
                },
            ]);
            const sim = new Simulation(graph, { seed: 9 });
            sim.init();
            sim.runFor(900);
            return sim.getMetrics().window;
        };
        expect('laneChangesPerVehicle' in run1(1)).toBe(false);
        expect(run1(2).laneChangesPerVehicle).toBeGreaterThan(0.2);
    });
});

describe('mobil: the passing rules (keep left, pass on the right)', () => {
    it('a car stuck behind a slow truck changes right to overtake and returns left', () => {
        const { graph, a } = road(2, 3000);
        const physics = new PhysicsEngine(new StubLights('green'));
        const truck = place(physics, a, [a.id], 0, 400, 13.9, vehicleType('heavyTruck'));
        truck.v0 = 13.9; // 50 km/h on an 80 km/h road
        const car = place(physics, a, [a.id], 0, 150, 20);
        const lanes: number[] = [car.lane];
        let overtook = false;
        run(physics, graph, 120, () => {
            if (car.lane !== lanes[lanes.length - 1]) lanes.push(car.lane);
            if (car.progress > truck.progress + truck.length) overtook = true;
            expect(truck.lane).toBe(0); // a truck holds the kerb lane
        });
        // Out to the right (lane 1) to pass, then back to the kerb lane once clear.
        expect(lanes).toEqual([0, 1, 0]);
        expect(overtook).toBe(true);
        expect(car.progress).toBeGreaterThan(truck.progress + 100);
        expect(car.laneChanges).toBe(2);
        expect(truck.laneChanges).toBe(0);
    });

    it('never passes a slower car by moving left: it stays behind it, or in its own lane', () => {
        const { graph, a } = road(2, 3000);
        const physics = new PhysicsEngine(new StubLights('green'));
        // A slow vehicle in the right lane, with a clear kerb lane beside it.
        const slow = place(physics, a, [a.id], 1, 400, 13.9, vehicleType('heavyTruck'));
        slow.v0 = 13.9;
        slow.lastLaneChange = Infinity; // this one stays in its lane (no change is ever allowed)
        const car = place(physics, a, [a.id], 1, 150, 20);
        let sawKerb = false;
        run(physics, graph, 60, () => {
            if (car.lane === 0) sawKerb = true;
            // Whenever the car is in the kerb lane beside the slow vehicle's lane, it is behind it.
            if (slow.lane === 1 && car.lane !== 1) {
                expect(car.progress).toBeLessThan(slow.progress);
            }
            if (slow.lane === 1 && car.lane === 1) {
                expect(car.progress).toBeLessThan(slow.progress);
            }
        });
        expect(car.progress).toBeLessThan(slow.progress);
        // The kerb bias did take it left (that is allowed); it just may not drive past on that side.
        expect(sawKerb).toBe(true);
    });

    it('refuses a change when the new follower would brake harder than b_safe', () => {
        const build = (withFollower: boolean) => {
            const { graph, a } = road(2, 3000);
            const physics = new PhysicsEngine(new StubLights('green'));
            const truck = place(physics, a, [a.id], 0, 440, 8, vehicleType('heavyTruck'));
            truck.v0 = 8;
            const car = place(physics, a, [a.id], 0, 420, 15);
            let follower: Vehicle | null = null;
            if (withFollower) {
                // Fast, close behind the gap the car would move into: braking well past 4 m/s squared.
                follower = place(physics, a, [a.id], 1, 420 - car.length - 6, 25);
            }
            return { graph, physics, car, follower };
        };
        const free = build(false);
        run(free.physics, free.graph, 0.1);
        expect(free.car.laneChanges).toBe(1); // the control: with room it goes
        expect(free.car.lane).toBe(1);

        const tight = build(true);
        const follower = must(tight.follower);
        run(tight.physics, tight.graph, 0.1);
        expect(tight.car.laneChanges).toBe(0);
        expect(tight.car.lane).toBe(0);
        // And the reason is the follower's braking, not the room: it would have braked past b_safe.
        expect(follower.speed).toBeGreaterThan(20);
        expect(CAR.mobil.bSafe).toBe(4);
    });

    it('never changes lane twice within 3 s, over a busy run', () => {
        const { graph, a } = road(2, 2000);
        graph.setDemand([
            {
                from: must(graph.nodes.get('node_0')).id,
                to: must(graph.nodes.get('node_1')).id,
                vehPerHour: 2600,
                mix: { car: 0.9, heavyTruck: 0.1 },
            },
        ]);
        const sim = new Simulation(graph, { seed: 77 });
        sim.init();
        const lastChange = new Map<number, number>();
        const seen = new Map<number, number>();
        let changes = 0;
        let closest = Infinity;
        for (let i = 0; i < 6000; i++) {
            sim.step();
            const t = sim.clock.now;
            for (const v of sim.physics.vehicles) {
                const before = seen.get(v.id) ?? 0;
                if (v.laneChanges > before) {
                    const prev = lastChange.get(v.id);
                    if (prev !== undefined) closest = Math.min(closest, t - prev);
                    lastChange.set(v.id, t);
                    changes++;
                }
                seen.set(v.id, v.laneChanges);
            }
        }
        expect(a.laneCount).toBe(2);
        expect(changes).toBeGreaterThan(30);
        expect(closest).toBeGreaterThanOrEqual(DEFAULT_PARAMS.lanes.mobil.cooldown - 1e-6);
    });

    it('has no overlaps in 20 minutes of a busy two-lane road (every pair, every step, both lanes in a change)', () => {
        const { graph } = road(2, 2000, 60);
        graph.setDemand([
            {
                from: must(graph.nodes.get('node_0')).id,
                to: must(graph.nodes.get('node_1')).id,
                vehPerHour: 3000,
                mix: { ...CAPE_TOWN_TYPICAL_MIX },
            },
        ]);
        const sim = new Simulation(graph, { seed: 20261211 });
        // These tests are about lane changing alone: no taxi hails (ADV-05), which would add
        // stops, and a lower count of journeys.
        sim.physics.stopSettings.hailRatePerKm = 0;
        sim.init();
        let worst = Infinity;
        let inChange = 0;
        for (let i = 0; i < 12000; i++) {
            sim.step();
            worst = Math.min(worst, minGap(sim.physics));
            inChange = Math.max(inChange, sim.physics.changing.length);
            if (i % 10 === 0) expect(listsAreOrdered(sim.physics)).toBe(true);
        }
        expect(worst).toBeGreaterThan(0);
        expect(inChange).toBeGreaterThan(0); // changes did happen
        expect(sim.physics.laneChangeCount).toBeGreaterThan(100);
        // About 3000 an hour in, a third of an hour in: the old hour-long run needed 2500.
        expect(sim.physics.completedJourneys).toBeGreaterThan(800);
    });

    it('with p=0 and p=1 the results differ, and both finish', () => {
        const runWith = (p: number) => {
            const saved = VEHICLE_TYPES.map((t) => t.mobil.p);
            for (const t of VEHICLE_TYPES) t.mobil.p = p;
            try {
                const { graph } = road(2, 2000, 60);
                graph.setDemand([
                    {
                        from: must(graph.nodes.get('node_0')).id,
                        to: must(graph.nodes.get('node_1')).id,
                        vehPerHour: 2800,
                        mix: { ...CAPE_TOWN_TYPICAL_MIX },
                    },
                ]);
                const sim = new Simulation(graph, { seed: 42 });
                sim.init();
                sim.runFor(900);
                return {
                    changes: sim.physics.laneChangeCount,
                    completed: sim.physics.completedJourneys,
                    meanSpeed: sim.getMetrics().window.meanSpeed,
                };
            } finally {
                VEHICLE_TYPES.forEach((t, i) => (t.mobil.p = saved[i]));
            }
        };
        const selfish = runWith(0);
        const polite = runWith(1);
        expect(selfish.completed).toBeGreaterThan(300);
        expect(polite.completed).toBeGreaterThan(300);
        expect(selfish.changes).not.toBe(polite.changes);
        // A polite driver holds back when a change would make the others brake.
        expect(polite.changes).toBeLessThan(selfish.changes);
    });
});

describe('mobil: what it does for a road', () => {
    const meanSpeed = (lanes: number, changes = true): number => {
        const { graph } = road(lanes, 2000, 100);
        graph.setDemand([
            {
                from: must(graph.nodes.get('node_0')).id,
                to: must(graph.nodes.get('node_1')).id,
                vehPerHour: 1500,
                mix: { car: 0.95, heavyTruck: 0.05 },
            },
        ]);
        const sim = new Simulation(graph, { seed: 5 });
        sim.init();
        sim.physics.laneChangesEnabled = changes;
        sim.runFor(1800);
        return must(sim.getMetrics().window.meanSpeed);
    };

    it('a 2 km two-lane road with 5% slow trucks has a higher mean speed than one lane', () => {
        const one = meanSpeed(1);
        const two = meanSpeed(2);
        const twoStuck = meanSpeed(2, false);
        // Measured (seed 5, 100 km/h limit, trucks capped at 80): see lanes.md section 12.
        expect(two).toBeGreaterThan(one);
        // And cars going round the trucks is the reason: with no changes the second lane helps less.
        expect(two).toBeGreaterThan(twoStuck);
    });
});

describe('mobil: a needed change (the requiredLane hook)', () => {
    it('moves a vehicle into the forced lane before the junction', () => {
        const { graph, a, b } = corridor(2, 2, 600);
        const physics = new PhysicsEngine(new StubLights('green'));
        physics.requiredLaneOf = (v) => (v.edge === a ? 2 : null);
        const car = place(physics, a, [a.id, b.id], 0, 20, 12);
        let laneAtLine = -1;
        let changedAt = -1;
        let changesOnA = 0;
        run(physics, graph, 80, () => {
            if (car.edge === a) {
                laneAtLine = car.lane;
                changesOnA = car.laneChanges;
                if (changedAt < 0 && car.lane === 1) changedAt = car.progress;
            }
        });
        expect(laneAtLine).toBe(1);
        expect(changedAt).toBeGreaterThan(0);
        expect(changedAt).toBeLessThan(550);
        // It went there once, and stayed: needing lane 1 and being in it is no reason to move.
        expect(changesOnA).toBe(1);
    });

    it('slows to look for a gap when the change is blocked within 50 m of the line', () => {
        const { graph, a, b } = corridor(2, 2, 600);
        const physics = new PhysicsEngine(new StubLights('green'));
        physics.requiredLaneOf = (v) => (v.edge === a ? 2 : null);
        const car = place(physics, a, [a.id, b.id], 0, 560, 10);
        // Right beside it in the required lane, so there is no room.
        const beside = place(physics, a, [a.id, b.id], 1, 561, 10);
        beside.v0 = 10;
        run(physics, graph, 0.1);
        expect(car.seeking).toBe(true);
        expect(car.acceleration).toBeLessThanOrEqual(-0.5 * car.b + 1e-9);
        expect(car.laneChanges).toBe(0);
    });

    it('urgency allows a harder-braking follower nearer the line than far from it', () => {
        // The same follower, braking about 4.4 m/s squared: refused far out, accepted at the line.
        const attempt = (progress: number): number => {
            const { graph, a, b } = corridor(2, 2, 600);
            const physics = new PhysicsEngine(new StubLights('green'));
            physics.requiredLaneOf = (v) => (v.edge === a ? 2 : null);
            const car = place(physics, a, [a.id, b.id], 0, progress, 10);
            const back = progress - car.length - 7.2;
            place(physics, a, [a.id, b.id], 1, back, 10);
            run(physics, graph, 0.1);
            return car.laneChanges;
        };
        expect(attempt(100)).toBe(0);
        expect(attempt(580)).toBe(1);
    });
});

describe('mobil: a mixed network', () => {
    it('10 minutes over two junctions (one a light), one- and two-lane roads and a mixed fleet: no overlap, no gridlock', () => {
        // W ===2=== L (light) ===2=== P (priority) ---1--- E, with side roads N to L and S to P.
        const graph = new Graph();
        const at = (east: number, north: number): Node =>
            graph.addNode(BASE.lat + north * M_LAT, BASE.lng + (east * M_LAT) / Math.cos(0.6));
        const w = at(0, 0);
        const l = at(400, 0);
        const p = at(800, 0);
        const e = at(1200, 0);
        const n = at(400, 400);
        const s = at(800, -400);
        for (const end of [w, e, n, s]) end.type = 'inflow_outflow';
        l.type = 'traffic_light';
        const twoWay = (x: Node, y: Node, laneXY: number, laneYX: number, kmh = 60) => {
            const xy = must(graph.addEdge(x, y, kmh));
            const yx = must(graph.addEdge(y, x, kmh));
            graph.pairEdges(xy, yx);
            xy.laneCount = laneXY;
            yx.laneCount = laneYX;
        };
        twoWay(w, l, 2, 2);
        twoWay(l, p, 2, 1);
        twoWay(p, e, 1, 2);
        twoWay(n, l, 1, 1, 50);
        twoWay(s, p, 1, 2, 50);
        const ends = [w, e, n, s];
        graph.setDemand(
            ends.flatMap((from) =>
                ends
                    .filter((to) => to !== from)
                    .map((to) => ({
                        from: from.id,
                        to: to.id,
                        vehPerHour: from === w || from === e ? 300 : 80,
                        mix: { ...CAPE_TOWN_TYPICAL_MIX },
                    }))
            )
        );
        const sim = new Simulation(graph, { seed: 20261211, durationSeconds: 600 });
        sim.init();
        let worst = Infinity;
        for (let i = 0; i < 6000; i++) {
            sim.step();
            worst = Math.min(worst, minGap(sim.physics));
            for (const v of sim.physics.vehicles) expect(v.lane).toBeLessThan(v.edge.laneCount);
        }
        expect(worst).toBeGreaterThan(0);
        expect(sim.getMetrics().gridlocked).toBe(false);
        expect(sim.physics.completedJourneys).toBeGreaterThan(200);
        expect(sim.physics.laneChangeCount).toBeGreaterThan(5);
        expect(sim.physics.getVehiclesWaitingToEnter()).toBeLessThan(20);
    });
});

describe('mobil: at a joint between two roads (BUG-31)', () => {
    it('a car just past a joint does not move in front of one close behind on the road before, and does when that one is far back', () => {
        /**
         * A car at 10 m/s 3 m into road b in the kerb lane, a car standing 20 m ahead of it, and a
         * car at 20 m/s in lane 1 of road a, `back` metres short of the joint.
         */
        const build = (back: number) => {
            const { graph, a, b } = corridor(2, 2, 200);
            const physics = new PhysicsEngine(new StubLights('green'));
            place(physics, b, [b.id], 0, 20, 0).v0 = 0.01; // stays put
            const v = place(physics, b, [b.id], 0, 3, 10);
            const f = place(physics, a, [a.id, b.id], 1, 200 - back, 20);
            return { graph, physics, b, v, f };
        };
        // Close behind: it waits until that car has gone past, then moves out behind it.
        const near = build(5);
        let changed = false;
        run(near.physics, near.graph, 3, () => {
            if (near.v.lane !== 1 || changed) return;
            changed = true;
            expect(near.f.edge).toBe(near.b);
            expect(near.f.progress).toBeGreaterThan(near.v.progress);
        });
        expect(changed).toBe(true);
        // Far back: it moves out at once.
        const far = build(150);
        run(far.physics, far.graph, 1);
        expect(far.v.lane).toBe(1);
        expect(far.f.edge).not.toBe(far.b);
    });

    it('a car changing lane just short of a joint brakes for a car standing just past it in the lane it is leaving', () => {
        const { graph, a, b } = corridor(2, 2, 200);
        const physics = new PhysicsEngine(new StubLights('green'));
        const standing = place(physics, b, [b.id], 0, 6, 0);
        standing.v0 = 0.01;
        const v = place(physics, a, [a.id, b.id], 1, 190, 8);
        // Half way across from the kerb lane: it still takes up room there.
        v.laneFrom = 0;
        v.laneT = 0.5;
        physics.changing.push(v);
        run(physics, graph, 0.1);
        const leader = physics.leaderOf(v);
        expect(leader.vehicle).toBe(standing);
        const toJoint = physics.getEdgeLength(a) - v.progress;
        expect(leader.gap).toBeCloseTo(toJoint + standing.progress - standing.length, 5);
    });
});

describe('mobil: no flip-flopping', () => {
    // The two-junctions map with its six Main Road roads at two lanes, every trip on the Cape Town
    // typical mix, the default seed, 10 minutes. Before the two extra rules (lanes.md 12.7) this
    // run made 552 changes, 62 of them back into the lane just left within 4 s, and 35 below 2 m/s.
    it('makes few quick returns and no chosen change at a near standstill', () => {
        const graph = new Graph();
        graph.fromJSON(
            readFileSync(new URL('../fixtures/two-junctions.json', import.meta.url), 'utf8')
        );
        for (const id of ['edge_0', 'edge_1', 'edge_2', 'edge_3', 'edge_4', 'edge_5']) {
            must(graph.edges.get(id)).laneCount = 2;
        }
        graph.setDemand(graph.demand.map((d) => ({ ...d, mix: { ...CAPE_TOWN_TYPICAL_MIX } })));
        const sim = new Simulation(graph, {});
        // Lane changing alone: no taxi hails (ADV-05), because a car may change lane at a crawl to
        // go round a taxi standing in its lane, which is the one allowed exception.
        sim.physics.stopSettings.hailRatePerKm = 0;
        sim.init();
        interface Made {
            t: number;
            edge: string;
            from: number;
            to: number;
        }
        const last = new Map<number, Made>();
        const seen = new Map<number, number>();
        let changes = 0;
        let quick = 0;
        let slowest = Infinity;
        let worst = Infinity;
        for (let i = 0; i < 6000; i++) {
            // The speed each vehicle had when it weighed up the change (the start of the step).
            const before = new Map(sim.physics.vehicles.map((v) => [v.id, v.speed]));
            sim.step();
            for (const v of sim.physics.vehicles) {
                if (v.laneChanges > (seen.get(v.id) ?? 0)) {
                    changes++;
                    const now: Made = {
                        t: sim.clock.now,
                        edge: v.edge.id,
                        from: v.laneFrom,
                        to: v.lane,
                    };
                    const prev = last.get(v.id);
                    if (
                        prev &&
                        prev.edge === now.edge &&
                        now.to === prev.from &&
                        now.t - prev.t < 5
                    )
                        quick++;
                    last.set(v.id, now);
                    slowest = Math.min(slowest, before.get(v.id) ?? Infinity);
                }
                seen.set(v.id, v.laneChanges);
            }
            worst = Math.min(worst, minGap(sim.physics));
        }
        // With ADV-03's turn lanes a vehicle stays in the lanes its next turn allows, so there are
        // fewer chosen changes than before (108 against 429); a quick return is then 2 of them.
        expect(changes).toBeGreaterThan(50);
        expect(quick / changes).toBeLessThan(0.04);
        expect(slowest).toBeGreaterThanOrEqual(DEFAULT_PARAMS.lanes.mobil.minChangeSpeed);
        expect(worst).toBeGreaterThan(0);
        expect(sim.getMetrics().gridlocked).toBe(false);
        expect(sim.physics.completedJourneys).toBeGreaterThan(250);
    });
});
