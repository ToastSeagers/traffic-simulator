import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph } from '../../src/sim/graph';
import type { Edge, Node } from '../../src/sim/graph';
import { Simulation } from '../../src/sim/simulation';
import { TrafficLightController } from '../../src/sim/signals';
import { arrowsFromTurnLanes, defaultArrows, maskHas, trimArrows } from '../../src/sim/lanes';
import type { LaneArrow } from '../../src/sim/lanes';
import {
    availableArrows,
    effectiveArrows,
    entryLanes,
    inWrongLane,
    laneMaskFor,
    shallowExits,
    nearestLaneIn,
} from '../../src/sim/laneConnections';
import { clonePlan, planKey, readSignalPlan } from '../../src/sim/signalPlan';
import { banTurn } from '../../src/sim/bannedTurns';
import { createApproachDetectors, senseApproach } from '../../src/sim/detectors';
import { createOccupancy, occupancyInsertAtStart } from '../../src/sim/following';
import { Vehicle } from '../../src/sim/vehicle';
import {
    applyScenarioJSON,
    countChanges,
    diffAgainstBase,
    emptyOverrides,
    listChanges,
    sanitiseOverrides,
} from '../../src/sim/scenario';
import { CAPE_TOWN_TYPICAL_MIX } from '../../src/sim/vehicleTypes';
import type { GraphJSON, SignalPlan } from '../../src/sim/types';
import { BASE, must } from './helpers';

// ADV-03: turn lanes and lane connections. Design: docs/design/lanes.md section 13.

const M_LAT = 1 / 111194.93; // degrees of latitude per metre

/** Metres east and north of BASE to a node. */
function at(graph: Graph, east: number, north: number): Node {
    return graph.addNode(BASE.lat + north * M_LAT, BASE.lng + (east * M_LAT) / Math.cos(0.6));
}

/**
 * A crossroads C with an approach S to C heading north, 300 m long with `lanes` lanes, and roads
 * leaving to the north (through), the west (left) and the east (right), each 300 m and one lane.
 * `centre` is the junction's control.
 */
function approach(lanes: number, centre: 'none' | 'traffic_light' = 'none') {
    const graph = new Graph();
    const s = at(graph, 0, -300);
    const c = at(graph, 0, 0);
    const n = at(graph, 0, 300);
    const w = at(graph, -300, 0);
    const e = at(graph, 300, 0);
    for (const x of [s, n, w, e]) x.type = 'inflow_outflow';
    c.type = centre;
    const road = (a: Node, b: Node, count = 1): Edge => {
        const edge = must(graph.addEdge(a, b, 60));
        edge.laneCount = count;
        return edge;
    };
    const into = road(s, c, lanes);
    const north = road(c, n, lanes);
    const west = road(c, w);
    const east = road(c, e);
    return { graph, s, c, n, w, e, into, north, west, east };
}

/** A road north into a split whose exits turn by `degrees` (left positive), 300 m each. */
function fork(lanes: number, degrees: number[], arrows?: (LaneArrow[] | null)[]) {
    const graph = new Graph();
    const c = at(graph, 0, 0);
    const into = must(graph.addEdge(at(graph, 0, -300), c, 80));
    into.laneCount = lanes;
    if (arrows) into.laneArrows = arrows;
    const exits = degrees.map((d) => {
        const turn = (d * Math.PI) / 180;
        return must(graph.addEdge(c, at(graph, -300 * Math.sin(turn), 300 * Math.cos(turn)), 80));
    });
    return { graph, c, into, masks: () => exits.map((out) => laneMaskFor(into, out)), exits };
}

