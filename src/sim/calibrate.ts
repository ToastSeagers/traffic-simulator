import { Graph } from './graph';
import { buildRunGraph, RunError } from './runner';
import type { RunRequest, RunResult } from './runner';
import { countMatches, routePasses } from './probes';
import type { ProbeSpec } from './probes';
import { RouteCache } from './routing';
import { cycleSeconds, effectivePlan, incomingEdgesOf } from './signalPlan';
import { mean, sampleSd } from './stats';
import { normaliseMix, VEHICLE_TYPE_IDS } from './vehicleTypes';
import type { VehicleMix } from './vehicleTypes';
import {
    BEHAVIOUR_KEYS,
    cloneBehaviour,
    DEFAULT_BEHAVIOUR,
    roundBehaviourValue,
    sameBehaviour,
} from './behaviour';
import type { Behaviour, BehaviourKey } from './behaviour';
import type { CountMeasure, Measure, ObservationSet } from './observations';
import { diffAgainstBase } from './scenario';
import type { DemandEntry, GraphJSON, ScenarioOverrides } from './types';

/*
 * Calibration (ADV-07): make the simulator match counted traffic. Three tools, all pure (the runs
 * are done by `hooks.evaluate`, which the app sends to the Web Worker pool and tests run in-line):
 *
 *  1. `tripsFromCounts`: a first set of trips from movement counts, with no simulation. Every pair
 *     of spawn and exit points with a route is a possible trip; each count is matched in turn by
 *     scaling the trips whose route makes that movement (iterative proportional fitting), many
 *     times round. The vehicle mix of a trip comes from the classes counted on its route.
 *  2. `fitDemand`: scale the trips so the SIMULATED flows at the count points match the counts.
 *     It runs the simulation, and multiplies each trip by the geometric mean of observed over
 *     simulated for the counts its route passes, a few times, until the factors settle. A trip that
 *     passes no count keeps its rate.
 *  3. `calibrateBehaviour`: search a few driver behaviour values (behaviour.ts) for the ones whose
 *     simulated flows, queues and travel times best match the observations, then report the fit on
 *     fresh run numbers for the fitting set and, separately, the held-out check set.
 *
 * ERRORS ARE REPORTED PER MEASURE, never as one number only:
 *  - flows: GEH = sqrt(2 (M - C)^2 / (M + C)), M the model's and C the counted hourly flow. The
 *    DfT's TAG unit M3.1 (Highway Assignment Modelling, May 2026, table 2) asks for GEH < 5 on
 *    more than 85% of individual flows.
 *  - travel times: within 15% of observed (or 1 minute where that is more), on more than 85% of
 *    routes (TAG M3.1 table 3).
 *  - queues: no published criterion; this tool uses within 25% or 2 vehicles, whichever is more
 *    (a judgement, said so on screen).
 * The search minimises the mean, over the kinds of measure there are, of each kind's mean scaled
 * error: GEH / 5 for flows, |error| / (15% of observed) for travel times and |error| / max(25% of
 * observed, 1) for queues. A measure with no simulated figure (no vehicle went that way) counts 3.
 *
 * NEVER MORE FREE VALUES THAN OBSERVATIONS: `calibrateBehaviour` refuses to search more values
 * than there are measures in the fitting set. Even within that, a good fit on few measures proves
 * little: the check set is the evidence.
 */

// --- Errors ------------------------------------------------------------------------------------

/** GEH statistic of a modelled and an observed hourly flow (veh/h). 0 when both are 0. */
export function geh(model: number, observed: number): number {
    const sum = model + observed;
    if (sum <= 0) return 0;
    return Math.sqrt((2 * (model - observed) ** 2) / sum);
}

/** The targets the tool reports against (see the header for sources). */
export const CALIBRATION_TARGETS = {
    /** GEH below this is a good match for one flow (TAG M3.1 table 2). */
    geh: 5,
    /** Share of flows or routes that should meet their criterion (TAG M3.1). */
    share: 0.85,
    /** Travel time: within this share of observed (TAG M3.1 table 3)... */
    travelRelative: 0.15,
    /** ...or this many seconds, whichever is more. */
    travelSeconds: 60,
    /** Queue: within this share of observed (judgement, no published criterion)... */
    queueRelative: 0.25,
    /** ...or this many vehicles, whichever is more. */
    queueVehicles: 2,
} as const;

/** The scaled error of a measure with no simulated figure. */
const MISSING_ERROR = 3;

export interface MeasureRow {
    id: string;
    kind: Measure['kind'];
    label: string;
    set: ObservationSet;
    /** veh/h for counts, vehicles for queues, s for travel times. */
    observed: number;
    /** The mean over the runs, or null when no run had a figure. */
    simulated: number | null;
    /** Standard deviation over the runs (null with fewer than two figures). */
    spread: number | null;
    /** Counts only. */
    geh: number | null;
    /** simulated - observed. */
    error: number | null;
    /** Whether it meets its target (GEH < 5, the travel or the queue tolerance). */
    meets: boolean | null;
    /** The error the search minimises for this measure (see the header). */
    scaled: number;
}

