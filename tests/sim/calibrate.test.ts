import { describe, expect, it } from 'vitest';
import {
    CALIBRATION_SEED_START,
    CalibrationError,
    DEFAULT_BEHAVIOUR,
    Graph,
    applyScenarioJSON,
    calibrateBehaviour,
    calibrationProblem,
    compareMeasures,
    diffAgainstBase,
    evaluateObservations,
    fitDemand,
    geh,
    listChanges,
    measureDischarge,
    parseObservations,
    peakHour,
    probeSpecFor,
    resolveObservations,
    runSimulation,
    sanitiseOverrides,
    summariseSet,
    tripsFromCounts,
    worsenedByFit,
} from '../../src/sim';
import type {
    Behaviour,
    Evaluation,
    GraphJSON,
    Measure,
    MeasureRow,
    RunRequest,
} from '../../src/sim';
import { inlineHooks, makeCalibrationMap } from './calibrationMap';

/*
 * ADV-07: observations, the GEH statistic, the behaviour search, Fit demand and the discharge rate
 * check. The searches use short runs so the file takes seconds, not minutes.
 */

const SLOW = 120_000;

/** Every kind of observation on the two-junction test map (values are placeholders). */
const SITES_CSV = [
    'kind,site,from,to,class,date,start,end,value,set',
    'count,Main and First,West end,Main and Second,,2026-12-01,07:00,08:00,1,fit',
    'count,Main and First,Main and Second,West end,,2026-12-01,07:00,08:00,1,fit',
    'count,Main and First,First north,First south,,2026-12-01,07:00,08:00,1,fit',
    'count,Main and Second,Second south,East end,,2026-12-01,07:00,08:00,1,check',
    'count,Main and Second,Main and First,East end,,2026-12-01,07:00,08:00,1,fit',
    'queue,Main and First,West end,,,2026-12-01,07:00,,1,fit',
    'queue,Main and First,Main and Second,,,2026-12-01,07:00,,1,fit',
    'queue,Main and First,First north,,,2026-12-01,07:00,,1,fit',
    'queue,Main and Second,Second south,,,2026-12-01,07:00,,1,check',
    'travel,Main road eastbound,West end,East end,,2026-12-01,07:00,,60,fit',
    'travel,Main road westbound,East end,West end,,2026-12-01,07:00,,60,fit',
].join('\n');

/** The measures of SITES_CSV on the test map. */
function siteMeasures(graph: Graph): Measure[] {
    const parsed = parseObservations(SITES_CSV);
    expect(parsed.errors).toEqual([]);
    const resolved = resolveObservations(parsed.rows, graph);
    expect(resolved.errors).toEqual([]);
    return resolved.measures;
}

/**
 * Sets each measure's observed value to what the model gives with `behaviour` (and `demand`, when
 * given) on these runs: synthetic observations made by the model itself.
 */
function synthesise(
    graph: Graph,
    measures: Measure[],
    seeds: number[],
    run: { warmupSeconds: number; durationSeconds: number },
    change: (g: Graph) => void
): void {
    const g = new Graph();
    g.fromJSON(graph.toJSON());
    change(g);
    const probes = probeSpecFor(measures, g);
    const results = seeds.map((seed) =>
        runSimulation({ projectText: g.toJSON(), scenarioId: null, seed, ...run, probes })
    );
    const rows = compareMeasures(measures, results);
    for (const m of measures) {
        const row = rows.find((r) => r.id === m.id);
        if (row?.simulated === null || row?.simulated === undefined) {
            throw new Error(`No simulated figure for ${m.id}`);
        }
        m.observed = row.simulated;
    }
}

