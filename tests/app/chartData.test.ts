import { describe, expect, it } from 'vitest';
import { busiestApproaches, fastRunChartSpecs, liveChartSpecs } from '../../src/app/ui/chartData';
import type { MetricSeries, SeriesPoint, SimMetrics } from '../../src/sim';

function series(): MetricSeries {
    const n = 600;
    const t = Array.from({ length: n }, (_, i) => i + 1);
    return {
        t,
        inNetwork: t.map((i) => Math.min(i, 20)),
        waitingToEnter: t.map(() => 1),
        completed: t.map(() => 0),
        meanSpeed: t.map(() => 8),
        delaySum: t.map((i) => (i % 10 === 0 ? 30 : 0)),
        delayCount: t.map((i) => (i % 10 === 0 ? 3 : 0)),
        queue: {
            a: t.map(() => 0),
            b: t.map((i) => (i > 100 ? 2 : 0)),
            c: t.map((i) => (i > 100 ? 5 : 0)),
        },
    };
}

const metrics = {
    warmupSeconds: 120,
    approaches: [{ edgeId: 'b', label: 'Murray Road, from North' }],
} as unknown as SimMetrics;

describe('liveChartSpecs', () => {
    it('builds cars, queues and delay on the same sim-time axis', () => {
        const specs = liveChartSpecs(series(), metrics);
        expect(specs.map((s) => s.id)).toEqual(['cars', 'queues', 'delay']);
        for (const s of specs) {
            expect(s.t).toHaveLength(600);
            expect(s.warmupSeconds).toBe(120);
            for (const line of s.lines) expect(line.y).toHaveLength(600);
        }
        expect(specs[0]?.lines.map((l) => l.label)).toEqual(['On the map', 'Waiting to enter']);
    });

    it('sums queues and names the busiest approaches', () => {
        const q = liveChartSpecs(series(), metrics)[1];
        expect(q?.lines.map((l) => l.id)).toEqual(['queue-all', 'queue-c', 'queue-b']);
        expect(q?.lines[0]?.y[300]).toBe(7);
        expect(q?.lines[2]?.label).toBe('Murray Road, from North');
        expect(busiestApproaches(series(), 1)).toEqual(['c']);
    });

    it('gives a rolling delay of 10 s a car where 3 cars shared 30 s', () => {
        const delay = liveChartSpecs(series(), metrics)[2]?.lines[0]?.y;
        expect(delay?.[0]).toBeNull();
        expect(delay?.[599]).toBeCloseTo(10, 9);
    });
});

describe('fastRunChartSpecs', () => {
    const point = (t: number, served: number, meanDelay: number): SeriesPoint =>
        ({
            simSeconds: t,
            metrics: {
                totals: { inNetwork: t / 60, waitingToEnter: 0 },
                queueNow: 1,
                approaches: [{ served, meanDelay: served > 0 ? meanDelay : null }],
            },
        }) as unknown as SeriesPoint;

    it('uses the point a minute and works out the delay of each minute', () => {
        const specs = fastRunChartSpecs(
            [point(60, 0, 0), point(120, 10, 4), point(180, 20, 6)],
            60
        );
        expect(specs[0]?.t).toEqual([60, 120, 180]);
        expect(specs[2]?.lines[0]?.y).toEqual([null, 4, 8]);
        expect(specs[1]?.lines).toHaveLength(1);
        expect(specs[0]?.warmupSeconds).toBe(60);
    });
});