describe('connections: a shallow split (ADV-13)', () => {
    const [L, T, R]: LaneArrow[][] = [['left'], ['through'], ['right']];

    it('pairs painted arrows with the exits from left to right, however little they turn', () => {
        expect(fork(4, [19, 0], [L, L, T, T]).masks()).toEqual([0b0011, 0b1100]);
        // The straightest exit is the left one, and the map still draws the lanes as painted.
        expect(fork(4, [3, -10], [L, L, T, T]).masks()).toEqual([0b0011, 0b1100]);
        expect(fork(3, [5, -10], [T, T, R]).masks()).toEqual([0b011, 0b100]);
        expect(fork(2, [10, -10], [L, R]).masks()).toEqual([0b01, 0b10]);
        expect(fork(3, [20, 0, -20], [L, T, R]).masks()).toEqual([0b001, 0b010, 0b100]);
        // The order the exits were drawn in does not matter.
        expect(fork(4, [0, 19], [L, L, T, T]).masks()).toEqual([0b1100, 0b0011]);
    });

    it('goes by the straightest exit when there are more kinds of arrow than exits', () => {
        // Lane 2 keeps its usual arrows, through or right.
        const f = fork(3, [15, 2], [L, L]);
        expect(availableArrows(f.into)).toEqual(new Set(['left', 'through']));
        expect(f.masks()).toEqual([0b011, 0b100]);
    });

    it('changes nothing without painted lanes, with one exit, or where an exit turns 30 degrees or more', () => {
        expect(fork(4, [19, 0]).masks()).toEqual([0b1111, 0b1111]);
        expect(shallowExits(fork(4, [10], [L, L, T, T]).into)).toBeNull();
        const steep = fork(4, [45, 0], [L, L, T, T]);
        expect(shallowExits(steep.into)).toBeNull();
        expect(steep.masks()).toEqual([0b0011, 0b1100]);
        // A banned exit is no exit, so this is a road with one way on.
        const banned = fork(4, [19, 0], [L, L, T, T]);
        banTurn(banned.c, banned.into.id, must(banned.exits[0]).id);
        expect(shallowExits(banned.into)).toBeNull();
    });
});

describe('connections: the default table', () => {
    it('lets the left turn leave from lane 0 only (3 lanes)', () => {
        const m = approach(3);
        expect(laneMaskFor(m.into, m.west)).toBe(0b001);
    });

    it('lets the right turn leave from the top lane only (3 lanes)', () => {
        const m = approach(3);
        expect(laneMaskFor(m.into, m.east)).toBe(0b100);
    });

    it('lets every lane go through (3 lanes), and the middle lane through only', () => {
        const m = approach(3);
        expect(laneMaskFor(m.into, m.north)).toBe(0b111);
        expect(effectiveArrows(m.into)).toEqual([
            ['left', 'through'],
            ['through'],
            ['through', 'right'],
        ]);
    });

    it('allows everything from a one-lane approach', () => {
        const m = approach(1);
        for (const out of [m.north, m.west, m.east]) expect(laneMaskFor(m.into, out)).toBe(1);
        expect(effectiveArrows(m.into)).toEqual([['left', 'through', 'right']]);
    });

    it('on two lanes: left or through from lane 0, through or right from lane 1', () => {
        const m = approach(2);
        expect(laneMaskFor(m.into, m.west)).toBe(0b01);
        expect(laneMaskFor(m.into, m.east)).toBe(0b10);
        expect(laneMaskFor(m.into, m.north)).toBe(0b11);
    });

    it('at a T-junction with no through road, a lane with nothing to do may make any turn that exists', () => {
        // Three lanes in, only a road to the west and a road to the east.
        const m = approach(3);
        m.graph.removeEdge(m.north);
        expect(availableArrows(m.into)).toEqual(new Set(['left', 'right']));
        expect(effectiveArrows(m.into)).toEqual([['left'], ['left', 'right'], ['right']]);
        expect(laneMaskFor(m.into, m.west)).toBe(0b011);
        expect(laneMaskFor(m.into, m.east)).toBe(0b110);
    });

    it('lets every lane make a movement that no lane is painted for, so it is never closed to all', () => {
        const m = approach(3);
        m.into.laneArrows = [['through'], ['through'], ['through']];
        expect(laneMaskFor(m.into, m.east)).toBe(0b111);
        expect(laneMaskFor(m.into, m.north)).toBe(0b111);
    });

    it('counts a banned turn as no road, and a U-turn only at a dead end', () => {
        const m = approach(2);
        banTurn(m.c, m.into.id, m.east.id);
        expect(availableArrows(m.into)).toEqual(new Set(['left', 'through']));
        // A road back to where the approach came from is no movement at a junction...
        must(m.graph.addEdge(m.c, m.s, 60));
        expect(availableArrows(m.into)).toEqual(new Set(['left', 'through']));
        // ...but at a dead end the U-turn is the only movement, and counts as a right turn.
        const stub = at(m.graph, 600, 600);
        const out = must(m.graph.addEdge(m.n, stub, 60));
        must(m.graph.addEdge(stub, m.n, 60));
        expect(availableArrows(out)).toEqual(new Set(['right']));
    });

    it('uses painted arrows over the default, and a lane left alone keeps its default', () => {
        const m = approach(3);
        m.into.laneArrows = [null, null, ['right']];
        expect(effectiveArrows(m.into)).toEqual([['left', 'through'], ['through'], ['right']]);
        expect(laneMaskFor(m.into, m.north)).toBe(0b011);
        expect(laneMaskFor(m.into, m.east)).toBe(0b100);
        // One lane ignores them.
        const one = approach(1);
        one.into.laneArrows = [['left']];
        expect(laneMaskFor(one.into, one.north)).toBe(1);
    });

    it('has a default for every lane count', () => {
        expect(defaultArrows(0, 1)).toEqual(['left', 'through', 'right']);
        expect(defaultArrows(0, 4)).toEqual(['left', 'through']);
        expect(defaultArrows(1, 4)).toEqual(['through']);
        expect(defaultArrows(2, 4)).toEqual(['through']);
        expect(defaultArrows(3, 4)).toEqual(['through', 'right']);
    });

    it('finds the nearest allowed lane, the lower one on a tie', () => {
        expect(nearestLaneIn(0b100, 0, 3)).toBe(2);
        expect(nearestLaneIn(0b101, 1, 3)).toBe(0);
        expect(nearestLaneIn(0b010, 1, 3)).toBe(1);
        expect(inWrongLane(0b100, 0)).toBe(true);
        expect(inWrongLane(0b100, 2)).toBe(false);
        expect(inWrongLane(null, 0)).toBe(false);
        expect(maskHas(0b101, 2)).toBe(true);
    });

    it('limits where a vehicle may start to the lanes of its first turn', () => {
        const m = approach(3);
        expect(entryLanes(m.into, m.east)).toBe(0b100);
        expect(entryLanes(m.into, undefined)).toBe(0b111);
    });
});

