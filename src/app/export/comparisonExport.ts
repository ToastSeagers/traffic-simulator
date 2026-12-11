import type { Comparison, ComparisonRow, Provenance } from '../../sim';
import { csvFile } from './csv';
import type { CsvValue } from './csv';
import { metaLines, runNumbersText } from './meta';
import type { ExportMeta, RunFacts } from './meta';

/*
 * The CSV files for a comparison (EXP-05). Pure, tested. Two files:
 *  - the summary: per measure and scenario, the mean, spread and 95% range, and for each proposal
 *    the paired difference and verdict;
 *  - every run: one row per scenario, run number and measure (long format).
 * The unit is in the metric name (mean_delay_s), so the number columns carry that unit.
 */

export function comparisonFacts(c: Comparison, provenance?: Provenance): RunFacts {
    return {
        scenarios: [c.baselineName, ...c.proposalNames],
        runNumbers: runNumbersText(c.seeds),
        warmupSeconds: c.warmupSeconds,
        durationSeconds: c.durationSeconds,
        provenance,
    };
}

const UNITS =
    '_s is seconds, _cars is a number of cars, _veh_per_h is cars an hour, stops_per_car is stops for each car. ' +
    'In the number columns each row uses the unit in its metric name. A range is the 95% range of the mean (t distribution). ' +
    'A difference is the proposal minus the baseline, worked out run by run. ' +
    'difference_percent is a percentage and is empty when the baseline is too close to zero.';

export const SUMMARY_HEADER = [
    'metric',
    'group',
    'approach_or_exit',
    'scenario',
    'role',
    'runs_used',
    'runs_left_out',
    'mean',
    'sd',
    'ci95_low',
    'ci95_high',
    'min',
    'max',
    'difference_mean',
    'difference_ci95_low',
    'difference_ci95_high',
    'difference_percent',
    'verdict',
];

function summaryColumns(cell: ComparisonRow['baseline']): CsvValue[] {
    const s = cell.summary;
    return [s === null ? 0 : s.n, cell.excluded, s?.mean, s?.sd, s?.low, s?.high, s?.min, s?.max];
}

export function comparisonSummaryRows(c: Comparison): CsvValue[][] {
    const rows: CsvValue[][] = [];
    for (const row of c.rows) {
        const lead = (scenario: string, role: string): CsvValue[] => [
            row.metric,
            row.group,
            row.item,
            scenario,
            role,
        ];
        rows.push([
            ...lead(row.baseline.name, 'baseline'),
            ...summaryColumns(row.baseline),
            null,
            null,
            null,
            null,
            null,
        ]);
        for (const cell of row.proposals) {
            const d = cell.diff.summary;
            rows.push([
                ...lead(cell.name, 'proposal'),
                ...summaryColumns(cell),
                d?.mean,
                d?.low,
                d?.high,
                cell.diff.fraction === null ? null : cell.diff.fraction * 100,
                cell.verdict,
            ]);
        }
    }
    return rows;
}

export function comparisonSummaryCsv(
    c: Comparison,
    meta: ExportMeta,
    provenance?: Provenance
): string {
    return csvFile({
        comments: metaLines(meta, 'comparison summary', comparisonFacts(c, provenance), UNITS),
        header: SUMMARY_HEADER,
        rows: comparisonSummaryRows(c),
    });
}

export const RUNS_HEADER = ['scenario', 'run', 'metric', 'approach_or_exit', 'value', 'left_out'];

/** One row per scenario, run number and measure. A run that was left out has an empty value and left_out 1. */
export function comparisonRunRows(c: Comparison): CsvValue[][] {
    const leftOut = new Set(c.excluded.map((e) => `${e.scenario}\u0000${e.seed}`));
    const rows: CsvValue[][] = [];
    for (const row of c.rows) {
        for (const cell of [row.baseline, ...row.proposals]) {
            c.seeds.forEach((seed, i) => {
                const out = leftOut.has(`${cell.name}\u0000${seed}`);
                rows.push([
                    cell.name,
                    seed,
                    row.metric,
                    row.item,
                    out ? null : (cell.values[i] ?? null),
                    out ? 1 : 0,
                ]);
            });
        }
    }
    return rows;
}

export function comparisonRunsCsv(
    c: Comparison,
    meta: ExportMeta,
    provenance?: Provenance
): string {
    return csvFile({
        comments: metaLines(
            meta,
            'every run of the comparison',
            comparisonFacts(c, provenance),
            UNITS
        ),
        header: RUNS_HEADER,
        rows: comparisonRunRows(c),
    });
}
