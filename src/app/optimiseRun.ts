import { optimiseSignals, RunError } from '../sim';
import type { OptimiseProgress, OptimiseRequest, OptimiseResult, RunResult } from '../sim';
import { CANCELLED_MESSAGE, runRequests } from './headless';
import type { RunHandle, SeedsProgress } from './headless';

/*
 * Runs the signal timing optimiser (EXP-07) from the page. The search itself only picks which plans
 * to try next, which takes no time; every simulation it asks for runs in the Web Worker pool
 * (`runRequests`), never on the page. No DOM, and the pool is injectable so tests need no workers.
 */

export type RunRequestsFn = typeof runRequests;

export interface OptimiseRunProgress extends OptimiseProgress {
    /** 0 to 1 within the batch of runs being done now. */
    batchFraction: number;
}

export function runOptimiser(
    request: OptimiseRequest,
    onProgress: (progress: OptimiseRunProgress) => void = () => {},
    start: RunRequestsFn = runRequests,
    now: () => number = () => Date.now()
): RunHandle<OptimiseResult> {
    let cancelled = false;
    let current: RunHandle<RunResult[]> | null = null;
    let last: OptimiseProgress | null = null;
    let lastAt = 0;
    let fail: (error: Error) => void = () => {};

    const promise = new Promise<OptimiseResult>((resolve, reject) => {
        fail = reject;
        optimiseSignals(request, {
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
                        // The search reports between batches; keep the clock moving in between.
                        if (last) {
                            onProgress({
                                ...last,
                                elapsedMs: last.elapsedMs + now() - lastAt,
                                batchFraction: p.fraction,
                            });
                        }
                    },
                });
                current = handle;
                return handle.promise;
            },
        }).then(resolve, (error: unknown) => {
            if (cancelled) return;
            reject(error instanceof Error ? error : new RunError('The optimiser stopped.'));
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