describe('observations: csv', () => {
    it('parses good rows and rejects bad rows with line numbers', () => {
        const text = [
            '# Counts at the test map, 1 December',
            'kind,site,from,to,class,date,start,end,value,set,note',
            'count,Main and First,West end,through,Car,2026-12-01,07:00,07:15,42,,first quarter',
            'count,Main and First,West end,through,Minibus taxi,2026-12-01,07:00,07:15,8,,',
            'count,Main and First,West end,,,2026-12-01,07:15,07:00,10,,end before start',
            '',
            'queue,Main and First,West end,,,2026-12-01,07:05,,6.5,check,',
            'count,Main and First,West end,,lorry,2026-13-01,7h00,07:15,4.5,maybe,',
            '"travel","Main road","West end","East end",,,07:10,,95,,"quoted, with a comma"',
            'queue,Main and First,,,,,07:20,,3,,',
            'speed,Main and First,,,,,07:20,,3,,',
        ].join('\r\n');
        const parsed = parseObservations(text);
        expect(parsed.rows.map((r) => r.line)).toEqual([3, 4, 7, 9]);
        expect(parsed.rows[0]).toMatchObject({
            kind: 'count',
            vehicleClass: 'car',
            start: 7 * 60,
            end: 7 * 60 + 15,
            value: 42,
            set: null,
        });
        expect(parsed.rows[1].vehicleClass).toBe('taxi');
        expect(parsed.rows[2]).toMatchObject({ kind: 'queue', value: 6.5, set: 'check' });
        expect(parsed.rows[3]).toMatchObject({ kind: 'travel', from: 'West end', value: 95 });
        expect(parsed.errors.map((e) => e.line)).toEqual([5, 8, 10, 11]);
        expect(parsed.errors[0].message).toMatch(/end must be after the start/);
        const line8 = parsed.errors[1].message;
        expect(line8).toMatch(/class "lorry"/);
        expect(line8).toMatch(/date "2026-13-01"/);
        expect(line8).toMatch(/start "7h00"/);
        expect(line8).toMatch(/whole number/);
        expect(line8).toMatch(/set "maybe"/);
        expect(parsed.errors[2].message).toMatch(/needs the approach/);
        expect(parsed.errors[3].message).toMatch(/kind "speed"/);
        expect(parsed.notes).toEqual(['The column "note" is not used.']);
    });

    it('refuses a file without the required columns, on line 1', () => {
        const parsed = parseObservations('site,count\nMain,4\n');
        expect(parsed.rows).toEqual([]);
        expect(parsed.errors).toEqual([
            {
                line: 1,
                message:
                    'The header must name the columns kind, site, start, value. Missing: kind, start, value.',
            },
        ]);
    });

    it('gives a clear error, with the line, for a site or road that is not on the map', () => {
        const { graph } = makeCalibrationMap();
        const parsed = parseObservations(
            [
                'kind,site,from,to,start,end,value',
                'count,Main and Third,West end,,07:00,08:00,10',
                'count,Main and First,Nowhere,,07:00,08:00,10',
                'count,Main and Second,Main and First,left,07:00,08:00,10',
                'travel,,West end,Far away,07:00,,60',
                'count,Main and First,West end,East end,07:00,08:00,10',
                'count,Main and First,West end,through,07:00,08:00,10',
            ].join('\n')
        );
        expect(parsed.errors).toEqual([]);
        const resolved = resolveObservations(parsed.rows, graph);
        expect(resolved.errors.map((e) => e.line)).toEqual([2, 3, 4, 5, 6]);
        expect(resolved.errors[0].message).toBe(
            'Site: there is no junction "Main and Third" on this map.'
        );
        expect(resolved.errors[1].message).toMatch(
            /^From: no road comes into Main and First from "Nowhere" \(roads come from /
        );
        expect(resolved.errors[2].message).toMatch(/no road leaves Main and Second to the left/i);
        expect(resolved.errors[3].message).toBe(
            'Travel time end: there is no junction "Far away" on this map.'
        );
        expect(resolved.errors[4].message).toMatch(/^To: no road leaves Main and First/);
        // The good row (straight on from West end) becomes a measure.
        expect(resolved.measures).toHaveLength(1);
        expect(resolved.measures[0].label).toBe('Main and First: from West end to Main and Second');
    });

    it('adds up counts into hourly flows, classes and intervals, and holds out every third', () => {
        const { graph } = makeCalibrationMap();
        const rows = [
            'kind,site,from,to,class,start,end,value',
            'count,Main and First,West end,Main and Second,car,07:00,07:15,80',
            'count,Main and First,West end,Main and Second,taxi,07:00,07:15,20',
            'count,Main and First,West end,Main and Second,car,07:15,07:30,90',
            'count,Main and First,West end,Main and Second,taxi,07:15,07:30,10',
            'count,Main and First,Main and Second,West end,,07:00,07:30,150',
            'count,Main and First,First north,First south,,07:00,07:30,50',
            'count,Main and First,First north,First south,car,07:00,07:30,50',
        ].join('\n');
        const resolved = resolveObservations(parseObservations(rows).rows, graph);
        // The last row repeats an interval already given for all classes.
        expect(resolved.errors.map((e) => e.line)).toEqual([7, 8]);
        const [a, b] = resolved.measures;
        expect(a).toMatchObject({ kind: 'count', vehicles: 200, hours: 0.5, observed: 400 });
        expect(a.kind === 'count' && a.byClass).toEqual({ car: 170, taxi: 30 });
        expect(b).toMatchObject({ observed: 300 });
        expect(resolved.holdOut).toBe('none');
    });

    it('finds the peak hour of the counts', () => {
        const rows = parseObservations(
            [
                'kind,site,start,end,value',
                ...['07:00', '07:15', '07:30', '07:45', '08:00', '08:15', '08:30', '08:45'].map(
                    (t, i) => {
                        const [h, m] = t.split(':').map(Number);
                        const end = `${String(h + (m === 45 ? 1 : 0)).padStart(2, '0')}:${String((m + 15) % 60).padStart(2, '0')}`;
                        return `count,X,${t},${end},${[10, 20, 30, 40, 35, 25, 15, 5][i]}`;
                    }
                ),
            ].join('\n')
        ).rows;
        expect(peakHour(rows)).toEqual({ start: 7 * 60 + 30, end: 8 * 60 + 30, vehicles: 130 });
    });
});

describe('calibrate: errors', () => {
    it('GEH matches hand-computed values', () => {
        // sqrt(2 (M - C)^2 / (M + C))
        expect(geh(1000, 800)).toBeCloseTo(Math.sqrt((2 * 200 ** 2) / 1800), 12); // 6.667
        expect(geh(1000, 800)).toBeCloseTo(6.6667, 4);
        expect(geh(150, 100)).toBeCloseTo(4.4721, 4); // sqrt(20)
        expect(geh(100, 150)).toBeCloseTo(4.4721, 4);
        expect(geh(0, 50)).toBeCloseTo(10, 12);
        expect(geh(400, 400)).toBe(0);
        expect(geh(0, 0)).toBe(0);
    });

    it('reports each measure and the fitting and check sets apart', () => {
        const { graph } = makeCalibrationMap();
        const measures = siteMeasures(graph);
        const fake = (counts: Record<string, number>) => ({
            probes: {
                windowSeconds: 1800,
                counts,
                countsByType: {},
                queues: { q1: 4, q2: 2, q3: 1, q4: null },
                travels: { t1: { mean: 100, n: 10 }, t2: { mean: 70, n: 8 } },
            },
        });
        for (const m of measures)
            m.observed = m.kind === 'travel' ? 80 : m.kind === 'queue' ? 4 : 200;
        const rows = compareMeasures(measures, [
            fake({ c1: 100, c2: 100, c3: 100, c4: 50, c5: 100 }),
            fake({ c1: 110, c2: 90, c3: 100, c4: 50, c5: 100 }),
        ] as never);
        const c1 = rows.find((r) => r.id === 'c1');
        expect(c1?.simulated).toBe(210);
        expect(c1?.geh).toBeCloseTo(geh(210, 200), 12);
        expect(c1?.meets).toBe(true);
        expect(rows.find((r) => r.id === 'c4')?.simulated).toBe(100);
        expect(rows.find((r) => r.id === 'c4')?.meets).toBe(false); // GEH 8.2
        expect(rows.find((r) => r.id === 'q4')?.simulated).toBeNull();
        expect(rows.find((r) => r.id === 't1')).toMatchObject({ error: 20, meets: true });
        const fit = summariseSet(rows, 'fit');
        const check = summariseSet(rows, 'check');
        expect(fit.flow?.n).toBe(4);
        expect(fit.queue?.n).toBe(3);
        expect(fit.travel?.n).toBe(2);
        expect(check.flow?.n).toBe(1);
        expect(check.flow?.meetShare).toBe(0);
        expect(check.queue?.n).toBe(1);
        expect(check.travel).toBeNull();
    });

    it('never searches more values than there are observations to fit', () => {
        const { graph } = makeCalibrationMap();
        const two = siteMeasures(graph).filter((m) => m.id === 'c1' || m.id === 'q1');
        expect(calibrationProblem(two, ['carT', 'carA'])).toBeNull();
        expect(calibrationProblem(two, ['carT', 'carA', 'speedFactorMean'])).toMatch(
            /3 values to calibrate but there are only 2 observations/
        );
        expect(calibrationProblem(two, [])).toMatch(/at least one/);
    });
});

describe('calibrate: driver behaviour in the map file', () => {
    it('survives save and load, and a scenario can override it', () => {
        const { graph } = makeCalibrationMap();
        expect(JSON.parse(graph.toJSON()).behaviour).toBeUndefined();
        const calibrated: Behaviour = {
            carT: 1.425,
            carA: 1.15,
            speedFactorMean: 0.97,
            startReactionTime: 0.4,
        };
        graph.behaviour = calibrated;
        const copy = new Graph();
        const { warnings } = copy.fromJSON(graph.toJSON());
        expect(warnings).toEqual([]);
        expect(copy.behaviour).toEqual(calibrated);

        // Out of range or too precise: clamped with a warning. All defaults: no field.
        const file = JSON.parse(graph.toJSON()) as GraphJSON;
        (file as unknown as { behaviour: unknown }).behaviour = {
            carT: 9,
            carA: 'fast',
            startReactionTime: 0.33,
        };
        const repaired = new Graph();
        const result = repaired.fromJSON(JSON.stringify(file));
        expect(repaired.behaviour).toEqual({
            carT: 3,
            carA: DEFAULT_BEHAVIOUR.carA,
            speedFactorMean: 1,
            startReactionTime: 0.3,
        });
        expect(result.warnings).toHaveLength(3);
        graph.behaviour = { ...DEFAULT_BEHAVIOUR };
        expect(JSON.parse(graph.toJSON()).behaviour).toEqual(DEFAULT_BEHAVIOUR);
        const back = new Graph();
        back.fromJSON(graph.toJSON());
        expect(back.behaviour).toBeNull();

        // A scenario: the diff finds it, applying it sets it, the list says it, files keep it.
        graph.behaviour = null;
        const base = JSON.parse(graph.toJSON()) as GraphJSON;
        const live = { ...base, behaviour: calibrated };
        const diff = diffAgainstBase(base, live);
        expect(diff.ok && diff.overrides.behaviour).toEqual(calibrated);
        if (!diff.ok) return;
        expect(applyScenarioJSON(base, diff).behaviour).toEqual(calibrated);
        expect(listChanges(base, diff.overrides).map((l) => l.text)).toContain(
            'Driver behaviour: car time headway 1.43 s, car acceleration 1.15 m/s\u00b2, speed factor (mean) 0.97, start-up reaction time 0.4 s'
        );
        const ids = (list: { id: string }[]) => new Set(list.map((x) => x.id));
        const read = sanitiseOverrides(
            JSON.parse(JSON.stringify(diff.overrides)),
            ids(base.nodes),
            ids(base.edges)
        );
        expect(read.dropped).toBe(0);
        expect(read.overrides.behaviour).toEqual(calibrated);
        // Back to the defaults in a scenario of a calibrated base: null.
        const calibratedBase = { ...base, behaviour: calibrated };
        const reset = diffAgainstBase(calibratedBase, base);
        expect(reset.ok && reset.overrides.behaviour).toBeNull();
    });

    it('changes nothing by default: no field, the default values and probes all run identically', () => {
        const { graph } = makeCalibrationMap();
        const request: RunRequest = {
            projectText: graph.toJSON(),
            scenarioId: null,
            seed: 7,
            warmupSeconds: 60,
            durationSeconds: 300,
        };
        const plain = runSimulation(request).metrics;
        const file = JSON.parse(graph.toJSON()) as GraphJSON;
        file.behaviour = { ...DEFAULT_BEHAVIOUR };
        expect(runSimulation({ ...request, projectText: JSON.stringify(file) }).metrics).toEqual(
            plain
        );
        const probes = probeSpecFor(siteMeasures(graph), graph);
        const probed = runSimulation({ ...request, probes });
        expect(probed.metrics).toEqual(plain);
        expect(probed.probes?.counts.c1).toBeGreaterThan(0);
        // And a calibrated value does change the run.
        file.behaviour = { ...DEFAULT_BEHAVIOUR, carT: 1.6 };
        expect(
            runSimulation({ ...request, projectText: JSON.stringify(file) }).metrics
        ).not.toEqual(plain);
    });
});

describe('calibrate: the behaviour search', () => {
    it(
        'recovers known car headway and acceleration from synthetic observations made by the model itself (error under 5%)',
        async () => {
            // Synthetic observations: the model with T 1.5 s and a 1.2 m/s2 on the search's own
            // run numbers (a fixed seed), so the data carries no noise the search cannot see.
            const { graph } = makeCalibrationMap();
            const measures = siteMeasures(graph);
            // 120 s warm-up and 600 s runs: the data is made by the model itself on the same run numbers, so a longer run adds nothing but time (44 s to 15 s, BUG-15).
            const run = { warmupSeconds: 120, durationSeconds: 600 };
            const truth = { ...DEFAULT_BEHAVIOUR, carT: 1.5, carA: 1.2 };
            const seeds = [0, 1, 2].map((i) => CALIBRATION_SEED_START + i);
            synthesise(graph, measures, seeds, run, (g) => {
                g.behaviour = truth;
            });
            const hooks = inlineHooks();
            const result = await calibrateBehaviour(
                {
                    projectText: graph.toJSON(),
                    scenarioId: null,
                    measures,
                    keys: ['carT', 'carA'],
                    settings: {
                        search: { runs: 3, ...run },
                        final: { runs: 2, ...run },
                    },
                },
                hooks
            );
            const errT = Math.abs(result.best.carT - truth.carT) / truth.carT;
            const errA = Math.abs(result.best.carA - truth.carA) / truth.carA;
            console.log(
                `ADV-07 recovery: T ${result.best.carT} (truth 1.5, error ${(100 * errT).toFixed(1)}%), a ${result.best.carA} (truth 1.2, error ${(100 * errA).toFixed(1)}%), ${result.evaluations} settings, ${result.runs} runs`
            );
            expect(errT).toBeLessThan(0.05);
            expect(errA).toBeLessThan(0.05);
            // The values it did not search are untouched.
            expect(result.best.speedFactorMean).toBe(DEFAULT_BEHAVIOUR.speedFactorMean);
            expect(result.best.startReactionTime).toBe(DEFAULT_BEHAVIOUR.startReactionTime);
            // The search used only its own run numbers, the final check fresh ones (1, 2).
            const searchSeeds = new Set(hooks.requests.slice(0, -4).map((r) => r.seed));
            expect([...searchSeeds].every((s) => s >= CALIBRATION_SEED_START)).toBe(true);
            expect(hooks.requests.slice(-4).map((r) => r.seed)).toEqual([1, 2, 1, 2]);
            // Fit and check sets are reported apart. (On the fresh run numbers the figures carry
            // noise the synthetic data does not, so neither is expected to be a perfect match.)
            expect(result.after.fit.score).not.toBeNull();
            expect(result.after.check.flow?.n).toBe(1);
            expect(result.after.check.queue?.n).toBe(1);
            expect(result.before.behaviour).toEqual(DEFAULT_BEHAVIOUR);
            expect(result.path[result.path.length - 1].score).toBe(0);
            expect(result.freeValues).toBe(2);
            expect(result.fitMeasures).toBe(9);
        },
        SLOW
    );

    it(
        'keeps the held-out observations out of the search',
        async () => {
            const { graph } = makeCalibrationMap();
            const measures = siteMeasures(graph);
            const run = { warmupSeconds: 120, durationSeconds: 600 };
            const seeds = [CALIBRATION_SEED_START, CALIBRATION_SEED_START + 1];
            synthesise(graph, measures, seeds, run, (g) => {
                g.behaviour = { ...DEFAULT_BEHAVIOUR, carT: 1.4 };
            });
            const settings = { search: { runs: 2, ...run }, final: { runs: 1, ...run } };
            const go = (ms: Measure[]) =>
                calibrateBehaviour(
                    {
                        projectText: graph.toJSON(),
                        scenarioId: null,
                        measures: ms,
                        keys: ['carT'],
                        settings,
                    },
                    inlineHooks()
                );
            const honest = await go(measures);
            // Wildly wrong check values change the check figures but not what the search finds.
            const skewed = measures.map((m) =>
                m.set === 'check' ? { ...m, observed: m.observed * 5 } : m
            );
            const result = await go(skewed);
            expect(result.best).toEqual(honest.best);
            expect(result.after.fit).toEqual(honest.after.fit);
            expect(result.after.check.score).not.toEqual(honest.after.check.score);
        },
        SLOW
    );

    it('refuses to start with more free values than observations', async () => {
        const { graph } = makeCalibrationMap();
        const one = siteMeasures(graph).slice(0, 1);
        await expect(
            calibrateBehaviour(
                {
                    projectText: graph.toJSON(),
                    scenarioId: null,
                    measures: one,
                    keys: ['carT', 'carA'],
                },
                inlineHooks()
            )
        ).rejects.toThrow(CalibrationError);
    });
});

describe('calibrate: Fit demand warning', () => {
    const row = (id: string, kind: MeasureRow['kind'], scaled: number): MeasureRow => ({
        id,
        kind,
        label: id,
        set: 'fit',
        observed: 10,
        simulated: 10,
        spread: null,
        geh: null,
        error: 0,
        meets: scaled <= 1,
        scaled,
    });
    const evaluation = (rows: MeasureRow[]): Evaluation => ({ rows }) as unknown as Evaluation;

    it('flags a queue and a travel time that got clearly worse, not a count or a small drift', () => {
        const before = evaluation([
            row('c1', 'count', 3),
            row('q1', 'queue', 0.3),
            row('t1', 'travel', 2.1),
            row('q2', 'queue', 0.5),
        ]);
        const after = evaluation([
            row('c1', 'count', 9),
            row('q1', 'queue', 8),
            row('t1', 'travel', 10),
            row('q2', 'queue', 1.2),
        ]);
        expect(worsenedByFit(before, after).map((r) => r.id)).toEqual(['q1', 't1']);
    });

    it('stays quiet when queues and travel times improve or hold', () => {
        const before = evaluation([row('q1', 'queue', 4), row('t1', 'travel', 2)]);
        const after = evaluation([row('q1', 'queue', 1), row('t1', 'travel', 2.4)]);
        expect(worsenedByFit(before, after)).toEqual([]);
    });
});

describe('calibrate: demand', () => {
    it(
        'Fit demand recovers a known scaling of the trips',
        async () => {
            const { graph, south, north } = makeCalibrationMap();
            const measures = siteMeasures(graph).filter((m) => m.kind === 'count');
            for (const m of measures) m.set = 'fit';
            const run = { warmupSeconds: 300, durationSeconds: 1800 };
            const seeds = [0, 1, 2].map((i) => CALIBRATION_SEED_START + i);
            const scale = 0.8;
            synthesise(graph, measures, seeds, run, (g) => {
                g.setDemand(g.demand.map((d) => ({ ...d, vehPerHour: d.vehPerHour * scale })));
            });
            const result = await fitDemand(
                {
                    projectText: graph.toJSON(),
                    scenarioId: null,
                    measures,
                    settings: { search: { runs: 3, ...run }, final: { runs: 2, ...run } },
                },
                inlineHooks()
            );
            // The trip from First south to First north passes no count, so it keeps its rate.
            expect(result.untouched).toBe(1);
            const southNorth = graph.demand.findIndex(
                (d) => d.from === south.id && d.to === north.id
            );
            expect(result.demand[southNorth].vehPerHour).toBe(graph.demand[southNorth].vehPerHour);
            const ratios = result.demand
                .map((d, i) => d.vehPerHour / graph.demand[i].vehPerHour)
                .filter((_, i) => i !== southNorth);
            console.log(
                `ADV-07 Fit demand: factors ${ratios.map((r) => r.toFixed(3)).join(', ')} (truth ${scale}), ${result.iterations} rounds`
            );
            const meanRatio = ratios.reduce((a, b) => a + b, 0) / ratios.length;
            expect(Math.abs(meanRatio - scale) / scale).toBeLessThan(0.05);
            for (const r of ratios) expect(Math.abs(r - scale) / scale).toBeLessThan(0.1);
            expect(result.after.fit.flow?.scaled ?? Infinity).toBeLessThan(
                result.before.fit.flow?.scaled ?? 0
            );
        },
        SLOW
    );

    it('builds trips from counts that put the counted flows through the counted movements', () => {
        const { graph } = makeCalibrationMap();
        const rows = parseObservations(
            [
                'kind,site,from,to,class,start,end,value',
                'count,West end,,Main and First,car,07:00,08:00,360',
                'count,West end,,Main and First,taxi,07:00,08:00,40',
                'count,Main and Second,Main and First,Second south,,07:00,08:00,50',
                'count,East end,,Main and Second,,07:00,08:00,300',
                'count,First north,,Main and First,,07:00,08:00,120',
                'count,Second south,,Main and Second,,07:00,08:00,90',
            ].join('\n')
        ).rows;
        const resolved = resolveObservations(rows, graph);
        expect(resolved.errors).toEqual([]);
        expect(resolved.holdOut).toBe('automatic');
        for (const m of resolved.measures) m.set = 'fit';
        const result = tripsFromCounts(graph, resolved.measures);
        for (const m of result.matched) {
            expect(Math.abs(m.assigned - m.observed)).toBeLessThan(1);
        }
        const fromWest = result.demand.filter((d) => d.from === makeCalibrationMap().west.id);
        expect(fromWest.reduce((s, d) => s + d.vehPerHour, 0)).toBeCloseTo(400, 0);
        expect(fromWest[0].mix).toEqual({ car: 0.9, taxi: 0.1 });
    });
});

describe('calibrate: end to end from a CSV', () => {
    it(
        'runs the two-junction map (a light and a priority junction) against a CSV',
        async () => {
            const { graph } = makeCalibrationMap();
            const measures = siteMeasures(graph);
            const evaluation = await evaluateObservations(
                { projectText: graph.toJSON(), scenarioId: null, measures },
                { runs: 2, warmupSeconds: 120, durationSeconds: 600 },
                inlineHooks()
            );
            expect(evaluation.rows).toHaveLength(measures.length);
            for (const row of evaluation.rows) expect(row.simulated).not.toBeNull();
            expect(evaluation.fit.flow?.n).toBe(4);
            expect(evaluation.check.flow?.n).toBe(1);
            expect(evaluation.seeds).toEqual([1, 2]);
        },
        SLOW
    );
});

describe('calibrate: discharge rate check', () => {
    it('a queue of default cars leaves a green at 1,600 to 2,000 veh/h per lane', () => {
        const result = measureDischarge(null);
        console.log(
            `ADV-07 discharge, default cars, 60 km/h, 30 s green: ${result.saturationFlow.toFixed(0)} veh/h/lane (headway ${result.headway.toFixed(2)} s, start-up lost time ${result.startUpLostTime.toFixed(2)} s, ${result.vehicles} cars over ${result.cycles} greens)`
        );
        expect(result.cycles).toBeGreaterThanOrEqual(6);
        expect(result.saturationFlow).toBeGreaterThan(1600);
        expect(result.saturationFlow).toBeLessThan(2000);
        // A longer headway discharges more slowly.
        const slower = measureDischarge({ ...DEFAULT_BEHAVIOUR, carT: 1.6 });
        expect(slower.saturationFlow).toBeLessThan(result.saturationFlow);
    });
});
