/**
 * Headless benchmark of the simulation core (CORE-12). Builds a fixed network in code (a grid
 * with signals and priority junctions, several entry and exit points), loads it with traffic to
 * about 1,500 vehicles in the system, runs 600 simulated seconds with a fixed seed and prints
 * steps per second, vehicles in the system and journeys completed. A digest of the final state
 * is printed too: an optimisation must leave it unchanged.
 *
 * Run `npm run bench` (3 runs, the median is the number to quote) or `npm run bench -- --runs 1`.
 */
import { Graph, Simulation } from '../src/sim';

const SEED = 20261212;
const SECONDS = 600;
const COLS = 4;
const ROWS = 2;
const SPACING = Number(process.env.BENCH_SPACING ?? 700); // metres between neighbouring junctions
const ARM = SPACING; // metres from a boundary junction to its entry and exit point
const ANCHOR = { lat: -34.0012, lng: 18.4732 };
/** Vehicles an hour from each entry point to each exit point it can reach. */
/** BENCH_BENDS=1 puts one bend point (30 m off the straight line) in every road, so the smooth path is timed (UX-15). */
const BENDS = process.env.BENCH_BENDS === '1';
const RATE_PER_PAIR = Number(process.env.BENCH_RATE ?? 330);

function toLatLng(x: number, y: number) {
    const lat = ANCHOR.lat + y / 111_320;
    const lng = ANCHOR.lng + x / (111_320 * Math.cos((ANCHOR.lat * Math.PI) / 180));
    return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

function buildMap(): string {
    const nodes: Record<string, unknown>[] = [];
    const edges: Record<string, unknown>[] = [];
    const node = (name: string, x: number, y: number, type: string) => {
        const id = `node_${nodes.length}`;
        nodes.push({ id, ...toLatLng(x, y), name, type, phaseTimings: {} });
        return id;
    };
    const twoWay = (a: string, b: string, speed: number) => {
        const f = `edge_${edges.length}`;
        const r = `edge_${edges.length + 1}`;
        const bend = (s: string, e: string) => {
            if (!BENDS) return [];
            const p = nodes.find((n) => n.id === s) as { lat: number; lng: number };
            const q = nodes.find((n) => n.id === e) as { lat: number; lng: number };
            // The middle of the road pushed 30 m sideways (the same point both ways).
            const dx = (q.lng - p.lng) * Math.cos((p.lat * Math.PI) / 180) * 111_320;
            const dy = (q.lat - p.lat) * 111_320;
            const len = Math.hypot(dx, dy) || 1;
            const side = s < e ? 1 : -1;
            return [
                {
                    lat: Number(
                        ((p.lat + q.lat) / 2 + (side * 30 * dx) / len / 111_320).toFixed(6)
                    ),
                    lng: Number(
                        (
                            (p.lng + q.lng) / 2 -
                            (side * 30 * dy) / len / (111_320 * Math.cos((p.lat * Math.PI) / 180))
                        ).toFixed(6)
                    ),
                },
            ];
        };
        const mk = (id: string, s: string, e: string, paired: string) => ({
            id,
            startNodeId: s,
            endNodeId: e,
            speedLimit: speed,
            controlPoints: bend(s, e),
            pairedEdgeId: paired,
        });
        edges.push(mk(f, a, b, r), mk(r, b, a, f));
    };

    // Two signalised junctions; the other six are priority junctions.
    const signalised = new Set(['1,0', '2,1']);
    const grid: string[][] = [];
    for (let i = 0; i < COLS; i++) {
        grid.push([]);
        for (let j = 0; j < ROWS; j++) {
            grid[i].push(
                node(
                    `J${i}${j}`,
                    i * SPACING,
                    j * SPACING,
                    signalised.has(`${i},${j}`) ? 'traffic_light' : 'none'
                )
            );
        }
    }
    for (let i = 0; i < COLS; i++) {
        for (let j = 0; j < ROWS; j++) {
            if (i + 1 < COLS) twoWay(grid[i][j], grid[i + 1][j], j === 1 ? 60 : 50);
            if (j + 1 < ROWS) twoWay(grid[i][j], grid[i][j + 1], 50);
        }
    }
    // Entry and exit points: an arm off every boundary junction except the corners at the back.
    const ends: string[] = [];
    const arm = (at: string, x: number, y: number, dx: number, dy: number) => {
        const end = node(`Arm ${ends.length}`, x + dx * ARM, y + dy * ARM, 'inflow_outflow');
        twoWay(end, at, 60);
        ends.push(end);
    };
    for (let j = 0; j < ROWS; j++) {
        arm(grid[0][j], 0, j * SPACING, -1, 0);
        arm(grid[COLS - 1][j], (COLS - 1) * SPACING, j * SPACING, 1, 0);
    }
    for (let i = 1; i < COLS - 1; i++) {
        arm(grid[i][0], i * SPACING, 0, 0, -1);
        arm(grid[i][ROWS - 1], i * SPACING, (ROWS - 1) * SPACING, 0, 1);
    }
    const demand = [];
    for (const from of ends)
        for (const to of ends)
            if (from !== to) demand.push({ from, to, vehPerHour: RATE_PER_PAIR });
    return JSON.stringify({
        version: 6,
        nodes,
        edges,
        nodeCounter: nodes.length,
        edgeCounter: edges.length,
        run: { seed: SEED },
        demand,
    });
}

interface Result {
    stepsPerSecond: number;
    seconds: number;
    meanInSystem: number;
    finalInSystem: number;
    completed: number;
    digest: string;
}

function runOnce(text: string): Result {
    const graph = new Graph();
    graph.fromJSON(text);
    const sim = new Simulation(graph, { seed: SEED, warmupSeconds: 0, durationSeconds: SECONDS });
    sim.init();
    const steps = SECONDS * sim.clock.stepsPerSecond;
    let inSystem = 0;
    let samples = 0;
    const start = process.hrtime.bigint();
    for (let i = 0; i < steps; i++) {
        sim.step();
        if (i % sim.clock.stepsPerSecond === 0) {
            inSystem += sim.physics.vehicles.length;
            samples++;
        }
    }
    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    // FNV-1a over the final state, rounded the way the golden test rounds.
    let h = 0x811c9dc5;
    const mix = (s: string) => {
        for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 0x01000193) >>> 0;
    };
    for (const v of sim.physics.vehicles)
        mix(`${v.id}|${v.edge.id}|${v.progress}|${v.speed}|${v.acceleration};`);
    const m = sim.getMetrics();
    mix(JSON.stringify(m));
    return {
        stepsPerSecond: steps / seconds,
        seconds,
        meanInSystem: inSystem / samples,
        finalInSystem: sim.physics.vehicles.length,
        completed: sim.physics.completedJourneys,
        digest: h.toString(16).padStart(8, '0'),
    };
}

const argIndex = process.argv.indexOf('--runs');
const runs = argIndex >= 0 ? Number(process.argv[argIndex + 1]) : 3;
const text = buildMap();
const g = new Graph();
g.fromJSON(text);
console.log(
    `Network: ${g.nodes.size} nodes, ${g.edges.size} roads, ${JSON.parse(text).demand.length} trips; ${SECONDS} s, seed ${SEED}`
);
const results: Result[] = [];
for (let r = 0; r < runs; r++) {
    const res = runOnce(text);
    results.push(res);
    console.log(
        `run ${r + 1}: ${res.stepsPerSecond.toFixed(0)} steps/s (${res.seconds.toFixed(2)} s wall), ` +
            `vehicles in system mean ${res.meanInSystem.toFixed(0)} final ${res.finalInSystem}, ` +
            `journeys completed ${res.completed}, digest ${res.digest}`
    );
}
const sorted = [...results].sort((a, b) => a.stepsPerSecond - b.stepsPerSecond);
const median = sorted[Math.floor(sorted.length / 2)];
console.log(
    `median: ${median.stepsPerSecond.toFixed(0)} steps/s; digests ${
        new Set(results.map((x) => x.digest)).size === 1 ? 'identical' : 'DIFFER'
    }`
);
