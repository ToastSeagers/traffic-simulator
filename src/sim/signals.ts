import type { Edge, Graph, Node } from './graph';
import { approachOccupied, createApproachDetectors, senseApproach } from './detectors';
import type { ApproachDetectors } from './detectors';
import type { EdgeOccupancy } from './following';
import {
    actuatedOf,
    autoPlan,
    detectorsOf,
    incomingEdgesOf,
    isActuated,
    ownPlan,
} from './signalPlan';
import { laneMaskFor } from './laneConnections';
import { groupEdgesIntoPhases } from './phaseGroups';
import type { LightState, SignalPhase, SignalPlan } from './types';

export {
    DEFAULT_GREEN_SECONDS,
    getCardinalDirection,
    getPhaseGreenSeconds,
    groupEdgesIntoPhases,
    setPhaseGreenSeconds,
} from './phaseGroups';
export type { PhaseGroup } from './phaseGroups';

export class TrafficLightSystem {
    controllers: Map<string, TrafficLightController> = new Map();

    /** Goes up each time the controllers are built again (the plans may have changed). */
    epoch = 0;

    /**
     * Rebuilds the controllers based on the current graph state.
     * @param graph
     */
    init(graph: Graph): void {
        this.epoch++;
        this.controllers.clear();
        for (const node of graph.nodes.values()) {
            if (node.type === 'traffic_light') {
                const incomingEdges = incomingEdgesOf(node, graph.edges.values());
                if (incomingEdges.length > 0) {
                    this.controllers.set(node.id, new TrafficLightController(node, incomingEdges));
                }
            }
        }
    }

    /**
     * Rebuilds every controller from the graph, so each light starts again at its first phase.
     * @param graph
     */
    reset(graph: Graph): void {
        this.init(graph);
    }

    update(deltaTimeMs: number): void {
        for (const controller of this.controllers.values()) {
            controller.update(deltaTimeMs);
        }
    }

    /** The lanes of `edge` that get green for the movement onto `out` in some phase, or null (ADV-09). */
    greenLanes(edge: Edge, out: Edge): number | null {
        const node = edge.endNode;
        if (!node || node.type !== 'traffic_light') return null;
        return this.controllers.get(node.id)?.greenLanes(edge, out.id) ?? null;
    }

    /** True when at least one light is actuated (ADV-06), so the detectors need reading each step. */
    get hasActuated(): boolean {
        for (const c of this.controllers.values()) if (c.actuated) return true;
        return false;
    }

    /**
     * Reads the detectors of every actuated light from the lane lists (ADV-06). Call before
     * `update` each step. It does nothing for a fixed-time light.
     */
    sense(
        occupancy: ReadonlyMap<string, readonly EdgeOccupancy[]>,
        edgeLength: (edge: Edge) => number
    ): void {
        for (const controller of this.controllers.values()) {
            if (controller.actuated) controller.sense(occupancy, edgeLength);
        }
    }

    /**
     * Gets the current light state ('green', 'amber', 'red') for a vehicle on `edge`. Give the road
     * it turns onto (`outEdgeId`) to get the light for that one movement: a protected right-turn
     * phase shows green to the turn and red to the through traffic on the same road. Without it,
     * the answer is the best any movement from the road has. Give the lane too and a movement that
     * a phase serves for some lanes only (a lane group, ADV-03) is red to the others.
     */
    getState(edge: Edge, outEdgeId?: string, lane?: number): LightState {
        if (!edge.endNode || edge.endNode.type !== 'traffic_light') {
            return 'green'; // No traffic light, free to go (a stop sign is handled in junctions.ts, CORE-07)
        }
        const controller = this.controllers.get(edge.endNode.id);
        if (controller) {
            return controller.getStateForEdge(edge, outEdgeId, lane);
        }
        return 'green';
    }
}

/** What a controller is doing now. `all_red` is the clearing gap, which every road sees as `red`. */
type ControllerState = 'green' | 'amber' | 'all_red';

/** One movement of a running plan, with its roads looked up. */
export interface RunningMovement {
    inEdge: Edge;
    outEdge: Edge;
}

