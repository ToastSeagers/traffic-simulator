import { Graph } from '../../src/sim/graph';
import type { Edge, Node } from '../../src/sim/graph';
import type { NodeType } from '../../src/sim/types';
import { BASE, must } from './helpers';

const M_LAT = 1 / 111194.93; // degrees of latitude per metre
const M_LNG = M_LAT / Math.cos((BASE.lat * Math.PI) / 180);

type Point = [number, number, NodeType?];

/** Builds a map from named points in metres (east, north) and roads between them (two-way unless told otherwise). */
export function buildMap(
    points: Record<string, Point>,
    roads: [string, string, number?, boolean?][]
) {
    const graph = new Graph();
    const ids = new Map<string, string>();
    for (const [name, [x, y, type]] of Object.entries(points)) {
        const node = graph.addNode(BASE.lat + y * M_LAT, BASE.lng + x * M_LNG);
        node.type = type ?? 'none';
        node.name = name;
        ids.set(name, node.id);
    }
    const node = (name: string): Node => must(graph.nodes.get(must(ids.get(name))));
    for (const [a, b, speed = 60, two = true] of roads) {
        const ab = must(graph.addEdge(node(a), node(b), speed));
        if (two) {
            const ba = must(graph.addEdge(node(b), node(a), speed));
            ab.pairedEdgeId = ba.id;
            ba.pairedEdgeId = ab.id;
        }
    }
    const edge = (a: string, b: string): Edge =>
        must(
            [...graph.edges.values()].find((e) => e.startNode === node(a) && e.endNode === node(b)),
            `road ${a} to ${b}`
        );
    return { graph, id: (name: string) => must(ids.get(name)), node, edge };
}

/** A crossroads with 300 m arms, a spawn/exit point at the end of each, and `centre` at the middle. */
export function fourWay(centre: NodeType) {
    return buildMap(
        {
            C: [0, 0, centre],
            W: [-300, 0, 'inflow_outflow'],
            E: [300, 0, 'inflow_outflow'],
            N: [0, 300, 'inflow_outflow'],
            S: [0, -300, 'inflow_outflow'],
        },
        [
            ['W', 'C'],
            ['C', 'E'],
            ['S', 'C'],
            ['C', 'N'],
        ]
    );
}
