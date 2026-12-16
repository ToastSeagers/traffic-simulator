import { describe, it, expect } from 'vitest';
import { cachedEdgeLength } from '../../src/sim/geometry';
import { Graph } from '../../src/sim/graph';
import type { Edge, Node } from '../../src/sim/graph';
import { PhysicsEngine } from '../../src/sim/physics';
import { Simulation } from '../../src/sim/simulation';
import { Vehicle } from '../../src/sim/vehicle';
import { CAPE_TOWN_TYPICAL_MIX, CAR, vehicleType } from '../../src/sim/vehicleTypes';
import type { VehicleMix, VehicleType } from '../../src/sim/vehicleTypes';
import { RngStreams } from '../../src/sim/rng';
import { isDwelling } from '../../src/sim/stops';
import type { RoadStop } from '../../src/sim/stops';
import {
    applyScenarioJSON,
    diffAgainstBase,
    emptyOverrides,
    listChanges,
    sanitiseOverrides,
} from '../../src/sim/scenario';
import type { GraphJSON } from '../../src/sim/types';
import { runFigureRows } from '../../src/app/export/runExport';
import { BASE, makeGraph, must, StubLights } from './helpers';

// ADV-05: taxi and bus stops. Design: docs/design/lanes.md section 14. Every run is seeded.

const STEP_MS = 100;
const M_LAT = 1 / 111194.93; // degrees of latitude per metre
const TAXI = vehicleType('taxi');
const BUS = vehicleType('bus');

/** Metres east and north of BASE to a node. */
function at(graph: Graph, east: number, north: number): Node {
    return graph.addNode(BASE.lat + north * M_LAT, BASE.lng + (east * M_LAT) / Math.cos(0.6));
}

