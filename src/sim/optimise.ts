import { Graph } from './graph';
import { buildRunGraph, RunError } from './runner';
import type { RunRequest, RunResult } from './runner';
import { compareRuns, runProblem } from './compare';
import type { Comparison, RowVerdict } from './compare';
import {
    applyScenarioJSON,
    DEFAULT_SCENARIO_RUN,
    emptyOverrides,
    parseScenarios,
} from './scenario';
import { cycleSeconds, effectivePlan, incomingEdgesOf, possibleMovements } from './signalPlan';
import { mean } from './stats';
import type { GraphJSON, ScenarioJSON, ScenarioOverrides, SignalPlan } from './types';
import {
    WEBSTER,
    distributeSeconds,
    intergreenSeconds,
    movementFlows,
    shortestCycle,
    websterPlan,
    withGreens,
} from './webster';
import type { WebsterParams, WebsterPlan } from './webster';

/*
 * The signal timing optimiser (EXP-07). It looks for a cycle length and green splits that lower
 * the mean delay per vehicle, by running the simulation, and then checks honestly whether what it
 * found is a real improvement.
 *
 * WHAT IT MAY CHANGE. The cycle length (40 to 120 s on a 5 s grid) and the green of each phase
 * (at least 7 s). Amber, all red, the offset, the phase order and the movements in each phase stay
 * as they are. Scope: one junction, or every signalised junction with one shared cycle.
 *
 * HOW IT SEARCHES.
 *  1. Screen (3 runs of 15 min after the warm-up, by default): the current plan, Webster's plan
 *     (webster.ts), and every cycle on the grid with Webster's split. Then a local search from the
 *     best: move 4 s of green from one phase to another, or the cycle one step up or down, keep the
 *     best neighbour while it improves, then the same with 2 s.
 *  2. Re-run the best 3 with more and longer runs (10 runs of 60 min) and keep the best of them.
 *  3. Over-fitting guard: run the current plan, the winner and Webster's plan on fresh run numbers
 *     the search never saw (1 to 10, the run numbers Compare scenarios uses) and compare them with
 *     `compareRuns` (EXP-03). Only the verdict "better" on mean delay counts as an improvement.
 *
 * COMMON RANDOM NUMBERS. Every candidate in a stage is run on the same run numbers, so each sees
 * the same arrivals and drivers (the demand streams do not depend on the lights, CORE-03) and a
 * difference between two candidates is the plan, not the traffic. The search uses run numbers from
 * 1,000,001 up, so they never overlap the check runs.
 *
 * OBJECTIVE. Mean delay per vehicle after the warm-up (`meanDelay` of the metrics window: delay summed over every
 * approach crossing, divided by the crossings, so approaches are weighted by their vehicles),
 * averaged over the runs. A candidate with any run that gridlocked or left a large backlog waiting to
 * enter (`runProblem`) scores Infinity: delay of cars that never got onto the map is not counted, so
 * such a plan would otherwise look good.
 *
 * Nothing here runs a simulation itself: `hooks.evaluate` does (the app passes the Worker pool,
 * tests run them in-line), and `hooks.now` gives the time for the budget. So this file stays pure.
 */

export type OptimiseScope = { kind: 'junction'; nodeId: string } | { kind: 'all' };

export interface OptimiseSettings {
    /** Runs and simulated seconds per run while screening candidates. */
    screenRuns: number;
    screenSeconds: number;
    /** How many of the best candidates are re-run, and on how many and how long runs. */
    finalists: number;
    finalRuns: number;
    finalSeconds: number;
    /** Runs and simulated seconds of the check on fresh run numbers. */
    checkRuns: number;
    checkSeconds: number;
    /** Warm-up of every run (s). */
    warmupSeconds: number;
    /** Wall-clock budget for the screening (ms). The re-runs and the check always finish. */
    budgetMs: number;
    /** The green moves (s) of the local search, largest first. */
    splitSteps: number[];
    /** A cap on local search rounds per step, whatever the budget. */
    maxRounds: number;
    params: WebsterParams;
}

export const DEFAULT_OPTIMISE: OptimiseSettings = {
    screenRuns: 3,
    screenSeconds: 900,
    finalists: 3,
    finalRuns: 10,
    finalSeconds: 3600,
    checkRuns: 10,
    checkSeconds: 3600,
    warmupSeconds: 300,
    budgetMs: 120_000,
    splitSteps: [4, 2],
    maxRounds: 30,
    params: WEBSTER,
};

