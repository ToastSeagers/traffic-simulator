import { shortHash } from '../../sim';
import type { Comparison, Provenance, RunResult } from '../../sim';
import { fastRunChartSpecs } from '../ui/chartData';
import type { ChartSpec } from '../ui/chartScale';
import {
    differenceRange,
    differenceText,
    excludedLines,
    fewRunsLine,
    headlineLines,
    plusMinus,
    setupLine,
    spreadText,
    VERDICT_WORDS,
} from '../ui/compareText';
import { formatDuration, formatSeconds, gridlockLine, resultRows } from '../ui/metricsText';
import { dateInWords, versionText } from './meta';
import { provenanceRows, reproduceSteps, runNumbersText } from './provenanceText';
import type { ExportMeta } from './meta';

/*
 * The printable report as plain data (EXP-05): a title, the facts, warnings, sections with
 * paragraphs, lists and tables, and optional charts. Pure and tested; reportView.ts turns it into
 * page elements. All the wording comes from the same helpers as the screen (metricsText.ts and
 * compareText.ts), so the paper says what the screen says.
 */

export interface ReportTable {
    caption: string;
    head: string[];
    /** Cells may hold "\n" for a second, smaller line. */
    rows: string[][];
}

export interface ReportSection {
    heading: string;
    paragraphs: string[];
    list: string[];
    tables: ReportTable[];
}

export interface ReportData {
    title: string;
    facts: [string, string][];
    warnings: string[];
    sections: ReportSection[];
    charts: ChartSpec[];
    chartsHeading: string;
    /** What the numbers mean and where they stop. */
    notes: string[];
}

/** What a scenario changes in words, from the Scenario box. */
export interface ScenarioChanges {
    name: string;
    lines: string[];
}

export interface ReportContext {
    meta: ExportMeta;
    /** Every scenario in the report (not the Base map), with what it changes. */
    scenarios: ScenarioChanges[];
    /** Where the figures came from, for the fingerprint and "How to repeat this" (EXP-08). */
    provenance?: Provenance;
}

export const REPORT_NOTES = [
    'These are simulated results, not measurements. The trips and their rates are inputs set by whoever built the map: if they are wrong, the figures are too.',
    'The simulator models cars on roads and junctions. Anything it does not model, such as people on foot, parked cars or roadworks, is not in these figures.',
    'A figure shows how this map behaves on average in the simulated conditions. It does not predict one particular day.',
];

function section(heading: string): ReportSection {
    return { heading, paragraphs: [], list: [], tables: [] };
}

function commonFacts(meta: ExportMeta): [string, string][] {
    return [
        ['Map', `${meta.mapName} (${meta.mapSize})`],
        ['Report made', dateInWords(meta.exportedAt)],
        ['Simulator version', versionText(meta)],
    ];
}

function changesSection(scenarios: ScenarioChanges[]): ReportSection | null {
    if (scenarios.length === 0) return null;
    const s = section('What the scenarios change');
    for (const sc of scenarios) {
        s.paragraphs.push(`${sc.name} changes the Base map like this:`);
        if (sc.lines.length === 0) s.list.push(`${sc.name}: no changes from the Base map.`);
        for (const line of sc.lines) s.list.push(`${sc.name}: ${line}`);
    }
    return s;
}

/** The "How to repeat this" section: the fingerprint, the hashes, the settings and the steps. */
function repeatSection(p: Provenance | undefined): ReportSection | null {
    if (!p) return null;
    const s = section('How to repeat this result');
    s.paragraphs.push(reproduceSteps(p));
    s.tables.push({
        caption: 'What this result came from',
        head: ['Item', 'Value'],
        rows: provenanceRows(p).map(([label, value]) => [label, value]),
    });
    return s;
}

function fingerprintFact(p: Provenance | undefined): [string, string][] {
    return p ? [['Fingerprint', shortHash(p.fingerprint)]] : [];
}

function windowText(warmup: number, duration: number): [string, string] {
    return [
        warmup > 0 ? `${formatDuration(warmup)}, left out of the figures` : 'None',
        formatDuration(duration),
    ];
}

// --- One Fast run ---------------------------------------------------------------------------

