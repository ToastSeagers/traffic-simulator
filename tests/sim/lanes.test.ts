import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph } from '../../src/sim/graph';
import type { Edge, Node } from '../../src/sim/graph';
import { PhysicsEngine } from '../../src/sim/physics';
import { Simulation } from '../../src/sim/simulation';
import { TrafficLightSystem } from '../../src/sim/signals';
import { Vehicle } from '../../src/sim/vehicle';
import { CAPE_TOWN_TYPICAL_MIX } from '../../src/sim/vehicleTypes';
import {
    clampLaneCount,
    connectedLane,
    entryLanes,
    laneOffsetMetres,
    lanesInto,
    requiredLane,
} from '../../src/sim/lanes';
import {
    applyScenarioJSON,
    countChanges,
    diffAgainstBase,
    emptyOverrides,
    listChanges,
    sanitiseOverrides,
} from '../../src/sim/scenario';
import type { GraphJSON, LightState } from '../../src/sim/types';
import { BASE, makeGraph, must, StubLights } from './helpers';

// ADV-01: multi-lane roads. Design: docs/design/lanes.md.

const STEP_MS = 100;
const M_LAT = 1 / 111194.93; // degrees of latitude per metre

const kenilworth = (): string =>
    readFileSync(new URL('../../examples/kenilworth-murray-road.json', import.meta.url), 'utf8');

/** Every lane's list in order, bumper to bumper: the worst gap (negative means an overlap). */
function worstGapInLanes(physics: PhysicsEngine): number {
    let worst = Infinity;
    for (const lanes of physics.occupancy.values()) {
        for (const occ of lanes) {
            for (let v = occ.first; v?.behind; v = v.behind) {
                expect(v.behind.lane).toBe(v.lane);
                expect(v.behind.edge).toBe(v.edge);
                worst = Math.min(worst, v.progress - v.length - v.behind.progress);
            }
        }
    }
    return worst;
}

/** A road both ways between two nodes, with a lane count each way. */
function twoWay(graph: Graph, a: Node, b: Node, lanesAB: number, lanesBA: number, kmh = 60) {
    const ab = must(graph.addEdge(a, b, kmh));
    const ba = must(graph.addEdge(b, a, kmh));
    graph.pairEdges(ab, ba);
    ab.laneCount = lanesAB;
    ba.laneCount = lanesBA;
    return [ab, ba] as const;
}

describe('lanes: the lane maths (lanes.ts)', () => {
    it('numbers lanes from the kerb: on a two-way road lane 0 is furthest left, all lanes left of the centre line', () => {
        expect(laneOffsetMetres(0, 1, true)).toBeCloseTo(1.75);
        expect(laneOffsetMetres(0, 2, true)).toBeCloseTo(5.25);
        expect(laneOffsetMetres(1, 2, true)).toBeCloseTo(1.75);
        for (let lane = 0; lane < 3; lane++) {
            expect(laneOffsetMetres(lane, 3, true)).toBeGreaterThan(0);
            if (lane > 0)
                expect(laneOffsetMetres(lane, 3, true)).toBeLessThan(
                    laneOffsetMetres(lane - 1, 3, true)
                );
        }
    });

    it('centres a one-way road on its line, lane 0 still on the left', () => {
        expect(laneOffsetMetres(0, 1, false)).toBe(0);
        expect(laneOffsetMetres(0, 2, false)).toBeCloseTo(1.75);
        expect(laneOffsetMetres(1, 2, false)).toBeCloseTo(-1.75);
    });

    it('connects lanes by index, clamped on a drop, with a choice for the top lane on a gain', () => {
        expect(lanesInto(0, 2, 2)).toEqual([0, 0]);
        expect(lanesInto(1, 2, 2)).toEqual([1, 1]);
        expect(lanesInto(0, 2, 1)).toEqual([0, 0]);
        expect(lanesInto(1, 2, 1)).toEqual([0, 0]);
        expect(lanesInto(2, 3, 2)).toEqual([1, 1]);
        expect(lanesInto(0, 1, 2)).toEqual([0, 1]);
        expect(lanesInto(0, 2, 3)).toEqual([0, 0]);
        expect(lanesInto(1, 2, 3)).toEqual([1, 2]);
        expect(connectedLane(3, 2)).toBe(1);
    });

    it('lets every lane start every turn and needs no lane until ADV-03', () => {
        const { edges } = makeGraph({
            nodes: [
                [0, 0],
                [0, 0.001],
            ],
            edges: [[0, 1]],
        });
        const edge = must(edges[0]);
        edge.laneCount = 3;
        expect(entryLanes(edge, undefined)).toEqual([0, 2]);
        expect(requiredLane(new Vehicle(edge, 0))).toBeNull();
        expect(clampLaneCount(9)).toBe(4);
        expect(clampLaneCount(0)).toBe(1);
        expect(clampLaneCount(Number.NaN)).toBe(1);
    });
});

