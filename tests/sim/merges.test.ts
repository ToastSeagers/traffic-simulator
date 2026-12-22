import { describe, expect, it } from 'vitest';
import { cachedEdgeLength } from '../../src/sim/geometry';
import { Graph } from '../../src/sim/graph';
import type { Edge } from '../../src/sim/graph';
import { buildJunctions } from '../../src/sim/junctions';
import { laneMaskFor } from '../../src/sim/laneConnections';
import { laneSpan, lanesInto } from '../../src/sim/lanes';
import { buildMerges, mergeOrder, mergeProblem, roadsBeforeJoints } from '../../src/sim/merges';
import { diffAgainstBase } from '../../src/sim/scenario';
import { Simulation } from '../../src/sim/simulation';
import type { PhysicsEngine } from '../../src/sim/physics';
import type { GraphJSON } from '../../src/sim/types';
import { CAPE_TOWN_TYPICAL_MIX } from '../../src/sim/vehicleTypes';
import { markMerges } from '../../src/osm';
import { makeGraph, must } from './helpers';
import { measureFlows, mergeMap } from './mergeMaps';

// Freeway merges and weaves (ADV-09; design docs/design/merges.md, section 9 lists these tests).

const M_LAT = 1 / 111194.93; // degrees of latitude per metre

/**
 * A straight road north: `lanesA` lanes for 400 m, then `lanesB` lanes for 1 km, at 80 km/h. With
 * `kerbDrop` the lanes that end are on the kerb side.
 */
function plainRoad(lanesA: number, lanesB: number, kerbDrop = false) {
    const made = makeGraph({
        nodes: [
            [0, 0],
            [0, 400 * M_LAT],
            [0, 1000 * M_LAT],
            [0, 1400 * M_LAT],
        ],
        edges: [
            [0, 1, 80],
            [1, 2, 80],
            [2, 3, 80],
        ],
        types: { 0: 'inflow_outflow', 3: 'inflow_outflow' },
    });
    must(made.edges[0]).laneCount = lanesA;
    must(made.edges[1]).laneCount = lanesB;
    must(made.edges[2]).laneCount = lanesB;
    if (kerbDrop) must(made.edges[0]).laneDrop = 'kerb';
    return { ...made, from: must(made.nodes[0]), to: must(made.nodes[3]) };
}

/** The saturated flow of a plain road: what the model's own lanes carry, for comparison. */
function plainCapacity(lanesA: number, lanesB: number, seed = 1): number {
    const road = plainRoad(lanesA, lanesB);
    return measureFlows(road, [{ from: road.from, to: road.to, vehPerHour: 8000 }], {
        seed,
        seconds: 600,
    }).total;
}

/** Every lane's list in order, bumper to bumper: the worst gap (negative means an overlap). */
function worstGap(physics: PhysicsEngine): number {
    let worst = Infinity;
    for (const lanes of physics.occupancy.values())
        for (const occ of lanes)
            for (let v = occ.first; v?.behind; v = v.behind)
                worst = Math.min(worst, v.progress - v.length - v.behind.progress);
    return worst;
}

