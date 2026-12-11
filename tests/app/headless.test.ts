import { describe, expect, it } from 'vitest';
import type { RunRequest, RunResult, WorkerRequest, WorkerResponse } from '../../src/sim';
import { RunError } from '../../src/sim';
import { defaultWorkerCount, runHeadless, runSeeds } from '../../src/app/headless';
import type { WorkerLike } from '../../src/app/headless';

/** A stand-in worker: the test decides when it answers. */
class FakeWorker implements WorkerLike {
    onmessage: ((event: { data: WorkerResponse }) => void) | null = null;
    onerror: ((event: { message?: string }) => void) | null = null;
    terminated = false;
    request: RunRequest | null = null;
    postMessage(message: WorkerRequest): void {
        this.request = message.request;
    }
    terminate(): void {
        this.terminated = true;
    }
    send(data: WorkerResponse): void {
        this.onmessage?.({ data });
    }
}

const fakeResult = (seed: number): RunResult => ({
    seed,
    scenarioId: null,
    warmupSeconds: 0,
    durationSeconds: 1,
    simSeconds: 1,
    metrics: {
        vehicles: seed,
        inflowPerMin: 0,
        outflowPerMin: 0,
        avgJourneySeconds: 0,
        waitingToEnter: 0,
        bottleneck: 'None',
    },
    atWarmupEnd: null,
    series: [],
    demandProblems: [],
});

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const base = { projectText: '{}', scenarioId: null, warmupSeconds: 0, durationSeconds: 1 };

function farm() {
    const workers: FakeWorker[] = [];
    return {
        workers,
        factory: () => {
            const w = new FakeWorker();
            workers.push(w);
            return w;
        },
    };
}

describe('runHeadless', () => {
    it('sends the request, passes progress on and resolves with the result', async () => {
        const { workers, factory } = farm();
        const seen: number[] = [];
        const handle = runHeadless({ ...base, seed: 5 }, (p) => seen.push(p.fraction), factory);
        const w = workers[0] as FakeWorker;
        expect(w.request?.seed).toBe(5);
        w.send({ type: 'progress', simSeconds: 1, totalSeconds: 2, fraction: 0.5 });
        w.send({ type: 'done', result: fakeResult(5) });
        expect((await handle.promise).seed).toBe(5);
        expect(seen).toEqual([0.5]);
        expect(w.terminated).toBe(true);
    });

    it('rejects with the worker error message', async () => {
        const { workers, factory } = farm();
        const handle = runHeadless({ ...base, seed: 1 }, undefined, factory);
        (workers[0] as FakeWorker).send({ type: 'error', message: 'This file is not a map.' });
        await expect(handle.promise).rejects.toThrow('This file is not a map.');
    });

    it('cancel terminates the worker and rejects', async () => {
        const { workers, factory } = farm();
        const handle = runHeadless({ ...base, seed: 1 }, undefined, factory);
        handle.cancel();
        await expect(handle.promise).rejects.toBeInstanceOf(RunError);
        expect((workers[0] as FakeWorker).terminated).toBe(true);
    });
});

describe('runSeeds', () => {
    it('runs at most maxWorkers at once and returns results in seed order', async () => {
        const { workers, factory } = farm();
        const handle = runSeeds(base, [1, 2, 3, 4], { maxWorkers: 2, factory });
        expect(workers).toHaveLength(2);
        // The second seed finishes first; the third starts as soon as a worker is free.
        (workers[1] as FakeWorker).send({ type: 'done', result: fakeResult(2) });
        await tick();
        expect(workers).toHaveLength(3);
        (workers[0] as FakeWorker).send({ type: 'done', result: fakeResult(1) });
        await tick();
        (workers[3] as FakeWorker).send({ type: 'done', result: fakeResult(4) });
        (workers[2] as FakeWorker).send({ type: 'done', result: fakeResult(3) });
        expect((await handle.promise).map((r) => r.seed)).toEqual([1, 2, 3, 4]);
    });

    it('cancel stops every worker; one failure cancels the others', async () => {
        const a = farm();
        const first = runSeeds(base, [1, 2], { maxWorkers: 2, factory: a.factory });
        first.cancel();
        await expect(first.promise).rejects.toBeInstanceOf(RunError);
        expect(a.workers.every((w) => w.terminated)).toBe(true);

        const b = farm();
        const second = runSeeds(base, [1, 2], { maxWorkers: 2, factory: b.factory });
        (b.workers[0] as FakeWorker).send({ type: 'error', message: 'Bad map.' });
        await expect(second.promise).rejects.toThrow('Bad map.');
        expect(b.workers.every((w) => w.terminated)).toBe(true);
    });

    it('reports combined progress', () => {
        const { workers, factory } = farm();
        const seen: number[] = [];
        runSeeds(base, [1, 2], {
            maxWorkers: 2,
            factory,
            onProgress: (p) => seen.push(p.fraction),
        });
        (workers[0] as FakeWorker).send({
            type: 'progress',
            simSeconds: 1,
            totalSeconds: 1,
            fraction: 1,
        });
        expect(seen).toEqual([0.5]);
    });
});

describe('defaultWorkerCount', () => {
    it('is one fewer than the processors, between 1 and 4', () => {
        expect(defaultWorkerCount(1)).toBe(1);
        expect(defaultWorkerCount(4)).toBe(3);
        expect(defaultWorkerCount(32)).toBe(4);
        expect(defaultWorkerCount(undefined)).toBe(1);
    });
});