describe('lanes: one lane everywhere is exactly as before', () => {
    it('a map with laneCount 1 written on every road runs bit-identically to the same map without it', () => {
        const file = JSON.parse(kenilworth()) as { edges: Record<string, unknown>[] };
        for (const e of file.edges) e.laneCount = 1;
        const plain = new Graph();
        const plainWarnings = plain.fromJSON(kenilworth()).warnings;
        const marked = new Graph();
        expect(marked.fromJSON(JSON.stringify(file)).warnings).toEqual(plainWarnings);
        const a = new Simulation(plain, { seed: 7 });
        const b = new Simulation(marked, { seed: 7 });
        a.init();
        b.init();
        const state = (s: Simulation) =>
            s.physics.vehicles.map((v) => [v.id, v.edge.id, v.lane, v.progress, v.speed]);
        for (let t = 0; t < 12; t++) {
            a.runFor(10);
            b.runFor(10);
            expect(state(b)).toEqual(state(a));
        }
        expect(a.physics.vehicles.length).toBeGreaterThan(5);
        expect(b.getMetrics()).toEqual(a.getMetrics());
    });

    it('writes no laneCount for one-lane roads, so the file is unchanged but for the version', () => {
        const graph = new Graph();
        graph.fromJSON(kenilworth());
        expect(graph.toJSON()).not.toContain('laneCount');
    });
});

/**
 * A straight road north: spawn point, `lengthM` metres of road with `lanesA` lanes to a plain
 * node, then `lengthM` more with `lanesB` lanes to the exit point.
 */
function corridor(lanesA: number, lanesB: number, lengthM = 500, kmh = 60) {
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

describe('lanes: per-lane leader search', () => {
    it('two vehicles in different lanes never see each other as leader, over a busy run', () => {
        const { graph, nodes } = corridor(2, 2);
        graph.setDemand([{ from: must(nodes[0]).id, to: must(nodes[2]).id, vehPerHour: 3000 }]);
        const sim = new Simulation(graph, { seed: 3 });
        sim.init();
        sim.physics.laneChangesEnabled = false; // ADV-02 lets a changing vehicle lead in two lanes
        let checked = 0;
        const used = new Set<number>();
        for (let i = 0; i < 3000; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) {
                used.add(v.lane);
                const leader = sim.physics.leaderOf(v);
                if (leader.vehicle === null) continue;
                expect(leader.kind).toBe('vehicle');
                expect(leader.vehicle.lane).toBe(v.lane);
                checked++;
            }
            expect(worstGapInLanes(sim.physics)).toBeGreaterThan(0);
        }
        expect(checked).toBeGreaterThan(10000);
        expect([...used].sort()).toEqual([0, 1]);
    });

    it('a stopped vehicle in lane 0 does not block lane 1, but does hold the car behind it in lane 0', () => {
        const { graph, a, b } = corridor(2, 2, 1000);
        const physics = new PhysicsEngine(new StubLights('green'));
        physics.laneChangesEnabled = false; // this is about the lane model alone (ADV-02 would pass)
        const place = (lane: number, progress: number, speed: number): Vehicle => {
            const v = new Vehicle(a, 0);
            v.route = [a.id, b.id];
            v.lane = lane;
            v.progress = progress;
            v.speed = speed;
            physics.addVehicle(v);
            return v;
        };
        const stuck = place(0, 300, 0);
        stuck.v0 = 0.01; // it barely moves
        const passer = place(1, 100, 12);
        const held = place(0, 100, 12);
        let passerHardest = 0;
        let nowMs = 0;
        for (let i = 0; i < 200; i++) {
            nowMs += STEP_MS;
            physics.update(STEP_MS, graph, nowMs);
            passerHardest = Math.min(passerHardest, passer.acceleration);
        }
        expect(passer.edge === b || passer.progress > stuck.progress).toBe(true);
        expect(passerHardest).toBeGreaterThan(-0.5);
        expect(held.speed).toBeLessThan(0.5);
        expect(held.progress).toBeLessThan(stuck.progress - stuck.length);
        expect(held.lane).toBe(0);
    });
});

/** Holds the approach road at `state`; green everywhere else. */
class ApproachLight extends TrafficLightSystem {
    state: LightState = 'red';
    constructor(private readonly roadId: string) {
        super();
    }
    override getState(edge: Edge): LightState {
        return edge.id === this.roadId ? this.state : 'green';
    }
}

