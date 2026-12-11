import { describe, expect, it } from 'vitest';
import { Graph, Simulation, TrafficLightController } from '../../src/sim';
import type { Edge, Node, SignalPlan } from '../../src/sim';
import { createOccupancy, occupancyInsertAtStart } from '../../src/sim/following';
import type { EdgeOccupancy } from '../../src/sim/following';
import { incomingEdgesOf, possibleMovements } from '../../src/sim/signalPlan';
import { BASE, must, vehicleAt } from './helpers';

/*
 * Actuated signals (ADV-06): the controller is driven by hand with made-up detector readings so
 * each rule can be checked on its own, at the 0.1 s step the simulation uses.
 */

const LENGTH = 100; // metres, every approach
const STOP_LINE_AT = LENGTH - 1; // a car waiting at the line
const ADVANCE_AT = LENGTH - 40; // a car on the advance detector

/** A four-way junction: four roads in, four out, each arm 0.001 degrees long. */
function fourWay(): { graph: Graph; node: Node; incoming: Edge[] } {
    const graph = new Graph();
    const node = graph.addNode(BASE.lat, BASE.lng);
    node.type = 'traffic_light';
    for (const [dx, dy] of [
        [0.001, 0],
        [0, 0.001],
        [-0.001, 0],
        [0, -0.001],
    ] as const) {
        const arm = graph.addNode(BASE.lat + dy, BASE.lng + dx);
        const inbound = must(graph.addEdge(arm, node, 50));
        const outbound = must(graph.addEdge(node, arm, 50));
        graph.pairEdges(inbound, outbound);
    }
    return { graph, node, incoming: incomingEdgesOf(node, graph.edges.values()) };
}

/** One phase per road in, each giving green to everything that road can do. */
function perRoadPlan(
    node: Node,
    incoming: Edge[],
    count: number,
    actuated: Partial<NonNullable<SignalPlan['phases'][number]['actuated']>> = {}
): SignalPlan {
    const all = possibleMovements(node, incoming);
    const plan: SignalPlan = {
        offset: 0,
        mode: 'actuated',
        phases: incoming.slice(0, count).map((e, i) => ({
            id: `p${i}`,
            name: `Phase ${i}`,
            movements: all
                .filter((m) => m.inEdge === e)
                .map((m) => ({ inEdgeId: m.inEdge.id, outEdgeId: m.outEdge.id })),
            green: 20,
            amber: 3,
            allRed: 2,
            actuated: { minGreen: 7, maxGreen: 40, extension: 3, recall: 'none', ...actuated },
        })),
    };
    node.signalPlan = plan;
    return plan;
}

type Presence = (t: number, edge: Edge) => number[]; // metres along the road of each car, front

/** Runs the controller for `seconds`, returning when each phase's green ended and what started next. */
function drive(controller: TrafficLightController, seconds: number, presence: Presence) {
    const ended: { t: number; phase: number }[] = [];
    const started: { t: number; phase: number }[] = [{ t: 0, phase: controller.currentPhaseIndex }];
    let wasGreenOn = controller.currentPhaseIndex;
    for (let step = 1; step <= seconds * 10; step++) {
        const t = step / 10;
        const occupancy = new Map<string, EdgeOccupancy[]>();
        for (const edge of controller.incomingEdges) {
            const lane = createOccupancy();
            // Front-most first, so the lane list is in order as the physics keeps it.
            for (const at of [...presence(t, edge)].sort((a, b) => a - b)) {
                occupancyInsertAtStart(lane, vehicleAt(edge, at));
            }
            occupancy.set(edge.id, [lane]);
        }
        controller.sense(occupancy, () => LENGTH);
        const before = controller.state;
        controller.update(100);
        if (before === 'green' && controller.state === 'amber') {
            ended.push({ t, phase: controller.currentPhaseIndex });
        }
        if (controller.state === 'green' && controller.currentPhaseIndex !== wasGreenOn) {
            started.push({ t, phase: controller.currentPhaseIndex });
            wasGreenOn = controller.currentPhaseIndex;
        }
    }
    return { ended, started };
}