describe('merges: the layout', () => {
    it('lays the roads in side by side, kerb side first, and only when the junction is marked', () => {
        const m = mergeMap({ kerbLanes: 2, mainLanes: 2, outLanes: 4, marked: true });
        expect(mergeOrder([m.main, m.kerb], m.out).map((e) => e.id)).toEqual([
            m.kerb.id,
            m.main.id,
        ]);
        // Driving on the right mirrors it.
        expect(mergeOrder([m.main, m.kerb], m.out, 'right').map((e) => e.id)).toEqual([
            m.main.id,
            m.kerb.id,
        ]);
        const table = buildMerges(m.graph);
        expect(table.joins.get(m.kerb.id)).toMatchObject({ offset: 0, total: 4 });
        expect(table.joins.get(m.main.id)).toMatchObject({ offset: 2, total: 4 });
        expect(table.weave.has(m.out.id)).toBe(true);
        // Nobody gives way at a merge: it has no junction entry.
        expect(buildJunctions(m.graph).junctions.has(m.nodes[2]?.id ?? '')).toBe(false);

        const unmarked = mergeMap({ kerbLanes: 2, mainLanes: 2, outLanes: 4, marked: false });
        expect(buildMerges(unmarked.graph).joins.size).toBe(0);
        expect(buildJunctions(unmarked.graph).junctions.has(unmarked.nodes[2]?.id ?? '')).toBe(
            true
        );
    });

    it('says why a marked junction is not a merge', () => {
        const m = mergeMap({ kerbLanes: 1, mainLanes: 1, outLanes: 2, marked: true });
        const node = must(m.nodes[2]);
        expect(mergeProblem(m.graph, node)).toBeNull();
        node.type = 'traffic_light';
        expect(mergeProblem(m.graph, node)).toMatch(/no light/);
        const road = plainRoad(1, 1);
        const mid = must(road.nodes[1]);
        mid.merge = true;
        expect(mergeProblem(road.graph, mid)).toMatch(/two or more roads/);
        expect(buildMerges(road.graph).joins.size).toBe(0);
    });

    it('maps lanes across: side by side, a zip at the seam when lanes run out, a kerb-side drop and a block at a split', () => {
        // 2 + 2 into 4: each lane has its own place; the last spreads over any spare lanes.
        expect(laneSpan(1, 2, 4, { offset: 0, total: 4 })).toEqual([1, 1]);
        expect(laneSpan(1, 2, 4, { offset: 2, total: 4 })).toEqual([3, 3]);
        expect(laneSpan(1, 2, 4, { offset: 1, total: 3 })).toEqual([2, 3]);
        // 2 + 2 into 3: the kerb road keeps its lanes, the other shifts down one, so the two
        // lanes either side of the seam take turns in lane 1.
        expect(laneSpan(1, 2, 3, { offset: 0, total: 4 })).toEqual([1, 1]);
        expect(laneSpan(0, 2, 3, { offset: 2, total: 4 })).toEqual([1, 1]);
        expect(laneSpan(1, 2, 3, { offset: 2, total: 4 })).toEqual([2, 2]);
        // A kerb-side lane drop (an acceleration lane): 3 into 2, lanes 0 and 1 share lane 0.
        expect(laneSpan(0, 3, 2, undefined, true)).toEqual([0, 0]);
        expect(laneSpan(1, 3, 2, undefined, true)).toEqual([0, 0]);
        expect(laneSpan(2, 3, 2, undefined, true)).toEqual([1, 1]);
        // Without the setting a drop is on the centre side, as before.
        expect(laneSpan(2, 3, 2)).toEqual(lanesInto(2, 3, 2));
        // At a split, lanes 2 and 3 of four serve a two-lane exit side by side.
        expect(laneSpan(2, 4, 2, undefined, false, { from: 2, size: 2 })).toEqual(
            lanesInto(0, 2, 2)
        );
        expect(laneSpan(3, 4, 2, undefined, false, { from: 2, size: 2 })).toEqual(
            lanesInto(1, 2, 2)
        );
    });
});

describe('merges: unchanged maps', () => {
    it('a merge setting on a junction that is not a merge changes nothing', () => {
        const run = (mark: boolean) => {
            const road = plainRoad(2, 2);
            if (mark) must(road.nodes[1]).merge = true;
            road.graph.setDemand([{ from: road.from.id, to: road.to.id, vehPerHour: 2400 }]);
            const sim = new Simulation(road.graph, { seed: 7 });
            sim.init();
            sim.runFor(180);
            return sim.physics.vehicles.map((v) => `${v.id}:${v.edge.id}:${v.lane}:${v.progress}`);
        };
        expect(run(true)).toEqual(run(false));
    });
});