export interface KindSummary {
    n: number;
    /** Share of the measures that meet their target. */
    meetShare: number;
    /** The mean scaled error (what the search uses for this kind). */
    scaled: number;
    /** Flows: mean GEH. Queues: mean absolute error in vehicles. Travel: mean absolute error in %. */
    typical: number;
}

export interface SetSummary {
    flow: KindSummary | null;
    queue: KindSummary | null;
    travel: KindSummary | null;
    /** The mean of the kinds' scaled errors, or null with no measures. */
    score: number | null;
}

export interface Evaluation {
    behaviour: Behaviour;
    seeds: number[];
    rows: MeasureRow[];
    fit: SetSummary;
    check: SetSummary;
}

// --- Probes and figures ------------------------------------------------------------------------

/** The light's cycle at the end of an approach, or 60 s where there is no fixed cycle. */
function approachCycle(graph: Graph, nodeId: string): number {
    const node = graph.nodes.get(nodeId);
    if (!node || node.type !== 'traffic_light') return 60;
    const plan = effectivePlan(node, incomingEdgesOf(node, graph.edges.values()));
    if (plan.mode === 'actuated') return 60;
    const cycle = cycleSeconds(plan);
    return cycle > 0 ? cycle : 60;
}

/** What a run must measure for these observations. */
export function probeSpecFor(measures: readonly Measure[], graph: Graph): ProbeSpec {
    const spec: ProbeSpec = { counts: [], queues: [], travels: [] };
    for (const m of measures) {
        if (m.kind === 'count') {
            spec.counts.push({
                id: m.id,
                nodeId: m.nodeId,
                inEdgeIds: m.inEdgeIds,
                outEdgeIds: m.outEdgeIds,
            });
        } else if (m.kind === 'queue') {
            spec.queues.push({
                id: m.id,
                edgeId: m.edgeId,
                cycleSeconds: approachCycle(graph, m.nodeId),
            });
        } else {
            spec.travels.push({ id: m.id, fromNodeId: m.fromNodeId, toNodeId: m.toNodeId });
        }
    }
    return spec;
}

/** One figure per run for a measure (null where the run had none). */
function figuresOf(m: Measure, runs: readonly RunResult[]): number[] {
    const out: number[] = [];
    for (const r of runs) {
        const p = r.probes;
        if (!p) continue;
        if (m.kind === 'count') {
            const n = p.counts[m.id];
            if (n !== undefined && p.windowSeconds > 0) out.push((n * 3600) / p.windowSeconds);
        } else if (m.kind === 'queue') {
            const q = p.queues[m.id];
            if (q !== undefined && q !== null) out.push(q);
        } else {
            const t = p.travels[m.id];
            if (t && t.mean !== null) out.push(t.mean);
        }
    }
    return out;
}

/** Observed against simulated, one row per measure. */
export function compareMeasures(
    measures: readonly Measure[],
    runs: readonly RunResult[]
): MeasureRow[] {
    return measures.map((m) => {
        const figures = figuresOf(m, runs);
        const simulated = figures.length > 0 ? mean(figures) : null;
        const spread = figures.length > 1 ? sampleSd(figures) : null;
        const o = m.observed;
        let g: number | null = null;
        let meets: boolean | null = null;
        let scaled = MISSING_ERROR;
        if (simulated !== null) {
            const err = Math.abs(simulated - o);
            if (m.kind === 'count') {
                g = geh(simulated, o);
                meets = g < CALIBRATION_TARGETS.geh;
                scaled = g / CALIBRATION_TARGETS.geh;
            } else if (m.kind === 'travel') {
                meets =
                    err <=
                    Math.max(
                        CALIBRATION_TARGETS.travelRelative * o,
                        CALIBRATION_TARGETS.travelSeconds
                    );
                scaled = err / (CALIBRATION_TARGETS.travelRelative * o);
            } else {
                meets =
                    err <=
                    Math.max(
                        CALIBRATION_TARGETS.queueRelative * o,
                        CALIBRATION_TARGETS.queueVehicles
                    );
                scaled = err / Math.max(CALIBRATION_TARGETS.queueRelative * o, 1);
            }
        }
        return {
            id: m.id,
            kind: m.kind,
            label: m.label,
            set: m.set,
            observed: o,
            simulated,
            spread,
            geh: g,
            error: simulated === null ? null : simulated - o,
            meets,
            scaled,
        };
    });
}

function kindSummary(rows: readonly MeasureRow[]): KindSummary | null {
    if (rows.length === 0) return null;
    const typical = rows.map((r) => {
        if (r.kind === 'count') return r.geh ?? MISSING_ERROR * CALIBRATION_TARGETS.geh;
        if (r.error === null) return NaN;
        return r.kind === 'travel' ? (100 * Math.abs(r.error)) / r.observed : Math.abs(r.error);
    });
    const finite = typical.filter((v) => Number.isFinite(v));
    return {
        n: rows.length,
        meetShare: rows.filter((r) => r.meets === true).length / rows.length,
        scaled: mean(rows.map((r) => r.scaled)),
        typical: finite.length > 0 ? mean(finite) : NaN,
    };
}

