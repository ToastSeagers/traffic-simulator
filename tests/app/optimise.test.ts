import { describe, expect, it } from 'vitest';
import { Graph, RunError, applyScenarioJSON, cycleSeconds, runSimulation } from '../../src/sim';
import type {
    GraphJSON,
    OptimiseProgress,
    OptimiseResult,
    OptimiseSettings,
    RunRequest,
    RunResult,
} from '../../src/sim';
import { runOptimiser } from '../../src/app/optimiseRun';
import type { RunRequestsFn } from '../../src/app/optimiseRun';
import type { RunHandle } from '../../src/app/headless';
import { ScenarioController } from '../../src/app/scenarios';
import {
    ALL_LIGHTS,
    OPTIMISE_CAVEATS,
    bestPlanText,
    clockText,
    progressText,
    scenarioNameFor,
    scenarioNotesFor,
    optimiseWarnings,
    scopeChoices,
    shouldResetOptimise,
    stripParts,
    verdictText,
} from '../../src/app/ui/optimiseText';
import { crossroads } from '../sim/optimiseMaps';
import { overridesWithPlans } from '../../src/sim';

/*
 * EXP-07 in the app: the optimiser through a stand-in for the worker pool, its words, and adding
 * the result as a scenario.
 */

const SMALL: Partial<OptimiseSettings> = {
    screenRuns: 2,
    screenSeconds: 600,
    finalRuns: 4,
    finalSeconds: 900,
    checkRuns: 5,
    checkSeconds: 900,
    warmupSeconds: 120,
};

/** Runs the requests in-line, as the worker pool would, and counts the batches. */
function inlinePool(counter: { batches: number }): RunRequestsFn {
    return (requests: readonly RunRequest[]): RunHandle<RunResult[]> => {
        counter.batches++;
        return {
            promise: Promise.resolve(requests.map((r) => runSimulation(r))),
            cancel: () => {},
        };
    };
}

/**
 * A fake clock, one millisecond later at each reading. The optimiser stops searching at a
 * wall-clock budget, so with the real clock a slow machine could end a search early and change
 * the result (BUG-15).
 */
function fakeClock(): () => number {
    let t = 0;
    return () => t++;
}

async function optimiseCrossroads(east: number, north: number): Promise<OptimiseResult> {
    const text = crossroads(east, north).toJSON();
    const handle = runOptimiser(
        { projectText: text, scenarioId: null, scope: { kind: 'all' }, settings: SMALL },
        () => {},
        inlinePool({ batches: 0 }),
        fakeClock()
    );
    return handle.promise;
}

describe('runOptimiser (EXP-07)', () => {
    it('sends every simulation to the pool and resolves with the result', async () => {
        const counter = { batches: 0 };
        const text = crossroads(600, 200).toJSON();
        const stages: string[] = [];
        const result = await runOptimiser(
            { projectText: text, scenarioId: null, scope: { kind: 'all' }, settings: SMALL },
            (p) => stages.push(p.stage),
            inlinePool(counter),
            fakeClock()
        ).promise;
        expect(counter.batches).toBeGreaterThanOrEqual(3);
        expect(stages).toContain('screen');
        expect(stages).toContain('check');
        expect(result.improved).toBe(true);
    });

    it('cancel rejects at once and stops the pool', async () => {
        let cancelledPool = 0;
        const never: RunRequestsFn = () => ({
            promise: new Promise<RunResult[]>(() => {}),
            cancel: () => {
                cancelledPool++;
            },
        });
        const handle = runOptimiser(
            {
                projectText: crossroads(600, 200).toJSON(),
                scenarioId: null,
                scope: { kind: 'all' },
                settings: SMALL,
            },
            () => {},
            never
        );
        await Promise.resolve();
        handle.cancel();
        await expect(handle.promise).rejects.toThrow(RunError);
        expect(cancelledPool).toBe(1);
    });
});

