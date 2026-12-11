import { describe, it, expect } from 'vitest';
import { PhysicsEngine } from '../../src/sim/physics';
import { RngStreams } from '../../src/sim/rng';
import { Vehicle } from '../../src/sim/vehicle';
import type { Edge } from '../../src/sim/graph';
import type { LightState } from '../../src/sim/types';
import { addTrip, makeGraph, must, StubLights } from './helpers';

// CORE-05: a vehicle looks ahead along its route, across junctions, so queues spill back through
// a node and cars joining one road from two roads never overlap.

const DT_MS = 100;
const M = 1 / 111194.93; // degrees of latitude per metre
/** The closest two vehicles on one road may be, bumper to bumper, in these tests (m). */
const MIN_GAP = 0.05;

/** Lights that show red on one chosen road and green everywhere else. */
class RedOn extends StubLights {
    constructor(private readonly redEdgeId: string | null) {
        super('green');
    }
    override getState(edge?: Edge): LightState {
        return edge && edge.id === this.redEdgeId ? 'red' : 'green';
    }
}

function engine(lights: StubLights, seed = 7) {
    const physics = new PhysicsEngine(lights, { streams: new RngStreams(seed) });
    let clockMs = 0;
    return {
        physics,
        step(graph: Parameters<PhysicsEngine['update']>[1]) {
            physics.update(DT_MS, graph, (clockMs += DT_MS));
        },
    };
}

/** Fails if two vehicles on one road are closer than MIN_GAP, or the road's list is out of order. */
function expectNoOverlap(physics: PhysicsEngine): void {
    for (const occ of [...physics.occupancy.values()].flat()) {
        let n = 0;
        for (let v = occ.first; v; v = v.behind) {
            n++;
            const behind = v.behind;
            if (behind) {
                const gap = v.progress - v.length - behind.progress;
                expect(gap).toBeGreaterThanOrEqual(MIN_GAP);
            }
        }
        expect(n).toBe(occ.count);
    }
}

/** Two 150 m roads in a line, `a` then `b`, with a spawn/exit point at each end. */
function inLine() {
    const g = makeGraph({
        nodes: [
            [0, 0],
            [0, 150 * M],
            [0, 300 * M],
        ],
        edges: [
            [0, 1, 50],
            [1, 2, 50],
        ],
        types: { 0: 'inflow_outflow', 2: 'inflow_outflow' },
    });
    return { ...g, a: must(g.edges[0]), b: must(g.edges[1]) };
}

describe('leader search across a junction', () => {
    it('slows for a stopped leader just past the junction', () => {
        const { graph, a, b } = inLine();
        const { physics, step } = engine(new StubLights('green'));
        step(graph); // let the engine adopt the graph
        const blocker = new Vehicle(b, 0);
        blocker.route = [b.id];
        blocker.progress = 10; // 10 m past the node, stopped
        blocker.speed = 0;
        physics.addVehicle(blocker);
        const car = new Vehicle(a, 0);
        car.route = [a.id, b.id];
        car.progress = 50; // 100 m short of the node, at the speed limit
        car.speed = 50 / 3.6;
        physics.addVehicle(car);

        let speedAtNode: number | null = null;
        for (let i = 0; i < 400; i++) {
            blocker.progress = 10; // keep it parked
            blocker.speed = 0;
            step(graph);
            if (car.edge === b) speedAtNode ??= car.speed;
            expectNoOverlap(physics);
        }
        expect(speedAtNode).not.toBeNull();
        expect(speedAtNode).toBeLessThan(4); // it started at 13.9 m/s and was already slow at the node
        expect(car.speed).toBeLessThan(0.1);
        const gap =
            blocker.progress -
            blocker.length -
            (car.edge === b ? car.progress : -(150 - car.progress));
        expect(gap).toBeGreaterThan(0);
        expect(gap).toBeLessThan(4); // it closed up to about s0, it did not stop far off
    });

    it('does not enter a road that has no room: it waits at the end of its own road', () => {
        const { graph, a, b } = inLine();
        const { physics, step } = engine(new StubLights('green'));
        step(graph);
        const blocker = new Vehicle(b, 0);
        blocker.route = [b.id];
        blocker.progress = 5; // its rear is 0.5 m from the node: no room for a car
        blocker.speed = 0;
        physics.addVehicle(blocker);
        const car = new Vehicle(a, 0);
        car.route = [a.id, b.id];
        car.progress = 140;
        car.speed = 10;
        physics.addVehicle(car);
        for (let i = 0; i < 300; i++) {
            blocker.progress = 5;
            blocker.speed = 0;
            step(graph);
            expectNoOverlap(physics);
        }
        expect(car.edge).toBe(a);
        expect(car.speed).toBeLessThan(0.1);
    });

    it('a stream of 40 vehicles through a junction never overlaps in 10 minutes', () => {
        const { graph } = inLine();
        addTrip(graph, 'node_0', 'node_2', 1500);
        const { physics, step } = engine(new StubLights('green'));
        let seen = 0;
        for (let i = 0; i < 6000; i++) {
            step(graph);
            expectNoOverlap(physics);
            seen = Math.max(seen, physics.generatedCount);
        }
        expect(seen).toBeGreaterThanOrEqual(40);
        expect(physics.completedJourneys).toBeGreaterThan(30);
    });

    it('a queue from a red on the second road backs up through the node, with no overlap', () => {
        const { graph, a, b } = inLine();
        addTrip(graph, 'node_0', 'node_2', 1200);
        const { physics, step } = engine(new RedOn(b.id));
        let stoppedOnFirstRoad = false;
        for (let i = 0; i < 3000; i++) {
            step(graph);
            expectNoOverlap(physics);
            for (const v of physics.vehicles) {
                if (v.edge === a && v.speed < 0.1) stoppedOnFirstRoad = true;
            }
        }
        expect(stoppedOnFirstRoad).toBe(true); // the queue reached back past the node
        expect(physics.completedJourneys).toBe(0); // nobody got through the red
    });
});

describe('two roads merging into one', () => {
    /** Roads `west` and `south` both end at the junction; `out` leaves it. Trips from each to `east`. */
    function merge() {
        const g = makeGraph({
            nodes: [
                [-150 * M, 0], // 0 west spawn
                [0, -150 * M], // 1 south spawn
                [0, 0], // 2 junction
                [150 * M, 0], // 3 east exit
            ],
            edges: [
                [0, 2, 50],
                [1, 2, 50],
                [2, 3, 50],
            ],
            types: { 0: 'inflow_outflow', 1: 'inflow_outflow', 3: 'inflow_outflow' },
        });
        addTrip(g.graph, 'node_0', 'node_3', 700);
        addTrip(g.graph, 'node_1', 'node_3', 700);
        return g;
    }

    it('never puts two vehicles closer than the minimum gap on any road, over 10 minutes', () => {
        for (const seed of [1, 2, 3]) {
            const { graph } = merge();
            const { physics, step } = engine(new StubLights('green'), seed);
            for (let i = 0; i < 6000; i++) {
                step(graph);
                expectNoOverlap(physics);
            }
            expect(physics.completedJourneys).toBeGreaterThan(100);
        }
        // Three 10-minute runs take about 3 s alone and over 5 s when the whole suite runs at once.
    }, 30_000);
});