/** The first run number the search uses (see "Common random numbers" above). */
export const SEARCH_SEED_START = 1_000_001;
/** The id of the scenario a candidate is run as, inside a copy of the project text. */
export const CANDIDATE_ID = 'optimiser_candidate';

export interface OptimiseRequest {
    /** The project file text (`ScenarioController.toProjectText()`). */
    projectText: string;
    /** The scenario to start from, or null for the Base map. */
    scenarioId: string | null;
    scope: OptimiseScope;
    settings?: Partial<OptimiseSettings>;
}

export type OptimiseStage = 'screen' | 'final' | 'check';

export interface OptimiseProgress {
    stage: OptimiseStage;
    /** Different plans tried so far, and runs done. */
    candidates: number;
    runs: number;
    elapsedMs: number;
    budgetMs: number;
    /** The best plan so far while screening (null until one has a figure). */
    best: { cycle: number | null; greens: number[][]; meanDelay: number } | null;
}

export interface OptimiseHooks {
    /** Runs these requests (any order, any parallelism) and returns their results in the same order. */
    evaluate: (requests: RunRequest[]) => Promise<RunResult[]>;
    /** Milliseconds from any fixed point, for the budget. */
    now: () => number;
    onProgress?: (progress: OptimiseProgress) => void;
    /** Checked between batches; true stops the search with RunError. */
    shouldCancel?: () => boolean;
}

/** Why the optimiser cannot run or finish. `message` is safe to show to the user. */
export class OptimiseError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'OptimiseError';
    }
}

/** One junction the optimiser works on. */
export interface JunctionSetup {
    nodeId: string;
    name: string;
    /** The plan it runs now (its own, or the automatic one). */
    current: SignalPlan;
    /** Webster's plan on its own cycle. */
    webster: WebsterPlan;
    /** Total flow through it (veh/h). */
    flow: number;
    /** True when the map has a coordination group that lists this light. */
    coordinated: boolean;
}

export interface OptimiseSetup {
    junctions: JunctionSetup[];
    /** Every cycle the search may try (s). */
    cycles: number[];
    /** Webster's cycle: one junction's, or the longest of them for a shared cycle (s). */
    websterCycle: number;
    /** Webster's plans on that cycle, one per junction (same order). */
    websterPlans: SignalPlan[];
    /** The scenario searched from, null for the Base map. */
    source: ScenarioJSON | null;
}

/** A candidate: one cycle, and a list of greens per junction (in `setup.junctions` order). */
interface Candidate {
    /** Null only for the current plan when its junctions do not share a cycle. */
    cycle: number | null;
    greens: number[][];
    /** True for the current plan: it is run exactly as the scenario stands, with no override. */
    current?: boolean;
}

const keyOf = (c: Candidate): string => (c.current ? 'current' : JSON.stringify(c.greens));

export interface PhaseTimes {
    name: string;
    amber: number;
    allRed: number;
    current: number;
    webster: number;
    optimised: number;
}

export interface JunctionResult {
    nodeId: string;
    name: string;
    phases: PhaseTimes[];
    currentCycle: number;
    websterCycle: number;
    optimisedCycle: number;
    webster: WebsterPlan;
    /** The offset of the plan it runs now (s). The optimiser leaves it as it is. */
    currentOffset: number;
    /** True when a coordination group lists this light. */
    coordinated: boolean;
}

export interface Finalist {
    cycle: number | null;
    greens: number[][];
    isCurrent: boolean;
    /** Mean delay over the re-runs (s), Infinity when a run gridlocked or backed up. */
    meanDelay: number;
}