describe('optimiser words (EXP-07)', () => {
    it('offers each light and, with two or more, all of them on one cycle', () => {
        expect(scopeChoices([{ nodeId: 'node_1', name: 'A' }])).toEqual([
            { value: 'node_1', label: 'A' },
        ]);
        const two = scopeChoices([
            { nodeId: 'node_1', name: 'A' },
            { nodeId: 'node_2', name: 'B' },
        ]);
        expect(two.at(-1)?.value).toBe(ALL_LIGHTS);
    });

    it('says the best plan so far and the time used', () => {
        expect(clockText(72_000)).toBe('1:12');
        expect(bestPlanText({ cycle: 60, greens: [[36, 14]] })).toBe(
            '60 s cycle, greens 36 and 14 s'
        );
        const p: OptimiseProgress = {
            stage: 'screen',
            candidates: 23,
            runs: 69,
            elapsedMs: 72_000,
            budgetMs: 120_000,
            best: { cycle: 60, greens: [[36, 14]], meanDelay: 13.64 },
        };
        expect(progressText(p)).toBe(
            'Searching: 23 plans tried, 1:12 of 2:00 used. Best so far: 60 s cycle, greens 36 and 14 s, mean delay 13.6 s.'
        );
    });

    it('says what it is doing before the first plans have figures', () => {
        expect(
            progressText({
                stage: 'screen',
                candidates: 0,
                runs: 0,
                elapsedMs: 3000,
                budgetMs: 120_000,
                best: null,
            })
        ).toBe('Searching: trying the first plans, 0:03 of 2:00 used.');
    });

    it('draws a cycle strip in running order, in proportion', () => {
        const parts = stripParts(
            [
                { name: 'East', amber: 3, allRed: 2 },
                { name: 'North', amber: 3, allRed: 2 },
            ],
            [23, 7]
        );
        expect(parts.map((p) => p.kind)).toEqual([
            'green',
            'amber',
            'allRed',
            'green',
            'amber',
            'allRed',
        ]);
        expect(parts.reduce((s, p) => s + p.fraction, 0)).toBeCloseTo(1, 9);
        expect(parts[0]?.label).toBe('East 23 s');
    });

    it('reports a clear improvement with its range, and names the scenario after the light', async () => {
        const result = await optimiseCrossroads(600, 200);
        expect(verdictText(result)).toMatch(
            /^Better: the optimised plan cuts mean delay by \d+\.\d s a vehicle \(95% range \d+\.\d to \d+\.\d s\), over 5 runs on fresh traffic\.$/
        );
        expect(scenarioNameFor(result)).toBe('Optimised: all lights');
        const notes = scenarioNotesFor(result);
        expect(notes).toContain('Pedestrian time is not modelled');
        expect(notes).not.toContain('—');
    });

    it('says "no clear improvement found" and keeps the current plan with equal demand', async () => {
        const result = await optimiseCrossroads(300, 300);
        expect(result.improved).toBe(false);
        expect(verdictText(result)).toMatch(
            /^No clear improvement found\. .* The current plan is kept\.$/
        );
    });

    it('warns about pedestrians and the demand figures, with no em-dashes', () => {
        expect(OPTIMISE_CAVEATS.join(' ')).toContain('Pedestrian time is not modelled');
        expect(OPTIMISE_CAVEATS.join(' ')).toContain('trip figures you typed in');
        for (const line of OPTIMISE_CAVEATS) expect(line).not.toContain('—');
    });
});

