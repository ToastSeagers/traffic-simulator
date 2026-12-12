import { wrapSeconds } from './coordinationFile';
import { cachedEdgeLength } from './geometry';
import type { Edge, Graph, Node } from './graph';
import { findRoute } from './routing';
import { clonePlan, cycleSeconds, effectivePlan, incomingEdgesOf, movementKey } from './signalPlan';
import type { CoordinationGroup, CoordinationMember, SignalPlan } from './types';
import { LIMITS } from './validate';
import { CAR } from './vehicleTypes';
import { distributeSeconds, intergreenSeconds, movementFlows, websterPlan } from './webster';

/**
 * Coordinated signals (ADV-06). A coordination group is a corridor of lights that run on one
 * cycle, each starting its reference phase at a set time on the simulation clock, so a platoon
 * that leaves one light meets the next on green (a "green wave").
 *
 * The group is a plan for the editor. Applying it writes an ordinary fixed plan to each member
 * (greens scaled to fit the cycle, the offset set), so the simulation, scenarios and the optimiser
 * need to know nothing about groups and a map without groups runs exactly as before.
 */

export { wrapSeconds } from './coordinationFile';

/** Seconds from the start of the cycle to the start of a phase's green. */
export function phaseStartSeconds(plan: SignalPlan, phaseId: string): number {
    let t = 0;
    for (const p of plan.phases) {
        if (p.id === phaseId) return t;
        t += p.green + p.amber + p.allRed;
    }
    return 0;
}

/** Length of a road in metres. */
export const roadLength = (edge: Edge): number => edge.lengthMetres ?? cachedEdgeLength(edge);

/** The phase that gives green to traffic arriving by `inEdgeId`, preferring the movement to `outEdgeId`. */
export function referencePhaseFor(plan: SignalPlan, inEdgeId: string, outEdgeId?: string): string {
    const wanted = outEdgeId ? movementKey({ inEdgeId, outEdgeId }) : null;
    if (wanted) {
        const exact = plan.phases.find((p) => p.movements.some((m) => movementKey(m) === wanted));
        if (exact) return exact.id;
    }
    const any = plan.phases.find((p) => p.movements.some((m) => m.inEdgeId === inEdgeId));
    return (any ?? plan.phases[0])?.id ?? '';
}

/** The route's roads as `Edge`s. Null when one is missing or they do not join up. */
export function routeEdges(graph: Graph, group: CoordinationGroup): Edge[] | null {
    const out: Edge[] = [];
    for (const id of group.route) {
        const e = graph.edges.get(id);
        if (!e || (out.length > 0 && (out[out.length - 1] as Edge).endNode !== e.startNode)) {
            return null;
        }
        out.push(e);
    }
    return out.length > 0 ? out : null;
}

/** Metres from the start of the route to each member's stop line, in member order. */
export function memberPositions(graph: Graph, group: CoordinationGroup): number[] | null {
    const edges = routeEdges(graph, group);
    if (!edges) return null;
    const out: number[] = [];
    for (const m of group.members) {
        let at = 0;
        let found = false;
        for (const e of edges) {
            at += roadLength(e);
            if (e.endNode.id === m.nodeId) {
                found = true;
                break;
            }
        }
        if (!found) return null;
        out.push(at);
    }
    return out;
}

/**
 * s. The start-up lost time: the first cars of a queue take about 2 s longer to cross the stop
 * line than cars already moving (the model measures 1.9 s, see discharge.ts; HCM and SARTSM s6.13.5
 * give about 2 s).
 */
export const START_UP_LOST_SECONDS = 2;

/**
 * Seconds for a platoon that has just been released from a stop line to cover `metres` at
 * `speedMps`: it accelerates from rest at `accel` (m/s squared, the cars' maximum acceleration)
 * up to that speed, then holds it. That is `metres / speed` plus `speed / (2 * accel)` when the
 * road is long enough to reach the speed, and the time to cover the road at full acceleration
 * when it is not. The start-up lost time is added on top. IDM eases off as it nears the wanted
 * speed, so this is a little short, not long.
 */
