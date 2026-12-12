/**
 * CORE-18: why does a side road pass fewer cars than gap acceptance theory?
 *
 * Headless. It runs the real simulation code on the T-junction example set to no control, with
 * the set-up of docs/user/40-learning-traffic-engineering.md, exercise 7: main road east to main
 * road west at `q` veh/h, side road to main road west at 600 veh/h, a 5 minute warm-up and a 30
 * minute measured run, seeds 1 to 10. It then repeats the runs with ONE change to the give-way
 * decision at a time. The changes are made here, on a copy of `PhysicsEngine.giveWayDistance`
 * that is put in place at run time. Nothing in `src/` is edited.
 *
 * Run it from the repository root with `node scripts/core18-gap-acceptance.mjs` (about 2 minutes in full; `--quick` is
 * 3 seeds and two flows). Output is markdown tables. See docs/review/core-18-gap-acceptance.md.
 */
import { readFileSync } from 'node:fs';
import { Graph, PhysicsEngine, Simulation, Vehicle } from '../src/sim';
import { equilibriumSpeedForGap } from '../src/sim/idm';
import { arrivalTimeUnderLimit, canEnter, gatherConflicting } from '../src/sim/junctions';
import type { Junction, JunctionTable, Movement, ScanContext } from '../src/sim/junctions';
import { DEFAULT_PARAMS } from '../src/sim/params';
import { createRng } from '../src/sim/rng';

// ---------------------------------------------------------------------------------------------
// The variants: one change each
// ---------------------------------------------------------------------------------------------

interface Variant {
    name: string;
    what: string;
    /** Added to the critical gap the decision asks for (s). */
    tcDelta?: number;
    /** The asking car's own time to the line is taken as 0 (no start-up, no creep). */
    ownLagZero?: boolean;
    /** The asking car's own time to the line counts from where it rests, 2 m short, as before CORE-16. */
    ownLagFull?: boolean;
    /** A follower in the same gap needs a full critical gap, not the follow-up time. */
    followFullGap?: boolean;
    /** The critical gap shrinks by 0.1 s for every second the car has waited, down to 2 s less. */
    impatience?: boolean;
    /** A main road car is taken to arrive at its present speed, not as fast as it could. */
    mainConstSpeed?: boolean;
    /** The main stream is injected as exact Poisson arrivals (as tests/sim/physics.test.ts does). */
    poissonMain?: boolean;
    /** Side road cars accelerate at this rate (m/s squared) instead of the car's 1.5. */
    sideAccel?: number;
    /** Replaces the start-up reaction time (s) that a stopped car adds to its own time to the line. */
    startReaction?: number;
}