/** One phase of a running plan: the plan's phase with its roads looked up and its times in ms. */
export interface RunningPhase {
    id: string;
    name: string;
    movements: RunningMovement[];
    /** The roads that have a movement in this phase. */
    edges: Edge[];
    greenMs: number;
    amberMs: number;
    allRedMs: number;
    /**
     * Does this phase give green to the movement from road `inEdgeId` to road `outEdgeId`? With a
     * `lane`, only when that lane is in the movement's lane group (every lane when it has none).
     */
    allows(inEdgeId: string, outEdgeId: string, lane?: number): boolean;
    /**
     * The lanes of road `inEdgeId` whose traffic this phase serves, as a mask: the lanes the
     * movements of the phase may use (their lane groups and the road's turn lanes). Every lane
     * for a road the phase has no movement from. The detectors of an actuated light read only
     * these (ADV-03).
     */
    servedLanes(inEdgeId: string): number;
    /**
     * The lane mask this phase gives the movement (-1 for every lane), or undefined when the phase
     * does not have the movement at all (ADV-09).
     */
    groupOf(inEdgeId: string, outEdgeId: string): number | undefined;
}

/** A lane mask with every lane set: a movement with no lane group. */
const EVERY_LANE = -1;

/** Looks up the roads of a plan's phases. Movements whose roads are not on the node are left out. */
export function runPlan(plan: SignalPlan, incoming: readonly Edge[], node: Node): RunningPhase[] {
    const ins = new Map(incoming.map((e) => [e.id, e]));
    const outs = new Map(node.edges.map((e) => [e.id, e]));
    return plan.phases.map((p) => {
        const movements: RunningMovement[] = [];
        // By road in, then road out: no string is built per lookup (this is asked every step).
        const allowed = new Map<string, Map<string, number>>();
        const served = new Map<string, number>();
        for (const m of p.movements) {
            const inEdge = ins.get(m.inEdgeId);
            const outEdge = outs.get(m.outEdgeId);
            if (!inEdge || !outEdge) continue;
            movements.push({ inEdge, outEdge });
            let row = allowed.get(m.inEdgeId);
            if (!row) allowed.set(m.inEdgeId, (row = new Map()));
            const turnLanes = laneMaskFor(inEdge, outEdge);
            let group = m.lanes ? m.lanes.reduce((bits, l) => bits | (1 << l), 0) : EVERY_LANE;
            // A group none of whose lanes can make the turn any more (the arrows were changed
            // after it was set, ADV-09) would leave the movement red for ever: it is ignored.
            if ((group & turnLanes) === 0) group = EVERY_LANE;
            row.set(m.outEdgeId, group);
            // The lanes that really carry this movement: its group and the turn lanes.
            served.set(m.inEdgeId, (served.get(m.inEdgeId) ?? 0) | (group & turnLanes));
        }
        return {
            id: p.id,
            name: p.name,
            movements,
            edges: [...new Set(movements.map((m) => m.inEdge))],
            greenMs: p.green * 1000,
            amberMs: p.amber * 1000,
            allRedMs: p.allRed * 1000,
            allows: (inEdgeId, outEdgeId, lane) => {
                const group = allowed.get(inEdgeId)?.get(outEdgeId);
                if (group === undefined) return false;
                return group === EVERY_LANE || lane === undefined || ((group >> lane) & 1) === 1;
            },
            servedLanes: (inEdgeId) => served.get(inEdgeId) ?? EVERY_LANE,
            groupOf: (inEdgeId, outEdgeId) => allowed.get(inEdgeId)?.get(outEdgeId),
        };
    });
}

export class TrafficLightController {
    node: Node;
    incomingEdges: Edge[];
    /** The plan being run: the node's own, or the automatic one. */
    plan: SignalPlan;
    /** The plan's phases in running order, with roads looked up. */
    steps: RunningPhase[];
    /** The roads that have green in each phase (the same order as `steps`). */
    phases: Edge[][];
    currentPhaseIndex: number;
    state: ControllerState;
    /** Milliseconds left in the current state. */
    timer: number;
    /** How many times this light has gone from green to amber (CORE-08 uses it to notice a green ending). */
    amberCount = 0;

