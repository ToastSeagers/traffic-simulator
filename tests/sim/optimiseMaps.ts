import type { Graph } from '../../src/sim';
import { makeGraph, must } from './helpers';

/** About 330 m in degrees: the arm length of the optimiser test maps. */
const A = 0.003;

/**
 * A symmetric two-phase crossroads (EXP-07): two one-way streets crossing at a light (node_0),
 * one heading east (from node_1 to node_2) and one heading north (from node_3 to node_4), with
 * `east` and `north` vehicles an hour. The automatic plan has two phases of 15 s green, 3 s amber
 * and 2 s all red (a 40 s cycle). No turns, so nothing gives way.
 */
export function crossroads(east: number, north: number): Graph {
    const { graph, nodes } = makeGraph({
        nodes: [
            [0, 0],
            [-A, 0],
            [A, 0],
            [0, -A],
            [0, A],
        ],
        edges: [
            [1, 0],
            [0, 2],
            [3, 0],
            [0, 4],
        ],
        types: {
            0: 'traffic_light',
            1: 'inflow_outflow',
            2: 'inflow_outflow',
            3: 'inflow_outflow',
            4: 'inflow_outflow',
        },
    });
    const id = (i: number): string => must(nodes[i]).id;
    graph.setDemand([
        { from: id(1), to: id(2), vehPerHour: east },
        { from: id(3), to: id(4), vehPerHour: north },
    ]);
    return graph;
}

/**
 * Two lights in a row on a one-way main road heading east (node_0 to node_3 through the lights at
 * node_1 and node_2, about 330 m apart), each crossed by a one-way side street: south at the first
 * (node_4 to node_5) and north at the second (node_6 to node_7).
 */
export function twoLights(main: number, side: number): Graph {
    const { graph, nodes } = makeGraph({
        nodes: [
            [-A, 0],
            [0, 0],
            [A, 0],
            [2 * A, 0],
            [0, A],
            [0, -A],
            [A, -A],
            [A, A],
        ],
        edges: [
            [0, 1],
            [1, 2],
            [2, 3],
            [4, 1],
            [1, 5],
            [6, 2],
            [2, 7],
        ],
        types: {
            0: 'inflow_outflow',
            1: 'traffic_light',
            2: 'traffic_light',
            3: 'inflow_outflow',
            4: 'inflow_outflow',
            5: 'inflow_outflow',
            6: 'inflow_outflow',
            7: 'inflow_outflow',
        },
    });
    const id = (i: number): string => must(nodes[i]).id;
    graph.setDemand([
        { from: id(0), to: id(3), vehPerHour: main },
        { from: id(4), to: id(5), vehPerHour: side },
        { from: id(6), to: id(7), vehPerHour: side },
    ]);
    return graph;
}