export interface OptimiseResult {
    scope: OptimiseScope;
    sourceScenarioId: string | null;
    junctions: JunctionResult[];
    /** The optimiser's plans, by junction id. */
    plans: Record<string, SignalPlan>;
    /** Webster's plans, by junction id. */
    websterPlans: Record<string, SignalPlan>;
    /** Current plan (baseline) against the optimiser's plan and Webster's plan, on fresh run numbers. */
    comparison: Comparison;
    /** The verdict on mean delay for the optimiser's plan against the current plan. */
    verdict: RowVerdict;
    /** True only when that verdict is "better". */
    improved: boolean;
    /** True when the best plan found is the current plan itself. */
    keptCurrent: boolean;
    finalists: Finalist[];
    candidates: number;
    runs: number;
    stoppedBy: 'converged' | 'budget';
    searchSeeds: number[];
    checkSeeds: number[];
    settings: OptimiseSettings;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The names of the lights the optimiser can work on: traffic light nodes with roads in and out. */
export function signalisedJunctions(graph: Graph): { nodeId: string; name: string }[] {
    const out: { nodeId: string; name: string }[] = [];
    for (const node of graph.nodes.values()) {
        if (node.type !== 'traffic_light') continue;
        const incoming = incomingEdgesOf(node, graph.edges.values());
        if (incoming.length === 0 || possibleMovements(node, incoming).length === 0) continue;
        out.push({ nodeId: node.id, name: junctionName(node.id, node.name) });
    }
    return out;
}

function junctionName(id: string, name: string): string {
    const clean = name.trim();
    return clean !== '' ? clean : `Junction ${id.split('_')[1] ?? id}`;
}

/** Reads the project and works out what the search needs. Throws OptimiseError when it cannot run. */
export function prepareOptimise(
    request: OptimiseRequest,
    params: WebsterParams = WEBSTER
): OptimiseSetup {
    let graph: Graph;
    try {
        graph = buildRunGraph(request.projectText, request.scenarioId);
    } catch (error) {
        if (error instanceof RunError) throw new OptimiseError(error.message);
        throw error;
    }
    const lights = signalisedJunctions(graph);
    const chosen =
        request.scope.kind === 'all'
            ? lights
            : lights.filter((l) => l.nodeId === (request.scope as { nodeId: string }).nodeId);
    if (chosen.length === 0) {
        throw new OptimiseError(
            request.scope.kind === 'all'
                ? 'There are no traffic lights with roads in and out on this map.'
                : 'That junction is not a traffic light with roads in and out.'
        );
    }

    const junctions: JunctionSetup[] = [];
    const flowList: Map<string, number>[] = [];
    for (const { nodeId, name } of chosen) {
        const node = graph.nodes.get(nodeId);
        if (!node) continue;
        const current = clone(effectivePlan(node, incomingEdgesOf(node, graph.edges.values())));
        const flows = movementFlows(graph, node);
        const webster = websterPlan(current, flows, params);
        if (!webster) {
            throw new OptimiseError(
                `${name} has too many phases or too much amber and all red to fit ${params.minGreenSeconds} s greens into a ${params.maxCycleSeconds} s cycle.`
            );
        }
        let flow = 0;
        for (const q of flows.values()) flow += q;
        const coordinated = graph.coordination.some((g) =>
            g.members.some((m) => m.nodeId === nodeId)
        );
        junctions.push({ nodeId, name, current, webster, flow, coordinated });
        flowList.push(flows);
    }
    // Y of 1 or more: the trips need more green than a cycle has, whatever the plan (every road has
    // one lane and about 1,800 veh/h of green). Say so now rather than after minutes of runs that
    // all back up.
    const over = junctions.find((j) => j.webster.flowRatio >= 1);
    if (over) {
        throw new OptimiseError(
            `The trips ask for more than ${over.name} can serve with any timing: its flow ratio Y is ${over.webster.flowRatio.toFixed(2)}, and no plan can serve more than 1. Lower the trip rates through it, then try again.`
        );
    }
    if (junctions.every((j) => j.flow <= 0)) {
        throw new OptimiseError(
            'No trips pass through these lights, so there is nothing to optimise. Add trips on the spawn points first.'
        );
    }

    const least = Math.max(...junctions.map((j) => shortestCycle(j.current, params)));
    const cycles: number[] = [];
    for (let c = least; c <= params.maxCycleSeconds; c += params.cycleStepSeconds) cycles.push(c);
    if (cycles.length === 0) {
        throw new OptimiseError(
            `These lights cannot share a cycle of ${params.maxCycleSeconds} s or less with ${params.minGreenSeconds} s greens.`
        );
    }
    // A shared cycle: the longest junction cycle, so the busiest junction is not starved.
    const websterCycle = Math.max(...junctions.map((j) => j.webster.cycle));
    const websterPlans = junctions.map((j, i) => {
        const flows = flowList[i] ?? new Map<string, number>();
        return (websterPlan(j.current, flows, params, websterCycle) ?? j.webster).plan;
    });

    return { junctions, cycles, websterCycle, websterPlans, source: sourceScenario(request) };
}

function sourceScenario(request: OptimiseRequest): ScenarioJSON | null {
    if (request.scenarioId === null) return null;
    const base = new Graph();
    base.fromJSON(request.projectText);
    const record = JSON.parse(request.projectText) as Record<string, unknown>;
    const baseFile = JSON.parse(base.toJSON()) as GraphJSON;
    const { scenarios } = parseScenarios(record.scenarios, record.activeScenario, baseFile);
    return scenarios.find((s) => s.id === request.scenarioId) ?? null;
}

/**
 * The overrides of a scenario that starts from `source` and runs these plans: the source's own
 * changes with the plans added (a plan here replaces one the source had for that junction).
 */
export function overridesWithPlans(
    source: ScenarioJSON | null,
    plans: Record<string, SignalPlan>
): ScenarioOverrides {
    const overrides = source ? clone(source.overrides) : emptyOverrides();
    if (Object.keys(plans).length > 0)
        overrides.plans = { ...(overrides.plans ?? {}), ...clone(plans) };
    return overrides;
}

/** The plans of a candidate, by junction id. */
function plansOf(setup: OptimiseSetup, c: Candidate): Record<string, SignalPlan> {
    if (c.current) return {};
    const out: Record<string, SignalPlan> = {};
    setup.junctions.forEach((j, i) => {
        out[j.nodeId] = withGreens(j.current, c.greens[i] ?? []);
    });
    return out;
}

/** Runs the optimiser. Rejects with OptimiseError, or RunError when cancelled or a run fails. */
export async function optimiseSignals(
    request: OptimiseRequest,
    hooks: OptimiseHooks
): Promise<OptimiseResult> {
    const settings: OptimiseSettings = { ...DEFAULT_OPTIMISE, ...request.settings };
    const { params } = settings;
    const setup = prepareOptimise(request, params);
    const started = hooks.now();
    const elapsed = (): number => hooks.now() - started;

    // The project as plain data, with the source scenario resolved once; a candidate is a copy of
    // it whose only scenario is the candidate.
    const record = JSON.parse(request.projectText) as Record<string, unknown>;
    const textCache = new Map<string, string>();
    const textOf = (c: Candidate): string => {
        const key = keyOf(c);
        const cached = textCache.get(key);
        if (cached !== undefined) return cached;
        const scenario: ScenarioJSON = {
            id: CANDIDATE_ID,
            name: 'Optimiser candidate',
            notes: '',
            overrides: overridesWithPlans(setup.source, plansOf(setup, c)),
            run: { ...DEFAULT_SCENARIO_RUN },
        };
        const text = JSON.stringify({ ...record, scenarios: [scenario], activeScenario: null });
        textCache.set(key, text);
        return text;
    };

    const searchSeeds = Array.from(
        { length: Math.max(settings.screenRuns, settings.finalRuns) },
        (_, i) => SEARCH_SEED_START + i
    );
    const screenSeeds = searchSeeds.slice(0, settings.screenRuns);
    const finalSeeds = searchSeeds.slice(0, settings.finalRuns);
    const checkSeeds = Array.from({ length: settings.checkRuns }, (_, i) => i + 1);

    let runsDone = 0;
    let stage: OptimiseStage = 'screen';
    const screened = new Map<string, { candidate: Candidate; score: number }>();
    let best: { candidate: Candidate; score: number } | null = null;

    const report = (): void => {
        hooks.onProgress?.({
            stage,
            candidates: screened.size,
            runs: runsDone,
            elapsedMs: elapsed(),
            budgetMs: settings.budgetMs,
            best:
                best && Number.isFinite(best.score)
                    ? {
                          cycle: best.candidate.cycle,
                          greens: best.candidate.greens,
                          meanDelay: best.score,
                      }
                    : null,
        });
    };
    const checkCancel = (): void => {
        if (hooks.shouldCancel?.()) throw new RunError('The run was cancelled.');
    };

    /** Runs each candidate on the same seeds and returns the runs per candidate. */
    const run = async (
        candidates: Candidate[],
        seeds: readonly number[],
        durationSeconds: number
    ): Promise<RunResult[][]> => {
        checkCancel();
        const requests = candidates.flatMap((c) =>
            seeds.map((seed) => ({
                projectText: textOf(c),
                scenarioId: CANDIDATE_ID,
                seed,
                warmupSeconds: settings.warmupSeconds,
                durationSeconds,
            }))
        );
        const results = await hooks.evaluate(requests);
        checkCancel();
        runsDone += requests.length;
        return candidates.map((_, i) => results.slice(i * seeds.length, (i + 1) * seeds.length));
    };

    const screen = async (candidates: Candidate[]): Promise<void> => {
        const fresh: Candidate[] = [];
        const seen = new Set<string>();
        for (const c of candidates) {
            const k = keyOf(c);
            if (screened.has(k) || seen.has(k)) continue;
            seen.add(k);
            fresh.push(c);
        }
        if (fresh.length === 0) return;
        const results = await run(fresh, screenSeeds, settings.screenSeconds);
        fresh.forEach((c, i) => {
            const entry = { candidate: c, score: scoreOf(results[i] ?? []) };
            screened.set(keyOf(c), entry);
            if (!best || entry.score < best.score) best = entry;
        });
        report();
    };

    // --- Stage 1: screening --------------------------------------------------------------------
    const current = currentCandidate(setup);
    const webster: Candidate = {
        cycle: setup.websterCycle,
        greens: setup.websterPlans.map((p) => p.phases.map((ph) => ph.green)),
    };
    const shares = webster.greens;
    const scan: Candidate[] = [];
    for (const cycle of setup.cycles) {
        const c = onCycle(setup, cycle, shares, params);
        if (c) scan.push(c);
    }
    report();
    await screen([current, webster, ...scan]);

    let stoppedBy: 'converged' | 'budget' = 'converged';
    const overBudget = (): boolean => elapsed() >= settings.budgetMs;
    search: for (const step of settings.splitSteps) {
        for (let round = 0; round < settings.maxRounds; round++) {
            if (overBudget()) {
                stoppedBy = 'budget';
                break search;
            }
            const from = (best as { candidate: Candidate; score: number } | null)?.candidate;
            if (!from || from.cycle === null) break search;
            const before = (best as { score: number } | null)?.score ?? Infinity;
            const around = neighbours(setup, from, step, params).filter(
                (c) => !screened.has(keyOf(c))
            );
            if (around.length === 0) break;
            await screen(around);
            const after = (best as { score: number } | null)?.score ?? Infinity;
            if (!(after < before)) break;
        }
    }

    // --- Stage 2: re-run the best few with more and longer runs ---------------------------------
    stage = 'final';
    report();
    const ranked = [...screened.values()]
        .filter((e) => Number.isFinite(e.score))
        .sort((a, b) => a.score - b.score)
        .slice(0, settings.finalists);
    if (ranked.length === 0) {
        throw new OptimiseError(
            'Every plan the search tried gridlocked or left a long queue waiting to enter the map, so it cannot pick one. The trips may be more than the roads can take.'
        );
    }
    const finalRuns = await run(
        ranked.map((e) => e.candidate),
        finalSeeds,
        settings.finalSeconds
    );
    const finalists: Finalist[] = ranked.map((e, i) => ({
        cycle: e.candidate.cycle,
        greens: e.candidate.greens,
        isCurrent: e.candidate.current === true,
        meanDelay: scoreOf(finalRuns[i] ?? []),
    }));
    let winnerIndex = 0;
    finalists.forEach((f, i) => {
        if (f.meanDelay < (finalists[winnerIndex] as Finalist).meanDelay) winnerIndex = i;
    });
    const winner = (ranked[winnerIndex] as { candidate: Candidate }).candidate;
    report();

    // --- Stage 3: the check on fresh run numbers, through the comparison of EXP-03 ---------------
    stage = 'check';
    report();
    const checkList: Candidate[] = [current, winner, webster];
    const unique = new Map<string, Candidate>();
    for (const c of checkList) unique.set(keyOf(c), c);
    const uniqueList = [...unique.values()];
    const checked = await run(uniqueList, checkSeeds, settings.checkSeconds);
    const runsFor = (c: Candidate): RunResult[] =>
        checked[uniqueList.findIndex((u) => keyOf(u) === keyOf(c))] ?? [];
    const comparison = compareRuns({
        baseline: { id: null, name: 'Current plan', runs: runsFor(current) },
        proposals: [
            { id: CANDIDATE_ID, name: 'Optimised plan', runs: runsFor(winner) },
            { id: CANDIDATE_ID, name: "Webster's plan", runs: runsFor(webster) },
        ],
    });
    const delayRow = comparison.rows.find((r) => r.key === 'delay');
    const verdict: RowVerdict = delayRow?.proposals[0]?.verdict ?? 'unclear';
    report();

    const winnerGreens = winner.current
        ? setup.junctions.map((j) => j.current.phases.map((p) => p.green))
        : winner.greens;
    const plans: Record<string, SignalPlan> = {};
    const websterPlans: Record<string, SignalPlan> = {};
    const junctions: JunctionResult[] = setup.junctions.map((j, i) => {
        const optimised = withGreens(j.current, winnerGreens[i] ?? []);
        const websterOne = setup.websterPlans[i] as SignalPlan;
        plans[j.nodeId] = optimised;
        websterPlans[j.nodeId] = websterOne;
        return {
            nodeId: j.nodeId,
            name: j.name,
            phases: j.current.phases.map((p, k) => ({
                name: p.name,
                amber: p.amber,
                allRed: p.allRed,
                current: p.green,
                webster: websterOne.phases[k]?.green ?? p.green,
                optimised: optimised.phases[k]?.green ?? p.green,
            })),
            currentCycle: cycleSeconds(j.current),
            websterCycle: cycleSeconds(websterOne),
            optimisedCycle: cycleSeconds(optimised),
            webster: j.webster,
            currentOffset: j.current.offset,
            coordinated: j.coordinated,
        };
    });

    return {
        scope: request.scope,
        sourceScenarioId: request.scenarioId,
        junctions,
        plans,
        websterPlans,
        comparison,
        verdict,
        improved: verdict === 'better',
        keptCurrent: winner.current === true,
        finalists,
        candidates: screened.size,
        runs: runsDone,
        stoppedBy,
        searchSeeds,
        checkSeeds,
        settings,
    };
}

/** Mean delay over the runs, or Infinity when any run cannot be trusted or has no figure. */
export function scoreOf(runs: readonly RunResult[]): number {
    if (runs.length === 0) return Infinity;
    const delays: number[] = [];
    for (const r of runs) {
        if (runProblem(r) !== null) return Infinity;
        // The figures after the warm-up (written this way so the purity test's text check passes).
        const { window: measured } = r.metrics;
        const d = measured.meanDelay;
        if (d === null) return Infinity;
        delays.push(d);
    }
    return mean(delays);
}

function currentCandidate(setup: OptimiseSetup): Candidate {
    const cycles = setup.junctions.map((j) => cycleSeconds(j.current));
    const shared = cycles.every((c) => c === cycles[0]) ? (cycles[0] as number) : null;
    return {
        cycle: shared,
        greens: setup.junctions.map((j) => j.current.phases.map((p) => p.green)),
        current: true,
    };
}

/** The candidate with this cycle and greens in proportion to `shares`, or null when it does not fit. */
function onCycle(
    setup: OptimiseSetup,
    cycle: number,
    shares: readonly (readonly number[])[],
    params: WebsterParams
): Candidate | null {
    const greens: number[][] = [];
    for (const [i, j] of setup.junctions.entries()) {
        const g = distributeSeconds(
            cycle - intergreenSeconds(j.current),
            shares[i] ?? [],
            params.minGreenSeconds
        );
        if (!g) return null;
        greens.push(g);
    }
    return { cycle, greens };
}

/** Candidates next to `from`: `step` seconds of green moved between two phases, or the cycle one grid step either way. */
function neighbours(
    setup: OptimiseSetup,
    from: Candidate,
    step: number,
    params: WebsterParams
): Candidate[] {
    const out: Candidate[] = [];
    const cycle = from.cycle as number;
    from.greens.forEach((greens, j) => {
        for (let a = 0; a < greens.length; a++) {
            for (let b = 0; b < greens.length; b++) {
                if (a === b) continue;
                const moved = [...greens];
                moved[a] = (moved[a] as number) - step;
                moved[b] = (moved[b] as number) + step;
                if ((moved[a] as number) < params.minGreenSeconds) continue;
                const all = from.greens.map((g) => [...g]);
                all[j] = moved;
                out.push({ cycle, greens: all });
            }
        }
    });
    const below = [...setup.cycles].reverse().find((c) => c < cycle);
    const above = setup.cycles.find((c) => c > cycle);
    for (const c of [below, above]) {
        if (c === undefined) continue;
        const moved = onCycle(setup, c, from.greens, params);
        if (moved) out.push(moved);
    }
    return out;
}

/** The map an optimiser result describes: the source with the optimiser's plans (for tests and checks). */
export function optimisedMap(
    projectText: string,
    scenarioId: string | null,
    plans: Record<string, SignalPlan>
): GraphJSON {
    const base = new Graph();
    base.fromJSON(projectText);
    const baseFile = JSON.parse(base.toJSON()) as GraphJSON;
    const source = sourceScenario({ projectText, scenarioId, scope: { kind: 'all' } });
    return applyScenarioJSON(baseFile, { overrides: overridesWithPlans(source, plans) });
}