/** The errors of one set (fit or check), per kind of measure, and the search's score. */
export function summariseSet(rows: readonly MeasureRow[], set: ObservationSet): SetSummary {
    const mine = rows.filter((r) => r.set === set);
    const flow = kindSummary(mine.filter((r) => r.kind === 'count'));
    const queue = kindSummary(mine.filter((r) => r.kind === 'queue'));
    const travel = kindSummary(mine.filter((r) => r.kind === 'travel'));
    const parts = [flow, queue, travel].filter((k): k is KindSummary => k !== null);
    return {
        flow,
        queue,
        travel,
        score: parts.length > 0 ? mean(parts.map((k) => k.scaled)) : null,
    };
}

// --- Runs --------------------------------------------------------------------------------------

export interface RunSettings {
    runs: number;
    warmupSeconds: number;
    durationSeconds: number;
}

export interface CalibrationHooks {
    /** Runs these requests (any order, any parallelism) and returns their results in the same order. */
    evaluate: (requests: RunRequest[]) => Promise<RunResult[]>;
    /** Milliseconds from any fixed point, for the budget. */
    now: () => number;
    onProgress?: (progress: CalibrationProgress) => void;
    /** Checked between batches; true stops with RunError. */
    shouldCancel?: () => boolean;
}

export interface CalibrationProgress {
    stage: 'before' | 'search' | 'final';
    /** Settings or iterations tried, and runs done. */
    candidates: number;
    runs: number;
    elapsedMs: number;
    budgetMs: number;
    /** The best so far (search), with its score. */
    best: { behaviour: Behaviour; score: number } | null;
}

/** Why calibration cannot run. `message` is safe to show to the user. */
export class CalibrationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'CalibrationError';
    }
}

/** The first run number the search uses, so it never meets the check runs (1, 2, 3...). */
export const CALIBRATION_SEED_START = 2_000_001;

/** The map a calibration runs on: the base, or the base with the scenario applied, as one map. */
export function flatMap(projectText: string, scenarioId: string | null): GraphJSON {
    let graph: Graph;
    try {
        graph = buildRunGraph(projectText, scenarioId);
    } catch (error) {
        if (error instanceof RunError) throw new CalibrationError(error.message);
        throw error;
    }
    return JSON.parse(graph.toJSON()) as GraphJSON;
}

function withChanges(
    map: GraphJSON,
    changes: { behaviour?: Behaviour; demand?: DemandEntry[] }
): string {
    const out = JSON.parse(JSON.stringify(map)) as GraphJSON;
    if (changes.behaviour) {
        if (sameBehaviour(changes.behaviour, null)) delete out.behaviour;
        else out.behaviour = cloneBehaviour(changes.behaviour);
    }
    if (changes.demand) out.demand = changes.demand.map((d) => ({ ...d }));
    return JSON.stringify(out);
}

const seedsFrom = (start: number, n: number): number[] =>
    Array.from({ length: n }, (_, i) => start + i);

function requestsFor(
    projectText: string,
    seeds: readonly number[],
    settings: RunSettings,
    probes: ProbeSpec
): RunRequest[] {
    return seeds.map((seed) => ({
        projectText,
        scenarioId: null,
        seed,
        warmupSeconds: settings.warmupSeconds,
        durationSeconds: settings.durationSeconds,
        probes,
    }));
}

function evaluation(
    measures: readonly Measure[],
    behaviour: Behaviour,
    seeds: number[],
    runs: readonly RunResult[]
): Evaluation {
    const rows = compareMeasures(measures, runs);
    return {
        behaviour,
        seeds,
        rows,
        fit: summariseSet(rows, 'fit'),
        check: summariseSet(rows, 'check'),
    };
}

/** Runs the map as it is and compares it with the observations (no search). */
export async function evaluateObservations(
    request: { projectText: string; scenarioId: string | null; measures: Measure[] },
    settings: RunSettings,
    hooks: Pick<CalibrationHooks, 'evaluate' | 'shouldCancel'>
): Promise<Evaluation> {
    if (request.measures.length === 0) {
        throw new CalibrationError('There are no observations to compare with.');
    }
    const map = flatMap(request.projectText, request.scenarioId);
    const graph = new Graph();
    graph.fromJSON(JSON.stringify(map));
    const probes = probeSpecFor(request.measures, graph);
    const seeds = seedsFrom(1, settings.runs);
    const results = await hooks.evaluate(requestsFor(JSON.stringify(map), seeds, settings, probes));
    if (hooks.shouldCancel?.()) throw new RunError('The run was cancelled.');
    return evaluation(
        request.measures,
        graph.behaviour ?? cloneBehaviour(DEFAULT_BEHAVIOUR),
        seeds,
        results
    );
}

