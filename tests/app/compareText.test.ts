import { describe, expect, it } from 'vitest';
import {
    differenceRange,
    differenceText,
    excludedLines,
    fewRunsLine,
    formatChange,
    formatPercent,
    meanText,
    plusMinus,
    setupLine,
    verdictSentence,
} from '../../src/app/ui/compareText';
import { summarise } from '../../src/sim';
import type { Comparison, ComparisonRow, ProposalCell } from '../../src/sim';
import { pairedDifference, verdictFor } from '../../src/sim';

const cellFor = (base: number[], prop: number[]): ProposalCell => {
    const diff = pairedDifference(base, prop, 0.5);
    return {
        name: 'Longer green',
        values: prop,
        summary: summarise(prop),
        excluded: 0,
        diff,
        verdict: verdictFor(diff, 'lower', 'seconds'),
    };
};
const row = (cell: ProposalCell): ComparisonRow => ({
    key: 'delay',
    group: 'overall',
    label: 'Mean delay at junctions',
    metric: 'mean_delay_s',
    item: null,
    unit: 'seconds',
    direction: 'lower',
    baseline: { name: 'Base map', values: [], summary: null, excluded: 0 },
    proposals: [cell],
});

describe('comparison wording', () => {
    it('formats figures, changes and percentages', () => {
        expect(formatChange(-3.14, 'seconds')).toBe('-3.1 s');
        expect(formatChange(2, 'seconds')).toBe('+2.0 s');
        expect(formatChange(0.001, 'stops')).toBe('0.00');
        expect(formatPercent(-0.262)).toBe('-26%');
        expect(formatPercent(0.1)).toBe('+10%');
    });

    it('shows a mean with its plus-or-minus and its range', () => {
        const s = summarise([2, 4, 4, 4, 5, 5, 7, 9]);
        expect(plusMinus(s, 'seconds')).toBe('5.0 \u00b1 1.8 s');
        expect(meanText(s, 'seconds')).toBe('5.0 s (95% range 3.2 to 6.8 s)');
        expect(meanText(summarise([4]), 'seconds')).toBe('4.0 s (one run, no range)');
        expect(plusMinus(null, 'seconds')).toBe('None');
    });

    it('describes a clear change plainly, and an unclear one without claiming a difference', () => {
        const base = [10, 12, 11, 13, 12, 10];
        const better = cellFor(
            base,
            base.map((v) => v - 3)
        );
        expect(better.verdict).toBe('better');
        expect(differenceText(better, 'seconds')).toMatch(/^-3\.0 s \(-26%\)$/);
        expect(differenceRange(better, 'seconds')).toBe('95% range -3.0 to -3.0 s');
        expect(verdictSentence(row(better), better, 'Base map')).toContain(
            'lower mean delay at junctions than Base map, by 3.0 s'
        );

        const same = cellFor(base, [11, 11, 12, 12.5, 11, 11.5]);
        expect(same.verdict).toBe('unclear');
        const words = verdictSentence(row(same), same, 'Base map');
        expect(words).toContain('No clear difference');
        expect(words).toContain('not proof');
    });

    it('drops the percentage when the baseline is near zero', () => {
        const cell = cellFor([0.1, 0.2, 0.1], [0.3, 0.4, 0.3]);
        expect(cell.diff.fraction).toBeNull();
        expect(differenceText(cell, 'seconds')).toBe('+0.2 s');
    });

    it('warns about few runs and lists left-out runs', () => {
        const c = {
            seeds: [1, 2, 3],
            warmupSeconds: 300,
            durationSeconds: 1800,
            excluded: [{ scenario: 'Longer green', seed: 2, problem: 'gridlock' }],
        } as unknown as Comparison;
        expect(fewRunsLine(c)).toContain('Only 3 runs');
        expect(fewRunsLine({ ...c, seeds: new Array<number>(10).fill(1) })).toBeNull();
        expect(setupLine(c)).toBe(
            '3 runs of each scenario (run numbers 1 to 3), 30 min measured, after a 5 min warm-up. Every scenario got the same traffic in each run.'
        );
        const lines = excludedLines(c);
        expect(lines[0]).toContain('Longer green, run 2: gridlocked');
        expect(lines.at(-1)).toContain('Unreliable');
        expect(excludedLines({ ...c, excluded: [] })).toEqual([]);
    });
});