    // Actuated running (ADV-06). All unused for a fixed-time plan.
    /** True when the plan is actuated: detectors, not the clock, end each green. */
    readonly actuated: boolean;
    /** The detectors of each road that comes in, by road id. */
    detectors: Map<string, ApproachDetectors> = new Map();
    /** Per phase (same order as `steps`): a vehicle is on a detector of one of its roads now. */
    private occupiedNow: boolean[] = [];
    /** Per phase: a vehicle was seen while the phase was not green and the phase has not run since. */
    private called: boolean[] = [];
    /** Ms since the current green started. */
    private greenMs = 0;
    /** Ms since a detector on the current phase's roads was last occupied. */
    private gapMs = 0;
    /** Ms for which some other phase has been waiting during this green (the max-green clock). */
    private waitMs = 0;
    private readonly stopLineMetres: number;
    private readonly advanceMetres: number;

    constructor(node: Node, incomingEdges: Edge[]) {
        this.node = node;
        this.incomingEdges = incomingEdges;
        const own = ownPlan(node, incomingEdges);
        this.plan = own ?? autoPlan(node, incomingEdges);
        this.steps = runPlan(this.plan, incomingEdges, node);
        if (!own) {
            // The automatic plan has a phase per group of roads, and a road with nowhere to go
            // (no road leaves the junction yet) still shows its group's light.
            const groups = groupEdgesIntoPhases(incomingEdges);
            this.steps.forEach((step, i) => {
                step.edges = groups[i]?.edges ?? step.edges;
            });
        }
        this.phases = this.steps.map((s) => s.edges);
        this.currentPhaseIndex = 0;
        this.actuated = isActuated(this.plan) && this.steps.length > 0;
        const spec = detectorsOf(this.plan);
        this.stopLineMetres = spec.stopLine;
        this.advanceMetres = spec.advance;
        if (this.actuated) {
            for (const e of incomingEdges) this.detectors.set(e.id, createApproachDetectors(e));
            this.occupiedNow = this.steps.map(() => false);
            this.called = this.steps.map(() => false);
        }

        this.state = 'green';
        this.timer = this.getGreenTimeForCurrentPhase();
        // The offset: seconds of the cycle that have already gone by at the start of the run.
        const cycleMs = this.steps.reduce((sum, s) => sum + s.greenMs + s.amberMs + s.allRedMs, 0);
        if (this.plan.offset > 0 && cycleMs > 0 && !this.actuated) {
            this.fastForward((this.plan.offset * 1000) % cycleMs);
        }
    }

    /** Amber time of the current phase, in milliseconds. */
    get AMBER_TIME(): number {
        return this.steps[this.currentPhaseIndex]?.amberMs ?? 0;
    }

    /** Clearing time (every road red) after the current phase, in milliseconds. */
    get ALL_RED_TIME(): number {
        return this.steps[this.currentPhaseIndex]?.allRedMs ?? 0;
    }

    getGreenTimeForCurrentPhase(): number {
        return this.steps[this.currentPhaseIndex]?.greenMs ?? 0;
    }

    update(deltaTimeMs: number): void {
        if (this.steps.length === 0) return;

        if (this.actuated && this.state === 'green') {
            this.updateActuatedGreen(deltaTimeMs);
            return;
        }

        this.timer -= deltaTimeMs;

        if (this.timer <= 0) {
            this.transitionState();
        }
    }

    /** Reads the detectors of this light's roads (ADV-06). */
    sense(
        occupancy: ReadonlyMap<string, readonly EdgeOccupancy[]>,
        edgeLength: (edge: Edge) => number
    ): void {
        this.steps.forEach((step, i) => {
            let occupied = false;
            for (const edge of step.edges) {
                const d = this.detectors.get(edge.id);
                if (!d) continue;
                senseApproach(
                    d,
                    occupancy.get(edge.id),
                    edgeLength(edge),
                    this.stopLineMetres,
                    this.advanceMetres
                );
                if (approachOccupied(d, step.servedLanes(edge.id))) occupied = true;
            }
            this.occupiedNow[i] = occupied;
            // A road sensed under two phases would be read twice, which is harmless.
            if (occupied && !(this.state === 'green' && i === this.currentPhaseIndex)) {
                this.called[i] = true;
            }
        });
        // A road with no phase that has green still has detectors; read them for the picture.
        for (const [id, d] of this.detectors) {
            if (this.steps.some((s) => s.edges.some((e) => e.id === id))) continue;
            const edge = d.edge;
            senseApproach(
                d,
                occupancy.get(id),
                edgeLength(edge),
                this.stopLineMetres,
                this.advanceMetres
            );
        }
    }