describe('merges: capacity', () => {
    it('unmarked, the kerb road gives way and is starved; marked, both roads are served', () => {
        const trips = (m: ReturnType<typeof mergeMap>) => [
            { from: m.kerbStart, to: must(m.exits[0]), vehPerHour: 1500 },
            { from: m.mainStart, to: must(m.exits[0]), vehPerHour: 1500 },
        ];
        const before = mergeMap({ kerbLanes: 2, mainLanes: 2, outLanes: 4, marked: false });
        const after = mergeMap({ kerbLanes: 2, mainLanes: 2, outLanes: 4, marked: true });
        const b = measureFlows(before, trips(before), { seed: 1, seconds: 600 });
        const a = measureFlows(after, trips(after), { seed: 1, seconds: 600 });
        expect(b.byRoad.get(before.kerb.id) ?? 0).toBeLessThan(500);
        expect(a.byRoad.get(after.kerb.id) ?? 0).toBeGreaterThan(1500 * 0.9);
        expect(a.byRoad.get(after.main.id) ?? 0).toBeGreaterThan(1500 * 0.9);
    });

    it('2 + 2 lanes into 4, saturated: carries what a plain four-lane road carries, half from each road', () => {
        const m = mergeMap({ kerbLanes: 2, mainLanes: 2, outLanes: 4, marked: true });
        const r = measureFlows(
            m,
            [
                { from: m.kerbStart, to: must(m.exits[0]), vehPerHour: 4000 },
                { from: m.mainStart, to: must(m.exits[0]), vehPerHour: 4000 },
            ],
            { seed: 1, seconds: 600 }
        );
        const plain = plainCapacity(4, 4);
        expect(r.total).toBeGreaterThan(plain * 0.9);
        const share = (r.byRoad.get(m.kerb.id) ?? 0) / r.total;
        expect(share).toBeGreaterThan(0.4);
        expect(share).toBeLessThan(0.6);
    });

    it('2 + 2 lanes into 3, saturated: the roads take turns at the seam and carry what a plain 4-into-3 lane drop carries', () => {
        const m = mergeMap({ kerbLanes: 2, mainLanes: 2, outLanes: 3, marked: true });
        const r = measureFlows(
            m,
            [
                { from: m.kerbStart, to: must(m.exits[0]), vehPerHour: 4000 },
                { from: m.mainStart, to: must(m.exits[0]), vehPerHour: 4000 },
            ],
            { seed: 1, seconds: 600 }
        );
        const share = (r.byRoad.get(m.kerb.id) ?? 0) / r.total;
        expect(share).toBeGreaterThan(0.4);
        expect(share).toBeLessThan(0.6);
        const drop = plainCapacity(4, 3);
        expect(r.total).toBeGreaterThan(drop * 0.9);
        // The seam is a zip, like a 4-to-3 lane drop at saturation, and costs about as much (design
        // section 10: about 11 to 14% below three lanes, against a published drop of about 10%).
        expect(r.total).toBeLessThan(plainCapacity(3, 3) * 1.05);
    });

    it('an on-ramp with an acceleration lane: the ramp joins instead of waiting for a 6 s gap', () => {
        const build = (marked: boolean) =>
            mergeMap({
                kerbLanes: 1,
                mainLanes: 2,
                outLanes: 3,
                outLength: 250,
                endLanes: 2,
                kerbDrop: true,
                marked,
            });
        const trips = (m: ReturnType<typeof mergeMap>) => [
            { from: m.kerbStart, to: must(m.exits[0]), vehPerHour: 800 },
            { from: m.mainStart, to: must(m.exits[0]), vehPerHour: 2600 },
        ];
        const before = build(false);
        const after = build(true);
        const b = measureFlows(before, trips(before), { seed: 1, seconds: 600 });
        const a = measureFlows(after, trips(after), { seed: 1, seconds: 600 });
        expect(b.byRoad.get(before.kerb.id) ?? 0).toBeLessThan(400);
        expect(a.byRoad.get(after.kerb.id) ?? 0).toBeGreaterThan(800 * 0.85);
        expect(a.byRoad.get(after.main.id) ?? 0).toBeGreaterThan(2600 * 0.9);
    });
});