describe('connections: lane choice and the needed change', () => {
    /** Runs a trip S to `to` and returns the lanes its vehicles were in at each distance. */
    function drive(lanes: number, toId: 'e' | 'w' | 'n', seconds = 120) {
        const m = approach(lanes);
        m.graph.setDemand([{ from: m.s.id, to: m[toId].id, vehPerHour: 400 }]);
        const sim = new Simulation(m.graph, { seed: 7, durationSeconds: seconds });
        sim.init();
        const nearLine = new Set<number>();
        const early = new Set<number>();
        let seen = 0;
        let leftWrong = 0;
        const original = sim.physics.routeVehicle.bind(sim.physics);
        sim.physics.routeVehicle = (v: Vehicle, g: Graph): boolean => {
            const next = v.route[v.routeIndex + 1];
            const nextEdge = next === undefined ? undefined : g.edges.get(next);
            if (v.edge === m.into && nextEdge && !maskHas(laneMaskFor(v.edge, nextEdge), v.lane)) {
                leftWrong++;
            }
            return original(v, g);
        };
        for (let i = 0; i < seconds * 10; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) {
                if (v.edge !== m.into) continue;
                seen++;
                if (v.progress > 240) nearLine.add(v.lane);
                else if (v.progress < 40) early.add(v.lane);
            }
        }
        return { nearLine: [...nearLine], early: [...early], seen, leftWrong, m };
    }

    it('a vehicle routed to turn right ends up in the right-most lane before the junction (3 lanes, 300 m)', () => {
        const r = drive(3, 'e');
        expect(r.seen).toBeGreaterThan(50);
        expect(r.nearLine).toEqual([2]);
        expect(r.leftWrong).toBe(0);
    });

    it('a vehicle routed to turn left ends up in the kerb lane', () => {
        const r = drive(3, 'w');
        expect(r.nearLine).toEqual([0]);
        expect(r.leftWrong).toBe(0);
    });

    it('starts a right turner in the right-most lane, and a through vehicle in any lane', () => {
        expect(drive(3, 'e', 60).early).toEqual([2]);
        expect(new Set(drive(3, 'n', 200).early).size).toBeGreaterThan(1);
    });

    it('holds a vehicle in the wrong lane at the line until it has changed, and never lets it through', () => {
        const m = approach(2);
        m.graph.setDemand([]);
        const sim = new Simulation(m.graph, { seed: 1, durationSeconds: 60 });
        sim.init();
        // A right turner stranded in lane 0 at 3 m from the line, with a vehicle beside it in lane 1.
        const stranded = new Vehicle(m.into, 0);
        stranded.route = [m.into.id, m.east.id];
        stranded.lane = 0;
        stranded.progress = 296;
        stranded.speed = 0;
        sim.physics.addVehicle(stranded);
        const beside = new Vehicle(m.into, 0);
        beside.route = [m.into.id, m.north.id];
        beside.lane = 1;
        beside.progress = 296;
        beside.speed = 0;
        sim.physics.addVehicle(beside);
        let crossedWrong = false;
        const original = sim.physics.routeVehicle.bind(sim.physics);
        sim.physics.routeVehicle = (v, g) => {
            if (v === stranded && v.edge === m.into && v.lane !== 1) crossedWrong = true;
            return original(v, g);
        };
        for (let i = 0; i < 300; i++) sim.step();
        // The through car beside it left; then the stranded one made its change and went.
        expect(crossedWrong).toBe(false);
        expect(stranded.laneChanges).toBeGreaterThanOrEqual(1);
        expect(stranded.edge).not.toBe(m.into);
    });
});

