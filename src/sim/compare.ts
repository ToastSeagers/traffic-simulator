import type { RunResult } from './runner';
import type { SimMetrics } from './metrics';
import { pairedDifference, summarise, verdictFor } from './stats';
import type { Direction, PairedDifference, Summary, Verdict } from './stats';

/*
 * Comparing scenarios (EXP-03). Pure: it takes finished runs (one list per scenario, the same
 * seeds in the same order) and works out, for each measure, the mean and 95% interval per scenario
 * and the paired difference of each proposal against the baseline. Running the simulations is the
 * app's job (headless.ts), so this is tested without workers.
 *
 * A run is left out of every average when its figures cannot be trusted:
 *  - gridlock: no car crossed a junction or finished for 5 minutes (CORE-11), or
 *  - backlog: at the end at least 10 cars, and more than 25% of all the cars generated, were still
 *    waiting to enter the map. The roads could not take the demand, so the figures describe an
 *    overloaded map rather than a steady one.
 * A measure that had to leave a run out gets the verdict "unreliable", never a quiet "better".
 */

export type RunProblem = 'gridlock' | 'backlog';

/** Cars still waiting to enter at the end that make a run a "backlog" (and more than 25% of those generated). */
export const BACKLOG_MIN_WAITING = 10;
export const BACKLOG_FRACTION = 0.25;

export function runProblem(result: RunResult): RunProblem | null {
    const m = result.metrics;
    if (m.gridlocked) return 'gridlock';
    const waiting = m.totals.waitingToEnter;
    if (waiting >= BACKLOG_MIN_WAITING && waiting > BACKLOG_FRACTION * m.totals.generated) {
        return 'backlog';
    }
    return null;
}

export type MeasureUnit = 'seconds' | 'perHour' | 'cars' | 'stops';
export type MeasureGroup = 'overall' | 'approach' | 'exit';

/** A measure, read out of the metrics at the end of one run. */
interface MeasureDef {
    key: string;
    group: MeasureGroup;
    label: string;
    /** The name used in exported files, with the unit in it: `mean_delay_s` (EXP-05). */
    metric: string;
    /** The approach or exit this measure belongs to, null for a whole-map measure. */
    item: string | null;
    unit: MeasureUnit;
    direction: Direction;
    /** A percentage is shown only when the baseline mean is at least this big. */
    minBase: number;
    read: (m: SimMetrics) => number | null;
}

/** The figures after the warm-up. */
const measured = (m: SimMetrics): SimMetrics['window'] => m.window;

const OVERALL: MeasureDef[] = [
    {
        key: 'delay',
        group: 'overall',
        metric: 'mean_delay_s',
        item: null,
        label: 'Mean delay at junctions',
        unit: 'seconds',
        direction: 'lower',
        minBase: 0.5,
        read: (m) => measured(m).meanDelay,
    },
    {
        key: 'journey',
        group: 'overall',
        metric: 'mean_journey_s',
        item: null,
        label: 'Journey time, with waiting to enter',
        unit: 'seconds',
        direction: 'lower',
        minBase: 5,
        read: (m) => measured(m).meanTravelTime,
    },
    {
        key: 'stops',
        group: 'overall',
        metric: 'stops_per_car',
        item: null,
        label: 'Stops per car',
        unit: 'stops',
        direction: 'lower',
        minBase: 0.05,
        read: (m) => measured(m).stopsPerVehicle,
    },
    {
        key: 'throughput',
        group: 'overall',
        metric: 'throughput_veh_per_h',
        item: null,
        label: 'Cars finishing their trip',
        unit: 'perHour',
        direction: 'higher',
        minBase: 1,
        read: (m) => measured(m).throughputPerHour,
    },
    {
        key: 'queue',
        group: 'overall',
        metric: 'longest_queue_cars',
        item: null,
        label: 'Longest queue on any approach',
        unit: 'cars',
        direction: 'lower',
        minBase: 0.5,
        read: (m) =>
            m.measuring ? m.approaches.reduce((max, a) => Math.max(max, a.maxQueue), 0) : null,
    },
    {
        key: 'unfinished',
        group: 'overall',
        metric: 'unfinished_cars',
        item: null,
        label: 'Cars not finished at the end',
        unit: 'cars',
        direction: 'lower',
        minBase: 1,
        read: (m) => m.unfinished,
    },
];

export interface ScenarioRuns {
    id: string | null;
    name: string;
    /** One result per seed, in the same seed order for every scenario. */
    runs: RunResult[];
}

export interface CompareInput {
    baseline: ScenarioRuns;
    proposals: ScenarioRuns[];
}

/** One scenario's figures for a measure. */
export interface Cell {
    name: string;
    /** One value per seed, in seed order: null where the run was left out or gave no number (EXP-05). */
    values: (number | null)[];
    /** Over the runs that were not left out. Null when none gave a number. */
    summary: Summary | null;
    /** Runs left out of this scenario's average. */
    excluded: number;
}

export type RowVerdict = Verdict | 'unreliable';

export interface ProposalCell extends Cell {
    diff: PairedDifference;
    verdict: RowVerdict;
}

export interface ComparisonRow {
    key: string;
    group: MeasureGroup;
    label: string;
    /** The measure's name in exported files, with its unit: `mean_delay_s` (EXP-05). */
    metric: string;
    /** The approach or exit it belongs to, or null for a whole-map measure (EXP-05). */
    item: string | null;
    unit: MeasureUnit;
    direction: Direction;
    baseline: Cell;
    proposals: ProposalCell[];
}

