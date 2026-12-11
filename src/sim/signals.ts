import { bearingRadians } from './geometry';
import type { Edge, Graph, Node } from './graph';
import type { LightState } from './types';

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
                const incomingEdges: Edge[] = [];
                for (const edge of graph.edges.values()) {
                    if (edge.endNode === node) {
                        incomingEdges.push(edge);
                    }
                }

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
     * Gets the current light state ('green', 'amber', 'red') for a specific edge.
     */
    getState(edge: Edge): LightState {
        if (!edge.endNode || edge.endNode.type !== 'traffic_light') {
            return 'green'; // No traffic light, free to go (a stop sign is handled in junctions.ts, CORE-07)
        }
        const controller = this.controllers.get(edge.endNode.id);
        if (controller) {
            return controller.getStateForEdge(edge);
        }
        return 'green';
    }
}

/** What a controller is doing now. `all_red` is the clearing gap, which every road sees as `red`. */
type ControllerState = 'green' | 'amber' | 'all_red';

export class TrafficLightController {
    node: Node;
    incomingEdges: Edge[];
    phases: Edge[][];
    currentPhaseIndex: number;
    /** Amber time, in milliseconds. */
    AMBER_TIME: number;
    /** Clearing time with every road red, in milliseconds. */
    ALL_RED_TIME: number;
    state: ControllerState;
    /** Milliseconds left in the current state. */
    timer: number;
    /** How many times this light has gone from green to amber (CORE-08 uses it to notice a green ending). */
    amberCount = 0;

    constructor(node: Node, incomingEdges: Edge[]) {
        this.node = node;
        this.incomingEdges = incomingEdges;

        // Group edges into phases (opposite pairs)
        const phaseObjects = groupEdgesIntoPhases(incomingEdges);
        this.phases = phaseObjects.map((p) => p.edges);
        this.currentPhaseIndex = 0;

        // Configuration (in milliseconds)
        this.AMBER_TIME = 3000;
        this.ALL_RED_TIME = 2000; // Clearing phase

        // State machine
        this.state = 'green';
        this.timer = this.getGreenTimeForCurrentPhase();
    }

    getGreenTimeForCurrentPhase(): number {
        const phase = this.phases[this.currentPhaseIndex];
        // Timings are stored in seconds per incoming road, convert to ms
        return getPhaseGreenSeconds(this.node, phase) * 1000;
    }

    update(deltaTimeMs: number): void {
        if (this.phases.length === 0) return;

        this.timer -= deltaTimeMs;

        if (this.timer <= 0) {
            this.transitionState();
        }
    }

    transitionState(): void {
        if (this.state === 'green') {
            this.state = 'amber';
            this.amberCount++;
            this.timer = this.AMBER_TIME;
        } else if (this.state === 'amber') {
            this.state = 'all_red';
            this.timer = this.ALL_RED_TIME;
        } else if (this.state === 'all_red') {
            this.state = 'green';
            // Move to next phase group
            this.currentPhaseIndex = (this.currentPhaseIndex + 1) % this.phases.length;
            this.timer = this.getGreenTimeForCurrentPhase();
        }
    }

    getStateForEdge(edge: Edge): LightState {
        if (this.phases.length === 0) return 'green';

        const activePhaseGroup = this.phases[this.currentPhaseIndex];
        const isEdgeInActivePhase = activePhaseGroup.includes(edge);

        if (!isEdgeInActivePhase) {
            return 'red';
        }

        if (this.state === 'all_red') {
            return 'red';
        }

        return this.state; // 'green' or 'amber'
    }
}

/** One phase: the roads that get green together, and a label such as `North/South`. */
export interface PhaseGroup {
    edges: Edge[];
    label: string;
}

export const DEFAULT_GREEN_SECONDS = 15;

/**
 * Green time of one phase, in seconds. Timings are kept per incoming road
 * (node.phaseTimings = { [edgeId]: seconds }), so a phase reads the value of its first
 * road (the one with the lowest angle) and falls back to the default when there is none.
 * @param node
 * @param phaseEdges The roads of one phase, as groupEdgesIntoPhases lists them.
 */