const VARIANTS: Variant[] = [
    { name: 'unpatched', what: 'The real code, no patch (to prove the copy changes nothing).' },
    { name: 'baseline', what: 'The patched copy with no change.' },
    {
        name: 'own-lag-0',
        what: 'Own start-up and creep not charged to the gap (pure headway at the line).',
        ownLagZero: true,
    },
    {
        name: 'own-lag-full',
        what: 'Own time from rest counted from 2 m short of the line (pre-CORE-16).',
        ownLagFull: true,
    },
    { name: 'follower-full-tc', what: 'Follower needs a full critical gap.', followFullGap: true },
    {
        name: 'impatience',
        what: 'tc shrinks 0.1 s per second waited, to 2 s less.',
        impatience: true,
    },
    {
        name: 'main-const-speed',
        what: 'Main road car arrival taken at its present speed, not at best.',
        mainConstSpeed: true,
    },
    {
        name: 'poisson-main',
        what: 'Main stream is exact Poisson, injected on the road.',
        poissonMain: true,
    },
    { name: 'tc-0.5', what: 'Decision asks tc - 0.5 s.', tcDelta: -0.5 },
    { name: 'tc-1.0', what: 'Decision asks tc - 1.0 s.', tcDelta: -1.0 },
    { name: 'tc-1.5', what: 'Decision asks tc - 1.5 s.', tcDelta: -1.5 },
    { name: 'tc-1.8', what: 'Decision asks tc - 1.8 s.', tcDelta: -1.8 },
    { name: 'tc-2.4', what: 'Decision asks tc - 2.4 s.', tcDelta: -2.4 },
    { name: 'tc-2.6', what: 'Decision asks tc - 2.6 s.', tcDelta: -2.6 },
    { name: 'tc-3.0', what: 'Decision asks tc - 3.0 s.', tcDelta: -3.0 },
    { name: 'tc-2.2', what: 'Decision asks tc - 2.2 s.', tcDelta: -2.2 },
    { name: 'accel-2.0', what: 'Side road cars accelerate at 2.0 m/s2 (car: 1.5).', sideAccel: 2 },
    { name: 'accel-3.0', what: 'Side road cars accelerate at 3.0 m/s2.', sideAccel: 3 },
    {
        name: 'accel-2.5+tc-1.0',
        what: 'Side cars at 2.5 m/s2 and tc - 1.0 s.',
        sideAccel: 2.5,
        tcDelta: -1,
    },
    {
        name: 'tc+1.0',
        what: 'Decision asks tc + 1.0 s (control, the other direction).',
        tcDelta: 1.0,
    },
    {
        name: 'poisson+tc-1.8',
        what: 'Exact Poisson main stream and tc - 1.8 s.',
        poissonMain: true,
        tcDelta: -1.8,
    },
];

let current: Variant = VARIANTS[1];

// ---------------------------------------------------------------------------------------------
// A copy of PhysicsEngine.giveWayDistance (src/sim/physics.ts), with the variant's change
// ---------------------------------------------------------------------------------------------

interface Internals {
    nowMs: number;
    behaviour: { startReactionTime: number };
    junctions: JunctionTable;
    platoons: Map<string, { first: number; last: number; count: number }>;
    scanContext: ScanContext;
    vehicles: Vehicle[];
    platoonKey(movementId: string, lane: number): string;
    lineSpeed(v: Vehicle): number;
    getEdgeLength(edge: Vehicle['edge']): number;
    allWayStopDistance(
        v: Vehicle,
        d: number,
        movement: Movement,
        junction: Junction
    ): number | null;
    stopLineDistance(v: Vehicle, d: number): number | null;
}

const waitStart = new Map<number, number>();

function patchedGiveWay(
    this: Internals,
    v: Vehicle,
    distanceToLine: number,
    lightFree: boolean
): number | null {
    if (v.committed || v.ahead !== null) return null;
    const nextId = v.route[v.routeIndex + 1];
    if (nextId === undefined) return null;
    const movement = this.junctions.lookup.get(v.edge.id)?.get(nextId);
    if (!movement) return null;
    const junction = this.junctions.junctions.get(movement.nodeId);
    if (!junction) return null;
    if (junction.control === 'allWayStop') {
        return this.allWayStopDistance(v, distanceToLine, movement, junction);
    }
    if (junction.control === 'signal' && (!lightFree || movement.rank === 1)) return null;
    if (movement.sign === 'stop') {
        const held = this.stopLineDistance(v, distanceToLine);
        if (held !== null) return held;
    }
    const { decisionMargin, commitDistance } = DEFAULT_PARAMS.junction;
    const stopping = (v.speed * v.speed) / (2 * v.b);
    if (distanceToLine > stopping + decisionMargin) return null;

    const reaction = current.startReaction ?? this.behaviour.startReactionTime;
    const lineSpeed = this.lineSpeed(v);
    const stopped = v.speed < DEFAULT_PARAMS.stoppedSpeed;
    let timeToLine: number;
    if (stopped) {
        if (current.ownLagZero) timeToLine = 0;
        else {
            const d = current.ownLagFull ? distanceToLine : Math.max(0, distanceToLine - v.s0);
            timeToLine = arrivalTimeUnderLimit(d, 0, v.v0, v.a, v.b, lineSpeed) + reaction;
        }
    } else {
        timeToLine = arrivalTimeUnderLimit(distanceToLine, v.speed, v.v0, v.a, v.b, lineSpeed);
    }
    const now = this.nowMs / 1000;
    const arrival = now + timeToLine;
    const run = this.platoons.get(this.platoonKey(movement.id, v.lane));
    const following = run !== undefined && arrival - run.last < movement.followUp + 1;

    let tcShift = current.tcDelta ?? 0;
    if (current.impatience) {
        if (!waitStart.has(v.id)) waitStart.set(v.id, now);
        tcShift -= Math.min(2, 0.1 * (now - (waitStart.get(v.id) ?? now)));
    }
    const asked: Movement =
        tcShift === 0 ? movement : { ...movement, criticalGap: movement.criticalGap + tcShift };

    let others = gatherConflicting(v, movement, junction, this.scanContext);
    if (current.mainConstSpeed) {
        others = others.map((o) => {
            if (o.inZone) return o;
            const w = this.vehicles.find((x) => x.id === o.id);
            if (!w) return o;
            const d = this.getEdgeLength(w.edge) - w.progress;
            return { ...o, timeToLine: Math.max(0, d) / Math.max(w.speed, 0.5) };
        });
    }
    const verdict = canEnter(
        asked,
        {
            vehicleId: v.id,
            timeToLine,
            platoon: following && !current.followFullGap ? (run?.count ?? 0) : 0,
            sinceFirst: following && run ? arrival - run.first : 0,
        },
        others,
        junction.byId
    );
    if (!verdict.allowed) return distanceToLine;
    const atLine = stopped && distanceToLine <= v.s0 + 1;
    if (stopping > distanceToLine || distanceToLine <= commitDistance || atLine) {
        v.committed = true;
    }
    return null;
}

