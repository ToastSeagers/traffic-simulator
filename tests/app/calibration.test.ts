import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
    DEFAULT_BEHAVIOUR,
    Graph,
    RunError,
    evaluateObservations,
    measureDischarge,
    parseObservations,
    resolveObservations,
    runSimulation,
    scenarioOverridesWith,
} from '../../src/sim';
import type { MeasureRow, RunRequest, RunResult, SetSummary } from '../../src/sim';
import { ScenarioController } from '../../src/app/scenarios';
import { runCalibrationJob } from '../../src/app/calibrateRun';
import type { RunRequestsFn } from '../../src/app/calibrateRun';
import {
    calibrationVerdict,
    differenceText,
    dischargeText,
    dischargeVerdict,
    figureText,
    freeValuesText,
    gaugeFraction,
    holdOutText,
    lineErrorText,
    matchText,
    meetsGuideline,
    FIT_WORSE_WARNING,
    observationsSummary,
    rejectedRowCount,
    setSummaryLines,
} from '../../src/app/ui/calibrationText';

/* ADV-07: the example observations, the words of the Calibration dialog and running a job. */

const dir = new URL('../../public/examples/', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, dir), 'utf8');

/** A pool stand-in: runs each request in-line. */
const inline: RunRequestsFn = (requests, options = {}) => {
    let cancelled = false;
    return {
        promise: (async () => {
            const out: RunResult[] = [];
            for (const [i, r] of requests.entries()) {
                if (cancelled) throw new RunError('The run was cancelled.');
                out.push(runSimulation(r));
                options.onProgress?.({
                    fraction: (i + 1) / requests.length,
                    finished: i + 1,
                    total: requests.length,
                });
                await Promise.resolve();
            }
            return out;
        })(),
        cancel: () => {
            cancelled = true;
        },
    };
};

describe('the example observations', () => {
    it('fit the Corridor example map with no rejected rows and a given check set', () => {
        const graph = new Graph();
        graph.fromJSON(read('corridor.json'));
        const parsed = parseObservations(read('observations-corridor.csv'));
        expect(parsed.errors).toEqual([]);
        expect(parsed.notes).toEqual([]);
        const resolved = resolveObservations(parsed.rows, graph);
        expect(resolved.errors).toEqual([]);
        expect(resolved.holdOut).toBe('given');
        const kinds = (set: string) =>
            resolved.measures.filter((m) => m.set === set).map((m) => m.kind);
        expect(kinds('fit')).toEqual([
            ...Array<string>(8).fill('count'),
            'queue',
            'queue',
            'travel',
        ]);
        expect(kinds('check')).toEqual(['count', 'count', 'queue', 'travel']);
        expect(observationsSummary(parsed)).toBe(
            '45 rows read: 40 counts, 3 queues, 2 travel times.'
        );
    });
});

describe('the rejected-row count', () => {
    it('counts rows rejected while reading and when matched to the map, and reads only used rows', () => {
        const graph = new Graph();
        graph.fromJSON(read('corridor.json'));
        const csv = [
            'kind,site,from,to,class,date,start,end,value,set',
            'count,Light 1,Main road west,Light 2,,2026-12-01,07:00,07:15,128,fit',
            'queue,Light 1,Main road west,,,2026-12-01,07:00,,12,fit',
            'travel,Main road eastbound,Main road west,Main road east,,2026-12-01,07:00,,255,fit',
            // Rejected while reading: a negative value, an unknown kind, a bad time.
            'count,Light 1,Main road west,Light 2,,2026-12-01,07:15,07:30,-5,fit',
            'bicycle,Light 1,Main road west,Light 2,,2026-12-01,07:15,07:30,5,fit',
            'count,Light 1,Main road west,Light 2,,2026-12-01,noon,07:30,5,fit',
            // Rejected when matched to the map: a junction that is not on it.
            'queue,Nowhere Junction,Main road west,,,2026-12-01,07:00,,3,fit',
        ].join('\n');
        const parsed = parseObservations(csv);
        expect(parsed.errors).toHaveLength(3);
        const resolved = resolveObservations(parsed.rows, graph);
        expect(resolved.errors).toHaveLength(1);
        expect(rejectedRowCount(parsed, resolved)).toBe(4);
        expect(observationsSummary(parsed, resolved)).toBe(
            '3 rows read: 1 count, 1 queue, 1 travel time. 4 rows were rejected.'
        );
        // Before the file is tied to the map only the first stage is known.
        expect(observationsSummary(parsed)).toContain('3 rows were rejected');
    });
});

