import { readFileSync } from 'node:fs';
import { runSimulation } from '../src/sim';
import type { RunResult } from '../src/sim';

const projectText = readFileSync('examples/hospital-bend.json', 'utf8');
const args = process.argv.slice(2);
const mode = args[0] ?? 'probe';

function scaled(text: string, factor: number): string {
    const g = JSON.parse(text) as { demand: { vehPerHour: number }[] };
    for (const d of g.demand) d.vehPerHour = Math.round(d.vehPerHour * factor);
    return JSON.stringify(g);
}

function show(label: string, r: RunResult): void {
    const w = r.metrics.window;
    console.log(
        `${label}: gen ${w.generated} entered ${w.entered} done ${w.completed} thr ${w.throughputPerHour?.toFixed(0)} ` +
            `ttNet ${w.meanTravelTimeInNetwork?.toFixed(1)} tt ${w.meanTravelTime?.toFixed(1)} spd ${((w.meanSpeed ?? 0) * 3.6).toFixed(0)}km/h ` +
            `delay ${w.meanDelay?.toFixed(1)} inNet ${r.metrics.totals.inNetwork} waiting ${r.metrics.totals.waitingToEnter} ` +
            `queueNow ${r.metrics.queueNow} gridlock ${r.metrics.gridlocked} lc ${w.laneChangesPerVehicle?.toFixed(2)}`
    );
}

if (mode === 'probe') {
    for (const f of [0.05, 0.5, 0.8, 1, 1.3]) {
        const t0 = Date.now();
        const r = runSimulation({
            projectText: scaled(projectText, f),
            scenarioId: null,
            seed: 1,
            warmupSeconds: 300,
            durationSeconds: 900,
        });
        show(`x${f}`, r);
        console.log(
            `   ${((Date.now() - t0) / 1000).toFixed(1)} s; problems ${r.demandProblems.length}`
        );
        for (const e of r.metrics.exits) console.log('   exit', e.name, e.perHour?.toFixed(0));
        for (const a of r.metrics.approaches)
            console.log(
                '   app',
                a.label,
                'q',
                a.meanQueue?.toFixed(1),
                'max',
                a.maxQueue,
                'delay',
                a.meanDelay?.toFixed(1)
            );
    }
}

if (mode === 'diag') {
    const only = (entries: string[], total: number): string => {
        const g = JSON.parse(projectText) as {
            demand: { from: string; to: string; vehPerHour: number }[];
        };
        const keep = g.demand.filter((d) => entries.includes(d.from));
        const sum = keep.reduce((s, d) => s + d.vehPerHour, 0);
        for (const d of g.demand)
            d.vehPerHour = entries.includes(d.from) ? Math.round((d.vehPerHour / sum) * total) : 0;
        return JSON.stringify(g);
    };
    const cases: [string, string[], number][] = [
        ['N2 only', ['node_66'], 2000],
        ['N2 only', ['node_66'], 3000],
        ['N2 only', ['node_66'], 4500],
        ['M3 only', ['node_61'], 1500],
        ['M3 only', ['node_61'], 3000],
        ['M3 only', ['node_61'], 4500],
        ['ramp only', ['node_67'], 1500],
        ['N2+M3 3000', ['node_66', 'node_61'], 3000],
        ['N2+M3 4000', ['node_66', 'node_61'], 4000],
        ['N2+M3 5000', ['node_66', 'node_61'], 5000],
        ['N2+M3 6500', ['node_66', 'node_61'], 6500],
    ];
    for (const [label, entries, total] of cases) {
        const r = runSimulation({
            projectText: only(entries, total),
            scenarioId: null,
            seed: 1,
            warmupSeconds: 300,
            durationSeconds: 900,
        });
        show(`${label} ${total}`, r);
    }
}

import { buildRunGraph, cachedEdgeLength, Graph, Simulation, summarise } from '../src/sim';

type Trip = { from: string; to: string; vehPerHour: number; mix?: Record<string, number> };
function withTrips(text: string, make: (trips: Trip[]) => Trip[]): string {
    const g = JSON.parse(text) as { demand: Trip[] };
    g.demand = make(g.demand);
    return JSON.stringify(g);
}
const fmt = (s: ReturnType<typeof summarise>, d = 0): string =>
    s ? `${s.mean.toFixed(d)} (${s.low.toFixed(d)} to ${s.high.toFixed(d)})` : 'n/a';
const SEEDS = Array.from({ length: Number(args[1] ?? 10) }, (_, i) => i + 1);