describe('connections: a right-only lane with an arrow phase', () => {
    // Three lanes in, a light with two phases: through and left, then a right-turn arrow.
    function arrowRun(rightRate: number, paintLane: boolean): { through: number; right: number } {
        const m = approach(3, 'traffic_light');
        if (paintLane) m.into.laneArrows = [null, null, ['right']];
        const plan: SignalPlan = {
            offset: 0,
            phases: [
                {
                    id: 'p1',
                    name: 'Through and left',
                    movements: [
                        { inEdgeId: m.into.id, outEdgeId: m.north.id },
                        { inEdgeId: m.into.id, outEdgeId: m.west.id },
                    ],
                    green: 30,
                    amber: 3,
                    allRed: 2,
                },
                {
                    id: 'p2',
                    name: 'Right arrow',
                    movements: [{ inEdgeId: m.into.id, outEdgeId: m.east.id }],
                    green: 12,
                    amber: 3,
                    allRed: 2,
                },
            ],
        };
        m.c.signalPlan = plan;
        m.graph.setDemand([
            { from: m.s.id, to: m.n.id, vehPerHour: 3000 },
            ...(rightRate > 0 ? [{ from: m.s.id, to: m.e.id, vehPerHour: rightRate }] : []),
        ]);
        const sim = new Simulation(m.graph, { seed: 11, durationSeconds: 1200 });
        sim.init();
        let through = 0;
        let right = 0;
        const original = sim.physics.routeVehicle.bind(sim.physics);
        sim.physics.routeVehicle = (v, g) => {
            const next = v.route[v.routeIndex + 1];
            if (v.edge === m.into) {
                if (next === m.north.id) through++;
                if (next === m.east.id) right++;
            }
            return original(v, g);
        };
        for (let i = 0; i < 12000; i++) sim.step();
        return { through, right };
    }

    it('keeps through cars moving past a queue of right turners: through throughput matches a run with no right turners', () => {
        const alone = arrowRun(0, true);
        const withRight = arrowRun(300, true);
        const sharedAlone = arrowRun(0, false);
        const shared = arrowRun(300, false);
        // Numbers for the design note (docs/design/lanes.md section 13.9).
        console.log(
            `right-lane test (20 min, 3 lanes, 3000 through and 300 right turns an hour): right-only lane ${alone.through} through alone, ${withRight.through} with right turners (${withRight.right} turned); default arrows ${sharedAlone.through} alone, ${shared.through} with right turners (${shared.right} turned)`
        );
        expect(alone.through).toBeGreaterThan(400);
        expect(withRight.right).toBeGreaterThan(60);
        // Right turners queue in their own lane, so through traffic loses nothing to them.
        expect(withRight.through).toBeGreaterThanOrEqual(alone.through * 0.97);
        // With the default arrows they share the top lane with through cars, and through traffic
        // loses a share to the queue waiting for the arrow.
        expect(shared.through).toBeLessThan(sharedAlone.through * 0.97);
    });
});

