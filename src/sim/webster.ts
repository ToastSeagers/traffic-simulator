import type { Graph, Node } from './graph';
import { findRoute } from './routing';
import { clonePlan, movementKey } from './signalPlan';
import type { SignalPhase, SignalPlan } from './types';

/*
 * Webster's optimum cycle and green splits (EXP-07). Pure: a map, its trips and a signal plan in,
 * a plan out. The optimiser (optimise.ts) uses it as its starting point and the panel shows it next
 * to the optimiser's plan as a sanity check.
 *
 * THE METHOD. F. V. Webster, "Traffic Signal Settings", Road Research Technical Paper No. 39,
 * HMSO, London, 1958. The cycle that gives the least delay at a fixed-time signal is about
 *
 *     C0 = (1.5 L + 5) / (1 - Y)                                    seconds
 *
 * where L is the total lost time in a cycle (seconds) and Y is the sum over the phases of the
 * critical flow ratio y = q / s of each phase: the highest flow q over saturation flow s among the
 * lanes that have green in it. The effective green left over, C0 - L, is shared between the phases
 * in proportion to their y. Webster also found the delay changes little between 0.75 C0 and 1.5 C0,
 * which is why the optimiser is free to move away from it. The same formula and the proportional
 * split are given in the Highway Capacity Manual and in the University of Idaho NIATT signal timing
 * lab manual (the worked example in tests/sim/webster.test.ts).
 *
 * LOST TIME. Each phase loses its start-up lost time l1 at the start of green and gives back part
 * of the amber at the end (the extension of effective green, e), so per phase
 *     tL = l1 + amber + allRed - e         and   effective green g = G - l1 + e
 * (HCM 2000 chapter 16 and HCM 2010 chapter 18 notation, defaults l1 = 2.0 s and e = 2.0 s). With
 * those defaults the lost time of a phase is its intergreen, amber plus all red, and the green
 * shown on the light equals the effective green. The simulator's own start-up loss is about 2 to
 * 2.5 s (CORE-16) and a driver who cannot stop goes through on amber (CORE-09), so the defaults fit.
 *
 * SATURATION FLOW. 1,800 veh/h for each road (every road has one lane today). The HCM base is
 * 1,900 passenger cars an hour of green per lane before adjustments; the brief asks for 1,800 to
 * 1,900; a queue in this simulator leaves a light about 2.0 s apart, about 1,790 veh/h at 60 km/h
 * (CORE-16). Turning traffic, a right turn giving way and heavy vehicles all lower it in reality;
 * that is not modelled here, which is one reason the optimiser runs the simulation instead of
 * trusting this formula.
 */

export const WEBSTER = {
    /** veh/h of green for one lane (see above). */
    saturationFlowPerLane: 1800,
    /** s, start-up lost time l1 (HCM default). */
    startUpLostSeconds: 2,
    /** s, extension of effective green into the amber, e (HCM default). */
    amberUsedSeconds: 2,
    /** s. The shortest green the optimiser or Webster gives a phase (the brief). */
    minGreenSeconds: 7,
    /** s. The cycle is searched and rounded within these bounds, in these steps (the brief). */
    minCycleSeconds: 40,
    maxCycleSeconds: 120,
    cycleStepSeconds: 5,
    /** At or above this Y the formula breaks down (C0 runs off to infinity): use the longest cycle. */
    maxFlowRatio: 0.95,
} as const;

export type WebsterParams = typeof WEBSTER;

/**
 * Webster's optimum cycle (s) from the total lost time `lostSeconds` (L, s) and the sum of the
 * critical flow ratios `flowRatio` (Y, no unit). Infinity when Y is 1 or more (no cycle can serve
 * the demand).
 */
export function websterCycle(lostSeconds: number, flowRatio: number): number {
    if (flowRatio >= 1) return Infinity;
    return (1.5 * lostSeconds + 5) / (1 - flowRatio);
}

/**
 * Effective greens (s) for each phase: the cycle's effective green, `cycle - lostSeconds`, shared in
 * proportion to each phase's critical flow ratio y. Equal shares when no phase has any flow.
 */