describe('lane drops (ADV-10)', () => {
    it('lists every road with two or more lanes, with the roads into it but not the way back (BUG-31)', () => {
        // ADV-10 listed only the roads that start where lanes end or roads merge; the same cut-in
        // happens at every joint, so BUG-31 lists every road a vehicle can change lane on.
        const plain = plainRoad(3, 3);
        const before = roadsBeforeJoints(plain.graph);
        expect([...before.keys()]).toEqual([must(plain.edges[1]).id, must(plain.edges[2]).id]);
        expect(before.get(must(plain.edges[1]).id)).toEqual([plain.edges[0]]);
        const m = mergeMap({ kerbLanes: 2, mainLanes: 2, outLanes: 4, marked: false });
        expect(roadsBeforeJoints(m.graph).get(m.out.id)).toHaveLength(2);
        // One lane: nobody changes lane on it, so it is left out.
        expect(roadsBeforeJoints(plainRoad(1, 1).graph).size).toBe(0);
        // A two-way road: the way back is not a road before (a U-turn is aside).
        const twoWay = makeGraph({
            nodes: [
                [0, 0],
                [0, 300 * M_LAT],
                [0, 600 * M_LAT],
            ],
            edges: [
                [0, 1, 60],
                [1, 2, 60],
                [2, 1, 60],
                [1, 0, 60],
            ],
        });
        const [ab, bc, cb, ba] = twoWay.edges.map((e) => must(e));
        bc.pairedEdgeId = cb.id;
        cb.pairedEdgeId = bc.id;
        ab.pairedEdgeId = ba.id;
        ba.pairedEdgeId = ab.id;
        for (const e of twoWay.edges) e.laneCount = 2;
        const twoWayBefore = roadsBeforeJoints(twoWay.graph);
        expect(twoWayBefore.get(bc.id)).toEqual([ab]);
        expect(twoWayBefore.get(ba.id)).toEqual([cb]);
    });

    it('below capacity, most vehicles leave a lane that ends well before the end of it', () => {
        const road = plainRoad(4, 3);
        const e0 = must(road.edges[0]);
        const last = new Map<number, number>(); // vehicle id: lane on the road before the drop
        let early = 0;
        let late = 0;
        measureFlows(road, [{ from: road.from, to: road.to, vehPerHour: 2500 }], {
            seed: 1,
            warmup: 120,
            seconds: 900,
            onStep: (sim) => {
                for (const v of sim.physics.vehicles) {
                    const was = last.get(v.id);
                    if (v.edge === e0) {
                        if (was === 3 && v.lane !== 3) {
                            if (cachedEdgeLength(e0) - v.progress > 50) early++;
                            else late++;
                        }
                        last.set(v.id, v.lane);
                    } else if (was === 3) {
                        late++; // went through the end of the lane in it, by the zip
                        last.delete(v.id);
                    } else {
                        last.delete(v.id);
                    }
                }
            },
        });
        // Before ADV-10 a centre-side lane drop was not a reason to change lane at all and about
        // 60% left the lane early by chance (about 80% now); at 3,500 veh/h it was 35% (now 59%):
        // when the lane beside is busy, the rest zip at the end, as drivers do.
        expect(early + late).toBeGreaterThan(50);
        expect(early / (early + late)).toBeGreaterThan(0.75);
    });

    it('4 lanes into 3, saturated, centre side and kerb side: within about 15% of a plain three-lane road, and nobody overlaps', () => {
        // Published: queue discharge at a freeway bottleneck can be about 10% below the flow
        // before the queue formed (Cassidy and Bertini 1999), and from a few per cent to about 15%
        // in other studies. Before ADV-10 the centre-side drop carried 18% less than three lanes,
        // and the kerb-side drop overlapped by up to 19 m. The limit was 12% until BUG-31: that
        // removed the cut-ins at the joints of the plain road, which now carries what its spawn
        // point feeds (about 1,875 veh/h a lane, up 4.6%), while the drop, which ADV-10 had already
        // checked at its joint, did not move (seed 1: 4,878 against 5,640, 13.5% less; 10 seeds:
        // 14.5%). ADV-12 traced the zip and left it, and this limit, alone: a real 4 to 3 drop with
        // a queue at the same speed discharges about 13% below capacity (Yuan 2016, table 3.1).
        // Design merges.md section 10.
        const plain = plainCapacity(3, 3);
        for (const kerbDrop of [false, true]) {
            const road = plainRoad(4, 3, kerbDrop);
            let worst = Infinity;
            const r = measureFlows(road, [{ from: road.from, to: road.to, vehPerHour: 8000 }], {
                seed: 1,
                seconds: 600,
                onStep: (sim) => {
                    worst = Math.min(worst, worstGap(sim.physics));
                },
            });
            expect(r.total).toBeGreaterThan(plain * 0.84);
            expect(r.total).toBeLessThan(plain * 1.05);
            expect(worst).toBeGreaterThan(0);
        }
    });
});