describe('connections: lane groups in signal phases', () => {
    function lightOf(movements: { lanes?: number[] }[]) {
        const m = approach(3, 'traffic_light');
        const plan: SignalPlan = {
            offset: 0,
            phases: [
                {
                    id: 'p1',
                    name: 'One',
                    movements: movements.map((x) => ({
                        inEdgeId: m.into.id,
                        outEdgeId: m.north.id,
                        ...x,
                    })),
                    green: 20,
                    amber: 3,
                    allRed: 2,
                },
                {
                    id: 'p2',
                    name: 'Two',
                    movements: [{ inEdgeId: m.into.id, outEdgeId: m.east.id }],
                    green: 20,
                    amber: 3,
                    allRed: 2,
                },
            ],
        };
        m.c.signalPlan = plan;
        return { m, controller: new TrafficLightController(m.c, [m.into]) };
    }

    it('shows green only to the lanes in a lane group, and to every lane without one', () => {
        const grouped = lightOf([{ lanes: [1] }]);
        const { m, controller } = grouped;
        expect(controller.getStateForEdge(m.into, m.north.id, 1)).toBe('green');
        expect(controller.getStateForEdge(m.into, m.north.id, 0)).toBe('red');
        expect(controller.getStateForEdge(m.into, m.north.id)).toBe('green');
        const open = lightOf([{}]);
        for (let lane = 0; lane < 3; lane++) {
            expect(open.controller.getStateForEdge(open.m.into, open.m.north.id, lane)).toBe(
                'green'
            );
        }
    });

    it('reads, copies and keys a lane group, and keeps the key of a plan without one', () => {
        const { m } = lightOf([{ lanes: [1, 0] }]);
        const plan = must(m.c.signalPlan);
        const copy = clonePlan(plan);
        expect(copy.phases[0].movements[0].lanes).toEqual([1, 0]);
        expect(planKey(copy)).toBe(planKey(plan));
        const notes: string[] = [];
        const read = must(
            readSignalPlan(
                JSON.parse(JSON.stringify(plan)),
                { inEdgeIds: new Set([m.into.id]), outEdgeIds: new Set([m.north.id, m.east.id]) },
                notes
            )
        );
        expect(read.phases[0].movements[0].lanes).toEqual([0, 1]);
        // A bad group is dropped with a note and the movement serves every lane.
        const bad = JSON.parse(JSON.stringify(plan)) as SignalPlan;
        (bad.phases[0].movements[0] as { lanes: unknown }).lanes = ['x', 9];
        const badNotes: string[] = [];
        const repaired = must(
            readSignalPlan(
                bad,
                { inEdgeIds: new Set([m.into.id]), outEdgeIds: new Set([m.north.id, m.east.id]) },
                badNotes
            )
        );
        expect(repaired.phases[0].movements[0].lanes).toBeUndefined();
        expect(badNotes.join(' ')).toMatch(/lane groups/);
        // A plan with no lane group keeps the key it always had.
        const plain = lightOf([{}]);
        expect(planKey(must(plain.m.c.signalPlan))).toBe(
            JSON.stringify([
                0,
                [
                    ['p1', 'One', 20, 3, 2, [`${plain.m.into.id}>${plain.m.north.id}`]],
                    ['p2', 'Two', 20, 3, 2, [`${plain.m.into.id}>${plain.m.east.id}`]],
                ],
            ])
        );
    });

    it('lets an actuated light read only the lanes a phase serves', () => {
        const m = approach(3, 'traffic_light');
        const plan: SignalPlan = {
            offset: 0,
            mode: 'actuated',
            phases: [
                {
                    id: 'p1',
                    name: 'Right lane',
                    movements: [{ inEdgeId: m.into.id, outEdgeId: m.east.id }],
                    green: 20,
                    amber: 3,
                    allRed: 2,
                },
                {
                    id: 'p2',
                    name: 'Through',
                    movements: [{ inEdgeId: m.into.id, outEdgeId: m.north.id, lanes: [0, 1] }],
                    green: 20,
                    amber: 3,
                    allRed: 2,
                },
            ],
        };
        m.c.signalPlan = plan;
        const controller = new TrafficLightController(m.c, [m.into]);
        expect(controller.steps[0].servedLanes(m.into.id)).toBe(0b100);
        expect(controller.steps[1].servedLanes(m.into.id)).toBe(0b011);
        // A car waiting in lane 2 calls the right-lane phase and not the through phase.
        const lanes = [createOccupancy(), createOccupancy(), createOccupancy()];
        const car = new Vehicle(m.into, 0);
        car.lane = 2;
        car.progress = 299;
        occupancyInsertAtStart(lanes[2], car);
        const d = createApproachDetectors(m.into);
        senseApproach(d, lanes, 300, 2, 40);
        expect(d.stopLine).toEqual([false, false, true]);
        controller.sense(new Map([[m.into.id, lanes]]), () => 300);
        expect(controller['occupiedNow']).toEqual([true, false]);
    });
});