export function runReport(result: RunResult, scenarioName: string, ctx: ReportContext): ReportData {
    const m = result.metrics;
    const [warmup, length] = windowText(result.warmupSeconds, result.durationSeconds);
    const warnings: string[] = [];
    const gridlock = gridlockLine(m);
    if (gridlock !== null) warnings.push(gridlock);
    if (result.demandProblems.length > 0) {
        const n = result.demandProblems.length;
        warnings.push(
            `${n} ${n === 1 ? 'trip cannot' : 'trips cannot'} run, so the traffic is lighter than you set. Check the trips.`
        );
    }

    const sections: ReportSection[] = [];
    const changes = changesSection(ctx.scenarios);
    if (changes) sections.push(changes);

    const figures = section('Figures from this run');
    figures.tables.push({
        caption: 'The main figures, after the warm-up',
        head: ['Measure', 'Value'],
        rows: resultRows(m).map(([label, value]) => [label, value]),
    });
    if (m.approaches.length > 0) {
        figures.tables.push({
            caption: 'Each approach to a junction',
            head: [
                'Approach',
                'Mean delay',
                'Mean queue (cars)',
                'Longest queue (cars)',
                'Cars served',
            ],
            rows: m.approaches.map((a) => [
                a.label,
                formatSeconds(a.meanDelay),
                a.meanQueue === null ? 'None yet' : a.meanQueue.toFixed(1),
                String(a.maxQueue),
                String(a.served),
            ]),
        });
    }
    if (m.exits.length > 0) {
        figures.tables.push({
            caption: 'Each exit',
            head: ['Exit', 'Cars arriving (per hour)', 'Cars arrived'],
            rows: m.exits.map((e) => [
                e.name,
                e.perHour === null ? 'None yet' : String(Math.round(e.perHour)),
                String(e.completed),
            ]),
        });
    }
    sections.push(figures);
    const repeat = repeatSection(ctx.provenance);
    if (repeat) sections.push(repeat);

    return {
        title: 'Traffic simulation: one run',
        facts: [
            ...commonFacts(ctx.meta).slice(0, 1),
            ['Scenario', scenarioName],
            ['Run number', String(result.seed)],
            ['Warm-up', warmup],
            ['Measured length', length],
            ...fingerprintFact(ctx.provenance),
            ...commonFacts(ctx.meta).slice(1),
        ],
        warnings,
        sections,
        charts:
            result.series.length > 0 ? fastRunChartSpecs(result.series, result.warmupSeconds) : [],
        chartsHeading: 'The run over time',
        notes: REPORT_NOTES,
    };
}

// --- A comparison ---------------------------------------------------------------------------

const GROUPS: [string, string][] = [
    ['overall', 'Whole map'],
    ['approach', 'Each approach to a junction'],
    ['exit', 'Each exit'],
];

/** The rows of one proposal's table for one group: measure, baseline, proposal, difference, verdict. */
export function comparisonTables(c: Comparison, index: number): ReportTable[] {
    const name = c.proposalNames[index] ?? '';
    const tables: ReportTable[] = [];
    for (const [group, title] of GROUPS) {
        const rows = c.rows.filter((r) => r.group === group);
        if (rows.length === 0) continue;
        tables.push({
            caption: `${title}: ${name} against ${c.baselineName}`,
            head: ['Measure', c.baselineName, name, 'Difference', 'Verdict'],
            rows: rows.map((row) => {
                const cell = row.proposals[index];
                if (!cell) return [row.label, '', '', '', ''];
                const spread = (s: typeof row.baseline.summary): string => {
                    const t = spreadText(s, row.unit);
                    return t === '' ? '' : `\n${t}`;
                };
                const diff =
                    cell.diff.summary === null
                        ? 'None'
                        : `${differenceText(cell, row.unit)}${
                              differenceRange(cell, row.unit) === ''
                                  ? ''
                                  : `\n${differenceRange(cell, row.unit)}`
                          }`;
                return [
                    row.label,
                    plusMinus(row.baseline.summary, row.unit) + spread(row.baseline.summary),
                    plusMinus(cell.summary, row.unit) + spread(cell.summary),
                    diff,
                    VERDICT_WORDS[cell.verdict],
                ];
            }),
        });
    }
    return tables;
}

export function comparisonReport(c: Comparison, ctx: ReportContext): ReportData {
    const [warmup, length] = windowText(c.warmupSeconds, c.durationSeconds);
    const warnings: string[] = [];
    const few = fewRunsLine(c);
    if (few !== null) warnings.push(few);
    warnings.push(...excludedLines(c));
    for (const d of c.demandProblems) {
        warnings.push(
            `${d.scenario}: ${d.count} ${d.count === 1 ? 'trip cannot' : 'trips cannot'} run, so the traffic is lighter than you set. Check the trips.`
        );
    }

    const sections: ReportSection[] = [];
    const head = section('What the runs show');
    head.paragraphs.push(setupLine(c));
    head.list.push(...headlineLines(c));
    sections.push(head);
    const changes = changesSection(ctx.scenarios);
    if (changes) sections.push(changes);
    c.proposalNames.forEach((name, i) => {
        const s = section(`${name} against ${c.baselineName}`);
        s.tables.push(...comparisonTables(c, i));
        sections.push(s);
    });
    const how = section('How to read the tables');
    how.paragraphs.push(
        'Each figure is the mean over the runs, with the 95% range it probably lies in after the plus-or-minus sign. The difference is worked out run by run, because run 3 of every scenario has the same traffic, and its range is what the verdict reads. Better or Worse means that range is clear of zero. No clear difference means it includes zero: the runs cannot tell the scenarios apart, which is not the same as proving they are equal.'
    );
    sections.push(how);
    const repeat = repeatSection(ctx.provenance);
    if (repeat) sections.push(repeat);

    return {
        title: 'Traffic simulation: scenario comparison',
        facts: [
            ['Map', `${ctx.meta.mapName} (${ctx.meta.mapSize})`],
            ['Scenarios', [c.baselineName, ...c.proposalNames].join(', ')],
            ['Runs of each', `${c.seeds.length} (run numbers ${runNumbersText(c.seeds)})`],
            ['Warm-up', warmup],
            ['Measured length', length],
            ...fingerprintFact(ctx.provenance),
            ...commonFacts(ctx.meta).slice(1),
        ],
        warnings,
        sections,
        charts: [],
        chartsHeading: '',
        notes: REPORT_NOTES,
    };
}