// --- Behaviour search --------------------------------------------------------------------------

export interface SearchRange {
    min: number;
    max: number;
    /** The first step of the pattern search. */
    step: number;
    /** The search stops refining below this. */
    minStep: number;
}

/** The brief's ranges (ADV-07): T 1.0 to 1.8 s, a 1.0 to 2.0 m/s2, speed factor 0.9 to 1.1. */
export const SEARCH_RANGES: Readonly<Record<BehaviourKey, SearchRange>> = {
    carT: { min: 1.0, max: 1.8, step: 0.2, minStep: 0.025 },
    carA: { min: 1.0, max: 2.0, step: 0.2, minStep: 0.025 },
    speedFactorMean: { min: 0.9, max: 1.1, step: 0.04, minStep: 0.005 },
    // The brief's "start-up lost time 1 to 3 s" is, in this model, a reaction time of about 0.1 to
    // 0.8 s (0.3 s gives about 2 s of lost time); it moves in 0.1 s steps.
    startReactionTime: { min: 0.1, max: 0.8, step: 0.2, minStep: 0.1 },
};

export interface CalibrateSettings {
    search: RunSettings;
    final: RunSettings;
    /** Wall-clock budget of the search (ms). The final runs always finish. */
    budgetMs: number;
    /** A cap on pattern search rounds over all starts, whatever the budget. */
    maxRounds: number;
    /** How many of the best grid points the pattern search starts from. */
    starts: number;
    ranges: Record<BehaviourKey, SearchRange>;
}

export const DEFAULT_CALIBRATE: CalibrateSettings = {
    // Hour-long runs, like the final check and the usual hour of counts: queues near capacity grow
    // through the hour, so a shorter search run fits a different queue from the one observed.
    search: { runs: 3, warmupSeconds: 300, durationSeconds: 3600 },
    final: { runs: 5, warmupSeconds: 300, durationSeconds: 3600 },
    budgetMs: 180_000,
    maxRounds: 60,
    starts: 3,
    ranges: { ...SEARCH_RANGES },
};

export interface CalibrateRequest {
    projectText: string;
    scenarioId: string | null;
    measures: Measure[];
    /** The values to search. The rest keep the map's values. */
    keys: BehaviourKey[];
    settings?: Partial<CalibrateSettings>;
}

export interface CalibrateResult {
    keys: BehaviourKey[];
    start: Behaviour;
    best: Behaviour;
    /** The map's own behaviour and the best, both on fresh run numbers (1 to N). */
    before: Evaluation;
    after: Evaluation;
    /** Settings tried and runs done in the search. */
    evaluations: number;
    runs: number;
    rounds: number;
    stoppedBy: 'converged' | 'rounds' | 'budget';
    /** Each accepted move, with its search score. */
    path: { behaviour: Behaviour; score: number }[];
    /** Free values and fitting measures, for the warning about over-fitting. */
    freeValues: number;
    fitMeasures: number;
    checkMeasures: number;
    /**
     * Whether the best also fits the fitting set better than the map's own values on the fresh
     * runs. When it does not, the search found the noise of its own runs rather than the drivers:
     * say so, and keep the map's values.
     */
    holdsUp: boolean;
}

/** Why a calibration cannot start, or null when it can. */
export function calibrationProblem(
    measures: readonly Measure[],
    keys: readonly BehaviourKey[]
): string | null {
    const fit = measures.filter((m) => m.set === 'fit').length;
    if (keys.length === 0) return 'Choose at least one value to calibrate.';
    if (fit === 0) return 'There are no observations in the fitting set.';
    if (keys.length > fit) {
        return `You chose ${keys.length} values to calibrate but there ${fit === 1 ? 'is only 1 observation' : `are only ${fit} observations`} to fit them to. With more free values than observations any answer fits, so it would prove nothing. Choose fewer values or add observations.`;
    }
    return null;
}

const keyOf = (b: Behaviour): string => BEHAVIOUR_KEYS.map((k) => b[k]).join('|');

/** Grid spacing of the first screen: the range's step for one or two values, twice it for more. */
const gridSpacing = (range: SearchRange, keys: number): number =>
    keys <= 2 ? range.step : 2 * range.step;

/**
 * The first screen: every combination of the chosen values on an even grid over their ranges
 * (always including both ends), the rest as in `start`. At most 6 levels a value.
 */
export function coarseGrid(
    keys: readonly BehaviourKey[],
    ranges: Readonly<Record<BehaviourKey, SearchRange>>,
    start: Behaviour
): Behaviour[] {
    let out: Behaviour[] = [cloneBehaviour(start)];
    for (const k of keys) {
        const r = ranges[k];
        const spacing = gridSpacing(r, keys.length);
        const levels: number[] = [];
        for (let v = r.min; v < r.max - 1e-9 && levels.length < 6; v += spacing) {
            levels.push(roundBehaviourValue(k, v));
        }
        levels.push(roundBehaviourValue(k, r.max));
        const next: Behaviour[] = [];
        for (const b of out) {
            for (const v of levels) {
                const c = cloneBehaviour(b);
                c[k] = v;
                next.push(c);
            }
        }
        out = next;
    }
    return out;
}