export function platoonLinkSeconds(metres: number, speedMps: number, accel: number): number {
    const reach = (speedMps * speedMps) / (2 * accel);
    const drive =
        metres >= reach
            ? metres / speedMps + speedMps / (2 * accel)
            : Math.sqrt((2 * metres) / accel);
    return START_UP_LOST_SECONDS + drive;
}

/**
 * Seconds to drive from the start of the route to each member at `speedFactor` times the limits.
 * With `platoon` set, each road is timed for the head of a platoon that leaves a stop line from
 * rest (start-up lost time and acceleration), which is what a green wave has to match. Without
 * it, the road is timed at the free-flow speed.
 */
export function memberTravelSeconds(
    graph: Graph,
    group: CoordinationGroup,
    speedFactor = 1,
    platoon = false
): number[] | null {
    const edges = routeEdges(graph, group);
    if (!edges) return null;
    const accel = graph.behaviour?.carA ?? CAR.a;
    const out: number[] = [];
    for (const m of group.members) {
        let t = 0;
        let found = false;
        for (const e of edges) {
            const speed = (e.speedLimit / 3.6) * speedFactor;
            t += platoon ? platoonLinkSeconds(roadLength(e), speed, accel) : roadLength(e) / speed;
            if (e.endNode.id === m.nodeId) {
                found = true;
                break;
            }
        }
        if (!found) return null;
        out.push(t);
    }
    return out;
}

/** The plan a member would run for this group: fixed, with greens fitted to the cycle and the offset set. */
export function memberPlan(
    plan: SignalPlan,
    cycle: number,
    member: CoordinationMember
): { plan: SignalPlan; referencePhaseId: string } | { problem: string } {
    const out = clonePlan(plan);
    delete out.mode;
    const budget = cycle - intergreenSeconds(out);
    const greens = distributeSeconds(
        budget,
        out.phases.map((p) => p.green),
        LIMITS.phaseTime.min
    );
    if (!greens) return { problem: `a ${cycle} s cycle is too short for all its phases` };
    out.phases.forEach((p, i) => {
        p.green = greens[i] as number;
    });
    const referencePhaseId = out.phases.some((p) => p.id === member.referencePhaseId)
        ? member.referencePhaseId
        : (out.phases[0]?.id ?? '');
    // At time 0 the light is `offset` seconds into its cycle. Its reference green starts at
    // `member.offset` on the group clock, so it has been running for (start - member.offset).
    out.offset = wrapSeconds(phaseStartSeconds(out, referencePhaseId) - member.offset, cycle);
    return { plan: out, referencePhaseId };
}

/**
 * Writes the group's cycle and offsets into its members' plans. A member that cannot fit the cycle
 * is left as it was and named in the returned lines. Changes the graph (it does not notify).
 */
export function applyGroup(graph: Graph, group: CoordinationGroup): string[] {
    const notes: string[] = [];
    for (const member of group.members) {
        const node = graph.nodes.get(member.nodeId);
        if (!node || node.type !== 'traffic_light') continue;
        const current = effectivePlan(node, incomingEdgesOf(node, graph.edges.values()));
        const result = memberPlan(current, group.cycle, member);
        const name = node.name || node.id;
        if ('problem' in result) {
            notes.push(`${name}: ${result.problem}, so it was left as it was.`);
            continue;
        }
        member.referencePhaseId = result.referencePhaseId;
        node.signalPlan = result.plan;
    }
    return notes;
}