describe('calibration words', () => {
    const row = (over: Partial<MeasureRow>): MeasureRow => ({
        id: 'c1',
        kind: 'count',
        set: 'fit',
        label: 'Light 1: from A to B',
        observed: 400,
        simulated: 380,
        spread: 10,
        error: -20,
        geh: 1.0,
        meets: true,
        scaled: 0.2,
        ...over,
    });

    it('words the Fit demand warning without blame or jargon', () => {
        expect(FIT_WORSE_WARNING).toBe(
            'The counts now match, but queues and journey times are further from what you measured. Check that the counts cover every way in, and that the light timings are right.'
        );
        expect(FIT_WORSE_WARNING).not.toContain('\u2014');
    });

    it('describes each measure', () => {
        expect(matchText(row({}))).toBe('GEH 1.0');
        expect(matchText(row({ kind: 'travel', observed: 200, error: 30 }))).toBe('15% off');
        expect(matchText(row({ kind: 'queue', observed: 6, error: -1.25 }))).toBe('1.3 veh off');
        expect(matchText(row({ simulated: null }))).toBe('No vehicle was measured');
        expect(differenceText(row({}))).toBe('\u221220');
        expect(differenceText(row({ kind: 'queue', error: 1.5 }))).toBe('+1.5');
        expect(figureText('count', 1234.4)).toBe('1\u00a0234');
        expect(figureText('queue', null)).toBe('none');
        // The gauge: the target sits half way.
        expect(gaugeFraction(row({ geh: 5 }))).toBe(0.5);
        expect(gaugeFraction(row({ geh: 20 }))).toBe(1);
        expect(gaugeFraction(row({ kind: 'travel', observed: 600, error: 90 }))).toBe(0.5);
        expect(gaugeFraction(row({ kind: 'travel', observed: 100, error: 30 }))).toBe(0.25);
        expect(lineErrorText({ line: 7, message: 'Bad.' })).toBe('Line 7: Bad.');
    });

    it('says when the free values outnumber the observations', () => {
        expect(freeValuesText(2, 9)).toBe(
            '2 values chosen, 9 observations to fit them to. Never more values than observations; fewer is better.'
        );
        expect(freeValuesText(3, 2)).toMatch(/more free values than observations/);
        expect(freeValuesText(0, 5)).toBe('Choose at least one value to calibrate.');
        expect(holdOutText('none')).toMatch(/cannot be checked/);
    });

    it('summarises a set against the TAG guideline', () => {
        const summary: SetSummary = {
            flow: { n: 10, meetShare: 0.9, typical: 2.1, scaled: 0.42 },
            queue: { n: 2, meetShare: 0.5, typical: 1.5, scaled: 0.8 },
            travel: null,
            score: 0.61,
        };
        expect(setSummaryLines(summary)).toEqual([
            'Flows: 90% of 10 meet the target (mean GEH 2.1).',
            'Queues: 50% of 2 meet the target (mean error 1.5 vehicles).',
        ]);
        expect(meetsGuideline(summary)).toBe(true);
        expect(
            meetsGuideline({ ...summary, flow: { n: 10, meetShare: 0.8, typical: 4, scaled: 1 } })
        ).toBe(false);
        expect(meetsGuideline({ ...summary, flow: null })).toBeNull();
        expect(setSummaryLines({ ...summary, flow: null, queue: null })).toEqual([
            'No measures in this set.',
        ]);
    });

    it('only offers calibrated values that hold up on fresh runs', () => {
        expect(calibrationVerdict(true, false)).toBe('The current values fit best.');
        expect(calibrationVerdict(false, true)).toMatch(/also on fresh runs/);
        expect(calibrationVerdict(false, false)).toMatch(/so they are not offered/);
    });

    it('places the discharge rate against the reference', () => {
        const d = measureDischarge(null);
        expect(dischargeVerdict(d)).toMatch(/^Below the usual 1\u00a0800 to 1\u00a0900/);
        expect(dischargeText(d)).toBe(
            'Measured over 7 greens of 30 s at 60 km/h: 2.14 s between cars from the 4th in the queue, and a start-up lost time of 1.9 s.'
        );
    });

    it('BUG-23: a short green never shows NaN and says how long it needs to be', () => {
        const short = measureDischarge(null, { greenSeconds: 10, cycles: 3 });
        expect(short.measured).toBe(false);
        expect(Number.isNaN(short.saturationFlow)).toBe(false);
        expect(dischargeText(short)).toMatch(/too short to measure.*at least 15 s/);
        expect(`${dischargeText(short)} ${dischargeVerdict(short)}`).not.toMatch(/NaN/);
        // 15 s lets 5 cars cross, so the one gap after the 4th is measured.
        const d = measureDischarge(null, { greenSeconds: 15, cycles: 3 });
        expect(d.measured).toBe(true);
        expect(d.saturationFlow).toBeGreaterThan(1400);
        expect(d.saturationFlow).toBeLessThan(2400);
        expect(dischargeText(d)).not.toMatch(/NaN/);
    });
});