const proto = PhysicsEngine.prototype as unknown as {
    giveWayDistance: (...args: never[]) => number | null;
};
const original = proto.giveWayDistance;
proto.giveWayDistance = function (this: Internals, ...args: never[]) {
    if (current.name === 'unpatched') return original.apply(this, args);
    return (patchedGiveWay as (this: Internals, ...a: never[]) => number | null).apply(this, args);
};

// ---------------------------------------------------------------------------------------------
// One run
// ---------------------------------------------------------------------------------------------

const WARMUP = 300;
const MEASURED = 1800;
const TC = DEFAULT_PARAMS.gap.minorLeft.criticalGap;
const TF = DEFAULT_PARAMS.gap.minorLeft.followUp;

function hcm(q: number, tc: number, tf: number): number {
    return (q * Math.exp((-q * tc) / 3600)) / (1 - Math.exp((-q * tf) / 3600));
}

function loadGraph(mainFlow: number, sideDemand: number, injected: boolean): Graph {
    const d = JSON.parse(readFileSync('public/examples/t-junction.json', 'utf8')) as {
        nodes: { id: string; type: string }[];
        demand: { from: string; to: string; vehPerHour: number }[];
    };
    for (const n of d.nodes) if (n.id === 'node_0') n.type = 'none';
    d.demand = [{ from: 'node_3', to: 'node_1', vehPerHour: sideDemand }];
    if (!injected) d.demand.push({ from: 'node_2', to: 'node_1', vehPerHour: mainFlow });
    const g = new Graph();
    g.fromJSON(JSON.stringify(d));
    return g;
}

interface RunOut {
    side: number;
    main: number;
    /** Side cars the HCM rule would pass on the main gaps this run actually offered. */
    offered: number;
    leadLags: number[];
    usedGaps: number[];
    headways: number[];
    /** s between successive main cars after the warm-up. */
    mainHeadways: number[];
    /** s, mean delay of the main road approach after the warm-up. */
    mainDelay: number;
    /** Share of main cars that braked harder than 3 m/s squared at some point after the warm-up. */
    hardBraking: number;
    /** m/s squared, the hardest braking by any main car. */
    hardest: number;
}

