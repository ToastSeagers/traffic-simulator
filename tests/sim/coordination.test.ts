import { describe, expect, it } from 'vitest';
import {
    Graph,
    Simulation,
    applyGroup,
    createGroupAlong,
    cycleHint,
    cycleSeconds,
    effectivePlan,
    groupProblems,
    incomingEdgesOf,
    memberTravelSeconds,
    phaseStartSeconds,
    platoonLinkSeconds,
    START_UP_LOST_SECONDS,
    suggestOffsets,
    traceCorridor,
    withOffsets,
} from '../../src/sim';
import type { CoordinationGroup } from '../../src/sim';
import { makeCorridor } from './corridor';
import { must } from './helpers';

const SEEDS = [1, 2, 3, 4, 5];

/** A corridor with its group made, the cycle set and the plans written. */
function grouped(cycle = 60, options: Parameters<typeof makeCorridor>[0] = {}) {
    const c = makeCorridor(options);
    const group = must(createGroupAlong(c.graph, c.west.id, c.east.id), 'a group');
    group.cycle = cycle;
    c.graph.coordination = [group];
    applyGroup(c.graph, group);
    return { ...c, group };
}

/** Mean stops per vehicle over several seeds, 15 minutes each after a 2 minute warm-up. */
function meanStops(graph: Graph): number {
    let sum = 0;
    for (const seed of SEEDS) {
        const sim = new Simulation(graph, { seed, warmupSeconds: 120, durationSeconds: 900 });
        sim.init();
        sim.runFor(900);
        sum += must(sim.getMetrics().window.stopsPerVehicle);
    }
    return sum / SEEDS.length;
}

describe('coordinated: the group', () => {
    it('picks the lights along a route, in order, with a reference phase each', () => {
        const { group, lights, graph } = grouped();
        expect(group.members.map((m) => m.nodeId)).toEqual(lights.map((l) => l.id));
        for (const m of group.members) expect(m.referencePhaseId).not.toBe('');
        expect(group.route.length).toBe(4);
        expect(graph.coordination).toHaveLength(1);
    });

    it('all junctions in a group share the cycle length, whatever their own phases were', () => {
        const c = makeCorridor();
        // Give the middle light a very different plan before grouping.
        const mid = must(c.lights[1]);
        const plan = structuredClone(
            effectivePlan(mid, incomingEdgesOf(mid, c.graph.edges.values()))
        );
        for (const p of plan.phases) p.green = 33;
        mid.signalPlan = plan;
        const group = must(createGroupAlong(c.graph, c.west.id, c.east.id));
        for (const cycle of [50, 70, 90]) {
            group.cycle = cycle;
            expect(applyGroup(c.graph, group)).toEqual([]);
            for (const l of c.lights) {
                expect(
                    cycleSeconds(effectivePlan(l, incomingEdgesOf(l, c.graph.edges.values())))
                ).toBe(cycle);
            }
        }
        expect(groupProblems(c.graph, group)).toEqual([]);
    });

    it('says so when a light has drifted from the group, and when the cycle is too short', () => {
        const { graph, group, lights } = grouped(60);
        const plan = structuredClone(must(must(lights[0]).signalPlan));
        plan.phases[0]!.green += 5;
        must(lights[0]).signalPlan = plan;
        expect(groupProblems(graph, group).join(' ')).toMatch(/Light 1 runs a 65 s cycle/);
        group.cycle = 20; // 2 phases x (3 amber + 2 all red) + two 5 s greens = 20: fits
        expect(applyGroup(graph, group)).toEqual([]);
        group.cycle = 20;
        const crammed = structuredClone(must(must(lights[0]).signalPlan));
        crammed.phases.forEach((p) => (p.allRed = 10));
        must(lights[0]).signalPlan = crammed;
        expect(applyGroup(graph, group).join(' ')).toMatch(/too short/);
    });

    it('starts each reference phase at its offset on the clock', () => {
        const { graph, group, lights } = grouped(60);
        group.members[0]!.offset = 0;
        group.members[1]!.offset = 17;
        group.members[2]!.offset = 41;
        applyGroup(graph, group);
        const sim = new Simulation(graph);
        sim.init();
        const starts = group.members.map(() => [] as number[]);
        const ctrl = lights.map((l) => must(sim.trafficLights.controllers.get(l.id)));
        const wasGreen = ctrl.map(
            (c, i) =>
                c.state === 'green' &&
                c.steps[c.currentPhaseIndex]?.id === group.members[i]!.referencePhaseId
        );
        for (let i = 0; i < 6000; i++) {
            sim.step();
            ctrl.forEach((c, k) => {
                const now =
                    c.state === 'green' &&
                    c.steps[c.currentPhaseIndex]?.id === group.members[k]!.referencePhaseId;
                if (now && !wasGreen[k]) starts[k]!.push(Math.round(sim.clock.now * 10) / 10);
                wasGreen[k] = now;
            });
        }
        expect(
            phaseStartSeconds(must(lights[0]!.signalPlan), group.members[0]!.referencePhaseId)
        ).toBeGreaterThanOrEqual(0);
        [0, 17, 41].forEach((offset, k) => {
            for (const t of starts[k]!) expect((t - offset + 600) % 60).toBeCloseTo(0, 0);
            expect(starts[k]!.length).toBeGreaterThanOrEqual(9);
        });
    });
});