describe('merges: a weave', () => {
    /** Every crossing of the split's line made from a lane not painted for the exit. */
    function countWrongLanes(split: Edge) {
        const last = new Map<number, number>();
        let wrong = 0;
        return {
            step: (sim: Simulation) => {
                for (const v of sim.physics.vehicles) {
                    if (v.edge === split) last.set(v.id, v.lane);
                    else if (last.has(v.id)) {
                        const lane = must(last.get(v.id));
                        if (((laneMaskFor(split, v.edge) >> lane) & 1) === 0) wrong++;
                        last.delete(v.id);
                    }
                }
            },
            wrong: () => wrong,
        };
    }

    // ADV-13. Before it both exits (19 and 0 degrees) counted as "through" and nobody had to weave;
    // with only the lanes enforced, most of these runs locked up. Design section 13 has 10 seeds.
    it.each([
        [2000, 'cars', 1],
        [4000, 'cars', 2],
        [6000, 'cars', 1],
        [6000, 'cars', 2],
        // These two locked up for good behind a 22 m truck at the line, until vehicles stopped
        // beside it drove on.
        [4000, 'mix', 6],
        [6000, 'mix', 9],
    ] as const)(
        'a 600 m four-lane weave with half the traffic crossing, %i veh/h, %s, seed %i: flows, from the painted lanes, with no overlap',
        (offered, traffic, seed) => {
            const m = mergeMap({
                kerbLanes: 2,
                mainLanes: 2,
                outLanes: 4,
                marked: true,
                split: { leftLanes: 2 },
                outLength: 600,
            });
            // A motorway: taxis do not stop on it.
            for (const e of m.graph.edges.values()) e.highway = 'motorway';
            const mix = traffic === 'mix' ? { mix: { ...CAPE_TOWN_TYPICAL_MIX } } : {};
            const [left, through] = [must(m.exits[0]), must(m.exits[1])];
            const lanes = countWrongLanes(m.out);
            let worst = Infinity;
            const r = measureFlows(
                m,
                [m.kerbStart, m.mainStart].flatMap((from) =>
                    [left, through].map((to) => ({ from, to, vehPerHour: offered / 4, ...mix }))
                ),
                {
                    seed,
                    seconds: 600,
                    onStep: (sim) => {
                        lanes.step(sim);
                        worst = Math.min(worst, worstGap(sim.physics));
                    },
                }
            );
            expect(lanes.wrong()).toBe(0);
            expect(worst).toBeGreaterThan(0);
            // HCM weaving capacity for two weaving lanes, 2,400 / VR with VR = 0.5: 4,800.
            // The mix's 8% trucks and buses count as two cars each.
            const capacity = traffic === 'mix' ? 4800 / 1.08 : 4800;
            expect(r.total).toBeGreaterThan(Math.min(offered * 0.9, capacity * 0.85));
            expect(r.total).toBeLessThan(capacity * 1.15);
            expect(r.byTrip.size).toBe(4);
            for (const flow of r.byTrip.values()) {
                expect(flow / r.total).toBeGreaterThan(0.18);
                expect(flow / r.total).toBeLessThan(0.32);
            }
        }
    );

    it('a painted shallow split with no merge before it and a short last road: cars sort themselves out in time', () => {
        const road = makeGraph({
            nodes: [
                [0, 0],
                [0, 400 * M_LAT],
                [0, 800 * M_LAT],
                [0, 850 * M_LAT],
                [-170 * M_LAT, 1250 * M_LAT],
                [0, 1250 * M_LAT],
            ],
            edges: [
                [0, 1, 80],
                [1, 2, 80],
                [2, 3, 80],
                [3, 4, 80],
                [3, 5, 80],
            ],
            types: { 0: 'inflow_outflow', 4: 'inflow_outflow', 5: 'inflow_outflow' },
        });
        const [a, b, split, left, through] = road.edges.map((e) => must(e));
        for (const e of [a, b, split]) e.laneCount = 4;
        for (const e of [left, through]) e.laneCount = 2;
        const unpainted = buildMerges(road.graph);
        expect(unpainted.yields.size + unpainted.splits.size).toBe(0);
        split.laneArrows = [['left'], ['left'], ['through'], ['through']];
        expect([...buildMerges(road.graph).yields.keys()]).toEqual([split.id, b.id, a.id]);
        const lanes = countWrongLanes(split);
        let worst = Infinity;
        const from = must(road.nodes[0]);
        const r = measureFlows(
            road,
            [4, 5].map((i) => ({ from, to: must(road.nodes[i]), vehPerHour: 1750 })),
            {
                seed: 1,
                seconds: 600,
                onStep: (sim) => {
                    lanes.step(sim);
                    worst = Math.min(worst, worstGap(sim.physics));
                },
            }
        );
        expect(lanes.wrong()).toBe(0);
        expect(worst).toBeGreaterThan(0);
        expect(r.total).toBeGreaterThan(3500 * 0.93);
    });

    it('10 minutes of the Cape Town mix through a merge and a split: no overlap, no gridlock, every lane where it should be', () => {
        const m = mergeMap({
            kerbLanes: 2,
            mainLanes: 2,
            outLanes: 4,
            marked: true,
            split: { leftLanes: 2 },
            outLength: 400,
        });
        // Freeway roads: taxis do not stop for passengers on a motorway (ADV-05).
        for (const e of m.graph.edges.values()) e.highway = 'motorway';
        const [left, through] = [must(m.exits[0]), must(m.exits[1])];
        const mix = { ...CAPE_TOWN_TYPICAL_MIX };
        let worst = Infinity;
        const r = measureFlows(
            m,
            [
                { from: m.kerbStart, to: left, vehPerHour: 700, mix },
                { from: m.kerbStart, to: through, vehPerHour: 500, mix },
                { from: m.mainStart, to: left, vehPerHour: 500, mix },
                { from: m.mainStart, to: through, vehPerHour: 900, mix },
            ],
            {
                seed: 20261212,
                warmup: 60,
                seconds: 540,
                onStep: (sim) => {
                    worst = Math.min(worst, worstGap(sim.physics));
                    for (const v of sim.physics.vehicles)
                        expect(v.lane).toBeLessThan(v.edge.laneCount);
                },
            }
        );
        expect(worst).toBeGreaterThan(0);
        expect(r.sim.getMetrics().gridlocked).toBe(false);
        expect(r.total).toBeGreaterThan(2600 * 0.85);
        expect(r.sim.physics.getVehiclesWaitingToEnter()).toBeLessThan(20);
    });
});