function runOnce(mainFlow: number, sideDemand: number, seed: number): RunOut {
    waitStart.clear();
    const graph = loadGraph(mainFlow, sideDemand, current.poissonMain === true);
    const sim = new Simulation(graph, { seed, warmupSeconds: WARMUP, durationSeconds: MEASURED });
    sim.init();
    const sps = sim.clock.stepsPerSecond;
    const total = (WARMUP + MEASURED) * sps;
    const seen = new Map<number, string>();
    const sideT: number[] = [];
    const mainT: number[] = [];
    const hard = new Set<number>();
    const mainIds = new Set<number>();
    let hardest = 0;
    const rng = createRng(seed * 7919);
    let nextArrival = rng.exponential(mainFlow / 3600);
    const entry = graph.edges.get('edge_2');
    for (let i = 0; i < total; i++) {
        if (current.poissonMain && entry && sim.clock.now >= nextArrival) {
            const last = sim.physics.occupancy.get(entry.id)?.[0]?.last ?? null;
            const gap = last === null ? Infinity : last.progress - last.length;
            if (gap >= 12) {
                const v = new Vehicle(entry, sim.clock.nowMs);
                v.route = ['edge_2', 'edge_1'];
                v.speed = Math.min(v.v0, equilibriumSpeedForGap(gap, v));
                sim.physics.addVehicle(v);
                nextArrival += rng.exponential(mainFlow / 3600);
            }
        }
        sim.step();
        for (const v of sim.physics.vehicles) {
            if (v.route[0] === 'edge_2' && sim.clock.now >= WARMUP) {
                mainIds.add(v.id);
                hardest = Math.min(hardest, v.acceleration);
                if (v.acceleration < -3) hard.add(v.id);
            }
            if (current.sideAccel && v.route[0] === 'edge_4') v.a = current.sideAccel;
            const before = seen.get(v.id);
            if (before !== v.edge.id) {
                if (before === 'edge_4' && v.edge.id === 'edge_1') sideT.push(sim.clock.now);
                if (before === 'edge_2' && v.edge.id === 'edge_1') mainT.push(sim.clock.now);
                seen.set(v.id, v.edge.id);
            }
        }
    }
    const inWin = (t: number) => t >= WARMUP;
    const s = sideT.filter(inWin);
    const m = mainT.filter(inWin);
    // The gaps between main cars, and the side cars that used each.
    let offered = 0;
    const leadLags: number[] = [];
    const usedGaps: number[] = [];
    const headways: number[] = [];
    let j = 0;
    for (let k = 0; k + 1 < m.length; k++) {
        const g = m[k + 1] - m[k];
        if (g >= TC) offered += 1 + Math.floor((g - TC) / TF);
        const inGap: number[] = [];
        while (j < s.length && s[j] < m[k + 1]) {
            if (s[j] >= m[k]) inGap.push(s[j]);
            j++;
        }
        if (inGap.length > 0) {
            leadLags.push(inGap[0] - m[k]);
            usedGaps.push(g);
            for (let h = 1; h < inGap.length; h++) headways.push(inGap[h] - inGap[h - 1]);
        }
    }
    return {
        side: (s.length * 3600) / MEASURED,
        main: (m.length * 3600) / MEASURED,
        offered: (offered * 3600) / MEASURED,
        leadLags,
        usedGaps,
        headways,
        mainHeadways: m.slice(1).map((t, i) => t - m[i]),
        mainDelay: sim.getMetrics().approaches.find((a) => a.edgeId === 'edge_2')?.meanDelay ?? NaN,
        hardBraking: hard.size / Math.max(1, mainIds.size),
        hardest: -hardest,
    };
}

// ---------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : undefined;
};
const quick = process.argv.includes('--quick');
const RUNS = Number(arg('--runs') ?? (quick ? 3 : 10));
const FLOWS = quick ? [400, 800] : [200, 400, 600, 800];
const only = arg('--only')?.split(',');
const SATURATED = 1800;

/** The tc that makes the HCM form give `target` for the main flow `q`, with the model's tf. */
function effectiveTc(q: number, target: number): number {
    let lo = 0;
    let hi = 20;
    for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2;
        if (hcm(q, mid, TF) > target) lo = mid;
        else hi = mid;
    }
    return (lo + hi) / 2;
}