describe('connections: save and load', () => {
    it('keeps the table through save and load, and writes only what differs', () => {
        const m = approach(3);
        m.into.laneArrows = [['left'], null, ['right']];
        m.west.laneCount = 2;
        const file = JSON.parse(m.graph.toJSON()) as GraphJSON;
        expect(file.version).toBe(15);
        const written = file.edges.find((e) => e.id === m.into.id);
        expect(written?.laneArrows).toEqual([['left'], null, ['right']]);
        // Roads with no override write nothing.
        expect(file.edges.find((e) => e.id === m.north.id)?.laneArrows).toBeUndefined();
        expect(file.edges.find((e) => e.id === m.west.id)?.laneArrows).toBeUndefined();

        const back = new Graph();
        expect(back.fromJSON(m.graph.toJSON()).warnings).toEqual([]);
        expect(must(back.edges.get(m.into.id)).laneArrows).toEqual([['left'], null, ['right']]);
        expect(back.toJSON()).toBe(m.graph.toJSON());
    });

    it('trims lanes left at the default off the end, and writes nothing when none differ', () => {
        const m = approach(3);
        m.into.laneArrows = [null, null, null];
        const file = JSON.parse(m.graph.toJSON()) as GraphJSON;
        expect(file.edges.find((e) => e.id === m.into.id)?.laneArrows).toBeUndefined();
        expect(trimArrows([['left'], null, null])).toEqual([['left']]);
        expect(trimArrows([null, null])).toBeNull();
    });

    it('loads an older file with the default arrows, and repairs a bad table with a warning', () => {
        const m = approach(3);
        const file = JSON.parse(m.graph.toJSON()) as GraphJSON;
        file.version = 11;
        const old = new Graph();
        expect(old.fromJSON(JSON.stringify(file)).warnings).toEqual([]);
        expect(must(old.edges.get(m.into.id)).laneArrows).toBeUndefined();
        expect(laneMaskFor(must(old.edges.get(m.into.id)), must(old.edges.get(m.east.id)))).toBe(
            0b100
        );

        const edge = must(file.edges.find((e) => e.id === m.into.id)) as unknown as Record<
            string,
            unknown
        >;
        edge.laneArrows = [['sideways'], ['through', 'right'], ['left'], ['left']];
        const loaded = new Graph();
        const { warnings } = loaded.fromJSON(JSON.stringify(file));
        expect(warnings.join(' ')).toMatch(/lane arrows/);
        expect(must(loaded.edges.get(m.into.id)).laneArrows).toEqual([
            null,
            ['through', 'right'],
            ['left'],
        ]);
    });

    it('keeps the arrows on the part of a split road that ends at the junction', () => {
        const m = approach(3);
        m.into.laneArrows = [null, null, ['right']];
        const middle = m.graph.splitEdge(m.into, 100, 200);
        const kept = [...m.graph.edges.values()].filter((e) => e.laneArrows !== undefined);
        expect(middle).toBeTruthy();
        expect(kept).toHaveLength(1);
        expect(kept[0].endNode).toBe(m.c);
    });
});