describe('merges: files and import', () => {
    it('saves and loads the merge setting, a kerb-side lane drop and six lanes; an older file loads as before', () => {
        const m = mergeMap({
            kerbLanes: 3,
            mainLanes: 3,
            outLanes: 6,
            marked: true,
            kerbDrop: true,
        });
        const text = m.graph.toJSON();
        const file = JSON.parse(text) as GraphJSON;
        expect(file.version).toBe(15);
        expect(file.nodes.find((n) => n.id === m.nodes[2]?.id)?.merge).toBe(true);
        expect(file.edges.find((e) => e.id === m.out.id)?.laneDrop).toBe('kerb');
        const again = new Graph();
        again.fromJSON(text);
        expect(must(again.nodes.get(must(m.nodes[2]).id)).merge).toBe(true);
        expect(must(again.edges.get(m.out.id)).laneDrop).toBe('kerb');
        expect(must(again.edges.get(m.out.id)).laneCount).toBe(6);
        // A plain map writes neither key.
        const plain = JSON.parse(plainRoad(1, 1).graph.toJSON()) as GraphJSON;
        expect(plain.nodes[0]).not.toHaveProperty('merge');
        expect(plain.edges[0]).not.toHaveProperty('laneDrop');
        // A version 14 file has neither and loads with no merge.
        const old = JSON.parse(text) as GraphJSON;
        old.version = 14;
        for (const n of old.nodes) delete n.merge;
        for (const e of old.edges) delete e.laneDrop;
        const older = new Graph();
        const { warnings } = older.fromJSON(JSON.stringify(old));
        expect(warnings).toEqual([]);
        expect(buildMerges(older).joins.size).toBe(0);
    });

    it('drops a merge or lane drop setting it cannot read, with a warning', () => {
        const m = mergeMap({ kerbLanes: 1, mainLanes: 1, outLanes: 2, marked: true });
        const file = JSON.parse(m.graph.toJSON()) as GraphJSON;
        const node = must(file.nodes.find((n) => n.id === m.nodes[2]?.id));
        (node as { merge?: unknown }).merge = 'yes';
        (must(file.edges[2]) as { laneDrop?: unknown }).laneDrop = 'left';
        const again = new Graph();
        const { warnings } = again.fromJSON(JSON.stringify(file));
        expect(warnings.join(' ')).toMatch(/unreadable merge setting/);
        expect(warnings.join(' ')).toMatch(/unreadable lane drop side/);
        expect(must(again.nodes.get(node.id)).merge).toBeUndefined();
    });

    it('a scenario cannot change a merge or a lane drop side: they are part of the layout', () => {
        const m = mergeMap({ kerbLanes: 1, mainLanes: 2, outLanes: 3, marked: true });
        const base = JSON.parse(m.graph.toJSON()) as GraphJSON;
        const unmarked = structuredClone(base);
        for (const n of unmarked.nodes) delete n.merge;
        expect(diffAgainstBase(base, unmarked).ok).toBe(false);
        const kerbDrop = structuredClone(base);
        must(kerbDrop.edges.find((e) => e.id === m.out.id)).laneDrop = 'kerb';
        expect(diffAgainstBase(base, kerbDrop).ok).toBe(false);
        expect(diffAgainstBase(base, structuredClone(base)).ok).toBe(true);
    });

    it('splitting a road keeps a kerb-side lane drop on the piece that ends where the lane ends', () => {
        const m = mergeMap({
            kerbLanes: 1,
            mainLanes: 2,
            outLanes: 3,
            endLanes: 2,
            kerbDrop: true,
            marked: true,
        });
        const end = m.out.endNode;
        const mid = m.graph.splitEdge(
            m.out,
            (m.out.startNode.lat + end.lat) / 2,
            (m.out.startNode.lng + end.lng) / 2
        );
        const pieces = [...m.graph.edges.values()].filter(
            (e) => e.startNode === mid || e.endNode === mid
        );
        expect(pieces.find((e) => e.endNode === end)?.laneDrop).toBe('kerb');
        expect(pieces.find((e) => e.endNode === mid)?.laneDrop).toBeUndefined();
    });

    it('the importer marks junctions where motorway or trunk roads join, and nothing else', () => {
        const m = mergeMap({ kerbLanes: 1, mainLanes: 2, outLanes: 3, marked: false });
        for (const e of m.graph.edges.values()) e.highway = 'motorway';
        m.kerb.highway = 'motorway_link';
        expect(markMerges(m.graph)).toBe(1);
        expect(m.nodes[2]?.merge).toBe(true);

        const street = mergeMap({ kerbLanes: 1, mainLanes: 1, outLanes: 1, marked: false });
        for (const e of street.graph.edges.values()) e.highway = 'primary';
        expect(markMerges(street.graph)).toBe(0);
        expect(street.nodes[2]?.merge).toBeUndefined();
    });
});