export function websterGreens(
    cycle: number,
    lostSeconds: number,
    ratios: readonly number[]
): number[] {
    const total = ratios.reduce((a, b) => a + b, 0);
    const available = cycle - lostSeconds;
    if (total <= 0) return ratios.map(() => available / ratios.length);
    return ratios.map((y) => (available * y) / total);
}

/** Lost time of one phase (s): start-up loss plus amber plus all red less the amber that is used. */
export function phaseLostSeconds(phase: SignalPhase, params: WebsterParams = WEBSTER): number {
    return params.startUpLostSeconds + phase.amber + phase.allRed - params.amberUsedSeconds;
}

/** The amber plus all red of a plan (s): the part of the cycle that is not green. */
export function intergreenSeconds(plan: SignalPlan): number {
    return plan.phases.reduce((sum, p) => sum + p.amber + p.allRed, 0);
}

/**
 * Flow on each movement through a node (veh/h), keyed by `movementKey`: every trip on the map is
 * routed as the simulation routes it (`findRoute`, routes never change during a run) and its rate is
 * added to each movement it makes at this node. Vehicles are counted as vehicles, not passenger car
 * units.
 */
export function movementFlows(graph: Graph, node: Node): Map<string, number> {
    const flows = new Map<string, number>();
    for (const trip of graph.demand) {
        if (!(trip.vehPerHour > 0)) continue;
        const route = findRoute(graph, trip.from, trip.to);
        if (!route) continue;
        const ids = route.edgeIds;
        for (let i = 0; i + 1 < ids.length; i++) {
            const edge = graph.edges.get(ids[i] as string);
            if (!edge || edge.endNode !== node) continue;
            const key = movementKey({ inEdgeId: edge.id, outEdgeId: ids[i + 1] as string });
            flows.set(key, (flows.get(key) ?? 0) + trip.vehPerHour);
        }
    }
    return flows;
}

/**
 * The critical flow ratio y of each phase. Every road has one lane, so the movements of one road
 * share it: the flow of a road in a phase is the sum of its movements that have green there, and y
 * is the highest of those flows over the saturation flow. A movement with green in several phases
 * has its flow shared evenly between them (an approximation; Webster's method assumes each lane is
 * served by one phase).
 */
export function phaseFlowRatios(
    plan: SignalPlan,
    flows: ReadonlyMap<string, number>,
    params: WebsterParams = WEBSTER
): number[] {
    const phasesOf = new Map<string, number>();
    for (const p of plan.phases) {
        for (const m of p.movements) {
            const k = movementKey(m);
            phasesOf.set(k, (phasesOf.get(k) ?? 0) + 1);
        }
    }
    return plan.phases.map((p) => {
        const byRoad = new Map<string, number>();
        for (const m of p.movements) {
            const k = movementKey(m);
            const q = (flows.get(k) ?? 0) / (phasesOf.get(k) ?? 1);
            byRoad.set(m.inEdgeId, (byRoad.get(m.inEdgeId) ?? 0) + q);
        }
        let worst = 0;
        for (const q of byRoad.values()) worst = Math.max(worst, q);
        return worst / params.saturationFlowPerLane;
    });
}

/**
 * Whole seconds that add up to `total`, each at least `min`, as close to proportional to `weights`
 * as rounding allows (largest remainder). Null when `total` is less than `min` for each.
 */
export function distributeSeconds(
    total: number,
    weights: readonly number[],
    min: number
): number[] | null {
    const n = weights.length;
    if (n === 0 || total < n * min) return null;
    const atMin = new Set<number>();
    let scaled: number[] = [];
    for (;;) {
        const free = weights.map((_, i) => i).filter((i) => !atMin.has(i));
        const remaining = total - atMin.size * min;
        const sum = free.reduce((s, i) => s + Math.max(0, weights[i] as number), 0);
        scaled = weights.map((w, i) =>
            atMin.has(i)
                ? min
                : sum > 0
                  ? (remaining * Math.max(0, w)) / sum
                  : remaining / free.length
        );
        const under = free.filter((i) => (scaled[i] as number) < min);
        if (under.length === 0) break;
        for (const i of under) atMin.add(i);
    }
    const out = scaled.map((v) => Math.floor(v + 1e-9));
    let left = total - out.reduce((a, b) => a + b, 0);
    const order = scaled
        .map((v, i) => ({ i, frac: v - (out[i] as number) }))
        .sort((a, b) => b.frac - a.frac || a.i - b.i);
    for (let k = 0; left > 0; k = (k + 1) % n, left--) {
        const at = (order[k] as { i: number }).i;
        out[at] = (out[at] as number) + 1;
    }
    return out;
}