/** The neighbours of a setting: each value a step up and down, and for one or two values the diagonals. */
function neighboursOf(
    centre: Behaviour,
    keys: readonly BehaviourKey[],
    steps: Readonly<Record<BehaviourKey, number>>,
    ranges: Readonly<Record<BehaviourKey, SearchRange>>
): Behaviour[] {
    let moves: Record<string, number>[] = [{}];
    if (keys.length <= 2) {
        for (const k of keys)
            moves = moves.flatMap((m) => [-1, 0, 1].map((d) => ({ ...m, [k]: d })));
    } else {
        moves = keys.flatMap((k) => [{ [k]: -1 }, { [k]: 1 }]);
    }
    const out: Behaviour[] = [];
    for (const move of moves) {
        const b = cloneBehaviour(centre);
        for (const k of keys) {
            const d = move[k] ?? 0;
            if (d !== 0) b[k] = clampTo(ranges[k], k, b[k] + d * steps[k]);
        }
        if (keyOf(b) !== keyOf(centre) && !out.some((x) => keyOf(x) === keyOf(b))) out.push(b);
    }
    return out;
}

function clampTo(range: SearchRange, key: BehaviourKey, value: number): number {
    return roundBehaviourValue(key, Math.min(range.max, Math.max(range.min, value)));
}

/**
 * Searches the chosen behaviour values (a pattern search: try each value a step up and down, move
 * to the best neighbour while it improves, halve the steps when none does) for the best match to
 * the fitting set, on common run numbers. Then runs the map's own values and the best on fresh run
 * numbers and reports both sets of measures.
 */
