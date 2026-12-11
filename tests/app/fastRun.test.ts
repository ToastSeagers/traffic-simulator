import { describe, expect, it } from 'vitest';
import { formatDuration, summaryLine } from '../../src/app/ui/fastRun';
import type { RunResult } from '../../src/sim';

const result = (simSeconds: number): RunResult => ({ seed: 3, simSeconds }) as unknown as RunResult;

describe('fast run summary', () => {
    it('says "under a second" rather than "0 s" for a very quick run', () => {
        const line = summaryLine(result(300), 0.1);
        expect(line).toContain('5 min simulated in under a second');
        expect(line).not.toContain('in 0 s');
    });

    it('gives the real time and speed for a longer run', () => {
        const line = summaryLine(result(3600), 12);
        expect(line).toContain(`Run 3: ${formatDuration(3600)} simulated in 12 s`);
        expect(line).toContain('300 times faster');
    });
});
