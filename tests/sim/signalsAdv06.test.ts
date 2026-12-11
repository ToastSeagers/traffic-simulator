import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    Graph,
    MAP_FILE_VERSION,
    Simulation,
    applyGroup,
    clonePlan,
    createGroupAlong,
    effectivePlan,
    incomingEdgesOf,
    suggestOffsets,
} from '../../src/sim';
import type { GraphJSON } from '../../src/sim';
import { planKey } from '../../src/sim/signalPlan';
import { makeCorridor } from './corridor';
import { must } from './helpers';

const kenilworth = (): Graph => {
    const graph = new Graph();
    graph.fromJSON(
        readFileSync(new URL('../../examples/kenilworth-murray-road.json', import.meta.url), 'utf8')
    );
    return graph;
};

const state = (graph: Graph, seed: number, seconds: number) => {
    const sim = new Simulation(graph, { seed });
    sim.init();
    sim.runFor(seconds);
    return {
        vehicles: sim.physics.vehicles.map((v) => [
            v.edge.id,
            v.lane,
            v.progress,
            v.speed,
            v.stops,
        ]),
        done: sim.physics.completedJourneys,
        lights: [...graph.edges.values()].map((e) => sim.trafficLights.getState(e)),
    };
};

describe('signals: fixed mode matches the old results', () => {
    it('for seed 1, a light that says mode fixed (with actuated settings it ignores) runs as before', () => {
        const plain = kenilworth();
        const dressed = kenilworth();
        let lights = 0;
        for (const node of dressed.nodes.values()) {
            if (node.type !== 'traffic_light') continue;
            lights++;
            const plan = clonePlan(
                effectivePlan(node, incomingEdgesOf(node, dressed.edges.values()))
            );
            plan.mode = 'fixed';
            plan.detectors = { stopLine: 3, advance: 55 };
            for (const p of plan.phases) {
                p.actuated = { minGreen: 4, maxGreen: 9, extension: 1, recall: 'max' };
            }
            node.signalPlan = plan;
        }
        expect(lights).toBeGreaterThan(0);
        // Plans without the new fields (an explicit copy of the automatic plan) too.
        const explicit = kenilworth();
        for (const node of explicit.nodes.values()) {
            if (node.type !== 'traffic_light') continue;
            node.signalPlan = clonePlan(
                effectivePlan(node, incomingEdgesOf(node, explicit.edges.values()))
            );
        }
        const a = state(plain, 1, 300);
        expect(state(dressed, 1, 300)).toEqual(a);
        expect(state(explicit, 1, 300)).toEqual(a);
        expect(a.vehicles.length).toBeGreaterThan(5);
    });

    it('a fixed plan has the same key as before, so scenario hashes do not move', () => {
        const graph = kenilworth();
        const node = must([...graph.nodes.values()].find((n) => n.type === 'traffic_light'));
        const plan = clonePlan(effectivePlan(node, incomingEdgesOf(node, graph.edges.values())));
        const legacy = JSON.stringify([
            plan.offset,
            plan.phases.map((p) => [
                p.id,
                p.name,
                p.green,
                p.amber,
                p.allRed,
                p.movements.map((m) => `${m.inEdgeId}>${m.outEdgeId}`),
            ]),
        ]);
        expect(planKey(plan)).toBe(legacy);
        plan.mode = 'actuated';
        expect(planKey(plan)).not.toBe(legacy);
    });
});

