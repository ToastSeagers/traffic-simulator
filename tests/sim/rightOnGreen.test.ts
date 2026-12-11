import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { buildJunctions, DEFAULT_JUNCTION_PARAMS } from '../../src/sim/junctions';
import type { Movement } from '../../src/sim/junctions';
import { addTrip, must } from './helpers';
import { fourWay } from './junctionMap';

// CORE-08: at a signalised crossroads a right turn (it crosses the oncoming lane, we drive on the
// left) gives way to oncoming through and left-turning traffic on a permissive green.

/** Oncoming 400 veh/h W to E, and 100 veh/h turning right from the east (E to N). */
function setup(oncoming = 400, turning = 100) {
    const g = fourWay('traffic_light');
    addTrip(g.graph, g.id('W'), g.id('E'), oncoming);
    addTrip(g.graph, g.id('E'), g.id('N'), turning);
    const sim = new Simulation(g.graph, { seed: 21 });
    sim.init();
    const junction = must(buildJunctions(g.graph).junctions.get(g.id('C')));
    return { g, sim, junction };
}

describe('right turns at a signal: the junction table', () => {
    it('on the left the right turn is the one that crosses oncoming traffic', () => {
        const g = fourWay('traffic_light');
        const junction = must(buildJunctions(g.graph).junctions.get(g.id('C')));
        const right = must(junction.byId.get(`${g.edge('E', 'C').id}>${g.edge('C', 'N').id}`));
        const through = must(junction.byId.get(`${g.edge('W', 'C').id}>${g.edge('C', 'E').id}`));
        expect(junction.control).toBe('signal');
        expect(right.turn).toBe('right');
        expect(right.rank).toBe(2);
        expect(right.criticalGap).toBeCloseTo(4.1);
        expect(through.rank).toBe(1);
        expect(right.conflictKinds.get(through.id)).toBe('cross');
    });

    it('mirrored (driving on the right) it is the left turn that crosses, and the right turn does not', () => {
        const g = fourWay('traffic_light');
        const table = buildJunctions(g.graph, { ...DEFAULT_JUNCTION_PARAMS, drivingSide: 'right' });
        const junction = must(table.junctions.get(g.id('C')));
        const opposing = (from: string, to: string): Movement =>
            must(junction.byId.get(`${g.edge(from, 'C').id}>${g.edge('C', to).id}`));
        const through = opposing('W', 'E');
        expect(opposing('E', 'N').conflictKinds.has(through.id)).toBe(false); // right turn
        expect(opposing('E', 'S').conflictKinds.get(through.id)).toBe('cross'); // left turn
    });
});