/** The plan with these greens (s) and everything else (movements, amber, all red, offset) unchanged. */
export function withGreens(plan: SignalPlan, greens: readonly number[]): SignalPlan {
    const out = clonePlan(plan);
    out.phases.forEach((p, i) => {
        p.green = greens[i] ?? p.green;
    });
    return out;
}

/** The shortest cycle (s) a plan can run with every green at the minimum, on the search grid. */
export function shortestCycle(plan: SignalPlan, params: WebsterParams = WEBSTER): number {
    const least = intergreenSeconds(plan) + plan.phases.length * params.minGreenSeconds;
    const step = params.cycleStepSeconds;
    return Math.max(params.minCycleSeconds, Math.ceil(least / step) * step);
}

/** Webster's plan for one junction, with the working shown. */
export interface WebsterPlan {
    /** The plan with Webster's cycle and greens. */
    plan: SignalPlan;
    /** C0 straight from the formula (s), Infinity when Y is 1 or more. */
    rawCycle: number;
    /** C0 rounded up to the grid and held between the shortest and longest cycle (s). */
    cycle: number;
    /** Y, the sum of the critical flow ratios. */
    flowRatio: number;
    /** L, the total lost time (s). */
    lostSeconds: number;
    /** y for each phase. */
    ratios: number[];
    /** True when Y is at or above `maxFlowRatio`: the light cannot serve the demand well at any cycle. */
    oversaturated: boolean;
}

/**
 * Webster's settings for a plan given the flow on each movement. `cycle` forces the cycle (used for
 * a shared cycle across several junctions); otherwise C0 is rounded up to the next step (the
 * University of Idaho manual rounds up to a multiple of 5 s) and held between the shortest and
 * longest cycle. Null when the plan cannot fit its minimum greens into the longest cycle.
 */
export function websterPlan(
    plan: SignalPlan,
    flows: ReadonlyMap<string, number>,
    params: WebsterParams = WEBSTER,
    cycle?: number
): WebsterPlan | null {
    const ratios = phaseFlowRatios(plan, flows, params);
    const flowRatio = ratios.reduce((a, b) => a + b, 0);
    const lostSeconds = plan.phases.reduce((s, p) => s + phaseLostSeconds(p, params), 0);
    const oversaturated = flowRatio >= params.maxFlowRatio;
    const rawCycle = websterCycle(lostSeconds, flowRatio);
    const step = params.cycleStepSeconds;
    const least = shortestCycle(plan, params);
    if (least > params.maxCycleSeconds) return null;
    const chosen =
        cycle ??
        (oversaturated || !Number.isFinite(rawCycle)
            ? params.maxCycleSeconds
            : Math.min(params.maxCycleSeconds, Math.max(least, Math.ceil(rawCycle / step) * step)));
    // Effective greens in proportion to y; the green shown is g + l1 - e, so with equal l1 and e
    // the shown greens are in the same proportion. Shared out of the cycle less amber and all red.
    const effective = websterGreens(chosen, lostSeconds, ratios);
    const shown = effective.map((g) => g + params.startUpLostSeconds - params.amberUsedSeconds);
    const greens = distributeSeconds(
        chosen - intergreenSeconds(plan),
        shown.map((g) => Math.max(0, g)),
        params.minGreenSeconds
    );
    if (!greens) return null;
    return {
        plan: withGreens(plan, greens),
        rawCycle,
        cycle: chosen,
        flowRatio,
        lostSeconds,
        ratios,
        oversaturated,
    };
}