/**
 * A queue of `perLane` stopped cars in each lane of an approach with `lanesIn` lanes, waiting at a
 * red light, released at green onto an exit road with `lanesOut` lanes. Returns how many crossed
 * the line in the first `seconds` of green, and the worst gap seen in any lane.
 */
function discharge(lanesIn: number, lanesOut: number, perLane = 40, seconds = 60) {
    const { graph, a, b } = corridor(lanesIn, lanesOut, 600);
    const lights = new ApproachLight(a.id);
    const physics = new PhysicsEngine(lights);
    const length = physics.getEdgeLength(a);
    const probe = new Vehicle(a, 0);
    // Front first in each lane (a vehicle joins its lane's list as the rearmost).
    for (let i = 0; i < perLane; i++) {
        for (let lane = 0; lane < lanesIn; lane++) {
            const v = new Vehicle(a, 0);
            v.route = [a.id, b.id];
            v.lane = lane;
            v.progress = length - probe.s0 - i * (probe.s0 + probe.length);
            physics.addVehicle(v);
        }
    }
    let nowMs = 0;
    let worst = Infinity;
    const step = (): void => {
        nowMs += STEP_MS;
        physics.update(STEP_MS, graph, nowMs);
        worst = Math.min(worst, worstGapInLanes(physics));
    };
    for (let i = 0; i < 50; i++) step(); // 5 s at red
    lights.state = 'green';
    const crossed = new Set<Vehicle>();
    for (let i = 0; i < seconds * 10; i++) {
        step();
        for (const v of physics.vehicles) if (v.edge === b) crossed.add(v);
    }
    return { crossed: crossed.size, worst };
}

describe('lanes: capacity', () => {
    // Expected: each lane of a queue discharges at the saturation flow of a lane, so two lanes
    // carry about twice one. SARTSM Vol 3 (2001) s6.13.5: saturation flow about 1,800 veh/h per
    // lane for through movements; HCM 2010: base saturation flow 1,900 pc/h/ln and 2 s start-up
    // lost time. The brief (ADV-01): a 2-lane approach discharges about twice a 1-lane one over
    // 60 s, within 25%. CORE-13's single-lane figure here is 1,789 veh/h (tests/sim/physics.test.ts).
    it('a 2-lane approach to a light discharges about twice a 1-lane approach in 60 s of green', () => {
        const one = discharge(1, 1);
        const two = discharge(2, 2);
        // About 28 a lane: (60 s - 2.5 s lost) / 2.0 s, i.e. 1,700 to 1,800 veh/h a lane.
        expect(one.crossed).toBeGreaterThanOrEqual(25);
        expect(one.crossed).toBeLessThanOrEqual(33);
        expect(two.crossed / one.crossed).toBeGreaterThanOrEqual(1.5);
        expect(two.crossed / one.crossed).toBeLessThanOrEqual(2.5);
        expect(two.crossed / one.crossed).toBeCloseTo(2, 0);
        expect(two.worst).toBeGreaterThan(0);
    });

    it('where two lanes drop to one after the light, they zip in turn and carry one lane', () => {
        const one = discharge(1, 1);
        const zip = discharge(2, 1);
        expect(zip.crossed / one.crossed).toBeGreaterThanOrEqual(0.75);
        expect(zip.crossed / one.crossed).toBeLessThanOrEqual(1.25);
        expect(zip.worst).toBeGreaterThan(0);
    });

    it('a two-lane road carries about twice the free flow of one lane', () => {
        // A fed lane carries about 1,700 veh/h (CORE-16, AGENTS.md); demand well above two lanes' worth.
        const flow = (lanes: number): number => {
            const { graph, nodes } = corridor(lanes, lanes);
            graph.setDemand([{ from: must(nodes[0]).id, to: must(nodes[2]).id, vehPerHour: 6000 }]);
            const sim = new Simulation(graph, { seed: 11 });
            sim.init();
            sim.runFor(200);
            const before = sim.physics.completedJourneys;
            sim.runFor(400);
            expect(worstGapInLanes(sim.physics)).toBeGreaterThan(0);
            return ((sim.physics.completedJourneys - before) * 3600) / 400;
        };
        const one = flow(1);
        const two = flow(2);
        expect(one).toBeGreaterThan(1400);
        expect(one).toBeLessThan(2000);
        expect(two / one).toBeGreaterThanOrEqual(1.5);
        expect(two / one).toBeLessThanOrEqual(2.5);
    });

    it('spawning picks the lane with the most room, so an empty two-lane road fills both lanes', () => {
        const { graph, nodes } = corridor(2, 2);
        graph.setDemand([{ from: must(nodes[0]).id, to: must(nodes[2]).id, vehPerHour: 2000 }]);
        const sim = new Simulation(graph, { seed: 5 });
        sim.init();
        sim.runFor(120);
        const lanes = sim.physics.vehicles.map((v) => v.lane);
        const zero = lanes.filter((l) => l === 0).length;
        expect(zero).toBeGreaterThan(lanes.length * 0.3);
        expect(zero).toBeLessThan(lanes.length * 0.7);
    });

    it('on a lane gain the top lane spreads into the new lanes; on a drop everyone ends in the lanes there are', () => {
        const gain = corridor(1, 2);
        gain.graph.setDemand([
            { from: must(gain.nodes[0]).id, to: must(gain.nodes[2]).id, vehPerHour: 1500 },
        ]);
        const g = new Simulation(gain.graph, { seed: 2 });
        g.init();
        const seen = new Set<number>();
        for (let i = 0; i < 2400; i++) {
            g.step();
            for (const v of g.physics.vehicles) if (v.edge === gain.b) seen.add(v.lane);
        }
        expect([...seen].sort()).toEqual([0, 1]);

        const drop = corridor(3, 1);
        drop.graph.setDemand([
            { from: must(drop.nodes[0]).id, to: must(drop.nodes[2]).id, vehPerHour: 2500 },
        ]);
        const d = new Simulation(drop.graph, { seed: 2 });
        d.init();
        for (let i = 0; i < 3000; i++) {
            d.step();
            for (const v of d.physics.vehicles) if (v.edge === drop.b) expect(v.lane).toBe(0);
            expect(worstGapInLanes(d.physics)).toBeGreaterThan(0);
        }
        expect(d.physics.completedJourneys).toBeGreaterThan(50);
    });
});