    /** Does phase `i` want green: a vehicle is waiting or has been seen, or its recall says so. */
    private hasCall(i: number): boolean {
        const recall = actuatedOf(this.plan.phases[i] as SignalPhase).recall;
        return recall !== 'none' || (this.called[i] ?? false) || (this.occupiedNow[i] ?? false);
    }

    /**
     * One step of an actuated green. The minimum green is always served. After it, the green ends
     * when another phase is waiting and either a gap of `extension` seconds has gone by with no
     * vehicle on the detectors ("gap out") or the maximum green has run ("max out"). With nobody
     * waiting the green stays where it is. The gap and max clocks only run in that state.
     */
    private updateActuatedGreen(deltaTimeMs: number): void {
        const i = this.currentPhaseIndex;
        const settings = actuatedOf(this.plan.phases[i] as SignalPhase);
        this.greenMs += deltaTimeMs;
        if (this.occupiedNow[i]) this.gapMs = 0;
        else this.gapMs += deltaTimeMs;
        let othersWaiting = false;
        for (let j = 0; j < this.steps.length; j++) {
            if (j !== i && this.hasCall(j)) othersWaiting = true;
        }
        if (othersWaiting) this.waitMs += deltaTimeMs;
        else this.waitMs = 0;

        if (this.greenMs < settings.minGreen * 1000 || !othersWaiting) return;
        const gappedOut = settings.recall !== 'max' && this.gapMs >= settings.extension * 1000;
        const maxedOut = this.waitMs >= settings.maxGreen * 1000;
        if (gappedOut || maxedOut) this.transitionState();
    }

    /** Runs the state machine on by `ms` without a step: how the offset is applied. */
    private fastForward(ms: number): void {
        let left = ms;
        while (left > 0) {
            if (left < this.timer) {
                this.timer -= left;
                return;
            }
            left -= this.timer;
            this.transitionState();
        }
    }

    transitionState(): void {
        if (this.state === 'green') {
            this.state = 'amber';
            this.amberCount++;
            this.timer = this.AMBER_TIME;
        } else if (this.state === 'amber') {
            if (this.ALL_RED_TIME > 0) {
                this.state = 'all_red';
                this.timer = this.ALL_RED_TIME;
            } else {
                this.startNextPhase();
            }
        } else if (this.state === 'all_red') {
            this.startNextPhase();
        }
    }

    private startNextPhase(): void {
        this.state = 'green';
        let next = (this.currentPhaseIndex + 1) % this.steps.length;
        if (this.actuated) {
            // Skip the phases nobody is waiting for: take the first one in running order that
            // has a call. With none, the next one in order simply runs.
            for (let k = 0; k < this.steps.length; k++) {
                const j = (this.currentPhaseIndex + 1 + k) % this.steps.length;
                if (this.hasCall(j)) {
                    next = j;
                    break;
                }
            }
            this.called[next] = false;
            this.greenMs = 0;
            this.gapMs = 0;
            this.waitMs = 0;
        }
        this.currentPhaseIndex = next;
        this.timer = this.getGreenTimeForCurrentPhase();
    }

    /**
     * The light for traffic on `edge`. With `outEdgeId` it is the light for that one movement; a
     * movement the phase does not list is red. Without it, it is the best state any movement
     * from the road has in this phase.
     */
    /**
     * The lanes of `edge` that get green for the movement onto `outEdgeId` in some phase, as a mask
     * (ADV-09), or null when no phase limits it to some lanes (every lane, or not in the plan).
     */
    greenLanes(edge: Edge, outEdgeId: string): number | null {
        let lanes = 0;
        let found = false;
        for (const phase of this.steps) {
            const group = phase.groupOf(edge.id, outEdgeId);
            if (group === undefined) continue;
            if (group === EVERY_LANE) return null;
            found = true;
            lanes |= group;
        }
        return found ? lanes : null;
    }

    getStateForEdge(edge: Edge, outEdgeId?: string, lane?: number): LightState {
        if (this.steps.length === 0) return 'green';

        const phase = this.steps[this.currentPhaseIndex];
        if (!phase) return 'green';
        const open =
            outEdgeId === undefined
                ? phase.edges.includes(edge)
                : phase.allows(edge.id, outEdgeId, lane);
        if (!open) return 'red';
        if (this.state === 'all_red') return 'red';
        return this.state; // 'green' or 'amber'
    }
}