describe('save and load', () => {
    it('actuated settings and coordination groups survive a round trip', () => {
        const c = makeCorridor();
        const group = must(createGroupAlong(c.graph, c.west.id, c.east.id));
        group.name = 'Main road';
        group.cycle = 70;
        group.members.forEach((m, i) => (m.offset = i * 11));
        c.graph.coordination = [group];
        applyGroup(c.graph, group);
        // The third light is actuated with its own settings and detectors.
        const third = must(c.lights[2]);
        const plan = clonePlan(must(third.signalPlan));
        plan.mode = 'actuated';
        plan.detectors = { stopLine: 4, advance: 60 };
        plan.phases[0]!.actuated = { minGreen: 9, maxGreen: 33, extension: 4, recall: 'min' };
        third.signalPlan = plan;

        const text = c.graph.toJSON();
        const data = JSON.parse(text) as GraphJSON;
        expect(data.version).toBe(MAP_FILE_VERSION);
        expect(data.coordination).toHaveLength(1);

        const again = new Graph();
        const { warnings } = again.fromJSON(text);
        expect(warnings).toEqual([]);
        expect(again.coordination).toEqual(c.graph.coordination);
        const back = must(must(again.nodes.get(third.id)).signalPlan);
        expect(back.mode).toBe('actuated');
        expect(back.detectors).toEqual({ stopLine: 4, advance: 60 });
        expect(back.phases[0]!.actuated).toEqual({
            minGreen: 9,
            maxGreen: 33,
            extension: 4,
            recall: 'min',
        });
        expect(again.toJSON()).toBe(text);
    });

    it('an older file loads as fixed and uncoordinated', () => {
        const old = JSON.parse(kenilworth().toJSON()) as GraphJSON;
        old.version = 10;
        delete old.coordination;
        const graph = new Graph();
        expect(graph.fromJSON(JSON.stringify(old)).warnings).toEqual([]);
        expect(graph.coordination).toEqual([]);
        for (const n of graph.nodes.values()) expect(n.signalPlan?.mode).toBeUndefined();
        expect(JSON.parse(graph.toJSON()).coordination).toBeUndefined();
    });

    it('repairs bad settings, and drops a group whose roads are gone', () => {
        const c = makeCorridor();
        const group = must(createGroupAlong(c.graph, c.west.id, c.east.id));
        c.graph.coordination = [group];
        applyGroup(c.graph, group);
        const data = JSON.parse(c.graph.toJSON()) as GraphJSON;
        const light = must(data.nodes.find((n) => n.id === c.lights[0]!.id));
        const plan = must(light.signalPlan) as unknown as Record<string, unknown>;
        plan.mode = 'actuated';
        plan.detectors = { stopLine: 500, advance: 'far' };
        (plan.phases as Record<string, unknown>[])[0]!.actuated = {
            minGreen: 50,
            maxGreen: 10,
            extension: 99,
            recall: 'sometimes',
        };
        const broken = structuredClone(data);
        must(broken.coordination)[0]!.route[1] = 'edge_nope';
        const graph = new Graph();
        graph.fromJSON(JSON.stringify(data));
        const fixed = must(graph.nodes.get(light.id)?.signalPlan);
        expect(fixed.detectors).toEqual({ stopLine: 20, advance: 40 });
        const a = must(fixed.phases[0]?.actuated);
        expect(a.maxGreen).toBeGreaterThanOrEqual(a.minGreen);
        expect(a.extension).toBe(10);
        expect(a.recall).toBe('none');

        const other = new Graph();
        const { warnings } = other.fromJSON(JSON.stringify(broken));
        expect(other.coordination).toEqual([]);
        expect(warnings.join(' ')).toMatch(/no longer joined up/);
    });

    it('removing a road a group follows removes the group', () => {
        const c = makeCorridor();
        const group = must(createGroupAlong(c.graph, c.west.id, c.east.id));
        c.graph.coordination = [group];
        const edge = must(c.graph.edges.get(must(group.route[1])));
        c.graph.removeEdge(edge);
        expect(c.graph.coordination).toEqual([]);
    });

    it('splitting a road a group follows keeps the group on both halves', () => {
        const c = makeCorridor();
        const group = must(createGroupAlong(c.graph, c.west.id, c.east.id));
        c.graph.coordination = [group];
        const edge = must(c.graph.edges.get(must(group.route[1])));
        const mid = {
            lat: (edge.startNode.lat + edge.endNode.lat) / 2,
            lng: (edge.startNode.lng + edge.endNode.lng) / 2,
        };
        c.graph.splitEdge(edge, mid.lat, mid.lng);
        const kept = must(c.graph.coordination[0]);
        expect(kept.route).toHaveLength(group.route.length + 1);
        expect(kept.route.every((id) => c.graph.edges.has(id))).toBe(true);
        expect(kept.members).toHaveLength(3);
    });
});

/** Every lane list in order, bumper to bumper, checked every half second. */
function runAndCheck(graph: Graph, seed: number, seconds: number) {
    const sim = new Simulation(graph, { seed, warmupSeconds: 60, durationSeconds: seconds });
    sim.init();
    let worst = Infinity;
    for (let i = 0; i < seconds * 10; i++) {
        sim.step();
        if (i % 5 !== 0) continue;
        for (const lanes of sim.physics.occupancy.values()) {
            for (const occ of lanes) {
                for (let v = occ.first; v?.behind; v = v.behind) {
                    worst = Math.min(worst, v.progress - v.length - v.behind.progress);
                }
            }
        }
    }
    return { sim, worst };
}

describe('a 10-minute run on a corridor of three lights', () => {
    it('actuated: no overlaps, no gridlock, and traffic gets through', () => {
        const c = makeCorridor({ mainRate: 500, sideRate: 120 });
        for (const l of c.lights) {
            const plan = clonePlan(effectivePlan(l, incomingEdgesOf(l, c.graph.edges.values())));
            plan.mode = 'actuated';
            l.signalPlan = plan;
        }
        const { sim, worst } = runAndCheck(c.graph, 7, 600);
        expect(worst).toBeGreaterThan(0);
        expect(sim.getMetrics().gridlocked).toBe(false);
        expect(sim.physics.completedJourneys).toBeGreaterThan(150);
        expect(sim.physics.getVehiclesWaitingToEnter()).toBeLessThan(20);
        expect(sim.trafficLights.hasActuated).toBe(true);
    });

    it('coordinated: no overlaps, no gridlock, and traffic gets through', () => {
        const c = makeCorridor({ mainRate: 500, sideRate: 120 });
        const group = must(createGroupAlong(c.graph, c.west.id, c.east.id));
        group.cycle = 60;
        const s = must(suggestOffsets(c.graph, group, 'along'));
        group.members.forEach((m, i) => (m.offset = must(s.offsets[i])));
        applyGroup(c.graph, group);
        const { sim, worst } = runAndCheck(c.graph, 7, 600);
        expect(worst).toBeGreaterThan(0);
        expect(sim.getMetrics().gridlocked).toBe(false);
        expect(sim.physics.completedJourneys).toBeGreaterThan(150);
        expect(sim.physics.getVehiclesWaitingToEnter()).toBeLessThan(20);
    });
});
