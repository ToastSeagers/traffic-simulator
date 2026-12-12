import {
    BEHAVIOUR_KEYS,
    BEHAVIOUR_LABELS,
    CALIBRATION_TARGETS,
    SATURATION_REFERENCE,
    SEARCH_RANGES,
    behaviourValueText,
    formatTime,
} from '../../sim';
import type {
    Behaviour,
    BehaviourKey,
    CalibrationProgress,
    DischargeResult,
    HoldOut,
    KindSummary,
    Measure,
    MeasureRow,
    ParsedObservations,
    ResolvedObservations,
    SetSummary,
} from '../../sim';

/*
 * The calibration dialog in plain words (ADV-07). No DOM, tested. South African English, sentence
 * case, no em-dashes.
 */

const plural = (n: number, one: string, many = `${one}s`): string =>
    `${n.toLocaleString('en-ZA')} ${n === 1 ? one : many}`;

/**
 * The line numbers of rows the map rejected (a junction not on the map, a repeated interval).
 * Every rejected row is counted once, however many messages it has.
 */
function resolveRejectedLines(resolved: ResolvedObservations | null | undefined): Set<number> {
    return new Set((resolved?.errors ?? []).map((e) => e.line));
}

/** How many rows were rejected in all: while reading the file and when matched to the map. */
export function rejectedRowCount(
    parsed: ParsedObservations,
    resolved?: ResolvedObservations | null
): number {
    return parsed.errors.length + resolveRejectedLines(resolved).size;
}

/**
 * "12 rows read: 8 counts, 2 queues, 2 travel times. 1 row was rejected." Only rows that are
 * used are counted as read; rows rejected at either stage are counted as rejected. Pass the
 * resolved observations once the file is tied to the map.
 */
export function observationsSummary(
    parsed: ParsedObservations,
    resolved?: ResolvedObservations | null
): string {
    const bad = resolveRejectedLines(resolved);
    const used = parsed.rows.filter((r) => !bad.has(r.line));
    const counts = used.filter((r) => r.kind === 'count').length;
    const queues = used.filter((r) => r.kind === 'queue').length;
    const travels = used.filter((r) => r.kind === 'travel').length;
    const parts = [
        plural(counts, 'count'),
        plural(queues, 'queue'),
        plural(travels, 'travel time'),
    ];
    let text = `${plural(used.length, 'row')} read: ${parts.join(', ')}.`;
    const rejected = rejectedRowCount(parsed, resolved);
    if (rejected > 0) {
        text += ` ${plural(rejected, 'row was', 'rows were')} rejected.`;
    }
    return text;
}

/** Said under the Fit demand result when queues or journey times got clearly worse. */
export const FIT_WORSE_WARNING =
    'The counts now match, but queues and journey times are further from what you measured. Check that the counts cover every way in, and that the light timings are right.';

/** What the measures are and how the check set was chosen. */
export function measuresSummary(resolved: ResolvedObservations): string {
    const fit = resolved.measures.filter((m) => m.set === 'fit').length;
    const check = resolved.measures.length - fit;
    const base = `${plural(resolved.measures.length, 'measure')} on the map: ${fit} to fit, ${check} held out to check.`;
    return `${base} ${holdOutText(resolved.holdOut)}`;
}

export function holdOutText(holdOut: HoldOut): string {
    switch (holdOut) {
        case 'given':
            return 'The rows marked check are held out.';
        case 'automatic':
            return 'No row says fit or check, so every third count is held out.';
        default:
            return 'Nothing is held out, so the fit cannot be checked on data it did not see.';
    }
}

/** "Line 7: Site: there is no junction ..." */
export function lineErrorText(e: { line: number; message: string }): string {
    return `Line ${e.line}: ${e.message}`;
}

export function unitOf(kind: Measure['kind']): string {
    return kind === 'count' ? 'veh/h' : kind === 'queue' ? 'veh' : 's';
}

/** A figure for a table cell: whole numbers for flows and travel times, one decimal for queues. */
export function figureText(kind: Measure['kind'], value: number | null): string {
    if (value === null || !Number.isFinite(value)) return 'none';
    // Whole numbers with a thousands space, as elsewhere in the app; one decimal (a point) for queues.
    return kind === 'queue' ? value.toFixed(1) : Math.round(value).toLocaleString('en-ZA');
}

