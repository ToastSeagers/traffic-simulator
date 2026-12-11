import { Graph } from '../src/graph.js';

// Base position used by every fixture (Cape Town). Offsets are raw degrees.
export const BASE = { lat: -34, lng: 18.5 };

/**
 * Builds a Graph from a short spec.
 * @param {{ nodes: [number, number][], edges: [number, number, number?][], types?: Record<number,string> }} spec
 *   nodes: [dx, dy] offsets in degrees (east, north) from BASE.
 *   edges: [startIndex, endIndex, speedLimit?] pairs.
 *   types: optional node type by index.
 * Nodes get ids node_0.. and edges edge_0.. in spec order.
 */
export function makeGraph(spec) {
    const graph = new Graph();
    const nodes = spec.nodes.map(([dx, dy]) => graph.addNode(BASE.lat + dy, BASE.lng + dx));
    for (const [i, type] of Object.entries(spec.types || {})) {
        nodes[i].type = type;
    }
    const edges = spec.edges.map(([a, b, speed]) => graph.addEdge(nodes[a], nodes[b], speed));
    return { graph, nodes, edges };
}

const ARM = 0.001; // degrees: arm length of the junction fixtures

/**
 * A traffic-light junction with one incoming edge per heading (degrees, 0 = east,
 * counter-clockwise). Node 0 is the junction; node i+1 sits behind it so that the
 * edge heads in the given direction.
 */
export function junction(headings) {
    const nodes = [[0, 0]];
    const edges = [];
    headings.forEach((h, i) => {
        const r = (h * Math.PI) / 180;
        nodes.push([-Math.cos(r) * ARM, -Math.sin(r) * ARM]);
        edges.push([i + 1, 0]);
    });
    const made = makeGraph({ nodes, edges, types: { 0: 'traffic_light' } });
    return { ...made, junction: made.nodes[0] };
}

export const crossroads = () => junction([0, 90, 180, 270]);
export const tJunction = () => junction([0, 180, 90]);
export const skewed = () => junction([0, 160, 90, 250]);
export const yJunction = () => junction([0, 120, 240]);

/** Small seeded generator (mulberry32) for tests that need repeatable randomness. */
export function seededRandom(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