describe('connections: OpenStreetMap turn:lanes', () => {
    it('reads one group per lane, left-most first, and keeps only what differs from the default', () => {
        expect(arrowsFromTurnLanes('left|through|right', 3)).toEqual([['left'], null, ['right']]);
        // Lane 0 left or through, top lane through or right: the default, so nothing is stored.
        expect(arrowsFromTurnLanes('left;through|through|through;right', 3)).toBeNull();
        expect(arrowsFromTurnLanes('through|through|through;slight_right', 3)).toEqual([
            ['through'],
        ]);
        expect(arrowsFromTurnLanes('left|through|through;right', 3)).toEqual([['left']]);
    });

    it('ignores text that does not fit the lanes, empty lanes and words it does not know', () => {
        expect(arrowsFromTurnLanes('left|right', 3)).toBeNull();
        expect(arrowsFromTurnLanes('left|through', 1)).toBeNull();
        expect(arrowsFromTurnLanes(undefined, 3)).toBeNull();
        expect(arrowsFromTurnLanes('none|through|merge_to_left', 3)).toBeNull();
    });

    it('overrides the default when a road is imported, through the whole import', async () => {
        const { importOverpass } = await import('../../src/osm');
        const { options, overpass } = await import('../osm/helpers');
        const r = overpass({
            nodes: [
                [1, -34.005, 18.466],
                [2, -34.005, 18.467],
            ],
            ways: [
                [
                    10,
                    [1, 2],
                    {
                        highway: 'secondary',
                        oneway: 'yes',
                        lanes: '3',
                        'turn:lanes': 'left|through|right',
                    },
                ],
            ],
        });
        const { graph, summary } = importOverpass(r, options());
        const edge = must([...graph.edges.values()][0]);
        expect(edge.laneCount).toBe(3);
        expect(edge.laneArrows).toEqual([['left'], null, ['right']]);
        expect(summary.lanes.turnArrows).toBe(1);
        // And the table survives the file.
        const back = new Graph();
        back.fromJSON(graph.toJSON());
        expect([...back.edges.values()][0].laneArrows).toEqual([['left'], null, ['right']]);
    });

    it('overrides the default at a junction: a painted right-only lane takes the through road away from it', () => {
        const m = approach(3);
        m.into.laneArrows = arrowsFromTurnLanes('left|through|right', 3) ?? [];
        expect(laneMaskFor(m.into, m.north)).toBe(0b010);
        expect(laneMaskFor(m.into, m.east)).toBe(0b100);
        expect(laneMaskFor(m.into, m.west)).toBe(0b001);
    });
});

describe('connections: scenarios', () => {
    it('stores a changed table as an override, applies it, lists it and drops it with a closed road', () => {
        const m = approach(3);
        const base = JSON.parse(m.graph.toJSON()) as GraphJSON;
        const live = new Graph();
        live.fromJSON(m.graph.toJSON());
        must(live.edges.get(m.into.id)).laneArrows = [null, null, ['right']];
        const diff = diffAgainstBase(base, JSON.parse(live.toJSON()) as GraphJSON);
        expect(diff.ok).toBe(true);
        if (!diff.ok) return;
        expect(diff.overrides.arrows).toEqual({ [m.into.id]: [null, null, ['right']] });
        expect(countChanges(diff.overrides)).toBe(1);
        expect(listChanges(base, diff.overrides)[0].text).toMatch(/lane arrows/i);
        const applied = applyScenarioJSON(base, { overrides: diff.overrides });
        expect(applied.edges.find((e) => e.id === m.into.id)?.laneArrows).toEqual([
            null,
            null,
            ['right'],
        ]);
        // Putting it back to the default is a change too, and an empty list removes the table.
        const reset = applyScenarioJSON(applied, {
            overrides: { ...emptyOverrides(), arrows: { [m.into.id]: [] } },
        });
        expect(reset.edges.find((e) => e.id === m.into.id)?.laneArrows).toBeUndefined();

        const ids = {
            nodeIds: new Set(base.nodes.map((n) => n.id)),
            edgeIds: new Set(base.edges.map((e) => e.id)),
        };
        const clean = sanitiseOverrides(
            {
                arrows: {
                    [m.into.id]: [null, null, ['right']],
                    nope: [['left']],
                    [m.north.id]: [['sideways']],
                },
                closed: [m.west.id],
            },
            ids.nodeIds,
            ids.edgeIds
        );
        expect(clean.overrides.arrows).toEqual({ [m.into.id]: [null, null, ['right']] });
        expect(clean.dropped).toBe(2);
        const closedToo = sanitiseOverrides(
            { arrows: { [m.west.id]: [['left']] }, closed: [m.west.id] },
            ids.nodeIds,
            ids.edgeIds
        );
        expect(closedToo.overrides.arrows).toBeUndefined();
    });
});