describe('right turners on a green', () => {
    it('every right turner accepts a gap of at least the critical gap', () => {
        const { g, sim, junction } = setup();
        const right = must(junction.byId.get(`${g.edge('E', 'C').id}>${g.edge('C', 'N').id}`));
        const watched = [...right.conflictKinds.keys()].filter(
            (id) => (junction.byId.get(id)?.rank ?? 9) < right.rank
        );
        // Every time a vehicle crosses the line of a movement, and which. `departure` is when it
        // last left a standstill, if within 3 s before crossing, else the crossing time: the
        // critical gap is counted from the stop line, so a car that rested s0 short of it needs
        // about 1.6 s more to reach the line (CORE-16).
        const crossings: {
            time: number;
            departure: number;
            movementId: string;
            vehicleId: number;
        }[] = [];
        const lastEdge = new Map<number, string>();
        const stoppedAt = new Map<number, number>();
        for (let i = 0; i < 3600 * 10; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) {
                const was = lastEdge.get(v.id);
                if (was !== undefined && was !== v.edge.id) {
                    const stopped = stoppedAt.get(v.id) ?? -Infinity;
                    crossings.push({
                        time: sim.clock.now,
                        departure: sim.clock.now - stopped < 3 ? stopped : sim.clock.now,
                        movementId: `${was}>${v.edge.id}`,
                        vehicleId: v.id,
                    });
                }
                lastEdge.set(v.id, v.edge.id);
                if (v.speed < 0.1) stoppedAt.set(v.id, sim.clock.now);
            }
        }
        const turns = crossings.filter((c) => c.movementId === right.id);
        expect(turns.length).toBeGreaterThan(40);
        let previous = -Infinity;
        for (const turn of turns) {
            const follows = turn.time - previous < right.followUp + 1;
            const required = follows ? right.criticalGap - right.followUp : right.criticalGap;
            previous = turn.time;
            const next = crossings
                .filter((c) => watched.includes(c.movementId) && c.time >= turn.time - 1e-9)
                .reduce((least, c) => Math.min(least, c.time), Infinity);
            // 0.2 s for the step size, as the design allows.
            expect(next - turn.departure).toBeGreaterThanOrEqual(required - 0.2 - 1e-6);
        }
    });

    it('at least one right turner a cycle clears at the end of the green, and no more than two', () => {
        const { g, sim } = setup(400, 300);
        const lights = sim.trafficLights;
        const turn = `${g.edge('E', 'C').id}>${g.edge('C', 'N').id}`;
        const lastEdge = new Map<number, string>();
        const cycles = new Set<number>();
        let onGreen = 0;
        const clearedPerCycle = new Map<number, number>();
        const eastLight = () => lights.getState(g.edge('E', 'C'));
        const controller = must(lights.controllers.get(g.id('C')));
        for (let i = 0; i < 3600 * 10; i++) {
            sim.step();
            cycles.add(controller.amberCount);
            for (const v of sim.physics.vehicles) {
                const was = lastEdge.get(v.id);
                if (was !== undefined && was !== v.edge.id && `${was}>${v.edge.id}` === turn) {
                    if (eastLight() === 'green') onGreen++;
                    else
                        clearedPerCycle.set(
                            controller.amberCount,
                            (clearedPerCycle.get(controller.amberCount) ?? 0) + 1
                        );
                }
                lastEdge.set(v.id, v.edge.id);
            }
        }
        const cleared = [...clearedPerCycle.values()];
        const total = cleared.reduce((a, b) => a + b, 0);
        expect(Math.max(...cleared)).toBeLessThanOrEqual(2);
        // E and W share a phase; it comes round every other amber.
        const eastCycles = (cycles.size - 1) / 2;
        expect(total / eastCycles).toBeGreaterThanOrEqual(1);
        expect(onGreen + total).toBeGreaterThan(40);
    });

    it('with nothing oncoming, right turners go on the green without waiting', () => {
        const { g, sim } = setup(0, 100);
        let stoppedOnGreen = 0;
        for (let i = 0; i < 3600 * 3; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) {
                if (
                    v.edge === g.edge('E', 'C') &&
                    v.speed < 0.3 &&
                    sim.trafficLights.getState(v.edge) === 'green' &&
                    sim.physics.getEdgeLength(v.edge) - v.progress < 15 &&
                    v.ahead === null
                ) {
                    stoppedOnGreen++;
                }
            }
        }
        expect(sim.physics.completedJourneys).toBeGreaterThan(20);
        // Only the start-up of a queue: well under a second of standing still for each car.
        expect((stoppedOnGreen * 0.1) / sim.physics.completedJourneys).toBeLessThan(1);
    });

    it('a right turner is not marked committed while it waits at a red light', () => {
        const { g, sim } = setup(0, 400);
        for (let i = 0; i < 3600; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) {
                if (v.edge === g.edge('E', 'C') && sim.trafficLights.getState(v.edge) === 'red') {
                    if (v.speed < 0.3 && sim.physics.getEdgeLength(v.edge) - v.progress < 3) {
                        expect(v.committed).toBe(false);
                    }
                }
            }
        }
    });

    it('the result repeats with the same seed', () => {
        const run = () => {
            const { sim } = setup();
            sim.runFor(900);
            return sim.physics.vehicles.map((v) => [v.edge.id, v.progress, v.speed]);
        };
        expect(run()).toEqual(run());
    });
});

describe('a right turn with nothing to cross', () => {
    it('is not cleared on amber: a signalised T-junction stem has no oncoming traffic', () => {
        // The stem (S) turning right onto the main road has its own phase.
        const g = fourWay('traffic_light');
        g.graph.removeEdge(g.edge('C', 'N'));
        g.graph.removeEdge(g.edge('N', 'C'));
        const sim = new Simulation(g.graph, { seed: 3 });
        addTrip(g.graph, g.id('S'), g.id('E'), 300);
        sim.init();
        for (let i = 0; i < 3600; i++) {
            sim.step();
            for (const v of sim.physics.vehicles) expect(v.clearingUntil).toBe(0);
        }
        expect(sim.physics.completedJourneys).toBeGreaterThan(10);
    });
});