export function getPhaseGreenSeconds(
    node: { phaseTimings?: Record<string, number> } | null,
    phaseEdges: Array<{ id: string }> | undefined
): number {
    const first = phaseEdges && phaseEdges[0];
    const seconds = node && node.phaseTimings && first ? node.phaseTimings[first.id] : undefined;
    return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
        ? seconds
        : DEFAULT_GREEN_SECONDS;
}

/** Sets the green time of one phase by writing it to every road in that phase. */
export function setPhaseGreenSeconds(node: Node, phaseEdges: Edge[], seconds: number): void {
    if (!node.phaseTimings) node.phaseTimings = {};
    for (const edge of phaseEdges) node.phaseTimings[edge.id] = seconds;
}

export function getCardinalDirection(angle: number): string {
    if (angle >= 337.5 || angle < 22.5) return 'East';
    if (angle >= 22.5 && angle < 67.5) return 'North-East';
    if (angle >= 67.5 && angle < 112.5) return 'North';
    if (angle >= 112.5 && angle < 157.5) return 'North-West';
    if (angle >= 157.5 && angle < 202.5) return 'West';
    if (angle >= 202.5 && angle < 247.5) return 'South-West';
    if (angle >= 247.5 && angle < 292.5) return 'South';
    if (angle >= 292.5 && angle < 337.5) return 'South-East';
    return 'Unknown';
}

/**
 * Groups the roads into an approach into phases (opposite pairs). The result is stable:
 * roads are sorted by angle (ties by id) and phases come out ordered by the smallest angle
 * among their roads, whatever order the roads were created in.
 * @param edges
 * @param options keepInputOrder skips the sort. Only the loader of old maps (positional
 *   timings) needs it, to rebuild the old phase order.
 */
export function groupEdgesIntoPhases(
    edges: Edge[],
    { keepInputOrder = false }: { keepInputOrder?: boolean } = {}
): PhaseGroup[] {
    if (edges.length === 0) return [];

    // Calculate incoming angle for each edge (using the last segment before the node)
    const edgeAngles = edges.map((edge) => {
        let startP;
        if (edge.controlPoints.length > 0) {
            startP = edge.controlPoints[edge.controlPoints.length - 1];
        } else {
            startP = edge.startNode;
        }
        const endP = edge.endNode;

        let angle = bearingRadians(startP.lat, startP.lng, endP.lat, endP.lng) * (180 / Math.PI); // -180 to 180
        if (angle < 0) angle += 360; // 0 to 360
        return { edge, angle, cardinal: getCardinalDirection(angle) };
    });

    const byAngle = (a: { angle: number; edge: Edge }, b: { angle: number; edge: Edge }): number =>
        a.angle - b.angle || (a.edge.id < b.edge.id ? -1 : a.edge.id > b.edge.id ? 1 : 0);
    if (!keepInputOrder) edgeAngles.sort(byAngle);

    const phases: Array<PhaseGroup & { minAngle: number }> = [];
    const unassigned = [...edgeAngles];

    while (unassigned.length > 0) {
        const current = unassigned.shift();
        if (!current) break; // Cannot happen (the loop runs while roads are left); it narrows the type.
        const members = [current];

        // Find opposite
        const oppositeAngle = (current.angle + 180) % 360;
        let bestMatchIdx = -1;
        let minDiff = 45; // Max 45 degrees tolerance for "opposite"

        for (let i = 0; i < unassigned.length; i++) {
            const diff = Math.abs(unassigned[i].angle - oppositeAngle);
            const wrapDiff = Math.abs(diff - 360);
            const finalDiff = Math.min(diff, wrapDiff);

            if (finalDiff < minDiff) {
                minDiff = finalDiff;
                bestMatchIdx = i;
            }
        }

        if (bestMatchIdx !== -1) {
            members.push(unassigned[bestMatchIdx]);
            unassigned.splice(bestMatchIdx, 1);
        }

        if (!keepInputOrder) members.sort(byAngle);
        phases.push({
            minAngle: Math.min(...members.map((m) => m.angle)),
            edges: members.map((m) => m.edge),
            label: members.map((m) => m.cardinal).join('/'),
        });
    }

    if (!keepInputOrder)
        phases.sort((a, b) => a.minAngle - b.minAngle || (a.edges[0].id < b.edges[0].id ? -1 : 1));
    return phases.map(({ edges, label }) => ({ edges, label }));
}
