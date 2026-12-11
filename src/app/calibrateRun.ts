import { RunError } from '../sim';
import type { CalibrationHooks, CalibrationProgress, RunResult } from '../sim';
import { CANCELLED_MESSAGE, runRequests } from './headless';
import type { RunHandle, SeedsProgress } from './headless';

/*
 * Runs a calibration job (ADV-07: comparing with observations, Fit demand, the behaviour search)
 * from the page. The job only decides what to run next; every simulation it asks for runs in the
 * Web Worker pool (`runRequests`), never on the page. No DOM, and the pool is injectable so tests
 * need no workers. Modelled on optimiseRun.ts.
 */

export type RunRequestsFn = typeof runRequests;

export interface CalibrationRunProgress extends CalibrationProgress {
    /** 0 to 1 within the batch of runs being done now. */
    batchFraction: number;
}

export function runCalibrationJob<T>(
    job: (hooks: CalibrationHooks) => Promise<T>,
    onProgress: (progress: CalibrationRunProgress) => void = () => {},
    start: RunRequestsFn = runRequests,
    now: () => number = () => Date.now()
): RunHandle<T> {
    let cancelled = false;
    let current: RunHandle<RunResult[]> | null = null;
    let last: CalibrationProgress = {
        stage: 'before',
        candidates: 0,
        runs: 0,
        elapsedMs: 0,
        budgetMs: 0,
        best: null,
    };
    let lastAt = now();
    let fail: (error: Error) => void = () => {};

    const promise = new Promise<T>((resolve, reject) => {
        fail = reject;
        job({
            now,
            shouldCancel: () => cancelled,
            onProgress: (p) => {
                last = p;
                lastAt = now();
                onProgress({ ...p, batchFraction: 0 });
            },
            evaluate: (requests) => {
                const handle = start(requests, {
                    onProgress: (p: SeedsProgress) => {
                        onProgress({
                            ...last,
                            elapsedMs: last.elapsedMs + now() - lastAt,
                            batchFraction: p.fraction,
                        });
                    },
                });
                current = handle;
                return handle.promise;
            },
        }).then(resolve, (error: unknown) => {
            if (cancelled) return;
            reject(error instanceof Error ? error : new RunError('The calibration stopped.'));
        });
    });

    return {
        promise,
        cancel: () => {
            cancelled = true;
            current?.cancel();
            current?.promise.catch(() => {});
            fail(new RunError(CANCELLED_MESSAGE));
        },
    };
}
