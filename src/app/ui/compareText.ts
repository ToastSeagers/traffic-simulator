import type {
    Comparison,
    ComparisonRow,
    MeasureUnit,
    ProposalCell,
    RowVerdict,
    Summary,
} from '../../sim';

/*
 * The comparison in plain words (EXP-03). Pure functions, tested without a page. The aim is to say
 * what the runs show and no more: a range, not a bare mean, and "no clear difference" when the
 * range of the difference includes zero.
 */

export const VERDICT_WORDS: Record<RowVerdict, string> = {
    better: 'Better',
    worse: 'Worse',
    unclear: 'No clear difference',
    unreliable: 'Unreliable',
};

/** Below this many runs the result is called out as rough. */
export const ROUGH_BELOW = 10;

function fixed(value: number, unit: MeasureUnit): string {
    if (unit === 'perHour') return Math.round(value).toLocaleString('en-ZA');
    if (unit === 'stops') return value.toFixed(2);
    return value.toFixed(1);
}

const UNIT_SUFFIX: Record<MeasureUnit, string> = {
    seconds: ' s',
    perHour: ' veh/h',
    cars: '',
    stops: '',
};

/** A figure with its unit, "12.4 s". */
export function formatValue(value: number, unit: MeasureUnit): string {
    return fixed(value, unit) + UNIT_SUFFIX[unit];
}

/** A number with its sign and no unit, "+3.1" or "-0.40". A change that rounds to zero has no sign. */
function signed(value: number, unit: MeasureUnit): string {
    const text = fixed(Math.abs(value), unit);
    const zero = Number(text.replace(/\s/g, '')) === 0;
    return (zero ? '' : value < 0 ? '-' : '+') + text;
}

/** A change with its sign and unit, "+3.1 s". */
export function formatChange(value: number, unit: MeasureUnit): string {
    return signed(value, unit) + UNIT_SUFFIX[unit];
}

/** A percentage change with its sign, "-26%". */
export function formatPercent(fraction: number): string {
    const pct = Math.round(fraction * 100);
    return `${pct > 0 ? '+' : ''}${pct}%`;
}

/** "12.4 s, 95% range 11.1 to 13.7 s": the mean and the range the true mean probably lies in. */
export function meanText(summary: Summary | null, unit: MeasureUnit): string {
    if (summary === null) return 'No figure';
    const mean = formatValue(summary.mean, unit);
    if (summary.low === null || summary.high === null) return `${mean} (one run, no range)`;
    return `${mean} (95% range ${fixed(summary.low, unit)} to ${formatValue(summary.high, unit)})`;
}

/** The short form for a table cell, "12.4 ± 1.3 s". */
export function plusMinus(summary: Summary | null, unit: MeasureUnit): string {
    if (summary === null) return 'None';
    if (summary.halfWidth === null) return formatValue(summary.mean, unit);
    return `${fixed(summary.mean, unit)} \u00b1 ${fixed(summary.halfWidth, unit)}${UNIT_SUFFIX[unit]}`;
}

/** The spread of the runs, "runs from 10.2 to 14.9 s". */
export function spreadText(summary: Summary | null, unit: MeasureUnit): string {
    if (summary === null || summary.n < 2) return '';
    return `runs from ${fixed(summary.min, unit)} to ${formatValue(summary.max, unit)}`;
}

/** The difference for a table cell: "-3.1 s (-26%)", or without a percentage when the base is near zero. */
export function differenceText(cell: ProposalCell, unit: MeasureUnit): string {
    const s = cell.diff.summary;
    if (s === null) return 'None';
    const change = formatChange(s.mean, unit);
    return cell.diff.fraction === null
        ? change
        : `${change} (${formatPercent(cell.diff.fraction)})`;
}

/** The range of the difference, "95% range -4.4 to -1.8 s", or "" when there is none. */
export function differenceRange(cell: ProposalCell, unit: MeasureUnit): string {
    const s = cell.diff.summary;
    if (s === null || s.low === null || s.high === null) return '';
    return `95% range ${signed(s.low, unit)} to ${formatChange(s.high, unit)}`;
}

/** Why a verdict is "unreliable", for the cell's note. */
export function unreliableNote(row: ComparisonRow, cell: ProposalCell): string {
    const skipped = row.baseline.excluded + cell.excluded;
    return `${skipped} ${skipped === 1 ? 'run was' : 'runs were'} left out (see the warning above)`;
}

/** What the verdict means for this row, a full sentence for the cell's tooltip and the summary. */
export function verdictSentence(row: ComparisonRow, cell: ProposalCell, baseName: string): string {
    const what = row.label.toLowerCase();
    switch (cell.verdict) {
        case 'better':
        case 'worse': {
            const s = cell.diff.summary as Summary;
            const dir = s.mean < 0 ? 'lower' : 'higher';
            const size = formatChange(Math.abs(s.mean), row.unit).replace(/^\+/, '');
            return `${cell.name} has ${dir} ${what} than ${baseName}, by ${size} on average, and the whole 95% range is on that side of zero.`;
        }
        case 'unclear':
            return `No clear difference in ${what} between ${cell.name} and ${baseName} at this many runs. That is not proof they are the same: more runs may show a small difference.`;
        case 'unreliable':
            return `${unreliableNote(row, cell)}, so no verdict is given for ${what}.`;
    }
}

/** The line above the table: how many runs, how long, which seeds. */
export function setupLine(c: Comparison): string {
    const n = c.seeds.length;
    const min = (s: number): string => `${Math.round(s / 60)} min`;
    const first = c.seeds[0] as number;
    const last = c.seeds[n - 1] as number;
    const seeds = n === 1 ? `run number ${first}` : `run numbers ${first} to ${last}`;
    const warm = c.warmupSeconds > 0 ? `, after a ${min(c.warmupSeconds)} warm-up` : '';
    return `${n} ${n === 1 ? 'run' : 'runs'} of each scenario (${seeds}), ${min(c.durationSeconds)} measured${warm}. Every scenario got the same traffic in each run.`;
}

/** A warning when there are too few runs for the ranges to mean much, else null. */
export function fewRunsLine(c: Comparison): string | null {
    const n = c.seeds.length;
    if (n >= ROUGH_BELOW) return null;
    return `Only ${n} runs: the ranges are wide and a real difference can show as "no clear difference". ${ROUGH_BELOW} or more runs is better.`;
}

const PROBLEM_WORDS = {
    gridlock: 'gridlocked (no car crossed a junction or finished for 5 minutes)',
    backlog: 'ended with a large queue of cars still waiting to enter the map',
};

/** Warnings for runs left out, one line each, plus a closing line. Empty when all runs were fine. */
export function excludedLines(c: Comparison): string[] {
    if (c.excluded.length === 0) return [];
    const lines = c.excluded.map(
        (e) => `${e.scenario}, run ${e.seed}: ${PROBLEM_WORDS[e.problem]}.`
    );
    lines.push(
        'These runs are left out of every average, and any figure that needed them shows "Unreliable". The map may be overloaded: check the trips, the lights or the road speeds.'
    );
    return lines;
}

/** One line per proposal about the headline figure, mean delay. */
export function headlineLines(c: Comparison): string[] {
    const row = c.rows.find((r) => r.key === 'delay');
    if (!row) return [];
    return row.proposals.map((cell) => verdictSentence(row, cell, c.baselineName));
}
