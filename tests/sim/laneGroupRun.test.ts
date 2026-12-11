import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph } from '../../src/sim/graph';
import { Simulation } from '../../src/sim/simulation';
import { clonePlan, cycleSeconds, effectivePlan, incomingEdgesOf } from '../../src/sim/signalPlan';
import { must } from './helpers';

// ADV-09: a lane group with real vehicles. Design: docs/design/lanes.md section 13.5.

const fixture = readFileSync(new URL('../fixtures/two-junctions.json', import.meta.url), 'utf8');

interface Result {
    crossed: number[];
    redCrossings: number;
    stuck: number;
    longestWait: number;
    cycle: number;
    queuedByLane: number[];
}

/**
 * The two-junction map with the west approach of Junction A (edge_0) on three lanes, lanes 2 and 3
 * both allowed to turn right (into edge_9), and Junction A's automatic plan made explicit. With
 * `group` the right turn gets that lane group in its phase.
 */
function run(group: number[] | undefined, seconds = 900): Result {
    const graph = new Graph();
    graph.fromJSON(fixture);
    const into = must(graph.edges.get('edge_0'));
    into.laneCount = 3;
    into.laneArrows = [null, ['through', 'right'], null];
    const light = must(graph.nodes.get('node_1'));
    const plan = clonePlan(effectivePlan(light, incomingEdgesOf(light, graph.edges.values())));
    if (group) {
        const phase = must(
            plan.phases.find((p) =>
                p.movements.some((m) => m.outEdgeId === 'edge_9' && m.inEdgeId === 'edge_0')
            )
        );
        must(
            phase.movements.find((m) => m.inEdgeId === 'edge_0' && m.outEdgeId === 'edge_9')
        ).lanes = group;
    }
    light.signalPlan = plan;
    const sim = new Simulation(graph, { seed: 3, durationSeconds: seconds });
    sim.init();
    const crossed = [0, 0, 0];
    let redCrossings = 0;
    const seen = new Map<number, number>();
    let longestWait = 0;
    const original = sim.physics.routeVehicle.bind(sim.physics);
    sim.physics.routeVehicle = (v, g) => {
        if (v.edge === into) {
            if (v.route[v.routeIndex + 1] === 'edge_9') {
                crossed[v.lane]++;
                const state = sim.trafficLights.getState(into, 'edge_9', v.lane);
                if (state === 'red' && !v.committed && v.clearingUntil <= sim.physics.nowMs / 1000)
                    redCrossings++;
            }
            longestWait = Math.max(
                longestWait,
                sim.physics.nowMs / 1000 - (seen.get(v.id) ?? sim.physics.nowMs / 1000)
            );
        }
        return original(v, g);
    };
    for (let i = 0; i < seconds * 10; i++) {
        sim.step();
        for (const v of sim.physics.vehicles) {
            if (v.edge === into && !seen.has(v.id)) seen.set(v.id, sim.physics.nowMs / 1000);
        }
    }
    const queuedByLane = [0, 0, 0];
    let stuck = 0;
    for (const v of sim.physics.vehicles) {
        if (v.edge === into && v.route[v.routeIndex + 1] === 'edge_9') {
            queuedByLane[v.lane]++;
            const since = seen.get(v.id) ?? 0;
            longestWait = Math.max(longestWait, sim.physics.nowMs / 1000 - since);
            if (sim.physics.nowMs / 1000 - since > 3 * cycleSeconds(plan)) stuck++;
        }
    }
    return { crossed, redCrossings, stuck, longestWait, cycle: cycleSeconds(plan), queuedByLane };
}

describe('lane groups with real vehicles', () => {
    it('with a group, right turners use the lane that has green and keep flowing', () => {
        const open = run(undefined);
        const grouped = run([2]);
        console.log('open', JSON.stringify(open), 'grouped', JSON.stringify(grouped));
        expect(open.crossed[1] + open.crossed[2]).toBeGreaterThan(10);
        expect(grouped.crossed[1]).toBe(0);
        expect(grouped.redCrossings).toBe(0);
        expect(grouped.queuedByLane[1]).toBe(0);
        expect(grouped.stuck).toBe(0);
        expect(grouped.longestWait).toBeLessThan(3 * grouped.cycle);
        expect(grouped.crossed[2]).toBeGreaterThanOrEqual(
            (open.crossed[1] + open.crossed[2]) * 0.8
        );
    }, 120000);
});