describe('warnings on an optimiser result (BUG-26)', () => {
    it('names an approach whose delay is clearly worse in the fresh-traffic check', async () => {
        const result = await optimiseCrossroads(600, 200);
        const warnings = optimiseWarnings(result);
        expect(warnings).toContain(
            'Cars from the south at Intersection 0 wait 30 s instead of 11 s. Check that this is fair before you use the plan.'
        );
        for (const w of warnings) expect(w).not.toContain('\u2014');
    });

    it('says nothing about an approach when no delay is clearly worse', async () => {
        const result = await optimiseCrossroads(300, 300);
        expect(result.keptCurrent).toBe(true);
        expect(optimiseWarnings(result)).toEqual([]);
    });

    it('does not warn about a rise that is only noise', async () => {
        const result = await optimiseCrossroads(600, 200);
        const comparison = {
            ...result.comparison,
            rows: result.comparison.rows.map((r) => ({
                ...r,
                proposals: r.proposals.map((p) => ({ ...p, verdict: 'unclear' as const })),
            })),
        };
        expect(optimiseWarnings({ ...result, comparison })).toEqual([]);
    });

    it('warns about the green wave when a cycle changes on a light with an offset or a group', async () => {
        const result = await optimiseCrossroads(600, 200);
        const j = result.junctions[0];
        if (!j) throw new Error('no junction');
        expect(j.optimisedCycle).not.toBe(j.currentCycle);
        const green = (x: Partial<typeof j>): string[] =>
            optimiseWarnings({ ...result, junctions: [{ ...j, ...x }] }).filter((w) =>
                w.includes('green wave')
            );
        expect(green({ currentOffset: 0, coordinated: false })).toEqual([]);
        const withOffset = green({ currentOffset: 12 });
        expect(withOffset).toHaveLength(1);
        expect(withOffset[0]).toContain('Intersection 0');
        expect(withOffset[0]).toContain('Suggest offsets');
        expect(green({ coordinated: true })).toHaveLength(1);
        // An unchanged cycle never triggers it.
        expect(green({ currentOffset: 12, optimisedCycle: j.currentCycle })).toEqual([]);
    });

    it('records the current offset and coordination on each light in the result', async () => {
        const result = await optimiseCrossroads(600, 200);
        expect(result.junctions[0]?.currentOffset).toBe(0);
        expect(result.junctions[0]?.coordinated).toBe(false);
    });
});

describe('the optimised plan as a scenario (EXP-07)', () => {
    it('adds a scenario holding the plans as a plans override, without opening it', async () => {
        const result = await optimiseCrossroads(600, 200);
        const graph = new Graph();
        graph.fromJSON(crossroads(600, 200).toJSON());
        const controller = new ScenarioController(graph);
        const before = graph.toJSON();
        const scenario = controller.addWithChanges(
            scenarioNameFor(result),
            overridesWithPlans(null, result.plans),
            scenarioNotesFor(result)
        );
        expect(scenario?.name).toBe('Optimised: all lights');
        expect(controller.activeId).toBeNull();
        expect(graph.toJSON()).toBe(before);
        const plan = scenario?.overrides.plans?.['node_0'];
        expect(plan?.phases.map((p) => p.green)).toEqual(
            result.junctions[0]?.phases.map((p) => p.optimised)
        );

        // It survives a save and load, and applies as the optimised plan.
        const text = controller.toProjectText();
        const again = new ScenarioController(new Graph());
        again.loadProjectText(text);
        const loaded = again.scenarios[0];
        expect(loaded?.overrides.plans?.['node_0']).toEqual(plan);
        const map = applyScenarioJSON(JSON.parse(graph.toJSON()) as GraphJSON, {
            overrides: loaded?.overrides ?? { lights: {}, speeds: {}, closed: [], demand: [] },
        });
        const node = map.nodes.find((n) => n.id === 'node_0');
        expect(cycleSeconds(node?.signalPlan ?? { offset: 0, phases: [] })).toBe(
            result.junctions[0]?.optimisedCycle
        );
    });
});

describe('the optimiser panel forgets its last run (BUG-27)', () => {
    it('resets when a map replaces the open one, even if the lights look the same', () => {
        expect(shouldResetOptimise('import', 'a', 'a')).toBe(true);
        expect(shouldResetOptimise('import', 'a', '')).toBe(true);
    });

    it('resets when the list of lights changes, and keeps the result on other edits', () => {
        expect(shouldResetOptimise('edit', 'a', 'a\u0001b')).toBe(true);
        expect(shouldResetOptimise('edit', 'a', 'a')).toBe(false);
        expect(shouldResetOptimise(null, 'a', 'a')).toBe(false);
    });

    it('tells the panel about a loaded map through the graph', () => {
        const graph = new Graph();
        const reasons: string[] = [];
        graph.onChange((r) => reasons.push(r));
        graph.fromJSON(new Graph().toJSON());
        expect(reasons).toEqual(['import']);
    });
});
