import { describe, expect, it } from 'vitest';
import {
    CSV_BOM,
    commentLine,
    csvCell,
    csvFile,
    formatNumber,
    guardFormula,
    toCSV,
} from '../../src/app/export/csv';

describe('toCSV (EXP-05)', () => {
    it('escapes commas, quotes and line breaks in a name', () => {
        expect(csvCell('Main Rd, "north"')).toBe('"Main Rd, ""north"""');
        expect(csvCell('two\nlines')).toBe('"two\nlines"');
        expect(csvCell('plain')).toBe('plain');
    });

    it('gives the exact text for known rows, with CRLF line ends', () => {
        const text = toCSV([
            ['scenario', 'run', 'metric', 'approach_or_exit', 'value'],
            ['Base map', 1, 'mean_delay_s', 'Main Rd, "north"', 12.34567],
            ['Base map', 2, 'mean_delay_s', null, null],
        ]);
        expect(text).toBe(
            'scenario,run,metric,approach_or_exit,value\r\n' +
                'Base map,1,mean_delay_s,"Main Rd, ""north""",12.3457\r\n' +
                'Base map,2,mean_delay_s,,\r\n'
        );
    });

    it('writes numbers with a dot, no thousands separator and no exponent', () => {
        expect(formatNumber(1234567.891)).toBe('1234567.891');
        expect(formatNumber(0.5)).toBe('0.5');
        expect(formatNumber(3)).toBe('3');
        expect(formatNumber(0.00000001)).toBe('0');
        expect(formatNumber(-0.00001)).toBe('0');
        expect(formatNumber(NaN)).toBe('');
        expect(formatNumber(Infinity)).toBe('');
        expect(formatNumber(null)).toBe('');
    });

    it('guards text that a spreadsheet would run as a formula', () => {
        for (const bad of ['=SUM(A1)', '+1', '-1+2', '@cmd', '\tx', '\rx']) {
            expect(guardFormula(bad)).toBe(`'${bad}`);
        }
        expect(guardFormula('Main Rd')).toBe('Main Rd');
        expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    });

    it('leaves negative numbers as numbers, because only text is guarded', () => {
        expect(csvCell(-3.1)).toBe('-3.1');
        expect(csvCell('-3.1')).toBe("'-3.1");
    });
});

describe('csvFile', () => {
    it('starts with the byte order mark, then comment lines, then the header', () => {
        const text = csvFile({
            comments: ['Map: Murray, Kenilworth', 'Units: _s is seconds'],
            header: ['a', 'b'],
            rows: [[1, 'x']],
        });
        expect(text).toBe(
            `${CSV_BOM}# Map: Murray, Kenilworth\r\n# Units: _s is seconds\r\na,b\r\n1,x\r\n`
        );
    });

    it('keeps a comment on one line', () => {
        expect(commentLine('one\ntwo')).toBe('# one two\r\n');
    });
});
