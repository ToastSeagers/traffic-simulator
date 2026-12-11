import { Graph } from '../../src/sim/graph';
import type { Edge, Node } from '../../src/sim/graph';
import { Vehicle } from '../../src/sim/vehicle';
import { TrafficLightSystem } from '../../src/sim/signals';
import type { LightState, NodeType } from '../../src/sim/types';

// Base position used by every fixture (Cape Town). Offsets are raw degrees.
export const BASE = { lat: -34, lng: 18.5 };

/** Returns the value, or fails the test with a clear message when it is missing. */
export function must<T>(value: T | null | undefined, what = 'value'): T {
    if (value === null || value === undefined) throw new Error(`Expected ${what} to exist`);
    return value;
}

/** A signal system that shows one colour on every road and has no controllers. */
export class StubLights extends TrafficLightSystem {
    state: LightState;

    constructor(state: LightState = 'green') {
        super();
        this.state = state;
    }

    override getState(): LightState {
        return this.state;
    }
}

/** A vehicle `progress` metres along `edge`, with the default driver. */
export function vehicleAt(edge: Edge, progress: number): Vehicle {
    const vehicle = new Vehicle(edge, 0);
    vehicle.progress = progress;
    return vehicle;
}

export interface GraphSpec {
    nodes: [number, number][];
    edges: [number, number, number?][];
    types?: Record<number, NodeType>;
}

/**
 * Builds a Graph from a short spec.
 *   nodes: [dx, dy] offsets in degrees (east, north) from BASE.
 *   edges: [startIndex, endIndex, speedLimit?] pairs.
 *   types: optional node type by index.
 * Nodes get ids node_0.. and edges edge_0.. in spec order.
 */
export function makeGraph(spec: GraphSpec): { graph: Graph; nodes: Node[]; edges: Edge[] } {
    const graph = new Graph();
    const nodes = spec.nodes.map(([dx, dy]) => graph.addNode(BASE.lat + dy, BASE.lng + dx));
    for (const [i, type] of Object.entries(spec.types || {})) {
        must(nodes[Number(i)]).type = type;
    }
    const edges = spec.edges.map(([a, b, speed]) =>
        must(graph.addEdge(must(nodes[a]), must(nodes[b]), speed), 'a new edge')
    );
    return { graph, nodes, edges };
}

const ARM = 0.001; // degrees: arm length of the junction fixtures

/**
 * A traffic-light junction with one incoming edge per heading (degrees, 0 = east,
 * counter-clockwise). Node 0 is the junction; node i+1 sits behind it so that the
 * edge heads in the given direction.
 */
export function junction(headings: number[]) {
    const nodes: [number, number][] = [[0, 0]];
    const edges: [number, number][] = [];
    headings.forEach((h, i) => {
        const r = (h * Math.PI) / 180;
        nodes.push([-Math.cos(r) * ARM, -Math.sin(r) * ARM]);
        edges.push([i + 1, 0]);
    });
    const made = makeGraph({ nodes, edges, types: { 0: 'traffic_light' } });
    return { ...made, junction: must(made.nodes[0]) };
}

export const crossroads = () => junction([0, 90, 180, 270]);
export const tJunction = () => junction([0, 180, 90]);
export const skewed = () => junction([0, 160, 90, 250]);
export const yJunction = () => junction([0, 120, 240]);

/** Small seeded generator (mulberry32) for tests that need repeatable randomness. */
export function seededRandom(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