describe('actuated: the green ends on a gap', () => {
    it('gaps out after the extension when no vehicles arrive', () => {
        const { node, incoming } = fourWay();
        perRoadPlan(node, incoming, 2);
        const c = new TrafficLightController(node, incoming);
        const [a, b] = incoming as [Edge, Edge];
        // Phase 0's road has a car on the stop line detector until 5 s, then nobody. Phase 1 has a
        // car waiting from the start.
        const { ended } = drive(c, 20, (t, edge) => {
            if (edge === b) return [STOP_LINE_AT];
            if (edge === a && t <= 5) return [STOP_LINE_AT];
            return [];
        });
        // The last vehicle left the detector at 5.0 s; the gap clock reaches 3 s at about 8.0 s.
        expect(must(ended[0]).t).toBeGreaterThan(7.9);
        expect(must(ended[0]).t).toBeLessThan(8.3);
    });

    it('is held while vehicles keep arriving inside the extension, up to the max green', () => {
        const { node, incoming } = fourWay();
        perRoadPlan(node, incoming, 2, { maxGreen: 25 });
        const c = new TrafficLightController(node, incoming);
        const [a, b] = incoming as [Edge, Edge];
        // A car crosses the advance detector every 2 s (it is over the loop for under a second),
        // so the gap is never as long as the 3 s extension. The other road has a car waiting.
        const { ended } = drive(c, 40, (t, edge) => {
            if (edge === b) return [STOP_LINE_AT];
            if (edge === a) {
                const phase = t % 2;
                return phase < 0.5 ? [ADVANCE_AT] : [];
            }
            return [];
        });
        // Held long past the 7 s minimum plus extension, and ended by the max green at 25 s.
        expect(must(ended[0]).t).toBeGreaterThan(24.9);
        expect(must(ended[0]).t).toBeLessThan(25.3);
    });

    it('serves the minimum green even when nobody is on the road', () => {
        const { node, incoming } = fourWay();
        perRoadPlan(node, incoming, 2, { minGreen: 9 });
        const c = new TrafficLightController(node, incoming);
        const [, b] = incoming as [Edge, Edge];
        const { ended } = drive(c, 15, (_t, edge) => (edge === b ? [STOP_LINE_AT] : []));
        expect(must(ended[0]).t).toBeGreaterThan(8.9);
        expect(must(ended[0]).t).toBeLessThan(9.3);
    });
});

describe('actuated: phases with no demand', () => {
    it('skips an approach with no demand and goes to the one that is waiting', () => {
        const { node, incoming } = fourWay();
        perRoadPlan(node, incoming, 3);
        const c = new TrafficLightController(node, incoming);
        const third = incoming[2] as Edge;
        // Only the third road ever has a car.
        const { started } = drive(c, 30, (_t, edge) => (edge === third ? [STOP_LINE_AT] : []));
        expect(started.map((s) => s.phase).slice(0, 2)).toEqual([0, 2]);
        expect(started.some((s) => s.phase === 1)).toBe(false);
    });

    it('a recall makes the phase come round even with no vehicles', () => {
        const { node, incoming } = fourWay();
        const plan = perRoadPlan(node, incoming, 3);
        must(plan.phases[1]).actuated = {
            minGreen: 7,
            maxGreen: 40,
            extension: 3,
            recall: 'min',
        };
        const c = new TrafficLightController(node, incoming);
        const third = incoming[2] as Edge;
        const { started } = drive(c, 40, (_t, edge) => (edge === third ? [STOP_LINE_AT] : []));
        expect(started.map((s) => s.phase).slice(0, 3)).toEqual([0, 1, 2]);
    });

    it('rests on its green when nothing is waiting anywhere', () => {
        const { node, incoming } = fourWay();
        perRoadPlan(node, incoming, 2);
        const c = new TrafficLightController(node, incoming);
        const { ended } = drive(c, 120, () => []);
        expect(ended).toHaveLength(0);
        expect(c.state).toBe('green');
    });
});

