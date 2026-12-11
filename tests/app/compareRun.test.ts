import { describe, expect, it } from 'vitest';
import { RunError } from '../../src/sim';
import type { RunResult } from '../../src/sim';
import { runComparison, seedList } from '../../src/app/compareRun';
import type { RunSeedsFn } from '../../src/app/compareRun';
import type { RunHandle } from '../../src/app/headless';

const fake = (seed: number, delay: number): RunResult =>
    ({
        seed,
        scenarioId: null,
        warmupSeconds: 0,
        durationSeconds: 60,
        simSeconds: 60,
        metrics: {
            t: 60,
            warmupSeconds: 0,
            measuring: true,
            totals: { generated: 10, entered: 10, completed: 8, inNetwork: 2, waitingToEnter: 0 },
            window: {
                seconds: 60,
                generated: 10,
                entered: 10,
                completed: 8,
                meanTravelTime: 30,
                meanTravelTimeInNetwork: 30,
                stopsPerVehicle: 1,
                meanSpeed: 8,
                meanDelay: delay,
                throughputPerHour: 480,
            },
            unfinished: 2,
            queueNow: 0,
            gridlocked: false,
            gridlockedAt: null,
            approaches: [],
            byType: [],
            exits: [],
            waitingByNode: [],
            bottleneck: null,
        },
        atWarmupEnd: null,
        series: [],
        demandProblems: [],
    }) as RunResult;

describe('runComparison', () => {
    it('runs the baseline then each proposal on the same seeds and compares them', async () => {
        const started: (string | null)[] = [];
        const seedsUsed: number[][] = [];
        const start: RunSeedsFn = (base, seeds, options) => {
            started.push(base.scenarioId);
            seedsUsed.push([...seeds]);
            const extra = base.scenarioId === 'a' ? 2 : 0;
            options?.onProgress?.({ fraction: 1, finished: seeds.length, total: seeds.length });
            return {
                promise: Promise.resolve(seeds.map((s) => fake(s, 10 + s * 0.1 + extra))),
                cancel: () => {},
            };
        };
        const progress: number[] = [];
        const handle = runComparison(
            {
                projectText: '{}',
                baseline: { id: null, name: 'Base map' },
                proposals: [{ id: 'a', name: 'Longer green' }],
                seeds: seedList(4),
                warmupSeconds: 0,
                durationSeconds: 60,
            },
            (p) => progress.push(p.fraction),
            start
        );
        const result = await handle.promise;
        expect(started).toEqual([null, 'a']);
        expect(seedsUsed).toEqual([
            [1, 2, 3, 4],
            [1, 2, 3, 4],
        ]);
        expect(progress).toEqual([0.5, 1]);
        expect(result.seeds).toEqual([1, 2, 3, 4]);
        const delay = result.rows.find((r) => r.key === 'delay');
        expect(delay?.proposals[0]?.diff.summary?.mean).toBeCloseTo(2, 10);
        expect(delay?.proposals[0]?.verdict).toBe('worse');
    });

    it('cancels the run in progress and rejects', async () => {
        let cancelledInner = false;
        const start: RunSeedsFn = () =>
            ({
                promise: new Promise<RunResult[]>(() => {}),
                cancel: () => {
                    cancelledInner = true;
                },
            }) satisfies RunHandle<RunResult[]>;
        const handle = runComparison(
            {
                projectText: '{}',
                baseline: { id: null, name: 'Base map' },
                proposals: [{ id: 'a', name: 'A' }],
                seeds: seedList(3),
                warmupSeconds: 0,
                durationSeconds: 60,
            },
            () => {},
            start
        );
        handle.cancel();
        await expect(handle.promise).rejects.toBeInstanceOf(RunError);
        expect(cancelledInner).toBe(true);
    });

    it('rejects when a run fails', async () => {
        const start: RunSeedsFn = () => ({
            promise: Promise.reject(new RunError('boom')),
            cancel: () => {},
        });
        const handle = runComparison(
            {
                projectText: '{}',
                baseline: { id: null, name: 'Base map' },
                proposals: [],
                seeds: seedList(3),
                warmupSeconds: 0,
                durationSeconds: 60,
            },
            () => {},
            start
        );
        await expect(handle.promise).rejects.toThrow('boom');
    });
});
