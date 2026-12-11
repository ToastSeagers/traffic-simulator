import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CompareError, Graph, compareRuns, runProblem, runSimulation } from '../../src/sim';
import type { RunResult, ScenarioRuns } from '../../src/sim';
import { ScenarioController } from '../../src/app/scenarios';
import { must } from './helpers';

const fixture = readFileSync(new URL('../fixtures/two-junctions.json', import.meta.url), 'utf8');

/** The two-junction map with scenarios: "Short green" (Junction A at 8 s a phase) and "Same" (no changes). */
function project(): { text: string; shortGreen: string; same: string } {
    const graph = new Graph();
    graph.fromJSON(fixture);
    const controller = new ScenarioController(graph);
    const long = must(controller.create('Short green'));
    const light = must(graph.nodes.get('node_1'));
    for (const key of Object.keys(light.phaseTimings)) light.phaseTimings[key] = 8;
    graph.notifyChanged();
    const same = must(controller.create('Same'));
    return { text: controller.toProjectText(), shortGreen: long.id, same: same.id };
}

const SEEDS = [1, 2, 3, 4, 5, 6];

function runs(text: string, id: string | null, seeds = SEEDS): RunResult[] {
    return seeds.map((seed) =>
        runSimulation({
            projectText: text,
            scenarioId: id,
            seed,
            warmupSeconds: 120,
            durationSeconds: 600,
        })
    );
}

describe('compareRuns (EXP-03)', () => {
    const { text, shortGreen, same } = project();
    const base: ScenarioRuns = { id: null, name: 'Base map', runs: runs(text, null) };

    it('gives exactly zero difference and no verdict for a scenario that changes nothing', () => {
        const c = compareRuns({
            baseline: base,
            proposals: [{ id: same, name: 'Same', runs: runs(text, same) }],
        });
        for (const row of c.rows) {
            const cell = row.proposals[0];
            expect(cell?.diff.summary?.mean ?? 0).toBe(0);
            expect(cell?.verdict === 'unclear' || cell?.verdict === 'unreliable').toBe(true);
        }
        expect(c.rows.find((r) => r.key === 'delay')?.proposals[0]?.verdict).toBe('unclear');
    });

    it('calls Base against itself on different traffic "no clear difference"', () => {
        const other = runs(text, null, [11, 12, 13, 14, 15, 16]).map((r, i) => ({
            ...r,
            seed: SEEDS[i] as number,
        }));
        const c = compareRuns({
            baseline: base,
            proposals: [{ id: null, name: 'Base again', runs: other }],
        });
        expect(c.rows.find((r) => r.key === 'delay')?.proposals[0]?.verdict).toBe('unclear');
    });

    it('reports shorter greens as worse and the same change backwards as better', () => {
        const short: ScenarioRuns = {
            id: shortGreen,
            name: 'Short green',
            runs: runs(text, shortGreen),
        };
        const worse = compareRuns({ baseline: base, proposals: [short] });
        expect(worse.seeds).toEqual(SEEDS);
        const delay = must(worse.rows.find((r) => r.key === 'delay'));
        const cell = must(delay.proposals[0]);
        expect(delay.baseline.summary?.n).toBe(6);
        expect(cell.verdict).toBe('worse');
        const s = must(cell.diff.summary);
        expect(s.mean).toBeGreaterThan(0);
        expect(s.low ?? 0).toBeGreaterThan(0);
        expect(cell.diff.fraction).toBeGreaterThan(0);
        // One row per approach and exit as well as the overall ones.
        expect(worse.rows.some((r) => r.group === 'approach')).toBe(true);
        expect(worse.rows.some((r) => r.group === 'exit')).toBe(true);

        const better = compareRuns({
            baseline: short,
            proposals: [{ id: null, name: 'Base map', runs: base.runs }],
        });
        expect(better.rows.find((r) => r.key === 'delay')?.proposals[0]?.verdict).toBe('better');
    });

    it('refuses scenarios that were not run on the same seeds', () => {
        expect(() =>
            compareRuns({
                baseline: base,
                proposals: [{ id: same, name: 'Same', runs: runs(text, same, [1, 2, 3, 4, 5, 7]) }],
            })
        ).toThrow(CompareError);
    });

    it('leaves a gridlocked run out and makes the verdicts unreliable', () => {
        const proposal = runs(text, same);
        const bad = must(proposal[2]);
        proposal[2] = { ...bad, metrics: { ...bad.metrics, gridlocked: true, gridlockedAt: 400 } };
        expect(runProblem(must(proposal[2]))).toBe('gridlock');
        const c = compareRuns({
            baseline: base,
            proposals: [{ id: same, name: 'Same', runs: proposal }],
        });
        expect(c.excluded).toEqual([{ scenario: 'Same', seed: 3, problem: 'gridlock' }]);
        const delay = must(c.rows.find((r) => r.key === 'delay'));
        expect(delay.proposals[0]?.verdict).toBe('unreliable');
        expect(delay.proposals[0]?.summary?.n).toBe(5);
        expect(delay.baseline.summary?.n).toBe(6);
    });

    it('treats a big queue still waiting to enter as a backlog', () => {
        const r = must(base.runs[0]);
        const totals = { ...r.metrics.totals, generated: 40, waitingToEnter: 12 };
        expect(runProblem({ ...r, metrics: { ...r.metrics, totals } })).toBe('backlog');
        expect(
            runProblem({
                ...r,
                metrics: { ...r.metrics, totals: { ...totals, waitingToEnter: 9 } },
            })
        ).toBeNull();
    });
});