describe('running a calibration job', () => {
    function corridor(): { graph: Graph; controller: ScenarioController } {
        const graph = new Graph();
        graph.fromJSON(read('corridor.json'));
        return { graph, controller: new ScenarioController(graph) };
    }

    it('runs a comparison through the pool with progress', async () => {
        const { graph, controller } = corridor();
        const measures = resolveObservations(
            parseObservations(read('observations-corridor.csv')).rows,
            graph
        ).measures;
        const seen: number[] = [];
        const requests: RunRequest[] = [];
        const counting: RunRequestsFn = (rs, o) => {
            requests.push(...rs);
            return inline(rs, o);
        };
        const handle = runCalibrationJob(
            (hooks) =>
                evaluateObservations(
                    {
                        projectText: controller.toProjectText(),
                        scenarioId: null,
                        measures,
                    },
                    { runs: 2, warmupSeconds: 60, durationSeconds: 300 },
                    hooks
                ),
            (p) => seen.push(p.batchFraction),
            counting
        );
        const evaluation = await handle.promise;
        expect(evaluation.rows).toHaveLength(measures.length);
        expect(requests.map((r) => r.seed)).toEqual([1, 2]);
        expect(requests[0].probes?.counts.length).toBe(10);
        expect(seen).toContain(1);
    });

    it('stops when asked, with a cancelled error', async () => {
        const { graph, controller } = corridor();
        const measures = resolveObservations(
            parseObservations(read('observations-corridor.csv')).rows,
            graph
        ).measures;
        const handle = runCalibrationJob(
            (hooks) =>
                evaluateObservations(
                    { projectText: controller.toProjectText(), scenarioId: null, measures },
                    { runs: 3, warmupSeconds: 60, durationSeconds: 300 },
                    hooks
                ),
            () => {},
            inline
        );
        handle.cancel();
        await expect(handle.promise).rejects.toThrow(/cancelled/);
    });

    it('adds a calibration result as a scenario that holds only the change', () => {
        const { graph, controller } = corridor();
        const calibrated = { ...DEFAULT_BEHAVIOUR, carT: 1.3, carA: 1.4 };
        const overrides = scenarioOverridesWith(controller.toProjectText(), null, {
            behaviour: calibrated,
        });
        expect(overrides.behaviour).toEqual(calibrated);
        expect(overrides.demand).toEqual([]);
        const scenario = controller.addWithChanges('Calibrated drivers', overrides, 'From a test.');
        expect(scenario).not.toBeNull();
        expect(graph.behaviour).toBeNull(); // added, not opened
        controller.select(scenario?.id ?? null);
        expect(graph.behaviour).toEqual(calibrated);
        controller.select(null);
        expect(graph.behaviour).toBeNull();
        // And trips, on top of an open scenario.
        controller.select(scenario?.id ?? null);
        const demand = graph.demand.map((d) => ({ ...d, vehPerHour: d.vehPerHour + 10 }));
        const both = scenarioOverridesWith(controller.toProjectText(), controller.activeId, {
            demand,
        });
        expect(both.behaviour).toEqual(calibrated);
        expect(both.demand?.map((d) => d.vehPerHour)).toEqual(demand.map((d) => d.vehPerHour));
    });
});
