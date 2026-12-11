import { beforeAll, describe, expect, it } from 'vitest';
import {
    CANDIDATE_ID,
    Graph,
    OptimiseError,
    RunError,
    SEARCH_SEED_START,
    Simulation,
    autoPlan,
    cycleSeconds,
    incomingEdgesOf,
    optimiseSignals,
    optimisedMap,
    runSimulation,
} from '../../src/sim';
import type {
    OptimiseHooks,
    OptimiseRequest,
    OptimiseResult,
    OptimiseSettings,
    RunRequest,
    SignalPlan,
} from '../../src/sim';
import { crossroads, twoLights } from './optimiseMaps';
import { must } from './helpers';

/*
 * EXP-07: the signal timing optimiser, on small budgets so the file runs in a few seconds. The
 * runs are shorter than the app's defaults (10 min screens, 20 min re-runs and checks), which is
 * enough for these maps to show a clear difference.
 */

/**
 * About 2 to 5 s alone; more when the whole suite runs at once, so the slow ones get room past the
 * 10 s hook and 20 s test defaults.
 */
const SLOW = 60_000;

const SMALL: Partial<OptimiseSettings> = {
    screenRuns: 3,
    screenSeconds: 600,
    finalists: 3,
    finalRuns: 5,
    finalSeconds: 1200,
    checkRuns: 6,
    checkSeconds: 1200,
    warmupSeconds: 120,
    budgetMs: 60_000,
};

/** Every request the optimiser made, in order, and the batch it came in. */
interface Logged {
    batch: number;
    request: RunRequest;
}

function inline(log?: Logged[]): OptimiseHooks {
    let batch = 0;
    let clock = 0;
    return {
        evaluate: (requests) => {
            batch++;
            for (const request of requests) log?.push({ batch, request });
            return Promise.resolve(requests.map((r) => runSimulation(r)));
        },
        // A fake clock: each reading is one millisecond later, so the budget never runs out here.
        now: () => clock++,
    };
}

function request(graph: Graph, settings: Partial<OptimiseSettings> = SMALL): OptimiseRequest {
    return { projectText: graph.toJSON(), scenarioId: null, scope: { kind: 'all' }, settings };
}

/** The candidate's plans written into a request's project text (none for the current plan). */
function plansIn(r: RunRequest): Record<string, SignalPlan> {
    const file = JSON.parse(r.projectText) as {
        scenarios: { id: string; overrides: { plans?: Record<string, SignalPlan> } }[];
    };
    const scenario = must(file.scenarios.find((s) => s.id === CANDIDATE_ID));
    return scenario.overrides.plans ?? {};
}

const greenShare = (greens: number[]): number => (greens[0] as number) / (greens[0]! + greens[1]!);

describe('optimiser on a symmetric crossroads with 3:1 demand (EXP-07)', () => {
    const graph = crossroads(600, 200);
    const log: Logged[] = [];
    let result: OptimiseResult;
    beforeAll(async () => {
        result = await optimiseSignals(request(graph), inline(log));
    }, SLOW);

    it('splits the green within 20% of Webster and beats 15 s / 15 s on fresh run numbers', () => {
        const j = must(result.junctions[0]);
        const webster = greenShare(j.phases.map((p) => p.webster));
        const optimised = greenShare(j.phases.map((p) => p.optimised));
        expect(j.phases.map((p) => p.current)).toEqual([15, 15]);
        expect(j.phases.map((p) => p.webster)).toEqual([23, 7]);
        expect(Math.abs(optimised - webster) / webster).toBeLessThan(0.2);

        expect(result.verdict).toBe('better');
        expect(result.improved).toBe(true);
        const row = must(result.comparison.rows.find((r) => r.key === 'delay'));
        const diff = must(row.proposals[0]?.diff.summary);
        expect(must(diff.high)).toBeLessThan(0); // the whole 95% range is below zero
        expect(result.comparison.seeds).toEqual(result.checkSeeds);
        // Webster's plan is shown next to it, in the same comparison.
        expect(result.comparison.proposalNames).toEqual(['Optimised plan', "Webster's plan"]);
    });

    it('runs every candidate of a stage on the same run numbers, and checks on fresh ones', () => {
        const byBatch = new Map<number, Map<string, number[]>>();
        for (const { batch, request: r } of log) {
            const perCandidate = byBatch.get(batch) ?? new Map<string, number[]>();
            const seeds = perCandidate.get(r.projectText) ?? [];
            seeds.push(r.seed);
            perCandidate.set(r.projectText, seeds);
            byBatch.set(batch, perCandidate);
        }
        expect(byBatch.size).toBeGreaterThanOrEqual(3);
        for (const perCandidate of byBatch.values()) {
            const lists = [...perCandidate.values()].map((s) => JSON.stringify(s));
            expect(new Set(lists).size).toBe(1);
        }
        const screenSeeds = [SEARCH_SEED_START, SEARCH_SEED_START + 1, SEARCH_SEED_START + 2];
        const first = [...must(byBatch.get(1)).values()][0];
        expect(first).toEqual(screenSeeds);
        const searchSeeds = new Set(result.searchSeeds);
        expect(result.checkSeeds).toEqual([1, 2, 3, 4, 5, 6]);
        for (const seed of result.checkSeeds) expect(searchSeeds.has(seed)).toBe(false);
        // The last batch is the check, on the fresh run numbers only.
        const last = must(byBatch.get(byBatch.size));
        for (const seeds of last.values()) expect(seeds).toEqual(result.checkSeeds);
    });

    it('keeps to the constraints: 7 s greens, 40 to 120 s cycles on a 5 s grid, amber and all red unchanged', () => {
        const node = must(graph.nodes.get('node_0'));
        const current = autoPlan(node, incomingEdgesOf(node, graph.edges.values()));
        let candidates = 0;
        for (const { request: r } of log) {
            const plan = plansIn(r)['node_0'];
            if (!plan) continue; // the current plan, run as it stands
            candidates++;
            const cycle = cycleSeconds(plan);
            expect(cycle).toBeGreaterThanOrEqual(40);
            expect(cycle).toBeLessThanOrEqual(120);
            expect(cycle % 5).toBe(0);
            expect(plan.offset).toBe(current.offset);
            plan.phases.forEach((p, i) => {
                const was = must(current.phases[i]);
                expect(p.green).toBeGreaterThanOrEqual(7);
                expect(p.amber).toBe(was.amber);
                expect(p.allRed).toBe(was.allRed);
                expect(p.movements).toEqual(was.movements);
                expect(p.id).toBe(was.id);
            });
            expect(plan.phases.length).toBe(current.phases.length);
        }
        expect(candidates).toBeGreaterThan(10);
        expect(result.settings.params.minGreenSeconds).toBe(7);
    });
});