describe('lanes: saving and loading', () => {
    const file = (edge: Record<string, unknown>, version = 10): string =>
        JSON.stringify({
            version,
            nodes: [
                { id: 'node_0', lat: BASE.lat, lng: BASE.lng, type: 'none', phaseTimings: {} },
                {
                    id: 'node_1',
                    lat: BASE.lat + 0.001,
                    lng: BASE.lng,
                    type: 'none',
                    phaseTimings: {},
                },
            ],
            edges: [
                {
                    id: 'edge_0',
                    startNodeId: 'node_0',
                    endNodeId: 'node_1',
                    speedLimit: 60,
                    controlPoints: [],
                    pairedEdgeId: null,
                    ...edge,
                },
            ],
        });

    it('keeps lane counts through save and load', () => {
        const { graph, a, b } = corridor(3, 1);
        const saved = JSON.parse(graph.toJSON()) as { edges: Record<string, unknown>[] };
        expect(saved.edges[0].laneCount).toBe(3);
        expect('laneCount' in saved.edges[1]).toBe(false);
        const back = new Graph();
        back.fromJSON(graph.toJSON());
        expect(back.edges.get(a.id)?.laneCount).toBe(3);
        expect(back.edges.get(b.id)?.laneCount).toBe(1);
    });

    it('clamps a lane count outside 1 to 4 and drops one it cannot read, with a warning', () => {
        const g = new Graph();
        expect(g.fromJSON(file({ laneCount: 7 })).warnings).toHaveLength(1);
        expect(g.edges.get('edge_0')?.laneCount).toBe(4);
        expect(g.fromJSON(file({ laneCount: 'two' })).warnings).toHaveLength(1);
        expect(g.edges.get('edge_0')?.laneCount).toBe(1);
        expect(g.fromJSON(file({ laneCount: 2 })).warnings).toEqual([]);
        expect(g.edges.get('edge_0')?.laneCount).toBe(2);
    });

    it('loads an older file as one lane everywhere, even an imported road that carries OSM lanes', () => {
        const g = new Graph();
        expect(g.fromJSON(file({ lanes: 3 }, 9)).warnings).toEqual([]);
        const edge = must(g.edges.get('edge_0'));
        expect(edge.laneCount).toBe(1);
        expect(edge.lanes).toBe(3); // OpenStreetMap's record is kept as it was
    });

    it('keeps the lane count on both halves of a split road', () => {
        const { graph, a } = corridor(2, 1);
        const node = graph.splitEdge(a, BASE.lat + 250 * M_LAT, BASE.lng);
        const halves = [...graph.edges.values()].filter(
            (e) => e.startNode === node || e.endNode === node
        );
        expect(halves).toHaveLength(2);
        for (const h of halves) expect(h.laneCount).toBe(2);
    });
});