export async function calibrateBehaviour(
    request: CalibrateRequest,
    hooks: CalibrationHooks
): Promise<CalibrateResult> {
    const settings: CalibrateSettings = { ...DEFAULT_CALIBRATE, ...request.settings };
    const problem = calibrationProblem(request.measures, request.keys);
    if (problem) throw new CalibrationError(problem);
    const map = flatMap(request.projectText, request.scenarioId);
    const graph = new Graph();
    graph.fromJSON(JSON.stringify(map));
    const probes = probeSpecFor(request.measures, graph);
    const fitMeasures = request.measures.filter((m) => m.set === 'fit');
    const keys = BEHAVIOUR_KEYS.filter((k) => request.keys.includes(k));
    const startBehaviour = cloneBehaviour(graph.behaviour ?? DEFAULT_BEHAVIOUR);
    const start = cloneBehaviour(startBehaviour);
    for (const k of keys) start[k] = clampTo(settings.ranges[k], k, start[k]);

    const t0 = hooks.now();
    let runs = 0;
    let evaluations = 0;
    const scores = new Map<string, number>();
    const searchSeeds = seedsFrom(CALIBRATION_SEED_START, settings.search.runs);
    let best = { behaviour: start, score: Infinity };

    const progress = (stage: CalibrationProgress['stage']): void => {
        hooks.onProgress?.({
            stage,
            candidates: evaluations,
            runs,
            elapsedMs: hooks.now() - t0,
            budgetMs: settings.budgetMs,
            best: Number.isFinite(best.score) ? best : null,
        });
    };
    const cancelled = (): void => {
        if (hooks.shouldCancel?.()) throw new RunError('The run was cancelled.');
    };

    /** Scores the settings not tried yet, all in one batch. */
    const score = async (candidates: Behaviour[]): Promise<void> => {
        const fresh = candidates.filter((b, i, all) => {
            const k = keyOf(b);
            return !scores.has(k) && all.findIndex((x) => keyOf(x) === k) === i;
        });
        if (fresh.length === 0) return;
        const requests = fresh.flatMap((b) =>
            requestsFor(withChanges(map, { behaviour: b }), searchSeeds, settings.search, probes)
        );
        const results = await hooks.evaluate(requests);
        cancelled();
        runs += requests.length;
        fresh.forEach((b, i) => {
            const mine = results.slice(i * searchSeeds.length, (i + 1) * searchSeeds.length);
            const s = summariseSet(compareMeasures(fitMeasures, mine), 'fit').score ?? Infinity;
            scores.set(keyOf(b), s);
            evaluations++;
        });
    };

    // 1. Screen a coarse grid over the ranges (and the map's own values), so the local search
    // starts near the best regions rather than wherever the map happens to be.
    progress('search');
    const grid = coarseGrid(keys, settings.ranges, start);
    await score([start, ...grid]);
    best = { behaviour: start, score: scores.get(keyOf(start)) ?? Infinity };
    const path = [{ behaviour: cloneBehaviour(start), score: best.score }];
    const ranked = [start, ...grid]
        .map((b) => ({ behaviour: b, score: scores.get(keyOf(b)) ?? Infinity }))
        .sort((a, b) => a.score - b.score)
        .filter(
            (c, i, all) => all.findIndex((x) => keyOf(x.behaviour) === keyOf(c.behaviour)) === i
        );

    // 2. A pattern search from each of the best few grid points, starting at half the grid
    // spacing: the error surface has ridges (a longer headway and a quicker start can give similar
    // queues), so one start can stop on the wrong side of one.
    let rounds = 0;
    let stoppedBy: CalibrateResult['stoppedBy'] = 'converged';
    for (const from of ranked.slice(0, Math.max(1, settings.starts))) {
        let here = from;
        const steps = Object.fromEntries(
            keys.map((k) => [
                k,
                Math.max(
                    settings.ranges[k].minStep,
                    gridSpacing(settings.ranges[k], keys.length) / 2
                ),
            ])
        ) as Record<BehaviourKey, number>;
        for (;;) {
            if (rounds >= settings.maxRounds) {
                stoppedBy = 'rounds';
                break;
            }
            if (hooks.now() - t0 > settings.budgetMs) {
                stoppedBy = 'budget';
                break;
            }
            rounds++;
            const neighbours = neighboursOf(here.behaviour, keys, steps, settings.ranges);
            await score(neighbours);
            let moved = false;
            for (const b of neighbours) {
                const sc = scores.get(keyOf(b)) ?? Infinity;
                if (sc < here.score - 1e-9) {
                    here = { behaviour: b, score: sc };
                    moved = true;
                }
            }
            if (here.score < best.score - 1e-9) {
                best = here;
                path.push({ behaviour: cloneBehaviour(best.behaviour), score: best.score });
            }
            progress('search');
            if (moved) continue;
            // No neighbour is better: refine the steps, or stop when they are all at their finest.
            let refined = false;
            for (const k of keys) {
                const { minStep } = settings.ranges[k];
                if (steps[k] > minStep + 1e-9) {
                    steps[k] = Math.max(minStep, steps[k] / 2);
                    refined = true;
                }
            }
            if (!refined) break;
        }
        if (stoppedBy !== 'converged') break;
    }

    // The map's own values and the best, on fresh run numbers, fit and check sets reported apart.
    progress('final');
    const finalSeeds = seedsFrom(1, settings.final.runs);
    const finalRequests = [
        ...requestsFor(
            withChanges(map, { behaviour: startBehaviour }),
            finalSeeds,
            settings.final,
            probes
        ),
        ...requestsFor(
            withChanges(map, { behaviour: best.behaviour }),
            finalSeeds,
            settings.final,
            probes
        ),
    ];
    const finalResults = await hooks.evaluate(finalRequests);
    cancelled();
    const n = finalSeeds.length;
    const before = evaluation(
        request.measures,
        startBehaviour,
        finalSeeds,
        finalResults.slice(0, n)
    );
    const after = evaluation(request.measures, best.behaviour, finalSeeds, finalResults.slice(n));
    return {
        keys,
        start: startBehaviour,
        best: cloneBehaviour(best.behaviour),
        before,
        after,
        evaluations,
        runs: runs + finalRequests.length,
        rounds,
        stoppedBy,
        path,
        freeValues: keys.length,
        fitMeasures: fitMeasures.length,
        checkMeasures: request.measures.length - fitMeasures.length,
        holdsUp: (after.fit.score ?? Infinity) < (before.fit.score ?? Infinity) - 1e-9,
    };
}

// --- Demand ------------------------------------------------------------------------------------

/** For each trip, the count measures its route passes. */
export function tripCounts(
    graph: Graph,
    trips: readonly DemandEntry[],
    counts: readonly CountMeasure[]
): number[][] {
    const routes = new RouteCache(graph);
    const endOf = (id: string): string | null => graph.edges.get(id)?.endNode.id ?? null;
    const startOf = (id: string): string | null => graph.edges.get(id)?.startNode.id ?? null;
    return trips.map((t) => {
        const route = routes.get(t.from, t.to);
        if (!route) return [];
        const passes = routePasses(route.edgeIds, endOf, startOf);
        const out: number[] = [];
        counts.forEach((c, i) => {
            if (passes.some((p) => countMatches(c, p.nodeId, p.inId, p.outId))) out.push(i);
        });
        return out;
    });
}

/** The class shares of the counts a trip passes, as a vehicle mix (undefined: all cars or unknown). */
function mixFor(
    passed: readonly number[],
    counts: readonly CountMeasure[]
): VehicleMix | undefined {
    const totals: Record<string, number> = {};
    let any = 0;
    for (const i of passed) {
        for (const id of VEHICLE_TYPE_IDS) {
            const v = counts[i].byClass[id] ?? 0;
            totals[id] = (totals[id] ?? 0) + v;
            any += v;
        }
    }
    return any > 0 ? normaliseMix(totals) : undefined;
}

