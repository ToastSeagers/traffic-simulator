import { describe, expect, it } from 'vitest';
import { describeChart, valueText } from '../../src/app/ui/chart';
import type { ChartSpec } from '../../src/app/ui/chartScale';

const spec = (unit?: string): ChartSpec => ({
    id: 'x',
    title: 'Mean delay, last 5 minutes',
    yTitle: 'Seconds per car',
    integer: false,
    t: [60, 120],
    lines: [{ id: 'delay', label: 'Mean delay', y: [80.25, 95.8] }],
    warmupSeconds: 300,
    decimals: 1,
    ...(unit === undefined ? {} : { unit }),
});

describe('chart words', () => {
    it('quotes a delay with its unit', () => {
        expect(describeChart(spec(' s'))).toContain('Latest: Mean delay 95.8 s.');
    });

    it('quotes a count without one, and "none" for a gap', () => {
        expect(describeChart(spec())).toContain('Latest: Mean delay 95.8.');
        expect(valueText(null, 1, ' s')).toBe('none');
    });
});
