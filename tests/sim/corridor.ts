import { Graph } from '../../src/sim/graph';
import type { Node } from '../../src/sim/graph';
import { BASE, must } from './helpers';

/** Degrees of longitude that make about 275 m at this latitude. */
const SPACING = 0.003;
const SIDE = 0.0012;

export interface Corridor {
    graph: Graph;
    /** The traffic lights, west to east. */
    lights: Node[];
    west: Node;
    east: Node;
    /** Road ids along the main road going east, in order. */
    eastbound: string[];
    westbound: string[];
}

/**
 * A main road running east to west with a traffic light every ~275 m, each with a side road
 * crossing it (so every light has two phases), spawn points at both ends of the main road and at
 * the end of every side road. Main road traffic is `mainRate` veh/h each way; the side roads carry
 * `sideRate` veh/h from south to north.
 */
export function makeCorridor(
    options: { lights?: number; mainRate?: number; sideRate?: number; limit?: number } = {}
): Corridor {
    const { lights: n = 3, mainRate = 600, sideRate = 100, limit = 50 } = options;
    const graph = new Graph();
    const at = (x: number, y: number) => graph.addNode(BASE.lat + y, BASE.lng + x);
    const west = at(0, 0);
    west.type = 'inflow_outflow';
    west.name = 'West end';
    const lightNodes: Node[] = [];
    for (let i = 0; i < n; i++) {
        const l = at((i + 1) * SPACING, 0);
        l.type = 'traffic_light';
        l.name = `Light ${i + 1}`;
        lightNodes.push(l);
    }
    const east = at((n + 1) * SPACING, 0);
    east.type = 'inflow_outflow';
    east.name = 'East end';

    const twoWay = (a: Node, b: Node): [string, string] => {
        const f = must(graph.addEdge(a, b, limit));
        const r = must(graph.addEdge(b, a, limit));
        graph.pairEdges(f, r);
        return [f.id, r.id];
    };
    const eastbound: string[] = [];
    const westbound: string[] = [];
    const chain = [west, ...lightNodes, east];
    for (let i = 0; i + 1 < chain.length; i++) {
        const [f, r] = twoWay(must(chain[i]), must(chain[i + 1]));
        eastbound.push(f);
        westbound.unshift(r);
    }
    const demand = [
        { from: west.id, to: east.id, vehPerHour: mainRate },
        { from: east.id, to: west.id, vehPerHour: mainRate },
    ];
    for (const l of lightNodes) {
        const south = at(l.lng - BASE.lng, -SIDE);
        south.type = 'inflow_outflow';
        const north = at(l.lng - BASE.lng, SIDE);
        north.type = 'inflow_outflow';
        twoWay(south, l);
        twoWay(l, north);
        demand.push({ from: south.id, to: north.id, vehPerHour: sideRate });
    }
    graph.setDemand(demand);
    return { graph, lights: lightNodes, west, east, eastbound, westbound };
}
