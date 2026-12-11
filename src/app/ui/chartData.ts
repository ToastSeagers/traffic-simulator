import type { MetricSeries, SeriesPoint, SimMetrics } from '../../sim';
import { rollingRatio } from './chartScale';
import type { ChartSpec } from './chartScale';

/*
 * Turns the metrics series into the charts of EXP-04 (pure, no DOM, tested). The live charts read
 * the one-second series of the running simulation; the Fast run charts read the point a minute
 * that a run returns. Both use simulated time.
 */

/** The window of the live "mean delay" line, in simulated seconds. */
export const DELAY_WINDOW_SECONDS = 300;
/** How many approaches get their own queue line; the rest are inside "All approaches". */
export const QUEUE_LINES = 3;

/** Approach ids with the highest queue seen in the series, most first (ties by id, so it is stable). */
export function busiestApproaches(series: MetricSeries, count = QUEUE_LINES): string[] {
    const peaks = Object.entries(series.queue).map(
        ([id, column]) => [id, column.reduce((max, v) => Math.max(max, v), 0)] as const
    );
    return peaks
        .filter(([, peak]) => peak > 0)
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .slice(0, count)
        .map(([id]) => id);
}

/** The three charts for the running simulation. */
export function liveChartSpecs(series: MetricSeries, metrics: SimMetrics): ChartSpec[] {
    const t = series.t;
    const warmup = metrics.warmupSeconds;
    const names = new Map(metrics.approaches.map((a) => [a.edgeId, a.label]));
    const total = t.map((_, i) =>
        Object.values(series.queue).reduce((sum, column) => sum + (column[i] ?? 0), 0)
    );
    return [
        {
            id: 'cars',
            title: 'Cars over time',
            yTitle: 'Cars',
            integer: true,
            decimals: 0,
            t,
            warmupSeconds: warmup,
            lines: [
                { id: 'in-network', label: 'On the map', y: series.inNetwork },
                { id: 'waiting', label: 'Waiting to enter', y: series.waitingToEnter },
            ],
        },
        {
            id: 'queues',
            title: 'Queues over time',
            yTitle: 'Cars in a queue',
            integer: true,
            decimals: 0,
            t,
            warmupSeconds: warmup,
            lines: [
                { id: 'queue-all', label: 'All approaches', y: total },
                ...busiestApproaches(series).map((id) => ({
                    id: `queue-${id}`,
                    label: names.get(id) ?? id,
                    y: series.queue[id] ?? [],
                })),
            ],
        },
        {
            id: 'delay',
            title: 'Mean delay, last 5 minutes',
            yTitle: 'Seconds per car',
            unit: ' s',
            integer: false,
            decimals: 1,
            t,
            warmupSeconds: warmup,
            lines: [
                {
                    id: 'delay',
                    label: 'Mean delay',
                    y: rollingRatio(series.delaySum, series.delayCount, DELAY_WINDOW_SECONDS),
                },
            ],
        },
    ];
}

/** The same three charts (queue as one line) for a finished fast run, from its point a minute. */
export function fastRunChartSpecs(points: readonly SeriesPoint[], warmup: number): ChartSpec[] {
    const t = points.map((p) => p.simSeconds);
    // The delay of the minute: the change in (vehicles served x mean delay) over the change in vehicles served.
    let lastServed = 0;
    let lastSum = 0;
    const delay = points.map((p) => {
        let served = 0;
        let sum = 0;
        for (const a of p.metrics.approaches) {
            served += a.served;
            sum += a.served * (a.meanDelay ?? 0);
        }
        const dServed = served - lastServed;
        const result = dServed > 0 ? (sum - lastSum) / dServed : null;
        lastServed = served;
        lastSum = sum;
        return result;
    });
    return [
        {
            id: 'cars',
            title: 'Cars over time',
            yTitle: 'Cars',
            integer: true,
            decimals: 0,
            t,
            warmupSeconds: warmup,
            lines: [
                {
                    id: 'in-network',
                    label: 'On the map',
                    y: points.map((p) => p.metrics.totals.inNetwork),
                },
                {
                    id: 'waiting',
                    label: 'Waiting to enter',
                    y: points.map((p) => p.metrics.totals.waitingToEnter),
                },
            ],
        },
        {
            id: 'queues',
            title: 'Queues over time',
            yTitle: 'Cars in a queue',
            integer: true,
            decimals: 0,
            t,
            warmupSeconds: warmup,
            lines: [
                {
                    id: 'queue-all',
                    label: 'All approaches',
                    y: points.map((p) => p.metrics.queueNow),
                },
            ],
        },
        {
            id: 'delay',
            title: 'Mean delay, per minute',
            yTitle: 'Seconds per car',
            unit: ' s',
            integer: false,
            decimals: 1,
            t,
            warmupSeconds: warmup,
            lines: [{ id: 'delay', label: 'Mean delay', y: delay }],
        },
    ];
}
