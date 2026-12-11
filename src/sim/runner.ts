import { Graph, MapFileError } from './graph';
import { applyScenarioJSON, parseScenarios } from './scenario';
import { Simulation } from './simulation';
import type { SimMetrics } from './metrics';
import type { DemandProblem } from './demand';
import { isValidSeed } from './rng';
import { Probe } from './probes';
import type { ProbeResult, ProbeSpec } from './probes';
import type { GraphJSON } from './types';

/*
 * Headless runs (EXP-02). `runSimulation` is one plain function: project text, a scenario id and a
 * seed in, numbers out. The Web Worker shell (src/app/headless.worker.ts) only calls it, so a test
 * can run the very same code in Node and compare it with a run on the main thread.
 * Everything crossing a worker boundary is plain data (these types).
 */

/** What to run. All plain data, safe for postMessage. */
export interface RunRequest {
    /** A project file's text (`ScenarioController.toProjectText()`): the base map and its scenarios. */
    projectText: string;
    /** Which scenario to run. Null runs the Base map. */
    scenarioId: string | null;
    /** The run's seed, an unsigned 32-bit whole number. */
    seed: number;
    /** Simulated seconds run before the measured part (0 to 86,400). */
    warmupSeconds: number;
    /** Simulated seconds of the measured part (1 to 86,400). */
    durationSeconds: number;
    /**
     * What to measure for calibration (ADV-07, probes.ts). Probes only read the traffic, so a run
     * gives the same figures with or without them.
     */
    probes?: ProbeSpec;
}

/** One reading of the metrics, taken as the run goes. */
export interface SeriesPoint {
    /** Simulated seconds since the start of the run (warm-up included). */
    simSeconds: number;
    metrics: SimMetrics;
}

export interface RunResult {
    seed: number;
    scenarioId: string | null;
    warmupSeconds: number;
    durationSeconds: number;
    /** Simulated seconds actually run (warm-up plus duration). */
    simSeconds: number;
    /** The metrics at the end of the run. */
    metrics: SimMetrics;
    /** The metrics at the end of the warm-up (null when there is none). */
    atWarmupEnd: SimMetrics | null;
    /** The metrics once a simulated minute. */
    series: SeriesPoint[];
    /** Trips that could not run (no route, bad rate). */
    demandProblems: DemandProblem[];
    /** The probes' figures, when the request asked for probes. */
    probes?: ProbeResult;
}

/** Progress, sent after every chunk of simulated time. */
export interface RunProgress {
    simSeconds: number;
    totalSeconds: number;
    /** 0 to 1. */
    fraction: number;
}

/** Why a run did not finish. `message` is safe to show to the user. */
export class RunError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'RunError';
    }
}

/** Messages the page sends to the worker. */
export type WorkerRequest = { type: 'run'; request: RunRequest };

/** Messages the worker sends back. A cancelled run sends nothing: the page terminates the worker. */
export type WorkerResponse =
    | ({ type: 'progress' } & RunProgress)
    | { type: 'done'; result: RunResult }
    | { type: 'error'; message: string };

export interface RunHooks {
    onProgress?: (progress: RunProgress) => void;
    /** Checked between chunks. When it returns true the run stops and `runSimulation` throws RunError. */
    shouldCancel?: () => boolean;
}

/** Simulated seconds run between progress reports and cancel checks. */
export const CHUNK_SECONDS = 10;
/** Simulated seconds between two points of the series. */
export const SERIES_SECONDS = 60;
export const MAX_RUN_SECONDS = 86_400;

/**
 * Builds the map a run uses: the base map of a project file, or the base with one scenario's
 * overrides. Throws RunError (or the loader's MapFileError text inside one) when it cannot.
 */
