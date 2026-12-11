import { describe, expect, it } from 'vitest';
import {
    buildChart,
    downsample,
    linearScale,
    MAX_LINE_POINTS,
    nearestIndex,
    niceTicks,
    rollingRatio,
    tableRows,
    timeTicks,
} from '../../src/app/ui/chartScale';
import type { ChartSize, ChartSpec } from '../../src/app/ui/chartScale';

const SIZE: ChartSize = { width: 320, height: 150, left: 34, right: 8, top: 8, bottom: 32 };

describe('niceTicks', () => {
    it('rounds a range up to round steps', () => {
        const r = niceTicks(0, 87);
        expect(r.min).toBe(0);
        expect(r.max).toBe(100);
        expect(r.ticks).toEqual([0, 50, 100]);
    });

    it('keeps whole steps for counts', () => {
        const r = niceTicks(0, 3, 4, true);
        expect(r.ticks).toEqual([0, 1, 2, 3]);
    });

    it('handles a flat range and fractions without float noise', () => {
        expect(niceTicks(0, 0).ticks).toEqual([0, 0.5, 1]);
        expect(niceTicks(0, 0.7, 4).ticks).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
    });
});

describe('timeTicks', () => {
    it('uses minutes for a run under an hour', () => {
        const { ticks, axisTitle } = timeTicks(0, 600);
        expect(ticks.map((t) => t.value)).toEqual([0, 300, 600]);
        expect(ticks.map((t) => t.label)).toEqual(['0', '5', '10']);
        expect(axisTitle).toBe('Simulated time (minutes)');
    });

    it('uses min:s for a short span', () => {
        const { ticks } = timeTicks(0, 60);
        expect(ticks.map((t) => t.label)).toEqual(['0:00', '0:15', '0:30', '0:45', '1:00']);
        expect(ticks[0]?.value).toBe(0);
    });

    it('uses hours and minutes past an hour', () => {
        const { ticks, axisTitle } = timeTicks(0, 14400);
        expect(ticks.map((t) => t.label)).toEqual(['0:00', '1:00', '2:00', '3:00', '4:00']);
        expect(axisTitle).toBe('Simulated time (hours:minutes)');
    });
});

describe('linearScale', () => {
    it('maps the domain onto the range, including a flipped range', () => {
        const y = linearScale(0, 10, 100, 0);
        expect(y(0)).toBe(100);
        expect(y(10)).toBe(0);
        expect(y(2.5)).toBe(75);
        expect(linearScale(5, 5, 3, 9)(5)).toBe(3);
    });
});

describe('downsample', () => {
    it('keeps a short series as it is and leaves nulls out', () => {
        expect(downsample([0, 1, 2], [1, null, 3])).toEqual([
            { t: 0, y: 1 },
            { t: 2, y: 3 },
        ]);
    });

    it('caps a long series by averaging buckets', () => {
        const n = 14400; // four hours at one second
        const t = Array.from({ length: n }, (_, i) => i);
        const y = t.map((i) => i % 10);
        const pts = downsample(t, y);
        expect(pts.length).toBeLessThanOrEqual(MAX_LINE_POINTS);
        expect(pts.length).toBeGreaterThan(MAX_LINE_POINTS / 2);
        // Averages keep the level: mean of 0..9 is 4.5.
        expect(pts[3]?.y).toBeCloseTo(4.5, 0);
    });
});

describe('rollingRatio', () => {
    it('is the ratio of the window sums, null when empty', () => {
        const out = rollingRatio([0, 10, 0, 20, 0], [0, 1, 0, 3, 0], 2);
        expect(out).toEqual([null, 10, 10, 20 / 3, 20 / 3]);
        expect(rollingRatio([0, 0, 0, 0], [0, 0, 0, 0], 2)).toEqual([null, null, null, null]);
    });
});

describe('nearestIndex', () => {
    it('finds the closest time', () => {
        expect(nearestIndex([0, 1, 2, 3], 1.4)).toBe(1);
        expect(nearestIndex([0, 1, 2, 3], 1.6)).toBe(2);
        expect(nearestIndex([], 1)).toBe(-1);
    });
});

function spec(over: Partial<ChartSpec> = {}): ChartSpec {
    const t = Array.from({ length: 601 }, (_, i) => i);
    return {
        id: 'cars',
        title: 'Cars',
        yTitle: 'Cars',
        integer: true,
        decimals: 0,
        t,
        warmupSeconds: 120,
        lines: [
            { id: 'a', label: 'On the map', y: t.map((i) => Math.min(i / 10, 30)) },
            { id: 'b', label: 'Waiting', y: t.map(() => 2) },
        ],
        ...over,
    };
}

describe('buildChart', () => {
    it('scales a known series: axis 0 to 30 in whole steps, x from 0 to 10 minutes', () => {
        const model = buildChart(spec(), SIZE);
        expect(model.yDomain).toEqual([0, 30]);
        expect(model.yTicks.map((t) => t.label)).toEqual(['0', '10', '20', '30']);
        expect(model.xDomain).toEqual([0, 600]);
        expect(model.xTicks.map((t) => t.label)).toEqual(['0', '5', '10']);
        const { plot } = model;
        // 0 sits on the bottom edge, 40 on the top edge.
        expect(model.yTicks[0]?.y).toBe(plot.y + plot.height);
        expect(model.yTicks[3]?.y).toBe(plot.y);
        expect(model.xOf(0)).toBe(plot.x);
        expect(model.xOf(600)).toBe(plot.x + plot.width);
        expect(model.empty).toBe(false);
    });

    it('marks the warm-up and gives every line its own dash pattern', () => {
        const model = buildChart(spec(), SIZE);
        expect(model.warmup?.x0).toBe(model.plot.x);
        expect(model.warmup?.x1).toBeCloseTo(model.xOf(120), 6);
        expect(new Set(model.lines.map((l) => l.dash)).size).toBe(2);
        expect(
            model.lines.every((l) => l.points <= MAX_LINE_POINTS && l.path.startsWith('M'))
        ).toBe(true);
    });

    it('draws an empty chart with a sensible axis, not NaN', () => {
        const model = buildChart(spec({ t: [], lines: [{ id: 'a', label: 'A', y: [] }] }), SIZE);
        expect(model.empty).toBe(true);
        expect(model.lines[0]?.path).toBe('');
        expect(model.yDomain[1]).toBeGreaterThan(0);
        expect(model.xDomain).toEqual([0, 60]);
        expect(model.warmup === null || Number.isFinite(model.warmup.x1)).toBe(true);
    });
});

describe('tableRows', () => {
    it('samples at most 12 evenly spaced times including the first and last', () => {
        const rows = tableRows(spec());
        expect(rows.length).toBe(12);
        expect(rows[0]?.t).toBe(0);
        expect(rows[11]?.t).toBe(600);
        expect(rows[11]?.values).toEqual([30, 2]);
    });

    it('has no rows for no data and no repeats for a short series', () => {
        expect(tableRows(spec({ t: [], lines: [] }))).toEqual([]);
        expect(
            tableRows(spec({ t: [0, 1, 2], lines: [{ id: 'a', label: 'A', y: [1, 2, 3] }] })).length
        ).toBe(3);
    });
});
