import { RunError } from '../sim';
import type { RunProgress, RunRequest, RunResult, WorkerRequest, WorkerResponse } from '../sim';

/** The part of a Worker this module uses, so tests can stand in for it. */
export interface WorkerLike {
    postMessage(message: WorkerRequest): void;
    terminate(): void;
    onmessage: ((event: { data: WorkerResponse }) => void) | null;
    onerror: ((event: { message?: string }) => void) | null;
}
export type WorkerFactory = () => WorkerLike;

/** A run in progress: its answer, and a way to stop it. */
export interface RunHandle<T> {
    promise: Promise<T>;
    /** Stops the run and frees its workers. The promise rejects with a RunError. */
    cancel(): void;
}

export const CANCELLED_MESSAGE = 'The run was cancelled.';

/** Starts the real module worker. Vite bundles it into dist/assets/ at build time. */
export function createRunWorker(): WorkerLike {
    return new Worker(new URL('./headless.worker.ts', import.meta.url), {
        type: 'module',
    }) as unknown as WorkerLike;
}

/** How many workers to run at once: one fewer than the processors, at least 1 and at most 4. */
export function defaultWorkerCount(hardwareConcurrency: number | undefined): number {
    const cores = hardwareConcurrency ?? 2;
    return Math.min(4, Math.max(1, Math.floor(cores) - 1));
}

/** Runs one request in its own worker. The worker is gone when the promise settles. */
export function runHeadless(
    request: RunRequest,
    onProgress: (progress: RunProgress) => void = () => {},
    factory: WorkerFactory = createRunWorker
): RunHandle<RunResult> {
    let worker: WorkerLike | null = null;
    let fail: (error: RunError) => void = () => {};
    const promise = new Promise<RunResult>((resolve, reject) => {
        fail = (error) => reject(error);
        try {
            worker = factory();
        } catch {
            reject(new RunError('This browser could not start a background run.'));
            return;
        }
        const w = worker;
        w.onmessage = (event) => {
            const message = event.data;
            if (message.type === 'progress') {
                onProgress(message);
                return;
            }
            w.terminate();
            if (message.type === 'done') resolve(message.result);
            else reject(new RunError(message.message));
        };
        w.onerror = () => {
            w.terminate();
            reject(new RunError('The background run stopped because of an unexpected problem.'));
        };
        w.postMessage({ type: 'run', request });
    });
    return {
        promise,
        cancel: () => {
            const w = worker;
            if (w) w.terminate();
            fail(new RunError(CANCELLED_MESSAGE));
        },
    };
}

export interface SeedsProgress {
    /** 0 to 1 over all the seeds. */
    fraction: number;
    finished: number;
    total: number;
}

/** Options for running several requests a few workers at a time. */
export interface PoolOptions {
    maxWorkers?: number;
    onProgress?: (progress: SeedsProgress) => void;
    factory?: WorkerFactory;
}

/**
 * Runs the same request for several seeds, a few workers at a time. The results come back in the
 * order of `seeds`, whichever run finishes first. One failure cancels the rest.
 */
export function runSeeds(
    base: Omit<RunRequest, 'seed'>,
    seeds: readonly number[],
    options: PoolOptions = {}
): RunHandle<RunResult[]> {
    return runRequests(
        seeds.map((seed) => ({ ...base, seed })),
        options
    );
}

/**
 * Runs any list of requests, a few workers at a time (the signal optimiser sends several plans and
 * seeds in one go, EXP-07). The results come back in the order of `requests`. One failure cancels
 * the rest.
 */
export function runRequests(
    requests: readonly RunRequest[],
    options: PoolOptions = {}
): RunHandle<RunResult[]> {
    const maxWorkers = Math.max(
        1,
        options.maxWorkers ??
            defaultWorkerCount(
                typeof navigator === 'undefined' ? undefined : navigator.hardwareConcurrency
            )
    );
    const total = requests.length;
    const results: (RunResult | undefined)[] = new Array<RunResult | undefined>(total);
    const fractions = new Array<number>(total).fill(0);
    const active = new Map<number, RunHandle<RunResult>>();
    let next = 0;
    let finished = 0;
    let stopped = false;

    const report = (): void => {
        const sum = fractions.reduce((a, b) => a + b, 0);
        options.onProgress?.({ fraction: total === 0 ? 1 : sum / total, finished, total });
    };
    const cancelAll = (): void => {
        stopped = true;
        for (const handle of active.values()) handle.cancel();
        active.clear();
    };

    let fail: (error: Error) => void = () => {};
    const promise = new Promise<RunResult[]>((resolve, reject) => {
        fail = reject;
        const launch = (): void => {
            while (!stopped && active.size < maxWorkers && next < total) {
                const index = next++;
                const handle = runHeadless(
                    requests[index] as RunRequest,
                    (p) => {
                        fractions[index] = p.fraction;
                        report();
                    },
                    options.factory
                );
                active.set(index, handle);
                handle.promise.then(
                    (result) => {
                        if (stopped) return;
                        active.delete(index);
                        results[index] = result;
                        fractions[index] = 1;
                        finished++;
                        report();
                        if (finished === total) resolve(results as RunResult[]);
                        else launch();
                    },
                    (error: unknown) => {
                        if (stopped) return;
                        cancelAll();
                        reject(error instanceof Error ? error : new RunError('The run failed.'));
                    }
                );
            }
        };
        if (total === 0) resolve([]);
        else launch();
    });
    return {
        promise,
        cancel: () => {
            cancelAll();
            fail(new RunError(CANCELLED_MESSAGE));
        },
    };
}
