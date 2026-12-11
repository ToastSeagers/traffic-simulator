import type { Edge, Graph, Node } from './graph';
import { autoPlan, incomingEdgesOf, ownPlan } from './signalPlan';
import { groupEdgesIntoPhases } from './phaseGroups';
import type { LightState, SignalPlan } from './types';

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

    /**
     * Rebuilds the controllers based on the current graph state.
     * @param graph
     */
    init(graph: Graph): void {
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

    /**
     * Gets the current light state ('green', 'amber', 'red') for a vehicle on `edge`. Give the road
     * it turns onto (`outEdgeId`) to get the light for that one movement: a protected right-turn
     * phase shows green to the turn and red to the through traffic on the same road. Without it,
     * the answer is the best any movement from the road has.
     */
    getState(edge: Edge, outEdgeId?: string): LightState {
        if (!edge.endNode || edge.endNode.type !== 'traffic_light') {
            return 'green'; // No traffic light, free to go (a stop sign is handled in junctions.ts, CORE-07)
        }
        const controller = this.controllers.get(edge.endNode.id);
        if (controller) {
            return controller.getStateForEdge(edge, outEdgeId);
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
    /** Does this phase give green to the movement from road `inEdgeId` to road `outEdgeId`? */
    allows(inEdgeId: string, outEdgeId: string): boolean;
}

/** Looks up the roads of a plan's phases. Movements whose roads are not on the node are left out. */
export function runPlan(plan: SignalPlan, incoming: readonly Edge[], node: Node): RunningPhase[] {
    const ins = new Map(incoming.map((e) => [e.id, e]));
    const outs = new Map(node.edges.map((e) => [e.id, e]));
    return plan.phases.map((p) => {
        const movements: RunningMovement[] = [];
        // By road in, then road out: no string is built per lookup (this is asked every step).
        const allowed = new Map<string, Set<string>>();
        for (const m of p.movements) {
            const inEdge = ins.get(m.inEdgeId);
            const outEdge = outs.get(m.outEdgeId);
            if (!inEdge || !outEdge) continue;
            movements.push({ inEdge, outEdge });
            let set = allowed.get(m.inEdgeId);
            if (!set) allowed.set(m.inEdgeId, (set = new Set()));
            set.add(m.outEdgeId);
        }
        return {
            id: p.id,
            name: p.name,
            movements,
            edges: [...new Set(movements.map((m) => m.inEdge))],
            greenMs: p.green * 1000,
            amberMs: p.amber * 1000,
            allRedMs: p.allRed * 1000,
            allows: (inEdgeId, outEdgeId) => allowed.get(inEdgeId)?.has(outEdgeId) ?? false,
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

        this.state = 'green';
        this.timer = this.getGreenTimeForCurrentPhase();
        // The offset: seconds of the cycle that have already gone by at the start of the run.
        const cycleMs = this.steps.reduce((sum, s) => sum + s.greenMs + s.amberMs + s.allRedMs, 0);
        if (this.plan.offset > 0 && cycleMs > 0) {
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

        this.timer -= deltaTimeMs;

        if (this.timer <= 0) {
            this.transitionState();
        }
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
        this.currentPhaseIndex = (this.currentPhaseIndex + 1) % this.steps.length;
        this.timer = this.getGreenTimeForCurrentPhase();
    }

    /**
     * The light for traffic on `edge`. With `outEdgeId` it is the light for that one movement; a
     * movement the phase does not list is red. Without it, it is the best state any movement
     * from the road has in this phase.
     */
    getStateForEdge(edge: Edge, outEdgeId?: string): LightState {
        if (this.steps.length === 0) return 'green';

        const phase = this.steps[this.currentPhaseIndex];
        if (!phase) return 'green';
        const open =
            outEdgeId === undefined ? phase.edges.includes(edge) : phase.allows(edge.id, outEdgeId);
        if (!open) return 'red';
        if (this.state === 'all_red') return 'red';
        return this.state; // 'green' or 'amber'
    }
}