if (mode === 'validate') {
    const g = new Graph();
    g.fromJSON(projectText);
    const len = (ids: string[]): number =>
        ids.reduce((s, id) => s + cachedEdgeLength(g.edges.get(id)!), 0);
    const n2 = ['edge_50', 'edge_13', 'edge_39', 'edge_49', 'edge_53', 'edge_51'];
    const m3 = ['edge_44', 'edge_13', 'edge_39', 'edge_49', 'edge_53', 'edge_17', 'edge_33'];
    for (const [name, ids] of [
        ['N2 to Foreshore', n2],
        ['M3 to Gardens', m3],
    ] as [string, string[]][]) {
        const L = len(ids);
        console.log(
            `${name}: ${L.toFixed(0)} m, at 80 km/h ${(L / (80 / 3.6)).toFixed(1)} s, roads ${ids.map((i) => `${i}:${cachedEdgeLength(g.edges.get(i)!).toFixed(0)}`).join(' ')}`
        );
    }
    // Free flow: one trip, very light, cars only and then the default mix.
    for (const [label, from, to, mixed] of [
        ['N2 to Foreshore, cars', 'node_66', 'node_1', false],
        ['N2 to Foreshore, mix', 'node_66', 'node_1', true],
        ['M3 to Gardens, cars', 'node_61', 'node_47', false],
        ['M3 to Gardens, mix', 'node_61', 'node_47', true],
    ] as [string, string, string, boolean][]) {
        const times: number[] = [];
        const lc: number[] = [];
        for (const seed of SEEDS) {
            const text = withTrips(projectText, (trips) => {
                const base = trips.find((t) => t.from === from && t.to === to)!;
                return [{ from, to, vehPerHour: 120, ...(mixed ? { mix: base.mix } : {}) }];
            });
            const r = runSimulation({
                projectText: text,
                scenarioId: null,
                seed,
                warmupSeconds: 120,
                durationSeconds: 1800,
            });
            times.push(r.metrics.window.meanTravelTimeInNetwork ?? NaN);
            lc.push(r.metrics.window.laneChangesPerVehicle ?? 0);
        }
        console.log(
            `free flow ${label}: ${fmt(summarise(times), 1)} s; lane changes per car ${fmt(summarise(lc), 2)}`
        );
    }
}

if (mode === 'sweep') {
    // Throughput and who gets through the merge, by total demand.
    for (const total of [2000, 3000, 4000, 5000, 6000, 7000]) {
        const thr: number[] = [];
        const n2: number[] = [];
        const m3: number[] = [];
        const ramp: number[] = [];
        const wait: number[] = [];
        const tt: number[] = [];
        for (const seed of SEEDS) {
            const r = runSimulation({
                projectText: scaled(projectText, total / 7000),
                scenarioId: null,
                seed,
                warmupSeconds: 300,
                durationSeconds: 1800,
            });
            const w = r.metrics.window;
            thr.push(w.throughputPerHour ?? 0);
            const served = (e: string): number =>
                ((r.metrics.approaches.find((a) => a.edgeId === e)?.served ?? 0) * 3600) /
                w.seconds;
            n2.push(served('edge_50'));
            m3.push(served('edge_44'));
            ramp.push(served('edge_65'));
            wait.push(r.metrics.totals.waitingToEnter);
            tt.push(w.meanTravelTime ?? NaN);
        }
        const d = (f: number): number => Math.round(7000 * f * (total / 7000));
        console.log(
            `demand ${total} (N2 ${d(0.55)}, M3 ${d(0.4)}, ramp ${d(0.05)}): done/h ${fmt(summarise(thr))}; N2 line ${fmt(summarise(n2))}; M3 line ${fmt(summarise(m3))}; ramp line ${fmt(summarise(ramp))}; waiting at end ${fmt(summarise(wait))}; total journey ${fmt(summarise(tt), 0)} s`
        );
    }
}