describe('connections: a mixed network', () => {
    /**
     * W ===2=== L (light) ===2=== P (priority) ---1--- E, with side roads N to L and S to P, as in
     * the lane changing test, but now every junction has its turn lanes.
     */
    function network(scale = 1): Graph {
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
                        vehPerHour: (from === w || from === e ? 300 : 80) * scale,
                        mix: { ...CAPE_TOWN_TYPICAL_MIX },
                    }))
            )
        );
        return graph;
    }

    /** Runs `seconds` of the network and watches every vehicle every step. */
    function watch(scale: number, seconds: number) {
        const graph = network(scale);
        const sim = new Simulation(graph, { seed: 20261211, durationSeconds: seconds });
        sim.init();
        const physics = sim.physics;
        let leftWrong = 0;
        let crossings = 0;
        const original = physics.routeVehicle.bind(physics);
        physics.routeVehicle = (v, g) => {
            const next = v.route[v.routeIndex + 1];
            const nextEdge = next === undefined ? undefined : g.edges.get(next);
            if (nextEdge && v.edge.laneCount > 1) {
                crossings++;
                if (!maskHas(laneMaskFor(v.edge, nextEdge), v.lane)) leftWrong++;
            }
            return original(v, g);
        };
        // How long each vehicle has been standing in a lane its next movement does not allow.
        const standing = new Map<Vehicle, number>();
        let longestWait = 0;
        let worstGap = Infinity;
        for (let i = 0; i < seconds * 10; i++) {
            sim.step();
            for (const lists of physics.occupancy.values()) {
                for (const occ of lists) {
                    for (let v = occ.first; v?.behind; v = v.behind) {
                        worstGap = Math.min(worstGap, v.progress - v.length - v.behind.progress);
                    }
                }
            }
            for (const v of physics.vehicles) {
                const wrong = inWrongLane(physics['allowedLanes'](v), v.lane) && v.speed < 0.5;
                if (wrong) {
                    const t = (standing.get(v) ?? 0) + 0.1;
                    standing.set(v, t);
                    longestWait = Math.max(longestWait, t);
                } else standing.delete(v);
            }
        }
        return { sim, physics, leftWrong, crossings, longestWait, worstGap, standing };
    }

    it('10 minutes, two junctions (one a light), mixed lanes and the Cape Town mix: no overlap, no gridlock, no vehicle leaves on a movement its lane does not allow, and no one waits for a lane for ever', () => {
        const r = watch(1, 600);
        console.log(
            `mixed network: ${r.physics.completedJourneys} journeys, ${r.physics.laneChangeCount} lane changes, ${r.crossings} multi-lane crossings, longest wait in a wrong lane ${r.longestWait.toFixed(1)} s`
        );
        expect(r.worstGap).toBeGreaterThan(0);
        expect(r.leftWrong).toBe(0);
        expect(r.crossings).toBeGreaterThan(100);
        expect(r.sim.getMetrics().gridlocked).toBe(false);
        expect(r.physics.completedJourneys).toBeGreaterThan(150);
        // Nobody waited long for a lane, and nobody is still waiting at the end.
        expect(r.longestWait).toBeLessThan(30);
        expect(r.standing.size).toBe(0);
        expect(r.physics.getVehiclesWaitingToEnter()).toBeLessThan(20);
    });

    it('under three times the traffic it still never lets a vehicle through in the wrong lane, and nobody waits for a lane for ever', () => {
        const r = watch(3, 600);
        console.log(
            `heavy network (x3): ${r.physics.completedJourneys} journeys, ${r.physics.laneChangeCount} lane changes, longest wait in a wrong lane ${r.longestWait.toFixed(1)} s, ${r.standing.size} still waiting`
        );
        expect(r.worstGap).toBeGreaterThan(0);
        expect(r.leftWrong).toBe(0);
        expect(r.longestWait).toBeLessThan(120);
    });

    it('is repeatable: the same seed gives the same run', () => {
        const run = (): number[] => {
            const sim = new Simulation(network(), { seed: 5, durationSeconds: 120 });
            sim.init();
            for (let i = 0; i < 1200; i++) sim.step();
            return [sim.physics.completedJourneys, sim.physics.laneChangeCount];
        };
        expect(run()).toEqual(run());
    });

    it('runs the Kenilworth example with its lanes and turn lanes', () => {
        const graph = new Graph();
        graph.fromJSON(
            readFileSync(
                new URL('../../examples/kenilworth-murray-road.json', import.meta.url),
                'utf8'
            )
        );
        for (const edge of graph.edges.values()) {
            if (edge.highway === 'primary' || edge.highway === 'secondary') edge.laneCount = 2;
        }
        const sim = new Simulation(graph, { seed: 3, durationSeconds: 300 });
        sim.init();
        for (let i = 0; i < 3000; i++) sim.step();
        for (const v of sim.physics.vehicles) expect(v.lane).toBeLessThan(v.edge.laneCount);
        expect(sim.getMetrics().gridlocked).toBe(false);
    });
});