describe('actuated: detectors in every lane', () => {
    it('a car in the second lane of a two-lane approach holds the green and calls the phase', () => {
        const { node, incoming } = fourWay();
        const [a, b] = incoming as [Edge, Edge];
        a.laneCount = 2;
        perRoadPlan(node, incoming, 2);
        const c = new TrafficLightController(node, incoming);

        const lanes = [createOccupancy(), createOccupancy()];
        occupancyInsertAtStart(must(lanes[1]), vehicleAt(a, STOP_LINE_AT));
        c.sense(new Map([[a.id, lanes]]), () => LENGTH);
        const d = must(c.detectors.get(a.id));
        expect(d.stopLine).toEqual([false, true]);
        expect(d.advance).toEqual([false, false]);

        // Advance detector in lane 0 only.
        const other = [createOccupancy(), createOccupancy()];
        occupancyInsertAtStart(must(other[0]), vehicleAt(a, ADVANCE_AT));
        c.sense(new Map([[a.id, other]]), () => LENGTH);
        expect(d.advance).toEqual([true, false]);
        expect(must(c.detectors.get(b.id)).stopLine).toEqual([false]);

        // And the phase for road b calls for green when a car waits there in its only lane.
        const { started } = drive(c, 20, (_t, edge) => (edge === b ? [STOP_LINE_AT] : []));
        expect(started.some((s) => s.phase === 1)).toBe(true);
    });

    it('a long vehicle over the detector counts from its rear as well as its front', () => {
        const { node, incoming } = fourWay();
        perRoadPlan(node, incoming, 2);
        const c = new TrafficLightController(node, incoming);
        const a = incoming[0] as Edge;
        const truck = vehicleAt(a, ADVANCE_AT + 8); // front 8 m past the loop, 12 m long: rear is over it
        truck.length = 12;
        const lane = createOccupancy();
        occupancyInsertAtStart(lane, truck);
        c.sense(new Map([[a.id, [lane]]]), () => LENGTH);
        expect(must(c.detectors.get(a.id)).advance).toEqual([true]);
        truck.progress = ADVANCE_AT + 20; // clear of it
        c.sense(new Map([[a.id, [lane]]]), () => LENGTH);
        expect(must(c.detectors.get(a.id)).advance).toEqual([false]);
    });
});

describe('actuated: in a whole simulation', () => {
    it('reads the detectors from the real traffic and gives the busy road more green', () => {
        const { graph, node, incoming } = fourWay();
        perRoadPlan(node, incoming, 4);
        const arms = [...graph.nodes.values()].filter((n) => n !== node);
        for (const n of arms) n.type = 'inflow_outflow';
        const [east, north, west] = arms as [Node, Node, Node];
        graph.setDemand([
            { from: east.id, to: west.id, vehPerHour: 500 },
            { from: north.id, to: west.id, vehPerHour: 60 },
        ]);
        const sim = new Simulation(graph, { seed: 3, durationSeconds: 600 });
        sim.init();
        const controller = must(sim.trafficLights.controllers.get(node.id));
        expect(controller.actuated).toBe(true);
        const served = new Map<number, number>();
        for (let i = 0; i < 6000; i++) {
            sim.step();
            if (controller.state === 'green') {
                served.set(
                    controller.currentPhaseIndex,
                    (served.get(controller.currentPhaseIndex) ?? 0) + 1
                );
            }
        }
        // The east road (phase 0) had far more traffic than the north road (phase 1).
        expect(served.get(0) ?? 0).toBeGreaterThan(served.get(1) ?? 0);
        expect(served.has(2) || served.has(3)).toBe(false); // nobody on those roads: skipped
        expect(sim.physics.completedJourneys).toBeGreaterThan(100);
    });
});