if (mode === 'merge') {
    // Both roads at given flows (veh/h), no ramp, split 40:60 to the exits. Who gets through?
    const cases: [number, number][] = [
        [500, 500],
        [1000, 500],
        [1000, 1000],
        [1500, 1000],
        [2000, 500],
        [500, 2000],
        [3000, 0],
        [0, 3000],
        [6000, 0],
        [0, 6000],
    ];
    for (const [n2, m3] of cases) {
        const served2: number[] = [];
        const served3: number[] = [];
        const delay3: number[] = [];
        const q3: number[] = [];
        const wait3: number[] = [];
        for (const seed of SEEDS) {
            const text = withTrips(projectText, (trips) =>
                trips.map((t) => ({
                    ...t,
                    vehPerHour:
                        t.from === 'node_66'
                            ? t.to === 'node_1'
                                ? n2 * 0.6
                                : n2 * 0.4
                            : t.from === 'node_61'
                              ? t.to === 'node_1'
                                  ? m3 * 0.6
                                  : m3 * 0.4
                              : 0,
                }))
            );
            const r = runSimulation({
                projectText: text,
                scenarioId: null,
                seed,
                warmupSeconds: 300,
                durationSeconds: 1800,
            });
            const sec = r.metrics.window.seconds;
            const a = (e: string) => r.metrics.approaches.find((x) => x.edgeId === e);
            served2.push(((a('edge_50')?.served ?? 0) * 3600) / sec);
            served3.push(((a('edge_44')?.served ?? 0) * 3600) / sec);
            delay3.push(a('edge_44')?.meanDelay ?? 0);
            q3.push(a('edge_44')?.meanQueue ?? 0);
            wait3.push(r.metrics.waitingByNode.find((w) => w.nodeId === 'node_61')?.waiting ?? 0);
        }
        console.log(
            `N2 ${n2} + M3 ${m3}: N2 served ${fmt(summarise(served2))}; M3 served ${fmt(summarise(served3))}; M3 delay ${fmt(summarise(delay3), 0)} s; M3 queue ${fmt(summarise(q3), 1)}; M3 waiting to enter at end ${fmt(summarise(wait3))}`
        );
    }
}

if (mode === 'queue') {
    // The base peak (7,000 veh/h): queues on each approach and in the entry queues.
    const rows: Record<string, number[]> = {};
    const push = (k: string, v: number): void => void (rows[k] ??= []).push(v);
    for (const seed of SEEDS) {
        const r = runSimulation({
            projectText,
            scenarioId: null,
            seed,
            warmupSeconds: 300,
            durationSeconds: 1800,
        });
        for (const a of r.metrics.approaches) {
            push(`${a.edgeId} ${a.label} queue`, a.meanQueue ?? 0);
            push(`${a.edgeId} max queue`, a.maxQueue);
        }
        for (const w of r.metrics.waitingByNode) push(`waiting at ${w.name}`, w.waiting);
        push('gridlocked', r.metrics.gridlocked ? 1 : 0);
        push('lane changes per car', r.metrics.window.laneChangesPerVehicle ?? 0);
        push('mean speed km/h', (r.metrics.window.meanSpeed ?? 0) * 3.6);
    }
    for (const [k, v] of Object.entries(rows)) console.log(`${k}: ${fmt(summarise(v), 1)}`);
}

if (mode === 'scenarios') {
    // ADV-08's two scenarios against the base, the same seeds each (paired), 30 minutes after a
    // 5 minute warm-up, as their stored run settings say.
    const ids: (string | null)[] = [null, 'scenario_1', 'scenario_2'];
    const rows = new Map<string, Record<string, number[]>>();
    for (const id of ids) {
        const row: Record<string, number[]> = {};
        const push = (k: string, v: number): void => void (row[k] ??= []).push(v);
        for (const seed of SEEDS) {
            const r = runSimulation({
                projectText,
                scenarioId: id,
                seed,
                warmupSeconds: 300,
                durationSeconds: 1800,
            });
            const w = r.metrics.window;
            const served = (e: string): number =>
                ((r.metrics.approaches.find((a) => a.edgeId === e)?.served ?? 0) * 3600) /
                w.seconds;
            push('done/h', w.throughputPerHour ?? 0);
            push('N2 line/h', served('edge_50'));
            push('M3 line/h', served('edge_44'));
            push('ramp line/h', served('edge_65'));
            push('journey s', w.meanTravelTime ?? NaN);
            push('delay s', w.meanDelay ?? NaN);
            push('waiting at end', r.metrics.totals.waitingToEnter);
            push('gridlocked', r.metrics.gridlocked ? 1 : 0);
        }
        rows.set(id ?? 'base', row);
    }
    const base = rows.get('base')!;
    for (const [name, row] of rows) {
        console.log(`== ${name}`);
        for (const [k, v] of Object.entries(row)) {
            const diff =
                name === 'base'
                    ? ''
                    : `; minus base ${fmt(summarise(v.map((x, i) => x - base[k]![i]!)), 1)}`;
            console.log(`  ${k}: ${fmt(summarise(v), 1)}${diff}`);
        }
    }
}

