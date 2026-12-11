import { compareRuns, RunError } from '../sim';
import type { Comparison, RunResult, ScenarioRuns } from '../sim';
import { CANCELLED_MESSAGE, runSeeds } from './headless';
import type { RunHandle, SeedsProgress } from './headless';

/*
 * Runs a comparison (EXP-03): the baseline and each proposal on the same seeds, one scenario after
 * another (each uses the whole worker pool), then hands the runs to compareRuns. No DOM. The
 * function that starts a set of seeds is injectable so tests need no workers.
 */

export const MIN_SEEDS = 3;
export const MAX_SEEDS = 50;
export const DEFAULT_SEEDS = 10;

export interface ScenarioRef {
    /** The scenario id, or null for the Base map. */
    id: string | null;
    name: string;
}

export interface ComparisonRequest {
    /** `ScenarioController.toProjectText()`: the base map and all its scenarios. */
    projectText: string;
    baseline: ScenarioRef;
    proposals: ScenarioRef[];
    /** The run numbers: 1 to N, the same for every scenario. */
    seeds: number[];
    warmupSeconds: number;
    durationSeconds: number;
}

export interface ComparisonProgress {
    /** 0 to 1 over all the runs of all the scenarios. */
    fraction: number;
    /** Runs finished so far, and in total. */
    finished: number;
    total: number;
}

/** The run numbers 1 to n. */
export function seedList(n: number): number[] {
    return Array.from({ length: n }, (_, i) => i + 1);
}

export type RunSeedsFn = typeof runSeeds;

export function runComparison(
    request: ComparisonRequest,
    onProgress: (progress: ComparisonProgress) => void = () => {},
    start: RunSeedsFn = runSeeds
): RunHandle<Comparison> {
    const scenarios = [request.baseline, ...request.proposals];
    const total = scenarios.length * request.seeds.length;
    let current: RunHandle<RunResult[]> | null = null;
    let cancelled = false;
    let fail: (error: Error) => void = () => {};

    const promise = new Promise<Comparison>((resolve, reject) => {
        fail = reject;
        const collected: ScenarioRuns[] = [];
        const next = (index: number): void => {
            if (cancelled) return;
            if (index === scenarios.length) {
                try {
                    const [baseline, ...proposals] = collected as [ScenarioRuns, ...ScenarioRuns[]];
                    resolve(compareRuns({ baseline, proposals }));
                } catch (error) {
                    reject(error instanceof Error ? error : new RunError('The comparison failed.'));
                }
                return;
            }
            const scenario = scenarios[index] as ScenarioRef;
            const handle = start(
                {
                    projectText: request.projectText,
                    scenarioId: scenario.id,
                    warmupSeconds: request.warmupSeconds,
                    durationSeconds: request.durationSeconds,
                },
                request.seeds,
                {
                    onProgress: (p: SeedsProgress) => {
                        const finished = index * request.seeds.length + p.finished;
                        onProgress({
                            fraction: (index + p.fraction) / scenarios.length,
                            finished,
                            total,
                        });
                    },
                }
            );
            current = handle;
            handle.promise.then(
                (runs) => {
                    collected.push({ id: scenario.id, name: scenario.name, runs });
                    next(index + 1);
                },
                (error: unknown) => {
                    if (cancelled) return;
                    reject(error instanceof Error ? error : new RunError('The run failed.'));
                }
            );
        };
        next(0);
    });

    return {
        promise,
        cancel: () => {
            cancelled = true;
            current?.cancel();
            // The inner promise rejects too; swallow it so nothing is reported as unhandled.
            current?.promise.catch(() => {});
            fail(new RunError(CANCELLED_MESSAGE));
        },
    };
}