/** One straight road north of `lengthM` metres with `lanes` lanes, spawn point to exit point. */
function road(lanes: number, lengthM: number, kmh = 60) {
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

const stop = (s: number, over: Partial<RoadStop> = {}): RoadStop => ({
    s,
    kind: 'taxi',
    dwellMean: 15,
    bay: false,
    ...over,
});

/** An engine on a graph with lights that stay green, with no hails unless a test asks for them. */
function engine(graph: Graph, hails = 0): PhysicsEngine {
    const physics = new PhysicsEngine(new StubLights('green'), { streams: new RngStreams(7) });
    physics.stopSettings.hailRatePerKm = hails;
    physics.stopSettings.pStopTaxi = 1;
    physics.metrics.setRun({ warmupSeconds: 0 });
    void graph;
    return physics;
}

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

/** Steps the engine for `seconds`, calling `each` with the sim time after every step. */
function run(
    physics: PhysicsEngine,
    graph: Graph,
    seconds: number,
    each: (t: number) => void = () => {},
    startMs = 0
): number {
    let nowMs = startMs;
    for (let i = 0; i < Math.round(seconds * 10); i++) {
        nowMs += STEP_MS;
        physics.update(STEP_MS, graph, nowMs);
        each(nowMs / 1000);
    }
    return nowMs;
}

/** The smallest gap between two vehicles that share a lane of a road (a vehicle in a bay shares none). */
function minGap(physics: PhysicsEngine): number {
    let worst = Infinity;
    const byEdge = new Map<Edge, Vehicle[]>();
    for (const v of physics.vehicles) {
        if (v.bayed) continue;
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

describe('stops: stopping at a marked stop', () => {
    it('a taxi stops at a marked stop when pStop=1 and dwells at least 5 s', () => {
        const { graph, a } = road(1, 600);
        a.stops = [stop(300, { dwellMean: 6 })];
        const physics = engine(graph);
        const taxi = place(physics, a, [a.id], 0, 20, 13, TAXI);
        let stoppedFor = 0;
        let rest = -1;
        run(physics, graph, 60, () => {
            if (isDwelling(taxi)) {
                stoppedFor += 0.1;
                rest = taxi.progress;
            }
        });
        expect(stoppedFor).toBeGreaterThanOrEqual(5);
        expect(Math.abs(rest - 300)).toBeLessThan(2.1);
        // It carries on afterwards and finishes its trip.
        expect(physics.completedJourneys).toBe(1);
    });

    it('a taxi that does not pass a stop of its kind does not stop: buses stop only at bus stops, taxis only at taxi stops', () => {
        const { graph, a } = road(1, 600);
        a.stops = [stop(300, { kind: 'bus' })];
        const physics = engine(graph);
        const taxi = place(physics, a, [a.id], 0, 20, 13, TAXI);
        let dwelled = 0;
        run(physics, graph, 60, () => {
            if (taxi.stop !== null) dwelled++;
        });
        expect(dwelled).toBe(0);
        const bus = place(physics, a, [a.id], 0, 20, 10, BUS);
        run(physics, graph, 80, () => (bus.stop?.phase === 'dwell' ? dwelled++ : 0), 61_000);
        // A bus stops with certainty at a bus stop (pStopBus = 1) and stays about 25 s.
        expect(dwelled / 10).toBeGreaterThanOrEqual(5);
    });

    it("with pStop 0.5 about half of 200 taxis stop, the choice made once each from the vehicle's own stream", () => {
        const { graph, a } = road(1, 400);
        a.stops = [stop(250, { pStop: 0.5, dwellMean: 5 })];
        const physics = engine(graph);
        let stopped = 0;
        let seen = 0;
        for (let i = 0; i < 200; i++) {
            const v = place(physics, a, [a.id], 0, 15, 10, TAXI);
            let did = false;
            run(physics, graph, 40, () => {
                if (v.stop?.phase === 'dwell') did = true;
            });
            seen++;
            if (did) stopped++;
        }
        expect(seen).toBe(200);
        expect(stopped / seen).toBeGreaterThan(0.35);
        expect(stopped / seen).toBeLessThan(0.65);
    });
});

describe('stops: followers', () => {
    /** A taxi at the stop and `n` cars behind it, all in lane 0 of a one-lane road at about 12 m/s. */
    function follow(bay: boolean, lanes = 1) {
        const { graph, a } = road(lanes, 800);
        a.stops = [stop(400, { dwellMean: 20, bay })];
        const physics = engine(graph);
        const taxi = place(physics, a, [a.id], 0, 330, 12, TAXI);
        const cars = [0, 1, 2, 3].map((i) => place(physics, a, [a.id], 0, 290 - i * 40, 12));
        return { graph, a, physics, taxi, cars };
    }

    it('followers queue behind an in-lane stopped taxi and flow resumes after it leaves', () => {
        const { graph, physics, taxi, cars } = follow(false);
        let queued = 0;
        let leftAt = -1;
        let carsMovingAfter = true;
        run(physics, graph, 150, (t) => {
            if (isDwelling(taxi)) {
                queued = Math.max(queued, cars.filter((c) => c.speed < 0.3).length);
            } else if (leftAt < 0 && taxi.stop === null && taxi.speed > 1) leftAt = t;
        });
        expect(queued).toBeGreaterThanOrEqual(2);
        expect(leftAt).toBeGreaterThan(0);
        // After it left, every car got past the stop and the roads clear.
        for (const c of cars) if (c.progress < 400) carsMovingAfter = false;
        expect(carsMovingAfter || physics.completedJourneys >= 5).toBe(true);
        expect(physics.completedJourneys).toBe(5);
        const stops = physics.metrics.getMetrics({
            t: 150,
            graph,
            inNetwork: physics.vehicles.length,
            entryQueues: physics.entryQueues,
        }).stops;
        expect(stops?.made).toBe(1);
    });

    it('a bay stop does not delay followers', () => {
        const queue = follow(false);
        const bay = follow(true);
        let slowest = Infinity;
        run(bay.physics, bay.graph, 150, () => {
            for (const c of bay.cars) slowest = Math.min(slowest, c.speed);
        });
        let queuedSlowest = Infinity;
        run(queue.physics, queue.graph, 150, () => {
            for (const c of queue.cars) queuedSlowest = Math.min(queuedSlowest, c.speed);
        });
        // In a bay nobody has to stop: every follower keeps moving; in the lane they stop.
        expect(slowest).toBeGreaterThan(4);
        expect(queuedSlowest).toBeLessThan(0.3);
        const view = (e: typeof bay) => ({
            t: 150,
            graph: e.graph,
            inNetwork: e.physics.vehicles.length,
            entryQueues: e.physics.entryQueues,
        });
        expect(bay.physics.metrics.getMetrics(view(bay)).stops?.delayCausedSeconds).toBe(0);
        expect(
            queue.physics.metrics.getMetrics(view(queue)).stops?.delayCausedSeconds ?? 0
        ).toBeGreaterThan(5);
        // The taxi in the bay rejoined the lane afterwards and finished.
        expect(bay.physics.completedJourneys).toBe(5);
        expect(bay.taxi.bayed).toBe(false);
    });

    it('on two lanes followers pass a stopped taxi on the right, even one that has already stopped behind it', () => {
        const { graph, a } = road(2, 800);
        a.stops = [stop(400, { dwellMean: 60 })];
        const physics = engine(graph);
        const taxi = place(physics, a, [a.id], 0, 330, 12, TAXI);
        const cars = [0, 1, 2].map((i) => place(physics, a, [a.id], 0, 270 - i * 45, 12));
        let passedWhileStopped = 0;
        const passed = new Set<Vehicle>();
        run(physics, graph, 50, () => {
            if (!isDwelling(taxi)) return;
            for (const c of cars) {
                if (c.progress > taxi.progress && !passed.has(c)) {
                    passed.add(c);
                    passedWhileStopped++;
                    expect(c.lane).toBe(1);
                }
            }
        });
        expect(passedWhileStopped).toBe(3);
        expect(isDwelling(taxi) || taxi.stop !== null).toBe(true);

        // A car that has already stopped behind it (below the 2 m/s rule) still goes round.
        const late = place(physics, a, [a.id], 0, taxi.progress - taxi.length - 2.2, 0);
        const done = run(physics, graph, 8, () => {}, 50_000);
        expect(done).toBeGreaterThan(0);
        expect(taxi.stop?.phase).toBe('dwell');
        expect(late.progress).toBeGreaterThan(taxi.progress);
        expect(late.laneChanges).toBeGreaterThanOrEqual(1); // it went round, then came back to the kerb
    });
});

describe('stops: turn lanes', () => {
    /** Three two-lane roads A, B, C going north, with a right turn at the end of C (to the east). */
    function corridor() {
        const graph = new Graph();
        const n = [0, 250, 600, 1000].map((north) => at(graph, 0, north));
        const east = at(graph, 300, 1000);
        const north = at(graph, 0, 1300);
        n[0].type = 'inflow_outflow';
        east.type = 'inflow_outflow';
        north.type = 'inflow_outflow';
        const [a, b, c] = [0, 1, 2].map((i) => must(graph.addEdge(n[i], n[i + 1], 60)));
        const d = must(graph.addEdge(n[3], east, 60));
        // A road straight on, so the end of C has a through lane and a right-turn lane.
        must(graph.addEdge(n[3], north, 60));
        for (const e of [a, b, c]) e.laneCount = 2;
        return { graph, a, b, c, d };
    }

    it('a taxi with a right turn ahead still gets to the right-hand lane after a stop', () => {
        const { graph, a, b, c, d } = corridor();
        a.stops = [stop(150, { dwellMean: 8 })];
        const physics = engine(graph);
        const taxi = place(physics, a, [a.id, b.id, c.id, d.id], 1, 20, 12, TAXI);
        let dwelt = false;
        let lane = -1;
        let wrongAtTurn = 0;
        const original = physics.routeVehicle.bind(physics);
        physics.routeVehicle = (v, g) => {
            if (v === taxi && v.edge === c) {
                lane = v.lane;
                if (v.lane !== 1) wrongAtTurn++;
            }
            return original(v, g);
        };
        run(physics, graph, 120, () => {
            if (taxi.stop?.phase === 'dwell') {
                dwelt = true;
                expect(taxi.lane).toBe(0); // it stopped at the kerb
            }
        });
        expect(dwelt).toBe(true);
        expect(lane).toBe(1);
        expect(wrongAtTurn).toBe(0);
        expect(physics.completedJourneys).toBe(1);
    });

    it('a taxi does not pull into the kerb lane for a stop on the road whose end it must turn right from', () => {
        const { graph, a, b, c, d } = corridor();
        c.stops = [stop(200, { dwellMean: 8 })];
        const physics = engine(graph);
        const taxi = place(physics, a, [a.id, b.id, c.id, d.id], 1, 20, 12, TAXI);
        let planned = 0;
        run(physics, graph, 120, () => {
            if (taxi.stop !== null) planned++;
        });
        expect(planned).toBe(0);
        expect(physics.completedJourneys).toBe(1);
    });
});

describe('stops: hails', () => {
    /** A long straight road, 100 taxis one every 8 s, no marked stops. */
    function hailRun(seed: number, kmLong = 4) {
        const { graph, a } = road(1, kmLong * 1000, 60);
        const sim = new Simulation(graph, { seed, warmupSeconds: 0 });
        sim.init();
        sim.physics.stopSettings.hailRatePerKm = 1.5;
        const stoppedAt: number[] = [];
        const dwellStarts: { id: number; t: number }[] = [];
        let added = 0;
        for (let i = 0; i < 20000 && sim.physics.completedJourneys < 100; i++) {
            if (i % 80 === 0 && added < 100) {
                const v = new Vehicle(a, sim.clock.nowMs, TAXI);
                v.route = [a.id];
                v.speed = 12;
                sim.physics.addVehicle(v);
                added++;
            }
            sim.step();
            for (const v of sim.physics.vehicles) {
                if (v.stop?.phase === 'dwell' && !v.stop.until) continue;
                if (
                    v.stop?.phase === 'dwell' &&
                    !dwellStarts.some((d) => d.id === v.id && d.t === v.stop?.until)
                ) {
                    dwellStarts.push({ id: v.id, t: v.stop.until });
                    stoppedAt.push(v.progress);
                }
            }
        }
        return { sim, a, stoppedAt, dwellStarts };
    }

    it('hail rate 1.5 per km gives about 1.5 stops per km over 100 taxi trips (within 25%)', () => {
        const { sim, a, stoppedAt } = hailRun(3);
        expect(sim.physics.completedJourneys).toBe(100);
        const km = (100 * a.lengthMetres!) / 1000;
        const made = sim.getMetrics().stops?.made ?? 0;
        expect(made).toBe(stoppedAt.length);
        const perKm = made / km;
        expect(perKm).toBeGreaterThan(1.5 * 0.75);
        expect(perKm).toBeLessThan(1.5 * 1.25);
        expect(sim.getMetrics().stops?.hailed).toBe(made);
        // A taxi never stops in the last 15 m of a road: the junction mouth option is off.
        for (const s of stoppedAt) expect(s).toBeLessThanOrEqual(a.lengthMetres! - 15 + 3);
    });

    it('same seed same stops, and another seed other stops', () => {
        const key = (r: ReturnType<typeof hailRun>): string =>
            JSON.stringify(r.stoppedAt.map((x) => Math.round(x * 100)));
        const first = hailRun(11, 1.5);
        const again = hailRun(11, 1.5);
        const other = hailRun(12, 1.5);
        expect(first.stoppedAt.length).toBeGreaterThan(20);
        expect(key(again)).toBe(key(first));
        expect(key(other)).not.toBe(key(first));
    });

    it('no stop figures at all on a map with no taxi or bus that stops', () => {
        const { graph, a } = road(1, 600);
        a.stops = [stop(300)];
        graph.setDemand([
            {
                from: must(graph.nodes.get('node_0')).id,
                to: must(graph.nodes.get('node_1')).id,
                vehPerHour: 600,
                mix: { car: 0.8, heavyTruck: 0.2 },
            },
        ]);
        const sim = new Simulation(graph, { seed: 1, durationSeconds: 300 });
        sim.init();
        for (let i = 0; i < 3000; i++) sim.step();
        expect(sim.getMetrics().stops).toBeUndefined();
    });
});

describe('stops: crossing to the kerb at speed (BUG-30)', () => {
    /**
     * The smallest gap between neighbours in each lane of each road, a vehicle in the middle of a
     * change counted in both its lanes (the same pairs `minGap` checks, by sorting, so it is quick
     * enough for a busy road). Negative means an overlap.
     */
    function laneGap(physics: PhysicsEngine): number {
        const lanes = new Map<string, Vehicle[]>();
        const add = (v: Vehicle, lane: number) => {
            const key = `${v.edge.id}:${lane}`;
            const list = lanes.get(key);
            if (list) list.push(v);
            else lanes.set(key, [v]);
        };
        for (const v of physics.vehicles) {
            if (v.bayed) continue;
            add(v, v.lane);
            if (v.laneFrom >= 0) add(v, v.laneFrom);
        }
        let worst = Infinity;
        for (const list of lanes.values()) {
            list.sort((x, y) => y.progress - x.progress);
            for (let i = 1; i < list.length; i++) {
                const front = list[i - 1];
                worst = Math.min(worst, front.progress - front.length - list[i].progress);
            }
        }
        return worst;
    }

    it('a taxi does not cut into a standing queue in the kerb lane for its stop: it slows to look for a gap, then gets in past the queue or misses the stop', () => {
        /** A taxi at 20 m/s in lane 1 of a 2-lane 80 km/h road, a stop at `stopAt` in lane 0. */
        const build = (stopAt: number, blocked: boolean) => {
            const { graph, a } = road(2, 1000, 80);
            a.stops = [stop(stopAt)];
            const physics = engine(graph);
            // A queue standing in the kerb lane from 380 m back to 310 m, too tight to cut into.
            // Placed front first: `addVehicle` joins each at the back of its lane.
            for (let k = 7; blocked && k >= 0; k--) {
                place(physics, a, [a.id], 0, 310 + 10 * k, 0).v0 = 0.01; // stays put
            }
            const taxi = place(physics, a, [a.id], 1, 300, 20, TAXI);
            return { graph, physics, taxi };
        };
        const watch = (stopAt: number) => {
            const { graph, physics, taxi } = build(stopAt, true);
            const seen = { worst: Infinity, sought: false, dwelt: false, laneAtQueue: -1 };
            run(physics, graph, 60, () => {
                seen.worst = Math.min(seen.worst, laneGap(physics));
                if (taxi.seeking) seen.sought = true;
                if (taxi.progress < 380) seen.laneAtQueue = Math.max(seen.laneAtQueue, taxi.lane);
                if (taxi.stop?.phase === 'dwell') {
                    seen.dwelt = true;
                    expect(taxi.lane).toBe(0);
                }
            });
            return seen;
        };
        // The control: with the kerb lane clear it crosses at once and stops.
        const free = build(480, false);
        run(free.physics, free.graph, 2);
        expect(free.taxi.lane).toBe(0);

        // Room to get in past the queue: it slows while it waits, then pulls in and stops.
        const room = watch(480);
        expect(room.worst).toBeGreaterThan(0);
        expect(room.sought).toBe(true);
        expect(room.laneAtQueue).toBe(1); // never in the kerb lane beside or behind the queue
        expect(room.dwelt).toBe(true);
        // No room before the stop: it misses it, as a car misses a turn.
        const none = watch(420);
        expect(none.worst).toBeGreaterThan(0);
        expect(none.sought).toBe(true);
        expect(none.laneAtQueue).toBe(1);
        expect(none.dwelt).toBe(false);
    });

    it('10 seeds of a 4-lane 80 km/h road with the Cape Town mix, hails and a taxi stop: no overlap', () => {
        // Before BUG-30, 8 of these 10 runs overlapped, by up to 15.5 m (seed 3): a taxi crossed
        // to the kerb close behind a slow or standing vehicle, and while changing it followed only
        // the nearer of its two leaders.
        let stopsMade = 0;
        for (let seed = 1; seed <= 10; seed++) {
            const { graph, a } = road(4, 1400, 80);
            a.stops = [stop(700)];
            graph.setDemand([
                {
                    from: must(graph.nodes.get('node_0')).id,
                    to: must(graph.nodes.get('node_1')).id,
                    vehPerHour: 2600,
                    mix: { ...CAPE_TOWN_TYPICAL_MIX },
                },
            ]);
            const sim = new Simulation(graph, { seed, warmupSeconds: 0 });
            sim.init();
            let worst = Infinity;
            for (let i = 0; i < 6000; i++) {
                sim.step();
                worst = Math.min(worst, laneGap(sim.physics));
            }
            expect(worst, `seed ${seed}`).toBeGreaterThan(0);
            stopsMade += sim.getMetrics().stops?.made ?? 0;
        }
        // The case is exercised: taxis do stop, for hails and at the stop.
        expect(stopsMade).toBeGreaterThan(200);
    });
});

describe('stops: a long road drawn in pieces (BUG-31)', () => {
    /**
     * The BUG-30 road, 1,400 m north with `lanes` lanes at 80 km/h, drawn as six pieces of 100 to
     * 400 m, with how far along the road each piece starts.
     */
    function piecesRoad(lanes: number) {
        const cuts = [0, 100, 250, 600, 750, 1000, 1400];
        const made = makeGraph({
            nodes: cuts.map((m): [number, number] => [0, m * M_LAT]),
            edges: cuts.slice(1).map((_, i): [number, number, number] => [i, i + 1, 80]),
            types: { 0: 'inflow_outflow', [cuts.length - 1]: 'inflow_outflow' },
        });
        const start = new Map<string, number>();
        let along = 0;
        for (const e of made.edges) {
            e.laneCount = lanes;
            start.set(e.id, along);
            along += cachedEdgeLength(e);
        }
        return { ...made, start };
    }

    /**
     * The worst gap between neighbours in each lane along the whole road, joints included: each
     * vehicle at its piece's start plus its progress, one in the middle of a change counted in both
     * its lanes (as BUG-30's `laneGap`). Lowers `worst[lane]`; negative means an overlap.
     */
    function laneGapsAlong(physics: PhysicsEngine, start: Map<string, number>, worst: number[]) {
        const lanes: { at: number; length: number }[][] = worst.map(() => []);
        for (const v of physics.vehicles) {
            if (v.bayed) continue;
            const at = (start.get(v.edge.id) ?? 0) + v.progress;
            lanes[v.lane].push({ at, length: v.length });
            if (v.laneFrom >= 0) lanes[v.laneFrom].push({ at, length: v.length });
        }
        lanes.forEach((list, lane) => {
            list.sort((x, y) => y.at - x.at);
            for (let i = 1; i < list.length; i++) {
                const gap = list[i - 1].at - list[i - 1].length - list[i].at;
                if (gap < worst[lane]) worst[lane] = gap;
            }
        });
    }

    /** 10 seeds of 10 minutes; the worst gap in each lane over all of them. */
    function worstOver10Seeds(mix: VehicleMix | undefined, vehPerHour: number) {
        const worst = [Infinity, Infinity, Infinity, Infinity];
        let changes = 0;
        for (let seed = 1; seed <= 10; seed++) {
            const { graph, nodes, edges, start } = piecesRoad(4);
            must(edges[3]).stops = [stop(100)]; // 700 m along, as in BUG-30's test
            graph.setDemand([
                {
                    from: must(nodes[0]).id,
                    to: must(nodes[nodes.length - 1]).id,
                    vehPerHour,
                    ...(mix ? { mix } : {}),
                },
            ]);
            const sim = new Simulation(graph, { seed, warmupSeconds: 0 });
            sim.init();
            for (let i = 0; i < 6000; i++) {
                sim.step();
                laneGapsAlong(sim.physics, start, worst);
                changes += sim.physics.changing.length;
            }
        }
        return { worst, changes };
    }

    it('10 seeds of the BUG-30 road in six pieces with the Cape Town mix: no overlap in any lane, joints included', () => {
        // Before BUG-31 a vehicle that changed lane just past a joint did not see the follower
        // still on the piece before. Every seed overlapped; the worst in lanes 0 to 3 was 19.1,
        // 18.1, 19.8 and 14.1 m, mostly heavy trucks whose rear was still over the joint.
        const { worst, changes } = worstOver10Seeds({ ...CAPE_TOWN_TYPICAL_MIX }, 2600);
        expect(changes).toBeGreaterThan(0);
        worst.forEach((gap, lane) => expect(gap, `lane ${lane}`).toBeGreaterThan(0));
    });

    it('10 seeds of the same road with cars only: no overlap in any lane, joints included', () => {
        // Before BUG-31: every seed overlapped, the worst in lanes 0 to 3 by 2.5, 4.5, 2.2 and 0.3 m.
        const { worst, changes } = worstOver10Seeds(undefined, 2600);
        expect(changes).toBeGreaterThan(0);
        worst.forEach((gap, lane) => expect(gap, `lane ${lane}`).toBeGreaterThan(0));
    });
});

describe('stops: the delay they cause is reported', () => {
    /** The same one-lane road with 12% taxis and one stop, the stop drawn as in the lane or in a bay. */
    function trafficRun(lanes: number, bay: boolean, withStop = true, seed = 5) {
        const { graph, a } = road(lanes, 1500, 60);
        if (withStop) a.stops = [stop(750, { dwellMean: 20, bay, pStop: 1 })];
        graph.setDemand([
            {
                from: must(graph.nodes.get('node_0')).id,
                to: must(graph.nodes.get('node_1')).id,
                vehPerHour: 600,
                mix: { car: 0.88, taxi: 0.12 },
            },
        ]);
        const sim = new Simulation(graph, { seed, warmupSeconds: 0, durationSeconds: 1200 });
        sim.init();
        sim.physics.stopSettings.hailRatePerKm = 0;
        for (let i = 0; i < 12000; i++) sim.step();
        return sim;
    }

    it('reports stops, dwell and the delay caused, and puts them in the figures file', () => {
        const sim = trafficRun(1, false);
        const m = sim.getMetrics();
        expect(m.stops?.made).toBeGreaterThan(10);
        expect(m.stops?.dwellSeconds).toBeGreaterThan(m.stops!.made * 5 - 1);
        expect(m.stops?.delayCausedSeconds).toBeGreaterThan(20);
        const rows = runFigureRows(
            {
                metrics: m,
                seed: 5,
                warmupSeconds: 0,
                durationSeconds: 1200,
            } as unknown as Parameters<typeof runFigureRows>[0],
            'Base map'
        );
        const names = rows.map((r) => r[2]);
        expect(names).toEqual(
            expect.arrayContaining(['stops_made', 'stop_dwell_total_s', 'stop_delay_caused_s'])
        );
        const plain = trafficRun(1, false, false);
        expect(plain.getMetrics().stops).toBeUndefined();
    });

    it('one lane in the lane, two lanes in the lane, and a bay: the delay caused', () => {
        const rows = [
            ['one lane, in the lane', trafficRun(1, false)],
            ['two lanes, in the lane', trafficRun(2, false)],
            ['one lane, bay', trafficRun(1, true)],
        ] as const;
        const out = rows.map(([label, sim]) => {
            const s = sim.getMetrics().stops;
            return `${label}: ${s?.made} stops, dwell ${s?.dwellSeconds.toFixed(0)} s, delay caused ${s?.delayCausedSeconds.toFixed(0)} s`;
        });
        console.log(out.join('\n'));
        const delay = rows.map(([, sim]) => sim.getMetrics().stops?.delayCausedSeconds ?? 0);
        // Most for one lane in the lane; less when cars can go round; none from a bay.
        expect(delay[0]).toBeGreaterThan(delay[1]);
        expect(delay[2]).toBe(0);
    });
});

describe('stops: a busy mixed network', () => {
    /** W =2= L (light) =2= P (priority) -1- E, side roads N to L and S to P, with stops of each kind. */
    function network(): Graph {
        const graph = new Graph();
        const w = at(graph, 0, 0);
        const l = at(graph, 400, 0);
        const p = at(graph, 800, 0);
        const e = at(graph, 1200, 0);
        const n = at(graph, 400, 400);
        const s = at(graph, 800, -400);
        for (const end of [w, e, n, s]) end.type = 'inflow_outflow';
        l.type = 'traffic_light';
        const twoWay = (x: Node, y: Node, laneXY: number, laneYX: number, kmh = 60) => {
            const xy = must(graph.addEdge(x, y, kmh));
            const yx = must(graph.addEdge(y, x, kmh));
            graph.pairEdges(xy, yx);
            xy.laneCount = laneXY;
            yx.laneCount = laneYX;
            return [xy, yx] as const;
        };
        const [wl, lw] = twoWay(w, l, 2, 2);
        const [lp, pl] = twoWay(l, p, 2, 1);
        const [pe, ep] = twoWay(p, e, 1, 2);
        twoWay(n, l, 1, 1, 50);
        twoWay(s, p, 1, 2, 50);
        wl.stops = [stop(120, { kind: 'taxi' }), stop(250, { kind: 'bus', dwellMean: 25 })];
        lw.stops = [stop(150, { kind: 'taxi', bay: true })];
        lp.stops = [stop(200, { kind: 'bus', bay: true, dwellMean: 25 })];
        pl.stops = [stop(220, { kind: 'taxi' })];
        pe.stops = [stop(200, { kind: 'taxi', bay: true })];
        ep.stops = [stop(180, { kind: 'bus', dwellMean: 25 }), stop(100, { kind: 'taxi' })];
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
        return graph;
    }

    it('10 minutes, two junctions (one a light), mixed lanes, the Cape Town mix and stops of both kinds: no overlap, no gridlock, taxis still reach their lanes', () => {
        const sim = new Simulation(network(), { seed: 20261211, durationSeconds: 600 });
        sim.init();
        const physics = sim.physics;
        let worst = Infinity;
        let inBay = 0;
        let ordered = true;
        for (let i = 0; i < 6000; i++) {
            sim.step();
            worst = Math.min(worst, minGap(physics));
            for (const v of physics.vehicles) if (v.bayed) inBay++;
            if (i % 10 === 0) {
                for (const lanes of physics.occupancy.values()) {
                    for (const occ of lanes) {
                        let count = 0;
                        for (let v = occ.first; v !== null; v = v.behind) {
                            count++;
                            if (v.bayed) ordered = false;
                            if (v.behind && v.behind.progress > v.progress) ordered = false;
                        }
                        if (count !== occ.count) ordered = false;
                    }
                }
            }
        }
        const stops = sim.getMetrics().stops;
        console.log(
            `stops network: ${physics.completedJourneys} journeys, ${stops?.made} stops (${stops?.hailed} hailed, ${stops?.byBus} bus), dwell ${stops?.dwellSeconds.toFixed(0)} s, delay caused ${stops?.delayCausedSeconds.toFixed(0)} s`
        );
        expect(worst).toBeGreaterThan(0);
        expect(ordered).toBe(true);
        expect(inBay).toBeGreaterThan(0);
        expect(stops?.made).toBeGreaterThan(20);
        expect(sim.getMetrics().gridlocked).toBe(false);
        expect(physics.completedJourneys).toBeGreaterThan(120);
        expect(physics.getVehiclesWaitingToEnter()).toBeLessThan(20);
        // Nobody is left in a lane its next move does not allow, standing at the end of a road.
        for (const v of physics.vehicles) expect(v.lane).toBeLessThan(v.edge.laneCount);
    });
});

describe('stops: save, load and scenarios', () => {
    function withStops() {
        const { graph, a } = road(2, 800);
        a.stops = [stop(500, { kind: 'bus', bay: true, dwellMean: 40 }), stop(200, { pStop: 0.8 })];
        return { graph, a };
    }

    it('keeps stops through save and load, in order, and an older file loads with none', () => {
        const { graph, a } = withStops();
        const text = graph.toJSON();
        const file = JSON.parse(text) as GraphJSON;
        expect(file.version).toBe(15);
        const sorted = [...(a.stops ?? [])].sort((x, y) => x.s - y.s);
        expect(file.edges[0]?.stops).toHaveLength(2);
        const again = new Graph();
        again.fromJSON(text);
        expect(must(again.edges.get(a.id)).stops).toEqual(sorted);
        // An older file (version 12) has no stops.
        const old = JSON.parse(text) as GraphJSON;
        old.version = 12;
        for (const e of old.edges) delete e.stops;
        const older = new Graph();
        older.fromJSON(JSON.stringify(old));
        expect(must(older.edges.get(a.id)).stops).toBeUndefined();
        // A plain map writes no stops key.
        const plain = road(1, 300).graph;
        expect(JSON.parse(plain.toJSON()).edges[0]).not.toHaveProperty('stops');
    });

    it('drops a stop that cannot be read, with a warning', () => {
        const { graph } = withStops();
        const file = JSON.parse(graph.toJSON()) as GraphJSON;
        file.edges[0].stops = [
            { s: 100, kind: 'taxi', dwellMean: 15, bay: false },
            { s: -5, kind: 'taxi', dwellMean: 15, bay: false },
            { s: 100, kind: 'boat' } as unknown as RoadStop,
        ];
        const again = new Graph();
        const { warnings } = again.fromJSON(JSON.stringify(file));
        expect([...again.edges.values()][0].stops).toHaveLength(1);
        expect(warnings.join(' ')).toMatch(/2 stops/);
    });

    it('splitting a road keeps each stop where it was on the ground', () => {
        const { graph, a } = withStops();
        const node = graph.splitEdge(a, BASE.lat + 350 * M_LAT, BASE.lng);
        const [first, second] = [
            must(node.edges[0] ? [...graph.edges.values()].find((e) => e.endNode === node) : null),
            must([...graph.edges.values()].find((e) => e.startNode === node)),
        ];
        expect(first.stops?.map((x) => Math.round(x.s))).toEqual([200]);
        const rest = second.stops?.map((x) => Math.round(x.s)) ?? [];
        expect(rest).toHaveLength(1);
        expect(Math.abs((rest[0] ?? 0) - 150)).toBeLessThan(3);
    });

    it('a scenario carries the stops of a road as an override, applies it and lists it', () => {
        const { graph, a } = road(2, 800);
        const base = JSON.parse(graph.toJSON()) as GraphJSON;
        const live = JSON.parse(graph.toJSON()) as GraphJSON;
        live.edges[0].stops = [stop(300, { dwellMean: 30 })];
        const diff = diffAgainstBase(base, live);
        if (!diff.ok) throw new Error('expected a scenario');
        expect(diff.overrides.stops).toEqual({ [a.id]: [stop(300, { dwellMean: 30 })] });
        const applied = applyScenarioJSON(base, {
            overrides: { ...emptyOverrides(), stops: diff.overrides.stops },
        });
        expect(applied.edges[0]?.stops).toEqual([stop(300, { dwellMean: 30 })]);
        expect(listChanges(base, diff.overrides).map((l) => l.text)).toEqual([
            expect.stringContaining('1 taxi and bus stop'),
        ]);
        // Taking the base's stops out is a change too.
        const withBase = JSON.parse(JSON.stringify(live)) as GraphJSON;
        const none = applyScenarioJSON(withBase, {
            overrides: { ...emptyOverrides(), stops: { [a.id]: [] } },
        });
        expect(none.edges[0]?.stops).toBeUndefined();
        const clean = sanitiseOverrides(
            { stops: { [a.id]: [stop(300), { s: 'x' }], nope: [stop(10)] } },
            new Set(base.nodes.map((n) => n.id)),
            new Set(base.edges.map((e) => e.id))
        );
        expect(clean.overrides.stops).toEqual({ [a.id]: [stop(300)] });
        expect(clean.dropped).toBe(2);
    });
});