describe('lanes: a 10-minute run on a mixed network', () => {
    it('two junctions (one a light), one- and two-lane roads and a mixed fleet: no overlap in a lane, no gridlock', () => {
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
        twoWay(graph, w, l, 2, 2);
        twoWay(graph, l, p, 2, 1); // two lanes east, one west
        twoWay(graph, p, e, 1, 2); // a drop going east, a gain coming back
        twoWay(graph, n, l, 1, 1, 50);
        twoWay(graph, s, p, 1, 2, 50);
        const ends = [w, e, n, s];
        const demand = [];
        for (const from of ends)
            for (const to of ends)
                if (from !== to)
                    demand.push({
                        from: from.id,
                        to: to.id,
                        vehPerHour: from === w || from === e ? 200 : 60,
                        mix: { ...CAPE_TOWN_TYPICAL_MIX },
                    });
        graph.setDemand(demand);
        const sim = new Simulation(graph, { seed: 20261211, durationSeconds: 600 });
        sim.init();
        let worst = Infinity;
        const types = new Set<string>();
        const lanesUsed = new Set<string>();
        for (let i = 0; i < 6000; i++) {
            sim.step();
            worst = Math.min(worst, worstGapInLanes(sim.physics));
            for (const v of sim.physics.vehicles) {
                types.add(v.type.id);
                lanesUsed.add(`${v.edge.id}#${v.lane}`);
                expect(v.lane).toBeLessThan(v.edge.laneCount);
            }
        }
        const metrics = sim.getMetrics();
        expect(worst).toBeGreaterThan(0);
        expect(metrics.gridlocked).toBe(false);
        expect(sim.physics.completedJourneys).toBeGreaterThan(150);
        // Nothing stuck for good: no approach is still holding most of what it was sent.
        expect(sim.physics.getVehiclesWaitingToEnter()).toBeLessThan(20);
        expect(types.size).toBeGreaterThanOrEqual(3);
        // Both lanes of the two-lane roads were used.
        const twoLane = [...graph.edges.values()].filter((x) => x.laneCount === 2);
        const both = twoLane.filter(
            (x) => lanesUsed.has(`${x.id}#0`) && lanesUsed.has(`${x.id}#1`)
        );
        expect(both.length).toBeGreaterThanOrEqual(4);
    });
});

describe('lanes: scenarios', () => {
    const base = (): GraphJSON => JSON.parse(corridor(1, 1).graph.toJSON()) as GraphJSON;

    it('records a changed lane count as an override instead of refusing it, and applies it', () => {
        const before = base();
        const live = structuredClone(before);
        live.edges[0].laneCount = 3;
        const diff = diffAgainstBase(before, live);
        expect(diff.ok).toBe(true);
        if (!diff.ok) return;
        expect(diff.overrides.lanes).toEqual({ edge_0: 3 });
        expect(countChanges(diff.overrides)).toBe(1);
        expect(listChanges(before, diff.overrides).map((l) => l.text)).toContain(
            'Road from Intersection 0 to Intersection 1: 3 lanes'
        );
        const applied = applyScenarioJSON(before, { overrides: diff.overrides });
        expect(applied.edges[0].laneCount).toBe(3);
        expect(before.edges[0].laneCount).toBeUndefined(); // the base is untouched
    });

    it('back to one lane in a scenario over a two-lane base writes no field', () => {
        const before = base();
        before.edges[1].laneCount = 2;
        const applied = applyScenarioJSON(before, {
            overrides: { ...emptyOverrides(), lanes: { edge_1: 1 } },
        });
        expect('laneCount' in applied.edges[1]).toBe(false);
    });

    it('has no lane field when nothing differs, so older scenarios hash as before', () => {
        const before = base();
        const diff = diffAgainstBase(before, structuredClone(before));
        expect(diff.ok && 'lanes' in diff.overrides).toBe(false);
    });

    it('drops bad lane overrides and those of a closed road', () => {
        const ids = new Set(['edge_0', 'edge_1']);
        const read = sanitiseOverrides(
            { lanes: { edge_0: 2, edge_1: 9, edge_9: 2 }, closed: ['edge_0'] },
            new Set(['node_0', 'node_1', 'node_2']),
            ids
        );
        expect(read.dropped).toBe(2);
        expect(read.overrides.lanes).toBeUndefined();
        expect(read.overrides.closed).toEqual(['edge_0']);
        const kept = sanitiseOverrides({ lanes: { edge_1: 4 } }, new Set(), ids);
        expect(kept.overrides.lanes).toEqual({ edge_1: 4 });
    });
});