function describeJunction(): void {
    const g = loadGraph(400, 600, false);
    const sim = new Simulation(g, { seed: 1 });
    sim.init();
    sim.step();
    const t = (sim.physics as unknown as Internals).junctions;
    const j = [...t.junctions.values()][0];
    console.log('Movements at the junction (no control; main road chosen by the model):');
    for (const m of j.movements) {
        console.log(
            `- ${m.id}: ${m.turn}, ${m.cls} (rank ${m.rank}), tc ${m.criticalGap} s, tf ${m.followUp} s, gives way to: ` +
                (m.conflicts.length
                    ? m.conflicts.map((c) => `${c.movementId} (${c.kind})`).join(', ')
                    : 'nothing')
        );
    }
    console.log('');
}

describeJunction();
console.log(
    `Runs per cell: ${RUNS}; warm-up ${WARMUP} s, measured ${MEASURED} s, seeds 1 to ${RUNS}.`
);
console.log(
    `HCM form with tc ${TC} s, tf ${TF} s: ${FLOWS.map((q) => `${q}: ${hcm(q, TC, TF).toFixed(0)}`).join(', ')}`
);
console.log('');

for (const variant of VARIANTS) {
    if (only && !only.includes(variant.name)) continue;
    current = variant;
    const rows: string[] = [];
    for (const q of FLOWS) {
        const at600: RunOut[] = [];
        const sat: RunOut[] = [];
        for (let seed = 1; seed <= RUNS; seed++) {
            at600.push(runOnce(q, 600, seed));
            sat.push(runOnce(q, SATURATED, seed));
        }
        const f = hcm(q, TC, TF);
        const side600 = mean(at600.map((r) => r.side));
        const cap = mean(sat.map((r) => r.side));
        const mainSat = mean(sat.map((r) => r.main));
        const offered = mean(sat.map((r) => r.offered));
        const lead = sat.flatMap((r) => r.leadLags);
        const used = sat.flatMap((r) => r.usedGaps);
        const heads = sat.flatMap((r) => r.headways);
        const mh = sat.flatMap((r) => r.mainHeadways);
        const delay = mean(sat.map((r) => r.mainDelay));
        const hardShare = mean(sat.map((r) => r.hardBraking));
        const hardest = Math.max(...sat.map((r) => r.hardest));
        const mhMean = mean(mh);
        const mhCv = Math.sqrt(mean(mh.map((x) => (x - mhMean) ** 2))) / mhMean;
        const mhShort = mh.filter((x) => x < 1.5).length / mh.length;
        rows.push(
            `| ${q} | ${f.toFixed(0)} | ${side600.toFixed(0)} | ${((100 * side600) / f).toFixed(0)}% | ${cap.toFixed(0)} | ${((100 * cap) / f).toFixed(0)}% | ${mainSat.toFixed(0)} | ${offered.toFixed(0)} | ${effectiveTc(mainSat, cap).toFixed(1)} | ${Math.min(...used).toFixed(1)} | ${mean(lead).toFixed(1)} | ${mean(heads).toFixed(1)} | ${mhCv.toFixed(2)} | ${(100 * mhShort).toFixed(0)}% | ${delay.toFixed(1)} | ${(100 * hardShare).toFixed(1)}% | ${hardest.toFixed(1)} |`
        );
    }
    console.log(`### ${variant.name}: ${variant.what}`);
    console.log('');
    console.log(
        '| main veh/h | formula | side passed (600 asked) | % of formula | capacity (1800 asked) | % of formula | main passed | HCM on the gaps offered | tc effective (s) | shortest gap used (s) | mean lag behind main car before (s) | mean follower headway (s) | main headway spread (Poisson 1.00) | main headways under 1.5 s | main road delay (s) | main cars braking over 3 m/s2 | hardest braking (m/s2) |'
    );
    console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const r of rows) console.log(r);
    console.log('');
}