/** The difference with its sign: "+12", "-3.5". */
export function differenceText(row: MeasureRow): string {
    if (row.error === null) return 'none';
    const sign = row.error > 0 ? '+' : row.error < 0 ? '−' : '';
    return `${sign}${figureText(row.kind, Math.abs(row.error))}`;
}

/** "GEH 3.2", "12% off", "2.0 veh off". */
export function matchText(row: MeasureRow): string {
    if (row.simulated === null) return 'No vehicle was measured';
    if (row.kind === 'count') return `GEH ${(row.geh ?? 0).toFixed(1)}`;
    if (row.kind === 'travel') {
        return `${Math.round((100 * Math.abs(row.error ?? 0)) / row.observed)}% off`;
    }
    return `${Math.abs(row.error ?? 0).toFixed(1)} veh off`;
}

/**
 * Where the gauge fills to, 0 to 1, with the target at 0.5: GEH over 10 for a count, the error
 * over twice its tolerance otherwise.
 */
export function gaugeFraction(row: MeasureRow): number {
    if (row.simulated === null) return 1;
    if (row.kind === 'count') return Math.min(1, (row.geh ?? 0) / (2 * CALIBRATION_TARGETS.geh));
    const err = Math.abs(row.error ?? 0);
    const tolerance =
        row.kind === 'travel'
            ? Math.max(
                  CALIBRATION_TARGETS.travelRelative * row.observed,
                  CALIBRATION_TARGETS.travelSeconds
              )
            : Math.max(
                  CALIBRATION_TARGETS.queueRelative * row.observed,
                  CALIBRATION_TARGETS.queueVehicles
              );
    return Math.min(1, err / (2 * tolerance));
}

export function targetText(kind: Measure['kind']): string {
    if (kind === 'count') return 'GEH under 5';
    if (kind === 'travel') return 'within 15% or 1 minute';
    return 'within 25% or 2 vehicles';
}

const pct = (share: number): string => `${Math.round(100 * share)}%`;

function kindLine(
    name: string,
    k: KindSummary | null,
    typical: (v: number) => string
): string | null {
    if (!k) return null;
    return `${name}: ${pct(k.meetShare)} of ${k.n} meet the target (${typical(k.typical)}).`;
}

/** The errors of one set, per kind of measure, one sentence each. */
export function setSummaryLines(summary: SetSummary): string[] {
    const lines = [
        kindLine('Flows', summary.flow, (v) => `mean GEH ${v.toFixed(1)}`),
        kindLine('Queues', summary.queue, (v) => `mean error ${v.toFixed(1)} vehicles`),
        kindLine('Travel times', summary.travel, (v) => `mean error ${Math.round(v)}%`),
    ].filter((l): l is string => l !== null);
    return lines.length > 0 ? lines : ['No measures in this set.'];
}

/** TAG M3.1's guideline: more than 85% of flows or routes meet their criterion. */
export function meetsGuideline(summary: SetSummary): boolean | null {
    const parts = [summary.flow, summary.travel].filter((k): k is KindSummary => k !== null);
    if (parts.length === 0) return null;
    return parts.every((k) => k.meetShare > CALIBRATION_TARGETS.share);
}

/**
 * The progress line. `keys` are the values being searched (the best so far shows only those);
 * Fit demand passes none and counts rounds instead of settings.
 */
export function progressText(
    p: CalibrationProgress & { batchFraction: number },
    keys: readonly BehaviourKey[] = []
): string {
    const seconds = Math.round(p.elapsedMs / 1000);
    if (p.stage === 'final') {
        return `Checking on fresh runs (${Math.round(100 * p.batchFraction)}%)...`;
    }
    const pct = Math.round(100 * p.batchFraction);
    if (p.stage === 'before') return `Running the map as it is (${pct}%)...`;
    if (p.candidates === 0) {
        return keys.length > 0
            ? `Trying a first spread of settings (${pct}%)...`
            : `Running the first round (${pct}%)...`;
    }
    const what = keys.length > 0 ? plural(p.candidates, 'setting') : plural(p.candidates, 'round');
    const best =
        p.best && keys.length > 0 ? ` Best so far: ${behaviourShort(p.best.behaviour, keys)}.` : '';
    return `Tried ${what} in ${seconds} s (${plural(p.runs, 'run')}).${best}`;
}