describe('coordinated: suggested offsets', () => {
    it('lands the first car of a platoon on green at every light', () => {
        const { graph, group, lights } = grouped(60);
        const suggestion = must(suggestOffsets(graph, group, 'along'));
        applyGroup(graph, withOffsets(group, suggestion.offsets));
        group.members.forEach((m, i) => (m.offset = must(suggestion.offsets[i])));
        // Travel times are distance over the limit (50 km/h) between the stop lines.
        const roads = group.route.map((id) => must(graph.edges.get(id)));
        const metres = (n: number) =>
            roads.slice(1, n + 1).reduce((s, e) => s + (e.lengthMetres ?? 0), 0);
        expect(suggestion.travelSeconds[0]).toBe(0);

        const sim = new Simulation(graph);
        sim.init();
        const ctrl = lights.map((l) => must(sim.trafficLights.controllers.get(l.id)));
        const inEdge = group.route.map((id) => must(graph.edges.get(id)));
        // A platoon leader released at light 1 on the first green after t = 30 s reaches light k
        // `travelSeconds[k]` later, and each light must show green then, cycle after cycle.
        const leaderGoes = 60 * 1 + (suggestion.offsets[0] as number);
        const checks: { at: number; light: number }[] = [];
        for (let cycleNo = 0; cycleNo < 5; cycleNo++) {
            for (let k = 0; k < 3; k++) {
                checks.push({
                    at: leaderGoes + cycleNo * 60 + must(suggestion.travelSeconds[k]) + 0.3,
                    light: k,
                });
            }
        }
        checks.sort((a, b) => a.at - b.at);
        let next = 0;
        for (let i = 0; i < 4000 && next < checks.length; i++) {
            sim.step();
            while (next < checks.length && sim.clock.now >= must(checks[next]).at) {
                const { light } = must(checks[next]);
                const edge = must(inEdge[light]);
                const out = group.route[light + 1];
                expect(ctrl[light]!.getStateForEdge(edge, out)).toBe('green');
                next++;
            }
        }
        expect(next).toBe(checks.length);
        expect(metres(1)).toBeGreaterThan(0);
        // The window every light shares is the shortest green of the three (the same reference
        // phase everywhere, so the greens match).
        const greens = lights.map((l) => {
            const p = effectivePlan(l, incomingEdgesOf(l, graph.edges.values()));
            return must(
                p.phases.find((x) => x.id === group.members[lights.indexOf(l)]!.referencePhaseId)
            ).green;
        });
        expect(suggestion.bandSeconds).toBeCloseTo(Math.min(...greens), 0);
    });

    it('BUG-24: allows for the start-up loss and acceleration, so a road takes longer than free flow', () => {
        // 300 m at 50 km/h from rest at 1.5 m/s squared: 21.6 s free flow, plus about 4.6 s to
        // accelerate and 2 s start-up loss.
        const v = 50 / 3.6;
        const t = platoonLinkSeconds(300, v, 1.5);
        expect(t).toBeCloseTo(300 / v + v / 3 + START_UP_LOST_SECONDS, 6);
        expect(t).toBeGreaterThan(300 / v + 6);
        // A road too short to reach speed takes the time at full acceleration.
        expect(platoonLinkSeconds(20, v, 1.5)).toBeCloseTo(Math.sqrt(40 / 1.5) + 2, 6);

        const { graph, group } = grouped(60);
        const s = must(suggestOffsets(graph, group, 'along'));
        const free = must(memberTravelSeconds(graph, group, 1));
        // Each road takes 6 to 9 s longer than free flow (2 s start-up plus the acceleration).
        const extra = must(s.travelSeconds[1]) - (must(free[1]) - must(free[0]));
        expect(extra).toBeGreaterThan(6);
        expect(extra).toBeLessThan(9);
        expect(must(s.travelSeconds[2])).toBeCloseTo(2 * must(s.travelSeconds[1]), 6);
    });

    it('BUG-24: the speed percentage still changes the suggestion', () => {
        const { graph, group } = grouped(60);
        const full = must(suggestOffsets(graph, group, 'along', 1));
        const slow = must(suggestOffsets(graph, group, 'along', 0.7));
        expect(must(slow.travelSeconds[1])).toBeGreaterThan(must(full.travelSeconds[1]));
    });

    it('works against the route too: the last light keeps its offset and the others follow', () => {
        const { graph, group } = grouped(60);
        group.members[2]!.offset = 10;
        const s = must(suggestOffsets(graph, group, 'against'));
        expect(s.offsets[2]).toBe(10);
        expect(s.travelSeconds[2]).toBe(0);
        const along = must(suggestOffsets(graph, group, 'along'));
        expect(s.travelSeconds[0]).toBeCloseTo(must(along.travelSeconds[2]), 3);
        expect(s.offsets[0]).toBeCloseTo((10 + must(along.travelSeconds[2])) % 60, 2);
    });

    it("gives Webster's cycle as a hint without changing anything", () => {
        const { graph, group } = grouped(60);
        const before = graph.toJSON();
        const hint = must(cycleHint(graph, group));
        expect(hint.cycle).toBeGreaterThanOrEqual(40);
        expect(hint.cycle).toBeLessThanOrEqual(120);
        expect(graph.toJSON()).toBe(before);
    });

    it('cuts mean stops per vehicle on a three-light corridor compared with all offsets at zero', () => {
        const { graph, group } = grouped(60);
        const zero = meanStops(graph);
        const suggestion = must(suggestOffsets(graph, group, 'along'));
        group.members.forEach((m, i) => (m.offset = must(suggestion.offsets[i])));
        applyGroup(graph, group);
        const wave = meanStops(graph);
        // Five seeds, 15 minutes each, 600 veh/h each way on the main road. With the offsets at
        // zero the mean is about 2.4 stops a vehicle, and about 1.8 with the suggested offsets.
        expect(zero).toBeGreaterThan(1.8);
        expect(wave).toBeLessThan(zero * 0.85);
    });
});