describe('optimiser with equal demand (EXP-07)', () => {
    it(
        'finds no clear improvement and keeps the current plan',
        async () => {
            const result = await optimiseSignals(request(crossroads(300, 300)), inline());
            expect(result.verdict).not.toBe('better');
            expect(result.improved).toBe(false);
        },
        SLOW
    );
});

describe('optimiser controls (EXP-07)', () => {
    it(
        'stops when cancelled and makes no more runs',
        async () => {
            let calls = 0;
            let cancel = false;
            const hooks: OptimiseHooks = {
                ...inline(),
                evaluate: (requests) => {
                    calls++;
                    cancel = true;
                    return Promise.resolve(requests.map((r) => runSimulation(r)));
                },
                shouldCancel: () => cancel,
            };
            await expect(optimiseSignals(request(crossroads(600, 200)), hooks)).rejects.toThrow(
                RunError
            );
            expect(calls).toBe(1);
        },
        SLOW
    );

    it(
        'stops searching at the time budget and still checks the best so far',
        async () => {
            let clock = 0;
            const hooks: OptimiseHooks = { ...inline(), now: () => (clock += 1000) };
            const progress: string[] = [];
            hooks.onProgress = (p) => progress.push(p.stage);
            const result = await optimiseSignals(
                request(crossroads(600, 200), { ...SMALL, budgetMs: 500 }),
                hooks
            );
            expect(result.stoppedBy).toBe('budget');
            expect(progress).toContain('check');
            expect(result.comparison.seeds).toEqual(result.checkSeeds);
        },
        SLOW
    );

    it('refuses a map with no lights, no trips through them, or more trips than any timing can serve', async () => {
        const noLights = crossroads(600, 200);
        must(noLights.nodes.get('node_0')).type = 'none';
        await expect(optimiseSignals(request(noLights), inline())).rejects.toThrow(OptimiseError);
        await expect(optimiseSignals(request(crossroads(0, 0)), inline())).rejects.toThrow(
            /No trips/
        );
        // Y = 1500/1800 + 900/1800 = 1.33: no timing can serve it.
        await expect(optimiseSignals(request(crossroads(1500, 900)), inline())).rejects.toThrow(
            /flow ratio Y is 1\.33/
        );
    });
});

describe('optimiser on two lights with a shared cycle (EXP-07)', () => {
    it(
        'gives both lights one cycle and the result runs with no overlaps or gridlock',
        async () => {
            const graph = twoLights(600, 200);
            const text = graph.toJSON();
            const result = await optimiseSignals(request(graph), inline());
            expect(result.junctions).toHaveLength(2);
            const cycles = result.junctions.map((j) => j.optimisedCycle);
            expect(cycles[0]).toBe(cycles[1]);
            const webster = result.junctions.map((j) => j.websterCycle);
            expect(webster[0]).toBe(webster[1]);

            const map = new Graph();
            map.fromJSON(JSON.stringify(optimisedMap(text, null, result.plans)));
            for (const j of result.junctions) {
                expect(cycleSeconds(must(map.nodes.get(j.nodeId)?.signalPlan))).toBe(cycles[0]);
            }
            const sim = new Simulation(map, { seed: 1, warmupSeconds: 120, durationSeconds: 1200 });
            sim.init();
            for (let i = 0; i < 13_200; i++) {
                sim.step();
                if (i % 5 !== 0) continue;
                for (const lanes of sim.physics.occupancy.values()) {
                    for (const occ of lanes) {
                        for (let v = occ.first; v; v = v.behind) {
                            const behind = v.behind;
                            if (behind)
                                expect(v.progress - v.length - behind.progress).toBeGreaterThan(0);
                        }
                    }
                }
            }
            const metrics = sim.getMetrics();
            expect(metrics.gridlocked).toBe(false);
            expect(metrics.window.throughputPerHour).toBeGreaterThan(800);
        },
        SLOW
    );
});