export interface ExcludedRun {
    scenario: string;
    seed: number;
    problem: RunProblem;
}

export interface Comparison {
    seeds: number[];
    warmupSeconds: number;
    durationSeconds: number;
    baselineName: string;
    proposalNames: string[];
    rows: ComparisonRow[];
    excluded: ExcludedRun[];
    /** Trips that could not run, per scenario name (only those with any). */
    demandProblems: { scenario: string; count: number }[];
}

export class CompareError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'CompareError';
    }
}

function checkInput(input: CompareInput): void {
    const all = [input.baseline, ...input.proposals];
    const seeds = input.baseline.runs.map((r) => r.seed);
    if (seeds.length === 0) throw new CompareError('There are no runs to compare.');
    for (const s of all) {
        const same = s.runs.length === seeds.length && s.runs.every((r, i) => r.seed === seeds[i]);
        if (!same) {
            throw new CompareError(
                `"${s.name}" was not run on the same seeds as the baseline, so the runs cannot be paired.`
            );
        }
    }
}

/** The measures that depend on the map: one delay and queue row per approach, one per exit. */
function dynamicMeasures(all: ScenarioRuns[]): MeasureDef[] {
    const approaches = new Map<string, string>();
    const exits = new Map<string, string>();
    for (const s of all) {
        for (const r of s.runs) {
            for (const a of r.metrics.approaches) {
                if (!approaches.has(a.edgeId)) approaches.set(a.edgeId, a.label);
            }
            for (const e of r.metrics.exits) {
                if (!exits.has(e.nodeId)) exits.set(e.nodeId, e.name);
            }
        }
    }
    const defs: MeasureDef[] = [];
    for (const [edgeId, label] of approaches) {
        defs.push({
            key: `approach-delay:${edgeId}`,
            group: 'approach',
            metric: 'mean_delay_s',
            item: label,
            label: `${label}: mean delay`,
            unit: 'seconds',
            direction: 'lower',
            minBase: 0.5,
            read: (m) => m.approaches.find((a) => a.edgeId === edgeId)?.meanDelay ?? null,
        });
        defs.push({
            key: `approach-queue:${edgeId}`,
            group: 'approach',
            metric: 'mean_queue_cars',
            item: label,
            label: `${label}: mean queue`,
            unit: 'cars',
            direction: 'lower',
            minBase: 0.5,
            read: (m) => m.approaches.find((a) => a.edgeId === edgeId)?.meanQueue ?? null,
        });
    }
    for (const [nodeId, name] of exits) {
        defs.push({
            key: `exit:${nodeId}`,
            group: 'exit',
            metric: 'arriving_veh_per_h',
            item: name,
            label: `${name}: cars arriving`,
            unit: 'perHour',
            direction: 'higher',
            minBase: 1,
            read: (m) => m.exits.find((e) => e.nodeId === nodeId)?.perHour ?? null,
        });
    }
    return defs;
}

/**
 * Compares each proposal with the baseline over the same seeds. Throws CompareError when the
 * scenarios were not run on the same seeds.
 */
export function compareRuns(input: CompareInput): Comparison {
    checkInput(input);
    const all = [input.baseline, ...input.proposals];
    const problems = all.map((s) => s.runs.map(runProblem));
    const excluded: ExcludedRun[] = [];
    all.forEach((s, si) =>
        s.runs.forEach((r, i) => {
            const problem = problems[si]?.[i] ?? null;
            if (problem !== null) excluded.push({ scenario: s.name, seed: r.seed, problem });
        })
    );

    /** One value per seed, null where the run was left out or gave no number. */
    const column = (si: number, def: MeasureDef): (number | null)[] =>
        (all[si] as ScenarioRuns).runs.map((r, i) =>
            problems[si]?.[i] != null ? null : def.read(r.metrics)
        );
    const numbers = (values: (number | null)[]): number[] =>
        values.filter((v): v is number => v !== null);
    const excludedCount = (si: number): number =>
        (problems[si] ?? []).filter((p) => p !== null).length;

    const rows: ComparisonRow[] = [...OVERALL, ...dynamicMeasures(all)].map((def) => {
        const base = column(0, def);
        const baseExcluded = excludedCount(0);
        return {
            key: def.key,
            group: def.group,
            label: def.label,
            metric: def.metric,
            item: def.item,
            unit: def.unit,
            direction: def.direction,
            baseline: {
                name: input.baseline.name,
                values: base,
                summary: summarise(numbers(base)),
                excluded: baseExcluded,
            },
            proposals: input.proposals.map((p, k) => {
                const values = column(k + 1, def);
                const diff = pairedDifference(base, values, def.minBase);
                const skipped = excludedCount(k + 1);
                return {
                    name: p.name,
                    values,
                    summary: summarise(numbers(values)),
                    excluded: skipped,
                    diff,
                    verdict:
                        skipped + baseExcluded > 0
                            ? 'unreliable'
                            : verdictFor(diff, def.direction, def.unit),
                };
            }),
        };
    });

    const first = input.baseline.runs[0] as RunResult;
    return {
        seeds: input.baseline.runs.map((r) => r.seed),
        warmupSeconds: first.warmupSeconds,
        durationSeconds: first.durationSeconds,
        baselineName: input.baseline.name,
        proposalNames: input.proposals.map((p) => p.name),
        rows,
        excluded,
        demandProblems: all
            .map((s) => ({
                scenario: s.name,
                count: Math.max(0, ...s.runs.map((r) => r.demandProblems.length)),
            }))
            .filter((d) => d.count > 0),
    };
}
