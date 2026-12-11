import { describe, expect, it } from 'vitest';
import {
    WEBSTER,
    autoPlan,
    distributeSeconds,
    incomingEdgesOf,
    movementFlows,
    phaseFlowRatios,
    phaseLostSeconds,
    websterCycle,
    websterGreens,
    websterPlan,
} from '../../src/sim';
import type { SignalPlan } from '../../src/sim';
import { crossroads } from './optimiseMaps';
import { must } from './helpers';

/*
 * EXP-07: Webster's method. The worked examples:
 *
 * (1) University of Idaho, National Institute for Advanced Transportation Technology (NIATT),
 *     "Traffic Signal Systems Operations and Design: An Activity-Based Learning Approach", lab
 *     manual, Signal Timing Design, "Cycle Length Determination" example problem. A three-phase
 *     signal with critical flow ratios 0.233, 0.130 and 0.256 and intergreens of 6, 4 and 7 s:
 *     L = 17 s, sum of y = 0.619, and Webster's cycle Co = (1.5 x 17 + 5) / (1 - 0.619) = 80 s.
 *     The manual then shares the green left over (80 - 17 = 63 s) in proportion to the critical
 *     flow ratios (its "Green Split Calculations" page), which gives about 23.7, 13.2 and 26.1 s.
 *
 * (2) APSEd, "Traffic Signal Design: Webster's Formula for Optimum Cycle Length": a two-phase
 *     signal with 2 s lost per phase and 12 s all red, L = 16 s, y = 0.32 + 0.25 = 0.57, and
 *     Co = (1.5 x 16 + 5) / (1 - 0.57) = 67.44 s.
 *
 * The formula itself: F. V. Webster, Traffic Signal Settings, Road Research Technical Paper 39
 * (HMSO, 1958).
 */

describe("Webster's formula (EXP-07)", () => {
    it('gives the published cycle and splits of the University of Idaho worked example', () => {
        const ratios = [0.233, 0.13, 0.256];
        const lost = 6 + 4 + 7;
        const cycle = websterCycle(lost, 0.619);
        expect(Math.round(cycle)).toBe(80);
        expect(cycle).toBeCloseTo(80.05, 2);
        const greens = websterGreens(80, lost, ratios);
        expect(greens.reduce((a, b) => a + b, 0)).toBeCloseTo(63, 9);
        expect(greens[0]).toBeCloseTo(23.7, 1);
        expect(greens[1]).toBeCloseTo(13.2, 1);
        expect(greens[2]).toBeCloseTo(26.1, 1);
    });

    it('gives the published 67.44 s cycle of the APSEd two-phase example', () => {
        expect(websterCycle(2 * 2 + 12, 0.32 + 0.25)).toBeCloseTo(67.44, 2);
    });

    it('has no finite cycle when the flow ratios add up to 1 or more', () => {
        expect(websterCycle(10, 1)).toBe(Infinity);
        expect(websterCycle(10, 1.2)).toBe(Infinity);
    });

    it('takes the lost time of a phase as its amber plus all red with the HCM defaults', () => {
        expect(WEBSTER.startUpLostSeconds).toBe(WEBSTER.amberUsedSeconds);
        const phase = { id: 'p', name: 'P', movements: [], green: 20, amber: 3, allRed: 2 };
        expect(phaseLostSeconds(phase)).toBe(5);
    });
});

describe('distributeSeconds', () => {
    it('shares whole seconds in proportion, adding up exactly', () => {
        expect(distributeSeconds(30, [3, 1], 7)).toEqual([23, 7]);
        expect(distributeSeconds(60, [1, 1, 1], 7)).toEqual([20, 20, 20]);
        const out = distributeSeconds(50, [0.4, 0.35, 0.25], 7) as number[];
        expect(out.reduce((a, b) => a + b, 0)).toBe(50);
    });

    it('never goes below the minimum and gives the rest to the others', () => {
        const out = distributeSeconds(40, [10, 1, 0], 7) as number[];
        expect(out[1]).toBe(7);
        expect(out[2]).toBe(7);
        expect(out[0]).toBe(26);
    });

    it('is null when the minimums do not fit', () => {
        expect(distributeSeconds(13, [1, 1], 7)).toBeNull();
    });
});

describe('Webster on a map', () => {
    it('reads the flow on each movement from the trips and their routes', () => {
        const graph = crossroads(600, 200);
        const node = must(graph.nodes.get('node_0'));
        const flows = movementFlows(graph, node);
        expect([...flows.values()].sort((a, b) => a - b)).toEqual([200, 600]);
    });

    it('gives a 3:1 crossroads a 40 s cycle with 23 s and 7 s greens', () => {
        const graph = crossroads(600, 200);
        const node = must(graph.nodes.get('node_0'));
        const plan = autoPlan(node, incomingEdgesOf(node, graph.edges.values()));
        const w = must(websterPlan(plan, movementFlows(graph, node)));
        expect(w.ratios[0]).toBeCloseTo(600 / 1800, 9);
        expect(w.ratios[1]).toBeCloseTo(200 / 1800, 9);
        expect(w.lostSeconds).toBe(10);
        // (1.5 x 10 + 5) / (1 - 4/9) = 36 s, rounded up to the 40 s shortest cycle.
        expect(w.rawCycle).toBeCloseTo(36, 9);
        expect(w.cycle).toBe(40);
        expect(w.plan.phases.map((p) => p.green)).toEqual([23, 7]);
        // Amber, all red, movements and offset are untouched.
        expect(w.plan.phases.map((p) => [p.amber, p.allRed])).toEqual([
            [3, 2],
            [3, 2],
        ]);
        expect(w.plan.phases.map((p) => p.movements)).toEqual(plan.phases.map((p) => p.movements));
    });

    it('uses the longest cycle when the light cannot serve the demand', () => {
        const graph = crossroads(1500, 900);
        const node = must(graph.nodes.get('node_0'));
        const plan = autoPlan(node, incomingEdgesOf(node, graph.edges.values()));
        const w = must(websterPlan(plan, movementFlows(graph, node)));
        expect(w.oversaturated).toBe(true);
        expect(w.cycle).toBe(WEBSTER.maxCycleSeconds);
    });

    it('shares a movement that has green in two phases between them', () => {
        const plan: SignalPlan = {
            offset: 0,
            phases: [
                {
                    id: 'a',
                    name: 'A',
                    movements: [{ inEdgeId: 'e1', outEdgeId: 'e2' }],
                    green: 10,
                    amber: 3,
                    allRed: 2,
                },
                {
                    id: 'b',
                    name: 'B',
                    movements: [
                        { inEdgeId: 'e1', outEdgeId: 'e2' },
                        { inEdgeId: 'e3', outEdgeId: 'e4' },
                    ],
                    green: 10,
                    amber: 3,
                    allRed: 2,
                },
            ],
        };
        const flows = new Map([
            ['e1>e2', 360],
            ['e3>e4', 90],
        ]);
        const ratios = phaseFlowRatios(plan, flows);
        expect(ratios[0]).toBeCloseTo(180 / 1800, 9);
        expect(ratios[1]).toBeCloseTo(180 / 1800, 9);
    });
});