/** Things that stop a group working as set, in plain words. Empty when it is in step. */
export function groupProblems(graph: Graph, group: CoordinationGroup): string[] {
    const out: string[] = [];
    for (const member of group.members) {
        const node = graph.nodes.get(member.nodeId);
        const name = node?.name || member.nodeId;
        if (!node || node.type !== 'traffic_light') {
            out.push(`${name} is no longer a traffic light.`);
            continue;
        }
        const plan = effectivePlan(node, incomingEdgesOf(node, graph.edges.values()));
        if (plan.mode === 'actuated') {
            out.push(`${name} is actuated, so it does not keep the group's cycle.`);
        } else if (cycleSeconds(plan) !== group.cycle) {
            out.push(
                `${name} runs a ${cycleSeconds(plan)} s cycle, not ${group.cycle} s. Press "Apply to lights".`
            );
        } else {
            const expected = memberPlan(plan, group.cycle, member);
            if (!('problem' in expected) && expected.plan.offset !== plan.offset) {
                out.push(`${name} does not start when the group says. Press "Apply to lights".`);
            }
        }
    }
    return out;
}

/** The lights on a route, in the order a vehicle reaches them. */
export function lightsAlong(graph: Graph, edgeIds: readonly string[]): Node[] {
    const out: Node[] = [];
    for (const id of edgeIds) {
        const n = graph.edges.get(id)?.endNode;
        if (n && n.type === 'traffic_light' && !out.includes(n)) out.push(n);
    }
    return out;
}

let counter = 0;
export function newGroupId(existing: readonly CoordinationGroup[]): string {
    const used = new Set(existing.map((g) => g.id));
    do counter++;
    while (used.has(`group_${counter}`));
    return `group_${counter}`;
}

/**
 * A group for the lights on the shortest route between two points (any two nodes), or null when
 * there is no route or fewer than two lights on it. Not yet applied: the offsets are all zero and
 * the cycle is the longest cycle any member runs now (or Webster's, see `cycleHint`).
 */
export function createGroupAlong(
    graph: Graph,
    fromNodeId: string,
    toNodeId: string
): CoordinationGroup | null {
    const route = findRoute(graph, fromNodeId, toNodeId);
    if (!route) return null;
    const lights = lightsAlong(graph, route.edgeIds);
    if (lights.length < 2) return null;
    const members: CoordinationMember[] = lights.map((node) => {
        const k = route.edgeIds.findIndex((id) => graph.edges.get(id)?.endNode === node);
        const plan = effectivePlan(node, incomingEdgesOf(node, graph.edges.values()));
        return {
            nodeId: node.id,
            offset: 0,
            referencePhaseId: referencePhaseFor(
                plan,
                route.edgeIds[k] as string,
                route.edgeIds[k + 1]
            ),
        };
    });
    const longest = Math.max(
        ...lights.map((n) =>
            cycleSeconds(effectivePlan(n, incomingEdgesOf(n, graph.edges.values())))
        )
    );
    const cycle = Math.min(LIMITS.groupCycle.max, Math.max(LIMITS.groupCycle.min, longest));
    return {
        id: newGroupId(graph.coordination),
        name: `Group ${graph.coordination.length + 1}`,
        cycle,
        members,
        route: route.edgeIds,
    };
}

export interface CycleHint {
    /** Webster's cycle for the busiest member, rounded as the optimiser rounds it (s). */
    cycle: number;
    /** The light that needs the longest cycle. */
    nodeId: string;
    /** True when that light is at or over capacity, so the cycle is only the longest allowed. */
    oversaturated: boolean;
}

/**
 * A cycle to start from, as a hint only: the longest of Webster's cycles for each member, since
 * the whole corridor must share the busiest light's cycle. Null when no member has demand to size.
 */
export function cycleHint(graph: Graph, group: CoordinationGroup): CycleHint | null {
    let best: CycleHint | null = null;
    for (const m of group.members) {
        const node = graph.nodes.get(m.nodeId);
        if (!node) continue;
        const plan = effectivePlan(node, incomingEdgesOf(node, graph.edges.values()));
        const flows = movementFlows(graph, node);
        if (flows.size === 0) continue;
        const w = websterPlan(plan, flows);
        if (w && (!best || w.cycle > best.cycle)) {
            best = { cycle: w.cycle, nodeId: node.id, oversaturated: w.oversaturated };
        }
    }
    return best;
}