describe('coordinated: the picture', () => {
    it('traces the corridor: bars for every light and paths for the vehicles', () => {
        const { graph, group } = grouped(60);
        const trace = must(
            traceCorridor(graph, group, { seed: 1, warmupSeconds: 30, windowSeconds: 120 })
        );
        expect(trace.lights).toHaveLength(3);
        expect(trace.lights[0]!.position).toBeLessThan(trace.lights[2]!.position);
        for (const light of trace.lights) {
            const seconds = light.bars.reduce((s, b) => s + (b.end - b.start), 0);
            expect(seconds).toBeCloseTo(120, 0);
            expect(new Set(light.bars.map((b) => b.state))).toEqual(
                new Set(['green', 'amber', 'red'])
            );
        }
        expect(trace.vehicles.length).toBeGreaterThan(10);
        for (const v of trace.vehicles) {
            for (let i = 1; i < v.points.length; i++) {
                expect(v.points[i]![0]).toBeGreaterThan(v.points[i - 1]![0]);
            }
        }
    });

    it('returns nothing when the roads of the group no longer join up', () => {
        const { graph, group } = grouped(60);
        const broken: CoordinationGroup = { ...group, route: [...group.route].reverse() };
        expect(traceCorridor(graph, broken)).toBeNull();
        expect(suggestOffsets(graph, broken)).toBeNull();
    });
});
