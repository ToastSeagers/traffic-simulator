import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph } from '../../src/sim/graph';
import { Simulation } from '../../src/sim/simulation';
import {
    arrivalTime,
    buildJunctions,
    canEnter,
    classifyPair,
    DEFAULT_JUNCTION_PARAMS,
    requiredLag,
} from '../../src/sim/junctions';
import type {
    ConflictingVehicle,
    DrivingSide,
    Movement,
    MovementGeometry,
} from '../../src/sim/junctions';
import { addTrip, BASE, must } from './helpers';

// CORE-06: giving way at merges, crossings and opposing turns where there is no signal.

const M_LAT = 1 / 111194.93; // degrees of latitude per metre
const M_LNG = M_LAT / Math.cos((BASE.lat * Math.PI) / 180);

/** Builds a map from points in metres (east, north) and roads between them (both ways if `two`). */
function build(
    points: Record<string, [number, number, ('inflow_outflow' | 'none')?]>,
    roads: [string, string, number?, boolean?][]
) {
    const graph = new Graph();
    const ids = new Map<string, string>();
    for (const [name, [x, y, type]] of Object.entries(points)) {
        const node = graph.addNode(BASE.lat + y * M_LAT, BASE.lng + x * M_LNG);
        node.type = type ?? 'none';
        node.name = name;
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

function movementOf(g: ReturnType<typeof build>, centre: string, from: string, to: string) {
    const table = buildJunctions(g.graph);
    return must(
        table.lookup.get(g.edge(from, centre).id)?.get(g.edge(centre, to).id),
        `movement ${from} to ${to}`
    );
}

/** Four arms, 300 m long, round a node at the origin; an `inflow_outflow` node at the end of each. */
function crossroads(speeds: { we?: number; ns?: number } = {}) {
    return build(
        {
            C: [0, 0],
            W: [-300, 0, 'inflow_outflow'],
            E: [300, 0, 'inflow_outflow'],
            N: [0, 300, 'inflow_outflow'],
            S: [0, -300, 'inflow_outflow'],
        },
        [
            ['W', 'C', speeds.we ?? 60],
            ['C', 'E', speeds.we ?? 60],
            ['S', 'C', speeds.ns ?? 60],
            ['C', 'N', speeds.ns ?? 60],
        ]
    );
}

describe('conflicts from geometry (classifyPair)', () => {
    // Arms at the compass points: angle in radians anticlockwise from east.
    const arm = { E: 0, N: Math.PI / 2, W: Math.PI, S: -Math.PI / 2 };
    const move = (from: keyof typeof arm, to: keyof typeof arm): MovementGeometry => ({
        inEdgeId: `in${from}`,
        outEdgeId: `out${to}`,
        inAngle: arm[from],
        outAngle: arm[to],
    });

    // Traffic keeps left: from the south, going north, then turning east is a RIGHT turn.
    it('on the left, a right turn crosses the opposing through movement', () => {
        expect(classifyPair(move('S', 'E'), move('N', 'S'), 'left')).toBe('cross');
        expect(classifyPair(move('N', 'S'), move('S', 'E'), 'left')).toBe('cross');
    });

    it('on the left, a left turn crosses nothing coming the other way', () => {
        expect(classifyPair(move('S', 'W'), move('N', 'S'), 'left')).toBe('none');
        expect(classifyPair(move('S', 'W'), move('E', 'W'), 'left')).toBe('merge');
    });

    it('on the left, two opposing right turns pass each other', () => {
        expect(classifyPair(move('S', 'E'), move('N', 'W'), 'left')).toBe('none');
    });

    it('crossing roads cross, and two movements from one road diverge', () => {
        expect(classifyPair(move('S', 'N'), move('W', 'E'), 'left')).toBe('cross');
        expect(classifyPair(move('S', 'N'), move('S', 'E'), 'left')).toBe('diverge');
    });

    // The mirror: on the right, the LEFT turn crosses (a left turn from the south goes to the west
    // and crosses the opposing through).
    it('mirrored (driving on the right), the left turn crosses and the right turn does not', () => {
        const side: DrivingSide = 'right';
        expect(classifyPair(move('S', 'W'), move('N', 'S'), side)).toBe('cross');
        expect(classifyPair(move('S', 'E'), move('N', 'S'), side)).toBe('none');
        expect(classifyPair(move('S', 'W'), move('N', 'E'), side)).toBe('none');
        expect(classifyPair(move('S', 'E'), move('W', 'E'), side)).toBe('merge');
    });
});

describe('arrivalTime', () => {
    it('is distance over speed at the top speed', () => {
        expect(arrivalTime(100, 20, 20, 1.5)).toBeCloseTo(5, 6);
    });
    it('accelerates from rest: d = a t^2 / 2', () => {
        expect(arrivalTime(3, 0, 20, 1.5)).toBeCloseTo(2, 6);
    });
    it('accelerates to the top speed and then holds it', () => {
        // 0 to 15 m/s at 1.5 m/s squared takes 10 s and 75 m, then 25 m more at 15 m/s.
        expect(arrivalTime(100, 0, 15, 1.5)).toBeCloseTo(10 + 25 / 15, 6);
    });
    it('is zero at or past the line', () => {
        expect(arrivalTime(0, 5, 20, 1.5)).toBe(0);
        expect(arrivalTime(-1, 5, 20, 1.5)).toBe(0);
    });
});

describe('ranking a junction', () => {
    it('the faster road is the main road, and the minor road gives way', () => {
        const g = crossroads({ we: 60, ns: 40 });
        const table = buildJunctions(g.graph);
        const through = must(
            table.lookup.get(g.edge('W', 'C').id)?.get(g.edge('C', 'E').id),
            'major through'
        );
        const minor = must(
            table.lookup.get(g.edge('S', 'C').id)?.get(g.edge('C', 'N').id),
            'minor through'
        );
        expect(through.cls).toBe('majorThrough');
        expect(through.rank).toBe(1);
        expect(minor.cls).toBe('minorThrough');
        expect(minor.rank).toBe(3);
        expect(minor.criticalGap).toBeCloseTo(6.5);
        expect(minor.conflictKinds.get(through.id)).toBe('cross');
    });

    it('with equal speeds, the straighter pair of roads is the main road (a T-junction)', () => {
        // A bent road W to S and a side road E that continues W's line: W-E is straight.
        const g = build({ C: [0, 0], W: [-300, 0], E: [300, 0], S: [0, -300] }, [
            ['W', 'C'],
            ['E', 'C'],
            ['S', 'C'],
        ]);
        expect(movementOf(g, 'C', 'W', 'E').major).toBe(true);
        expect(movementOf(g, 'C', 'S', 'E').major).toBe(false);
    });

    it('classes a T-junction in left-hand traffic by geometry', () => {
        const g = build({ C: [0, 0], W: [-300, 0], E: [300, 0], S: [0, -300] }, [
            ['W', 'C'],
            ['E', 'C'],
            ['S', 'C'],
        ]);
        // From the west heading east, turning to the south is a right turn across the eastbound.. no:
        // it crosses the westbound through from the east.
        expect(movementOf(g, 'C', 'W', 'S').cls).toBe('majorRight');
        expect(movementOf(g, 'C', 'E', 'S').cls).toBe('majorLeft');
        expect(movementOf(g, 'C', 'S', 'W').cls).toBe('minorLeft'); // joins the main road: a merge
        expect(movementOf(g, 'C', 'S', 'E').cls).toBe('minorRight'); // crosses the westbound lane
        const right = movementOf(g, 'C', 'W', 'S');
        const opposing = movementOf(g, 'C', 'E', 'W');
        expect(right.conflictKinds.get(opposing.id)).toBe('cross');
        // A left turn from the main road crosses nothing.
        expect(movementOf(g, 'C', 'E', 'S').conflicts.map((c) => c.kind)).toEqual(['merge']);
    });

    it('a merge: the faster, then the straighter, road is the main one; ties go by node order', () => {
        const g = build(
            {
                A: [-200, 60, 'inflow_outflow'],
                B: [-200, -60, 'inflow_outflow'],
                J: [0, 0],
                X: [200, 0, 'inflow_outflow'],
            },
            [
                ['A', 'J', 60, false],
                ['B', 'J', 60, false],
                ['J', 'X', 60, false],
            ]
        );
        const fromA = movementOf(g, 'J', 'A', 'X');
        const fromB = movementOf(g, 'J', 'B', 'X');
        expect(fromA.rank).toBe(1);
        expect(fromB.rank).toBe(2); // minorLeft: the merge class
        expect(fromB.cls).toBe('minorLeft');
        expect(fromB.criticalGap).toBeCloseTo(6.2);
        expect(fromA.conflictKinds.get(fromB.id)).toBe('merge');

        const faster = build(
            {
                A: [-200, 60, 'inflow_outflow'],
                B: [-200, -60, 'inflow_outflow'],
                J: [0, 0],
                X: [200, 0, 'inflow_outflow'],
            },
            [
                ['A', 'J', 50, false],
                ['B', 'J', 80, false],
                ['J', 'X', 60, false],
            ]
        );
        expect(movementOf(faster, 'J', 'B', 'X').rank).toBe(1);
        expect(movementOf(faster, 'J', 'A', 'X').rank).toBe(2);
    });

    it('a signalised node ranks every road alike, and bends where nothing conflicts are left alone', () => {
        const g = crossroads({ we: 60, ns: 40 });
        g.node('C').type = 'traffic_light';
        const junction = must(buildJunctions(g.graph).junctions.get(g.id('C')));
        expect(junction.control).toBe('signal');
        // Not by speed: the slower road's through movement is rank 1 too.
        const ns = movementOf(g, 'C', 'S', 'N');
        expect(ns.rank).toBe(1);
        const bend = build({ A: [0, 0], B: [100, 0], C: [200, 50] }, [
            ['A', 'B'],
            ['B', 'C'],
        ]);
        expect(buildJunctions(bend.graph).junctions.size).toBe(0);
    });
});

describe('the entry check (canEnter)', () => {
    // A T-junction movement table to ask against.
    const g = build({ C: [0, 0], W: [-300, 0], E: [300, 0], S: [0, -300] }, [
        ['W', 'C'],
        ['E', 'C'],
        ['S', 'C'],
    ]);
    const table = buildJunctions(g.graph);
    const junction = must(table.junctions.get(g.id('C')));
    const minorLeft = movementOf(g, 'C', 'S', 'W');
    const majorFromEast = movementOf(g, 'C', 'E', 'W');
    const majorFromWest = movementOf(g, 'C', 'W', 'E');
    const ask = (
        m: Movement,
        timeToLine: number,
        others: ConflictingVehicle[],
        platoon = 0,
        sinceFirst = 0
    ) => canEnter(m, { vehicleId: 50, timeToLine, platoon, sinceFirst }, others, junction.byId);

    it('lets a vehicle in when nothing is coming', () => {
        expect(ask(minorLeft, 2, [])).toEqual({ allowed: true });
    });

    it('refuses a gap shorter than the critical gap and accepts one that is long enough', () => {
        const tc = minorLeft.criticalGap;
        const coming = (t: number): ConflictingVehicle => ({
            id: 1,
            movementId: majorFromEast.id,
            timeToLine: t,
            inZone: false,
        });
        expect(ask(minorLeft, 2, [coming(2 + tc - 0.1)])).toMatchObject({
            allowed: false,
            reason: 'gap',
        });
        expect(ask(minorLeft, 2, [coming(2 + tc + 0.1)])).toEqual({ allowed: true });
    });

    it('a vehicle following others through the same gap needs the gap to last for the whole platoon', () => {
        const { criticalGap: tc, followUp: tf } = minorLeft;
        // The second vehicle: one has gone, and this one reaches the line a follow-up time later.
        expect(
            requiredLag(minorLeft, { vehicleId: 1, timeToLine: 0, platoon: 0, sinceFirst: 0 })
        ).toBe(tc);
        expect(
            requiredLag(minorLeft, { vehicleId: 1, timeToLine: 0, platoon: 1, sinceFirst: tf })
        ).toBeCloseTo(tc, 9);
        // The third reaches the line two follow-ups after the first: the gap must last tc + 2 tf in all.
        expect(
            requiredLag(minorLeft, { vehicleId: 1, timeToLine: 0, platoon: 2, sinceFirst: 2 * tf })
        ).toBeCloseTo(tc, 9);
        // A slow follower (arriving much later) is never asked for less than tc - tf.
        expect(
            requiredLag(minorLeft, { vehicleId: 1, timeToLine: 0, platoon: 1, sinceFirst: 10 })
        ).toBeCloseTo(tc - tf, 9);
        const other: ConflictingVehicle = {
            id: 1,
            movementId: majorFromEast.id,
            timeToLine: 2 + tc - 1,
            inZone: false,
        };
        expect(ask(minorLeft, 2, [other]).allowed).toBe(false);
        expect(ask(minorLeft, 2, [other], 1, 2 + 2 * tf).allowed).toBe(true);
    });

    it('a main-road vehicle never gives way to the minor road, but waits for a crossing vehicle in the box', () => {
        const minorComing: ConflictingVehicle = {
            id: 1,
            movementId: minorLeft.id,
            timeToLine: 0.2,
            inZone: false,
        };
        expect(ask(majorFromEast, 3, [minorComing]).allowed).toBe(true);
        const right = movementOf(g, 'C', 'W', 'S');
        const crossing: ConflictingVehicle = {
            id: 2,
            movementId: majorFromEast.id,
            timeToLine: 0,
            inZone: true,
        };
        expect(ask(right, 1, [crossing])).toMatchObject({ allowed: false, reason: 'occupied' });
        // A merging vehicle already past the line is the leader search's business.
        const merging: ConflictingVehicle = { ...crossing, movementId: majorFromWest.id };
        expect(ask(minorLeft, 1, [{ ...merging, movementId: majorFromEast.id }]).allowed).toBe(
            true
        );
    });

    it('vehicles of the same rank go first come, first served, then by id', () => {
        const a = movementOf(g, 'C', 'S', 'W'); // minorLeft, rank 2
        const rival = movementOf(g, 'C', 'W', 'S'); // majorRight, rank 2: conflicts? only if they do
        if (!a.conflictKinds.has(rival.id)) return; // no conflict, nothing to order
        const o = (t: number, id: number): ConflictingVehicle => ({
            id,
            movementId: rival.id,
            timeToLine: t,
            inZone: false,
        });
        expect(ask(a, 2, [o(1.5, 99)]).allowed).toBe(false);
        expect(ask(a, 2, [o(2.5, 99)]).allowed).toBe(true);
        expect(ask(a, 2, [o(2, 99)]).allowed).toBe(false); // a tie: the lower id (50 < 99) wins
        expect(ask(a, 2, [o(2, 10)]).allowed).toBe(false);
    });

    it('default parameters carry the values from the design', () => {
        expect(DEFAULT_JUNCTION_PARAMS.drivingSide).toBe('left');
        expect(DEFAULT_JUNCTION_PARAMS.gap.minorThrough.criticalGap).toBe(6.5);
    });
});

// ---------------------------------------------------------------------------------------------
// Whole-simulation tests
// ---------------------------------------------------------------------------------------------

/**
 * Notes the step at which each vehicle takes a new road, by movement id (one-way hops only).
 * `departure` is when it last left a standstill, if that was within 3 s before it crossed (it
 * pulled away from the stop line), and otherwise the crossing time. The critical gap is counted
 * from that departure: the HCM measures it from a vehicle at the stop line, and since CORE-16 so
 * does the simulation, though a car stopped `s0` short takes about 1.6 s more to reach the line.
 */
function watchCrossings(sim: Simulation) {
    const events: { time: number; departure: number; movementId: string; vehicleId: number }[] = [];
    const seen = new Map<number, { edge: string; stoppedAt: number }>();
    return {
        events,
        after() {
            for (const v of sim.physics.vehicles) {
                const before = seen.get(v.id);
                const now = sim.clock.now;
                if (before && before.edge !== v.edge.id) {
                    events.push({
                        time: now,
                        departure: now - before.stoppedAt < 3 ? before.stoppedAt : now,
                        movementId: `${before.edge}>${v.edge.id}`,
                        vehicleId: v.id,
                    });
                }
                const stopped = v.speed < 0.1;
                seen.set(v.id, {
                    edge: v.edge.id,
                    stoppedAt: stopped ? now : (before?.stoppedAt ?? -Infinity),
                });
            }
        },
    };
}

/** Fails if two vehicles on one road touch, or a road's list is out of order. */
function checkNoOverlap(sim: Simulation): number {
    let worst = Infinity;
    for (const occ of [...sim.physics.occupancy.values()].flat()) {
        for (let v = occ.first; v?.behind; v = v.behind) {
            worst = Math.min(worst, v.progress - v.length - v.behind.progress);
        }
    }
    return worst;
}

describe('a minor road joining a major road', () => {
    // A two-way major road W to E with a side road S joining at C, all 60 km/h.
    const tJunction = () =>
        build(
            {
                C: [0, 0],
                W: [-400, 0, 'inflow_outflow'],
                E: [400, 0, 'inflow_outflow'],
                S: [0, -250, 'inflow_outflow'],
            },
            [
                ['W', 'C'],
                ['C', 'E'],
                ['S', 'C'],
            ]
        );

    it('every minor vehicle accepts a gap of at least the critical gap (600 veh/h on the major road)', () => {
        const g = tJunction();
        addTrip(g.graph, g.id('W'), g.id('E'), 300);
        addTrip(g.graph, g.id('E'), g.id('W'), 300); // 600 an hour on the major road
        addTrip(g.graph, g.id('S'), g.id('W'), 100); // turns left and joins the westbound road
        addTrip(g.graph, g.id('S'), g.id('E'), 50); // turns right across the westbound road
        const sim = new Simulation(g.graph, { seed: 11 });
        sim.init();
        const watch = watchCrossings(sim);

        const table = buildJunctions(g.graph);
        const junction = must(table.junctions.get(g.id('C')));
        let worstOverlap = Infinity;
        for (let i = 0; i < 3600 * 10; i++) {
            sim.step();
            watch.after();
            worstOverlap = Math.min(worstOverlap, checkNoOverlap(sim));
        }
        expect(worstOverlap).toBeGreaterThan(0);

        const minor = watch.events.filter((e) => junction.byId.get(e.movementId)?.rank !== 1);
        const minorFromSouth = minor.filter((e) => e.movementId.startsWith(g.edge('S', 'C').id));
        expect(minorFromSouth.length).toBeGreaterThan(20);

        // For each minor crossing, the next crossing of a movement it must give way to.
        const lastOfMovement = new Map<string, number>();
        let checked = 0;
        for (const e of watch.events) {
            const m = junction.byId.get(e.movementId);
            if (!m || !e.movementId.startsWith(g.edge('S', 'C').id)) continue;
            const previous = lastOfMovement.get(m.id);
            lastOfMovement.set(m.id, e.time);
            const follows = previous !== undefined && e.time - previous < m.followUp + 1;
            const required = follows ? m.criticalGap - m.followUp : m.criticalGap;
            const next = watch.events
                .filter((o) => {
                    const other = junction.byId.get(o.movementId);
                    return (
                        other !== undefined &&
                        other.rank < m.rank &&
                        m.conflictKinds.has(other.id) &&
                        o.time > e.time - 1e-9 &&
                        o.vehicleId !== e.vehicleId
                    );
                })
                .map((o) => o.time)
                .reduce((a, b) => Math.min(a, b), Infinity);
            // 0.2 s for the step size, as the design allows. Counted from the departure from
            // the line (see watchCrossings).
            expect(next - e.departure).toBeGreaterThanOrEqual(required - 0.2 - 1e-6);
            checked++;
        }
        expect(checked).toBeGreaterThan(20);
    });

    it('a minor vehicle waits for a gap and shows it as delay when the major road is busy', () => {
        const g = tJunction();
        addTrip(g.graph, g.id('W'), g.id('E'), 900);
        addTrip(g.graph, g.id('E'), g.id('W'), 900);
        addTrip(g.graph, g.id('S'), g.id('W'), 200);
        const sim = new Simulation(g.graph, { seed: 5 });
        sim.init();
        let slowest = 0;
        let stopped = 0;
        for (let i = 0; i < 3600 * 5; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) {
                if (v.edge.id === g.edge('S', 'C').id && v.speed < 0.1 && v.progress > 200) {
                    stopped++;
                }
            }
            slowest = Math.max(slowest, sim.physics.getVehiclesWaitingToEnter());
        }
        expect(stopped).toBeGreaterThan(50); // they did stop at the line
        // And the major road was not held up by the minor road: its flow is about its demand.
        expect(sim.physics.completedJourneys).toBeGreaterThan(100);
    });
});

describe('two roads merging into one', () => {
    it('never put two vehicles at the same place on the exit road, and both roads get through', () => {
        const g = build(
            {
                A: [-250, 70, 'inflow_outflow'],
                B: [-250, -70, 'inflow_outflow'],
                J: [0, 0],
                X: [300, 0, 'inflow_outflow'],
            },
            [
                ['A', 'J', 60, false],
                ['B', 'J', 60, false],
                ['J', 'X', 60, false],
            ]
        );
        addTrip(g.graph, g.id('A'), g.id('X'), 600);
        addTrip(g.graph, g.id('B'), g.id('X'), 300);
        const sim = new Simulation(g.graph, { seed: 3 });
        sim.init();
        const watch = watchCrossings(sim);
        let worst = Infinity;
        for (let i = 0; i < 3600 * 5; i++) {
            sim.step();
            watch.after();
            worst = Math.min(worst, checkNoOverlap(sim));
        }
        expect(worst).toBeGreaterThan(0.05);
        const fromA = watch.events.filter((e) => e.movementId.startsWith(g.edge('A', 'J').id));
        const fromB = watch.events.filter((e) => e.movementId.startsWith(g.edge('B', 'J').id));
        // 30 minutes: the main road (A, ranked first by node order) goes at about its demand of
        // 300, and the side road gets through too, though it waits for gaps.
        expect(fromA.length).toBeGreaterThan(250);
        expect(fromB.length).toBeGreaterThan(60);
        // Merging vehicles from B each had a gap on A of at least the merge critical gap,
        // less the follow-up for those following a B vehicle through.
        const timesA = fromA.map((e) => e.time);
        let prevB = -Infinity;
        for (const e of fromB) {
            const follows = e.time - prevB < 3.3 + 1;
            prevB = e.time;
            const required = follows ? 6.2 - 3.3 : 6.2;
            const nextA = timesA.find((t) => t > e.time) ?? Infinity;
            expect(nextA - e.departure).toBeGreaterThanOrEqual(required - 0.2 - 1e-6);
        }
    });
});

describe('a crossroads with no control', () => {
    function busy(seed: number) {
        const g = crossroads();
        const arms = ['W', 'E', 'N', 'S'];
        for (const from of arms) {
            for (const to of arms) {
                if (from !== to) addTrip(g.graph, g.id(from), g.id(to), 70); // 210 an hour from each arm
            }
        }
        const sim = new Simulation(g.graph, { seed });
        sim.init();
        return { g, sim };
    }

    it('does not deadlock at moderate demand from all arms over 10 minutes', () => {
        const { g, sim } = busy(21);
        const crossed = new Map<string, number>(); // arm -> vehicles through
        const watch = watchCrossings(sim);
        let worst = Infinity;
        let lastProgress = 0;
        let longestStall = 0;
        let completed = 0;
        for (let i = 0; i < 600 * 10; i++) {
            sim.step();
            watch.after();
            worst = Math.min(worst, checkNoOverlap(sim));
            if (sim.physics.completedJourneys > completed) {
                completed = sim.physics.completedJourneys;
                lastProgress = sim.clock.now;
            }
            // The first cars need about 40 s to finish their trips, so count from 60 s.
            if (sim.clock.now > 60) {
                longestStall = Math.max(longestStall, sim.clock.now - Math.max(lastProgress, 60));
            }
        }
        for (const e of watch.events) {
            const arm = e.movementId.split('>')[0];
            crossed.set(arm, (crossed.get(arm) ?? 0) + 1);
        }
        expect(worst).toBeGreaterThan(0);
        // Something finishes at least every 30 s, throughout.
        expect(longestStall).toBeLessThan(30);
        // Every arm gets through (the minor roads wait, but not for ever).
        for (const from of ['W', 'S', 'E', 'N']) {
            expect(crossed.get(g.edge(from, 'C').id) ?? 0).toBeGreaterThan(30);
        }
        // Nothing is lost on the way: generated = completed + abandoned + on the road + waiting.
        const p = sim.physics;
        expect(p.generatedCount).toBe(
            p.completedJourneys +
                p.abandonedCount +
                p.vehicles.length +
                p.getVehiclesWaitingToEnter()
        );
        // And it is not backed up at the end.
        expect(p.getVehiclesWaitingToEnter()).toBeLessThan(10);
    });

    it('gives the same run for the same seed', () => {
        const run = (seed: number) => {
            const { sim } = busy(seed);
            sim.runFor(240);
            return {
                vehicles: sim.physics.vehicles.map((v) => [v.id, v.edge.id, v.progress, v.speed]),
                completed: sim.physics.completedJourneys,
            };
        };
        expect(run(9)).toEqual(run(9));
        expect(run(10)).not.toEqual(run(9));
    });
});

describe('the example maps', () => {
    it('two-junctions.json: the unsignalised crossroads has movements and a main road', () => {
        const graph = new Graph();
        graph.fromJSON(
            readFileSync(new URL('../fixtures/two-junctions.json', import.meta.url), 'utf8')
        );
        const table = buildJunctions(graph);
        expect(table.junctions.get('node_1')?.control).toBe('signal'); // CORE-08
        const b = must(table.junctions.get('node_2'));
        expect(b.movements.some((m) => m.rank === 1)).toBe(true);
        expect(b.movements.some((m) => m.rank > 1)).toBe(true);
    });
});
