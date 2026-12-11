import { Graph } from '../../src/sim/graph';
import type { Node } from '../../src/sim/graph';
import { runSimulation } from '../../src/sim/runner';
import type { RunRequest, RunResult } from '../../src/sim/runner';
import type { CalibrationHooks } from '../../src/sim/calibrate';
import { BASE, must } from './helpers';

/** Degrees of latitude and longitude per metre near the test base. */
const LAT_PER_M = 1 / 111_320;
const LNG_PER_M = 1 / (111_320 * Math.cos((BASE.lat * Math.PI) / 180));

export interface CalibrationMap {
    graph: Graph;
    west: Node;
    east: Node;
    light: Node;
    junction: Node;
    north: Node;
    south: Node;
    side: Node;
}

/**
 * Two junctions on a 60 km/h main road running west to east: a traffic light ("Main and First",
 * with a side road north and south, 30 s and 20 s greens) and, 250 m further east, a priority
 * T-junction ("Main and Second") with a side road to the south. Spawn and exit points at every
 * end. The main road is busy enough that the light's queue depends on how fast cars move off.
 */
export function makeCalibrationMap(): CalibrationMap {
    const graph = new Graph();
    const at = (east: number, north: number, name: string): Node => {
        const n = graph.addNode(BASE.lat + north * LAT_PER_M, BASE.lng + east * LNG_PER_M);
        n.name = name;
        return n;
    };
    const west = at(-400, 0, 'West end');
    const light = at(0, 0, 'Main and First');
    const junction = at(250, 0, 'Main and Second');
    const east = at(600, 0, 'East end');
    const north = at(0, 250, 'First north');
    const south = at(0, -250, 'First south');
    const side = at(250, -250, 'Second south');
    for (const n of [west, east, north, south, side]) n.type = 'inflow_outflow';
    light.type = 'traffic_light';
    const twoWay = (a: Node, b: Node): void => {
        const f = must(graph.addEdge(a, b, 60));
        const r = must(graph.addEdge(b, a, 60));
        graph.pairEdges(f, r);
    };
    twoWay(west, light);
    twoWay(light, junction);
    twoWay(junction, east);
    twoWay(north, light);
    twoWay(light, south);
    twoWay(junction, side);
    graph.setDemand([
        { from: west.id, to: east.id, vehPerHour: 350 },
        { from: east.id, to: west.id, vehPerHour: 350 },
        { from: north.id, to: south.id, vehPerHour: 150 },
        { from: south.id, to: north.id, vehPerHour: 100 },
        { from: side.id, to: east.id, vehPerHour: 60 },
        { from: side.id, to: west.id, vehPerHour: 40 },
        { from: west.id, to: side.id, vehPerHour: 60 },
    ]);
    return { graph, west, east, light, junction, north, south, side };
}

/** Hooks that run every simulation in-line, with a fake clock that never runs out. */
export function inlineHooks(): CalibrationHooks & { requests: RunRequest[] } {
    const requests: RunRequest[] = [];
    let clock = 0;
    return {
        requests,
        evaluate: (batch: RunRequest[]): Promise<RunResult[]> => {
            requests.push(...batch);
            return Promise.resolve(batch.map((r) => runSimulation(r)));
        },
        now: () => (clock += 1),
    };
}