/** The given values in words: "car time headway 1.50 s, car acceleration 1.20 m/s²". */
export function behaviourShort(
    b: Behaviour,
    keys: readonly BehaviourKey[] = BEHAVIOUR_KEYS
): string {
    return keys
        .map((k) => `${BEHAVIOUR_LABELS[k].label.toLowerCase()} ${behaviourValueText(k, b[k])}`)
        .join(', ');
}

/** "1.0 to 1.8 s" for the search range of a value. */
export function rangeText(key: BehaviourKey): string {
    const r = SEARCH_RANGES[key];
    return `${behaviourValueText(key, r.min).replace(/ .*/, '')} to ${behaviourValueText(key, r.max)}`;
}

/** The over-fitting rule in words, for the chosen values and the fitting measures. */
export function freeValuesText(chosen: number, fitMeasures: number): string {
    const base = `${plural(chosen, 'value')} chosen, ${plural(fitMeasures, 'observation')} to fit them to.`;
    if (chosen === 0) return 'Choose at least one value to calibrate.';
    if (chosen > fitMeasures) {
        return `${base} That is more free values than observations, which would fit anything and prove nothing, so calibration is off. Choose fewer values or add observations.`;
    }
    return `${base} Never more values than observations; fewer is better.`;
}

export function dischargeText(d: DischargeResult): string {
    if (!d.measured) {
        return `The ${d.greenSeconds} s green was too short to measure: fewer than 5 cars crossed in each green, so there was no gap to time after the first 4. Use a green of at least ${d.minimumGreenSeconds} s (30 s gives a steadier figure).`;
    }
    return `Measured over ${plural(d.cycles, 'green')} of ${d.greenSeconds} s at ${d.speedLimit} km/h: ${d.headway.toFixed(2)} s between cars from the 4th in the queue, and a start-up lost time of ${d.startUpLostTime.toFixed(1)} s.`;
}

export function dischargeVerdict(d: DischargeResult): string {
    if (!d.measured) return 'No saturation flow could be worked out.';
    const { low, high } = SATURATION_REFERENCE;
    const f = d.saturationFlow;
    if (f < low) {
        return `Below the usual ${low.toLocaleString('en-ZA')} to ${high.toLocaleString('en-ZA')} for cars: queues clear more slowly than at a typical light. A shorter headway or a quicker start raises it.`;
    }
    if (f > high) {
        return `Above the usual ${low.toLocaleString('en-ZA')} to ${high.toLocaleString('en-ZA')} for cars: queues clear faster than at a typical light.`;
    }
    return `Within the usual ${low.toLocaleString('en-ZA')} to ${high.toLocaleString('en-ZA')} for cars.`;
}

export function peakHourText(p: { start: number; end: number; vehicles: number }): string {
    return `Busiest hour in the counts: ${formatTime(p.start)} to ${formatTime(p.end)} (${plural(p.vehicles, 'vehicle')}).`;
}

/** The first sentence of a behaviour calibration result. */
export function calibrationVerdict(unchanged: boolean, holdsUp: boolean): string {
    if (unchanged) return 'The current values fit best.';
    if (holdsUp) return 'Found values that fit better, also on fresh runs.';
    return 'The search found values that fitted its own runs better, but on fresh runs they fit no better than the current ones, so they are not offered. More runs, longer counts or fewer values to calibrate help.';
}

/** The caveats that go under every calibration result. */
export const CALIBRATION_CAVEATS = [
    'A calibrated model matches the hours, days and places it was calibrated on. Do not present it as a prediction for other times, much heavier traffic or a different layout without saying so.',
    'Flow and travel time targets follow the UK Department for Transport TAG unit M3.1 (GEH under 5, travel times within 15% or 1 minute, on more than 85% of cases). The queue target (25% or 2 vehicles) is this tool’s own judgement.',
];
