import type { Edge, Graph, Node } from '../../src/sim/graph';
import { Simulation } from '../../src/sim/simulation';
import type { LaneArrow } from '../../src/sim/lanes';
import type { VehicleMix } from '../../src/sim/vehicleTypes';
import type { Vehicle } from '../../src/sim/vehicle';
import { makeGraph, must } from './helpers';

// Maps for the freeway merge and weave tests (ADV-09; design docs/design/merges.md).

const M_LAT = 1 / 111194.93; // degrees of latitude per metre
const M_LNG = M_LAT / Math.cos((34 * Math.PI) / 180); // degrees of longitude per metre at 34 S

/** A position `x` metres east and `y` metres north of the fixtures' base, as a spec offset. */
const at = (x: number, y: number): [number, number] => [x * M_LNG, y * M_LAT];

export interface MergeMap {
    graph: Graph;
    nodes: Node[];
    /** The road in from the south-west (it joins on the kerb side, so it takes the low lanes). */
    kerb: Edge;
    /** The road in from the south (it joins on the centre side). */
    main: Edge;
    /** The road out of the merge. */
    out: Edge;
    /** Spawn points: kerb road, main road; and the exits. */
    kerbStart: Node;
    mainStart: Node;
    exits: Node[];
}

/**
 * Two roads join at `node_2` and run north. The kerb road comes in from the south-west at about
 * 20 degrees, so it is on the left; the main road comes straight from the south.
 *
 * - `outLanes` lanes for `outLength` metres, then `endLanes` lanes for 400 m to an exit (an
 *   acceleration lane when `endLanes` is fewer and `kerbDrop` is set).
 * - `split`: instead of one exit, the road out ends at a split: a left exit to the north-west and
 *   a through exit north, each two lanes; the road out's arrows send lanes `leftLanes` left and the
 *   rest through.
 */
export function mergeMap(opts: {
    kerbLanes: number;
    mainLanes: number;
    outLanes: number;
    marked: boolean;
    outLength?: number;
    endLanes?: number;
    kerbDrop?: boolean;
    split?: { leftLanes: number };
    kmh?: number;
}): MergeMap {
    const kmh = opts.kmh ?? 80;
    const len = opts.outLength ?? 600;
    const approach = 400;
    const nodes: [number, number][] = [
        at(-approach * Math.tan((20 * Math.PI) / 180), -approach), // 0 kerb road start
        at(0, -approach), // 1 main road start
        at(0, 0), // 2 the merge
        at(0, len), // 3 end of the road out
    ];
    const edges: [number, number, number][] = [
        [0, 2, kmh],
        [1, 2, kmh],
        [2, 3, kmh],
    ];
    const types: Record<number, 'inflow_outflow'> = { 0: 'inflow_outflow', 1: 'inflow_outflow' };
    if (opts.split) {
        nodes.push(at(-140, len + 400)); // 4 left exit, a 20 degree diverge
        nodes.push(at(0, len + 400)); // 5 through exit
        edges.push([3, 4, kmh], [3, 5, kmh]);
        types[4] = 'inflow_outflow';
        types[5] = 'inflow_outflow';
    } else {
        nodes.push(at(0, len + 400)); // 4 the exit
        edges.push([3, 4, kmh]);
        types[4] = 'inflow_outflow';
    }
    const made = makeGraph({ nodes, edges, types });
    const [kerb, main, out] = [must(made.edges[0]), must(made.edges[1]), must(made.edges[2])];
    kerb.laneCount = opts.kerbLanes;
    main.laneCount = opts.mainLanes;
    out.laneCount = opts.outLanes;
    if (opts.kerbDrop) out.laneDrop = 'kerb';
    if (opts.marked) must(made.nodes[2]).merge = true;
    const exits: Node[] = [];
    if (opts.split) {
        const [left, through] = [must(made.edges[3]), must(made.edges[4])];
        left.laneCount = 2;
        through.laneCount = 2;
        const arrows: LaneArrow[][] = [];
        for (let lane = 0; lane < out.laneCount; lane++)
            arrows.push(lane < opts.split.leftLanes ? ['left'] : ['through']);
        out.laneArrows = arrows;
        exits.push(must(made.nodes[4]), must(made.nodes[5]));
    } else {
        must(made.edges[3]).laneCount = opts.endLanes ?? opts.outLanes;
        exits.push(must(made.nodes[4]));
    }
    return {
        graph: made.graph,
        nodes: made.nodes,
        kerb,
        main,
        out,
        kerbStart: must(made.nodes[0]),
        mainStart: must(made.nodes[1]),
        exits,
    };
}

export interface FlowResult {
    /** veh/h that finished a trip in the measured window, by the id of the first road of the trip. */
    byRoad: Map<string, number>;
    /** veh/h by trip, `from>to`. */
    byTrip: Map<string, number>;
    total: number;
    sim: Simulation;
}

/**
 * Runs a map with trips (veh/h) and returns the flows that finished in the window after a warm-up.
 * `onStep` runs after every step (for checks such as overlaps).
 */
export function measureFlows(
    map: { graph: Graph },
    trips: { from: Node; to: Node; vehPerHour: number; mix?: VehicleMix }[],
    opts: { seed: number; warmup?: number; seconds?: number; onStep?: (sim: Simulation) => void }
): FlowResult {
    map.graph.setDemand(
        trips.map((t) => ({
            from: t.from.id,
            to: t.to.id,
            vehPerHour: t.vehPerHour,
            ...(t.mix ? { mix: t.mix } : {}),
        }))
    );
    const sim = new Simulation(map.graph, { seed: opts.seed });
    sim.init();
    const warmup = opts.warmup ?? 300;
    const seconds = opts.seconds ?? 900;
    const byRoad = new Map<string, number>();
    const byTrip = new Map<string, number>();
    let counting = false;
    const metrics = sim.physics.metrics;
    const original = metrics.onCompleted.bind(metrics);
    metrics.onCompleted = (v: Vehicle, nodeId: string, now: number) => {
        if (counting) {
            const road = v.route[0] ?? '';
            byRoad.set(road, (byRoad.get(road) ?? 0) + 1);
            const from = map.graph.edges.get(road)?.startNode.id ?? '';
            const key = `${from}>${nodeId}`;
            byTrip.set(key, (byTrip.get(key) ?? 0) + 1);
        }
        original(v, nodeId, now);
    };
    const run = (s: number) => {
        if (opts.onStep) {
            for (let i = 0; i < s * 10; i++) {
                sim.step();
                opts.onStep(sim);
            }
        } else {
            sim.runFor(s);
        }
    };
    run(warmup);
    counting = true;
    run(seconds);
    const scale = 3600 / seconds;
    for (const [k, n] of byRoad) byRoad.set(k, n * scale);
    for (const [k, n] of byTrip) byTrip.set(k, n * scale);
    let total = 0;
    for (const n of byRoad.values()) total += n;
    return { byRoad, byTrip, total, sim };
}