export interface OffsetSuggestion {
    /** The offset of each member (seconds into the group's cycle), in member order. */
    offsets: number[];
    /** Seconds the head of a platoon, released from rest at the first light, takes to reach each member (BUG-24: includes start-up lost time and acceleration on every road). */
    travelSeconds: number[];
    /** The length of the green window, in seconds, that a platoon can use at every light. */
    bandSeconds: number;
    /** When that window opens at the first light in the direction (seconds into the cycle). */
    bandStart: number;
}

/**
 * Offsets for a green wave. `along` runs from the first member to the last (the way the route
 * goes); `against` runs the other way, using the same roads' limits. The first light in the
 * direction keeps its offset; each other light starts its reference phase the travel time later
 * (modulo the cycle), so the first vehicle of a platoon released at the first light reaches each
 * stop line as its green begins. The travel time is not distance over the limit: a platoon
 * leaves a stop line from rest, loses about 2 s starting up and takes time to reach speed, so on
 * the Corridor example (300 m at 50 km/h) it is about 28 s a road, not 21.6 s (BUG-24; see
 * `platoonLinkSeconds`). `speedFactor` scales the speed limits
 * (1 means exactly the limit). Null when the route does not join up.
 */
export function suggestOffsets(
    graph: Graph,
    group: CoordinationGroup,
    direction: 'along' | 'against' = 'along',
    speedFactor = 1
): OffsetSuggestion | null {
    const travel = memberTravelSeconds(graph, group, speedFactor, true);
    if (!travel || group.members.length < 2) return null;
    const n = group.members.length;
    const first = direction === 'along' ? 0 : n - 1;
    const base = group.members[first]?.offset ?? 0;
    const t0 = travel[first] as number;
    const travelFrom = travel.map((t) => Math.abs(t - t0));
    const offsets = travelFrom.map((t) => wrapSeconds(base + t, group.cycle));

    // The window: the part of the cycle in which every light, shifted back by its travel time, is green.
    const greens = group.members.map((m) => {
        const node = graph.nodes.get(m.nodeId);
        if (!node) return 0;
        const plan = effectivePlan(node, incomingEdgesOf(node, graph.edges.values()));
        const result = memberPlan(plan, group.cycle, m);
        if ('problem' in result)
            return plan.phases.find((p) => p.id === m.referencePhaseId)?.green ?? 0;
        return result.plan.phases.find((p) => p.id === result.referencePhaseId)?.green ?? 0;
    });
    const step = 0.1;
    const samples = Math.round(group.cycle / step);
    let bestRun = 0;
    let bestStart = 0;
    let run = 0;
    let runStart = 0;
    for (let k = 0; k < samples * 2; k++) {
        const time = (k % samples) * step + step / 2; // time at light `first`
        const inBand = greens.every((g, i) => {
            const at = wrapSeconds(
                time + (travelFrom[i] as number) - (offsets[i] as number),
                group.cycle
            );
            return at < g;
        });
        if (inBand) {
            if (run === 0) runStart = k;
            run++;
            if (run > bestRun && run <= samples) {
                bestRun = run;
                bestStart = runStart;
            }
        } else run = 0;
    }
    return {
        offsets,
        travelSeconds: travelFrom,
        bandSeconds: Math.round(bestRun * step * 10) / 10,
        bandStart: wrapSeconds(bestStart * step, group.cycle),
    };
}

/** The group with these offsets set (it does not change the plans: apply it for that). */
export function withOffsets(
    group: CoordinationGroup,
    offsets: readonly number[]
): CoordinationGroup {
    return {
        ...group,
        members: group.members.map((m, i) => ({ ...m, offset: offsets[i] ?? m.offset })),
    };
}