if (mode === 'trace') {
    // ADV-11: why the lane closure costs no throughput. `trace [seeds] [measured seconds]`. Counts
    // each vehicle at the merge line and again at its exit, and the vehicles standing between them.
    const seconds = Number(args[2] ?? 1800);
    const BEND = ['edge_13', 'edge_39', 'edge_49', 'edge_53'];
    const ENTRY: Record<string, string> = { edge_50: 'N2', edge_44: 'M3', edge_65: 'ramp' };
    const FIRST: Record<string, string> = { edge_50: 'N2', edge_44: 'M3', edge_59: 'ramp' };
    const held = (n2: number, m3: number): string =>
        withTrips(projectText, (trips) =>
            trips.map((t) => {
                const of = t.from === 'node_66' ? n2 / 3850 : t.from === 'node_61' ? m3 / 2800 : 1;
                return { ...t, vehPerHour: Math.round(t.vehPerHour * of) };
            })
        );
    const withLanes = (lanes: Record<string, number>): string => {
        const g = JSON.parse(projectText) as {
            edges: { id: string; laneCount?: number; laneArrows?: unknown[] }[];
        };
        for (const e of g.edges) {
            const n = lanes[e.id];
            if (n === undefined) continue;
            e.laneCount = n;
            if (e.laneArrows) e.laneArrows = e.laneArrows.slice(0, n);
        }
        return JSON.stringify(g);
    };
    const cases: [string, string, string | null][] = [
        ['base', projectText, null],
        ['one lane fewer', projectText, 'scenario_2'],
        ['all lanes, N2 held to 2,461', held(2461, 2800), null],
        ['all lanes, N2 held to 2,461 and M3 to 2,112', held(2461, 2112), null],
        ['lane off edge_39 only', withLanes({ edge_39: 3 }), null],
        ['lane off edge_49 and edge_53 only', withLanes({ edge_49: 4, edge_53: 4 }), null],
        ['two lanes off edge_49 and edge_53', withLanes({ edge_49: 3, edge_53: 3 }), null],
        ['two lanes off edge_39', withLanes({ edge_39: 2 }), null],
    ];
    let base: Record<string, number[]> = {};
    for (const [name, text, scenarioId] of cases) {
        const row: Record<string, number[]> = {};
        const profile: Record<string, number[]> = {};
        for (const seed of SEEDS) {
            const graph = buildRunGraph(text, scenarioId);
            const sim = new Simulation(graph, {
                seed,
                warmupSeconds: 300,
                durationSeconds: seconds,
            });
            sim.init();
            const { physics } = sim;
            const { metrics } = physics;
            const n: Record<string, number> = {};
            const count = (k: string): void => void (n[k] = (n[k] ?? 0) + 1);
            const crossed = metrics.onCrossed.bind(metrics);
            metrics.onCrossed = (v, edge, ...rest) => {
                if (ENTRY[edge.id]) count(`${ENTRY[edge.id]} line`);
                crossed(v, edge, ...rest);
            };
            const completed = metrics.onCompleted.bind(metrics);
            metrics.onCompleted = (v, ...rest) => {
                count('done');
                count(`done from ${FIRST[v.route[0]!]}`);
                completed(v, ...rest);
            };
            const inBend = (): number =>
                physics.vehicles.filter((v) => BEND.includes(v.edge.id)).length;
            let before: Record<string, number> = {};
            let atStart: Record<string, number> = {};
            let bendAtStart = 0;
            for (let s = 300; s <= 300 + seconds; s += 300) {
                sim.runFor(300);
                if (s === 300) [atStart, bendAtStart] = [{ ...n }, inBend()];
                const five: Record<string, number> = {
                    'N2 line': ((n['N2 line'] ?? 0) - (before['N2 line'] ?? 0)) * 12,
                    'M3 line': ((n['M3 line'] ?? 0) - (before['M3 line'] ?? 0)) * 12,
                    done: ((n.done ?? 0) - (before.done ?? 0)) * 12,
                    'cars in the bend': inBend(),
                    'waiting to enter': physics.getVehiclesWaitingToEnter(),
                };
                before = { ...n };
                for (const [k, v] of Object.entries(five)) {
                    (profile[k] ??= [])[s / 300 - 1] =
                        (profile[k][s / 300 - 1] ?? 0) + v / SEEDS.length;
                }
            }
            const keys = ['done', 'done from N2', 'done from M3', 'done from ramp'];
            for (const k of [...keys, 'N2 line', 'M3 line', 'ramp line'])
                (row[k] ??= []).push((((n[k] ?? 0) - (atStart[k] ?? 0)) * 3600) / seconds);
            (row['bend filling/h'] ??= []).push(((inBend() - bendAtStart) * 3600) / seconds);
        }
        if (name === 'base') base = row;
        console.log(`== ${name}`);
        for (const [k, v] of Object.entries(row)) {
            const diff = fmt(summarise(v.map((x, i) => x - base[k]![i]!)));
            console.log(
                `  ${k}: ${fmt(summarise(v))}${name === 'base' ? '' : `; minus base ${diff}`}`
            );
        }
        console.log('  each 5 minutes from the start, warm-up first:');
        for (const [k, v] of Object.entries(profile))
            console.log(`    ${k}: ${v.map((x) => x.toFixed(0)).join(' ')}`);
    }
}