const roundRate = (v: number): number => Math.min(10_000, Math.round(v * 10) / 10);

export interface TripsFromCountsResult {
    demand: DemandEntry[];
    /** Each fitting count with the flow the new trips put through it (before any simulation). */
    matched: { id: string; label: string; observed: number; assigned: number }[];
    /** Trips kept as they were because no count is on their route. */
    untouched: number;
}

/**
 * A first set of trips from the fitting set's movement counts (see the header). Starts from the
 * map's trips, and from 50 veh/h for every other pair of spawn and exit points with a route;
 * drops new pairs that pass no count or end under 1 veh/h.
 */
export function tripsFromCounts(
    graph: Graph,
    measures: readonly Measure[],
    iterations = 200
): TripsFromCountsResult {
    const counts = measures.filter((m): m is CountMeasure => m.kind === 'count' && m.set === 'fit');
    if (counts.length === 0) {
        throw new CalibrationError('There are no counts in the fitting set to build trips from.');
    }
    const ends = [...graph.nodes.values()].filter((n) => n.type === 'inflow_outflow');
    const existing = new Map(graph.demand.map((d) => [`${d.from}>${d.to}`, d]));
    const routes = new RouteCache(graph);
    const trips: { entry: DemandEntry; isNew: boolean; rate: number }[] = [];
    for (const a of ends) {
        for (const b of ends) {
            if (a === b) continue;
            const old = existing.get(`${a.id}>${b.id}`);
            if (!old && !routes.get(a.id, b.id)) continue;
            trips.push({
                entry: old ? { ...old } : { from: a.id, to: b.id, vehPerHour: 50 },
                isNew: !old,
                rate: old ? old.vehPerHour : 50,
            });
        }
    }
    const passes = tripCounts(
        graph,
        trips.map((t) => t.entry),
        counts
    );
    const through = counts.map((_, i) =>
        trips.map((_, j) => j).filter((j) => passes[j].includes(i))
    );
    for (let it = 0; it < iterations; it++) {
        counts.forEach((c, i) => {
            const assigned = through[i].reduce((s, j) => s + trips[j].rate, 0);
            if (assigned <= 0) return;
            const f = c.observed / assigned;
            for (const j of through[i]) trips[j].rate *= f;
        });
    }
    const demand: DemandEntry[] = [];
    let untouched = 0;
    trips.forEach((t, j) => {
        if (passes[j].length === 0) {
            if (!t.isNew) {
                demand.push(t.entry);
                untouched++;
            }
            return;
        }
        const rate = roundRate(t.rate);
        if (rate < 1) return;
        const entry: DemandEntry = { from: t.entry.from, to: t.entry.to, vehPerHour: rate };
        const mix = mixFor(passes[j], counts) ?? t.entry.mix;
        if (mix) entry.mix = mix;
        demand.push(entry);
    });
    const kept = new Map(demand.map((d) => [`${d.from}>${d.to}`, d.vehPerHour]));
    const matched = counts.map((c, i) => ({
        id: c.id,
        label: c.label,
        observed: c.observed,
        assigned: through[i].reduce(
            (s, j) => s + (kept.get(`${trips[j].entry.from}>${trips[j].entry.to}`) ?? 0),
            0
        ),
    }));
    return { demand, matched, untouched };
}

export interface FitDemandSettings {
    search: RunSettings;
    final: RunSettings;
    /** At most this many rounds of runs and scaling. */
    iterations: number;
    /** Stop when every trip's factor is within this of 1. */
    tolerance: number;
}

export const DEFAULT_FIT_DEMAND: FitDemandSettings = {
    search: { runs: 3, warmupSeconds: 300, durationSeconds: 3600 },
    final: { runs: 5, warmupSeconds: 300, durationSeconds: 3600 },
    iterations: 6,
    tolerance: 0.02,
};

export interface FitDemandRequest {
    projectText: string;
    scenarioId: string | null;
    measures: Measure[];
    settings?: Partial<FitDemandSettings>;
}

export interface FitDemandResult {
    /** The whole new list of trips. */
    demand: DemandEntry[];
    /** Trips whose rate changed. */
    changes: { from: string; to: string; before: number; after: number }[];
    untouched: number;
    iterations: number;
    converged: boolean;
    before: Evaluation;
    after: Evaluation;
}

/**
 * How much worse (in scaled-error units, see the header) a queue or travel time must get after
 * Fit demand before the result warns about it. One unit is one whole tolerance (15% of the
 * observed time, or 25% of the observed queue, at least one vehicle), so a measure that was
 * already within tolerance has to leave it by a clear margin, and one already outside has to be
 * a full tolerance further out. Smaller drifts are run-to-run noise and are not worth a warning.
 */
export const FIT_WORSE_BY = 1;

/**
 * The queue and travel-time measures (fitting or held out) whose error is clearly worse after
 * Fit demand than before. Fit demand only targets counts, so it can match the flows while these
 * get worse. A measure with no simulated figure counts as the maximum error (MISSING_ERROR).
 */