export function buildRunGraph(projectText: string, scenarioId: string | null): Graph {
    const base = new Graph();
    try {
        base.fromJSON(projectText);
    } catch (error) {
        if (error instanceof MapFileError) throw new RunError(error.message);
        throw error;
    }
    if (scenarioId === null) return base;

    const baseFile = JSON.parse(base.toJSON()) as GraphJSON;
    const record = JSON.parse(projectText) as Record<string, unknown>;
    const { scenarios } = parseScenarios(record.scenarios, record.activeScenario, baseFile);
    const scenario = scenarios.find((s) => s.id === scenarioId);
    if (!scenario) throw new RunError('That scenario is not in the project, so it cannot be run.');
    const graph = new Graph();
    graph.fromJSON(JSON.stringify(applyScenarioJSON(baseFile, scenario)));
    return graph;
}

function checkRequest(request: RunRequest): void {
    if (!isValidSeed(request.seed))
        throw new RunError('The run number is not a valid whole number.');
    const { warmupSeconds: w, durationSeconds: d } = request;
    if (!Number.isFinite(w) || w < 0 || w > MAX_RUN_SECONDS) {
        throw new RunError('The warm-up must be between 0 and 24 hours.');
    }
    if (!Number.isFinite(d) || d < 1 || d > MAX_RUN_SECONDS) {
        throw new RunError('The run length must be between 1 second and 24 hours.');
    }
}

/**
 * Runs one simulation start to finish as fast as it can, in chunks of `CHUNK_SECONDS`. It does
 * exactly what `new Simulation(graph, { seed })`, `init()` and stepping the same number of times
 * does, so the result equals a run on the main thread.
 */
export function runSimulation(request: RunRequest, hooks: RunHooks = {}): RunResult {
    checkRequest(request);
    const graph = buildRunGraph(request.projectText, request.scenarioId);
    const sim = new Simulation(graph, {
        seed: request.seed,
        warmupSeconds: request.warmupSeconds,
        durationSeconds: request.durationSeconds,
    });
    sim.init();

    const sps = sim.clock.stepsPerSecond;
    const warmupSteps = Math.round(request.warmupSeconds * sps);
    const totalSteps = warmupSteps + Math.round(request.durationSeconds * sps);
    const chunkSteps = Math.round(CHUNK_SECONDS * sps);
    const seriesSteps = Math.round(SERIES_SECONDS * sps);
    const totalSeconds = totalSteps / sps;

    const probe = request.probes ? new Probe(request.probes, warmupSteps / sps) : null;
    const series: SeriesPoint[] = [];
    let atWarmupEnd: SimMetrics | null = null;

    let done = 0;
    while (done < totalSteps) {
        if (hooks.shouldCancel?.()) throw new RunError('The run was cancelled.');
        // Never step across the end of the warm-up or a series point inside one chunk.
        let n = Math.min(chunkSteps, totalSteps - done);
        if (warmupSteps > done) n = Math.min(n, warmupSteps - done);
        n = Math.min(n, seriesSteps - (done % seriesSteps));
        if (probe) {
            for (let i = 0; i < n; i++) {
                sim.step();
                probe.afterStep(sim);
            }
        } else {
            for (let i = 0; i < n; i++) sim.step();
        }
        done += n;
        if (done === warmupSteps && warmupSteps > 0) atWarmupEnd = sim.getMetrics();
        if (done % seriesSteps === 0) {
            series.push({ simSeconds: done / sps, metrics: sim.getMetrics() });
        }
        hooks.onProgress?.({
            simSeconds: done / sps,
            totalSeconds,
            fraction: done / totalSteps,
        });
    }

    const result: RunResult = {
        seed: request.seed,
        scenarioId: request.scenarioId,
        warmupSeconds: request.warmupSeconds,
        durationSeconds: request.durationSeconds,
        simSeconds: totalSeconds,
        metrics: sim.getMetrics(),
        atWarmupEnd,
        series,
        demandProblems: [...sim.getDemandProblems()],
    };
    if (probe) result.probes = probe.result(sim);
    return result;
}