export function worsenedByFit(before: Evaluation, after: Evaluation): MeasureRow[] {
    const earlier = new Map(before.rows.map((r) => [r.id, r]));
    return after.rows.filter((r) => {
        if (r.kind === 'count') return false;
        const was = earlier.get(r.id);
        return was !== undefined && r.scaled - was.scaled >= FIT_WORSE_BY;
    });
}

/** Scales the trips until the simulated flows at the fitting counts match (see the header). */
export async function fitDemand(
    request: FitDemandRequest,
    hooks: CalibrationHooks
): Promise<FitDemandResult> {
    const settings: FitDemandSettings = { ...DEFAULT_FIT_DEMAND, ...request.settings };
    const counts = request.measures.filter(
        (m): m is CountMeasure => m.kind === 'count' && m.set === 'fit'
    );
    if (counts.length === 0) {
        throw new CalibrationError('There are no counts in the fitting set to fit the trips to.');
    }
    const map = flatMap(request.projectText, request.scenarioId);
    const graph = new Graph();
    graph.fromJSON(JSON.stringify(map));
    if (graph.demand.length === 0) {
        throw new CalibrationError(
            'The map has no trips to scale. Add trips, or use Trips from counts first.'
        );
    }
    const behaviour = cloneBehaviour(graph.behaviour ?? DEFAULT_BEHAVIOUR);
    const probes = probeSpecFor(request.measures, graph);
    const passes = tripCounts(graph, graph.demand, counts);
    const t0 = hooks.now();
    let runs = 0;
    const cancelled = (): void => {
        if (hooks.shouldCancel?.()) throw new RunError('The run was cancelled.');
    };
    const progress = (stage: CalibrationProgress['stage'], candidates: number): void => {
        hooks.onProgress?.({
            stage,
            candidates,
            runs,
            elapsedMs: hooks.now() - t0,
            budgetMs: 0,
            best: null,
        });
    };

    let demand = graph.demand.map((d) => ({ ...d }));
    const searchSeeds = seedsFrom(CALIBRATION_SEED_START, settings.search.runs);
    let iterations = 0;
    let converged = false;
    for (let it = 0; it < settings.iterations; it++) {
        progress('search', it);
        const results = await hooks.evaluate(
            requestsFor(withChanges(map, { demand }), searchSeeds, settings.search, probes)
        );
        cancelled();
        runs += searchSeeds.length;
        iterations++;
        const sim = counts.map((c) => {
            const f = figuresOf(c, results);
            return f.length > 0 ? mean(f) : 0;
        });
        let worst = 0;
        demand = demand.map((d, j) => {
            if (passes[j].length === 0) return d;
            const logs = passes[j].map((i) => {
                const o = counts[i].observed;
                const s = sim[i];
                const ratio = s > 0 ? o / s : o > 0 ? 2 : 1;
                return Math.log(Math.min(4, Math.max(0.25, ratio)));
            });
            const factor = Math.exp(mean(logs));
            worst = Math.max(worst, Math.abs(factor - 1));
            return { ...d, vehPerHour: roundRate(d.vehPerHour * factor) };
        });
        if (worst < settings.tolerance) {
            converged = true;
            break;
        }
    }

    progress('final', iterations);
    const finalSeeds = seedsFrom(1, settings.final.runs);
    const finalResults = await hooks.evaluate([
        ...requestsFor(JSON.stringify(map), finalSeeds, settings.final, probes),
        ...requestsFor(withChanges(map, { demand }), finalSeeds, settings.final, probes),
    ]);
    cancelled();
    const n = finalSeeds.length;
    const changes = demand
        .map((d, j) => ({
            from: d.from,
            to: d.to,
            before: graph.demand[j].vehPerHour,
            after: d.vehPerHour,
        }))
        .filter((c) => c.before !== c.after);
    return {
        demand,
        changes,
        untouched: passes.filter((p) => p.length === 0).length,
        iterations,
        converged,
        before: evaluation(request.measures, behaviour, finalSeeds, finalResults.slice(0, n)),
        after: evaluation(request.measures, behaviour, finalSeeds, finalResults.slice(n)),
    };
}

// --- Applying a result as a scenario -----------------------------------------------------------

/**
 * The overrides of a new scenario that is the open map (the Base map, or the scenario
 * `scenarioId`) with these changes: new trips, new driver behaviour or both. Throws
 * CalibrationError when the change cannot be held as a scenario.
 */
export function scenarioOverridesWith(
    projectText: string,
    scenarioId: string | null,
    changes: { behaviour?: Behaviour; demand?: DemandEntry[] }
): ScenarioOverrides {
    const base = flatMap(projectText, null);
    const live = JSON.parse(withChanges(flatMap(projectText, scenarioId), changes)) as GraphJSON;
    const diff = diffAgainstBase(base, live);
    if (!diff.ok) throw new CalibrationError(diff.reason);
    return diff.overrides;
}
