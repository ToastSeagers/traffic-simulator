import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, compareRuns, runSimulation } from '../../src/sim';
import type { Comparison, RunResult, ScenarioRuns } from '../../src/sim';
import { ScenarioController } from '../../src/app/scenarios';
import { CSV_BOM } from '../../src/app/export/csv';
import {
    dateInWords,
    fileName,
    isoTime,
    mapFileName,
    mapNameOf,
    slug,
} from '../../src/app/export/meta';
import type { ExportMeta } from '../../src/app/export/meta';
import { runFiguresCsv, runFigureRows, runSeriesRows } from '../../src/app/export/runExport';
import {
    RUNS_HEADER,
    SUMMARY_HEADER,
    comparisonRunRows,
    comparisonRunsCsv,
    comparisonSummaryCsv,
    comparisonSummaryRows,
} from '../../src/app/export/comparisonExport';
import { comparisonReport, runReport } from '../../src/app/export/reportData';
import { resultRows } from '../../src/app/ui/metricsText';
import { must } from '../sim/helpers';

const fixture = readFileSync(new URL('../fixtures/two-junctions.json', import.meta.url), 'utf8');

const meta: ExportMeta = {
    appVersion: '0.5.0',
    commit: 'abc1234',
    exportedAt: new Date('2026-12-11T09:30:15.123Z'),
    mapName: 'Murray Rd, "north"',
    mapSize: '2 junctions and 6 road sections',
};

/** The two-junction map with one scenario, "Short green", that shortens Junction A's greens to 8 s. */
function project(): { text: string; id: string; changes: string[] } {
    const graph = new Graph();
    graph.fromJSON(fixture);
    const controller = new ScenarioController(graph);
    const scenario = must(controller.create('Short green'));
    const light = must(graph.nodes.get('node_1'));
    for (const key of Object.keys(light.phaseTimings)) light.phaseTimings[key] = 8;
    graph.notifyChanged();
    const changes = controller.changeLinesFor(scenario.id).map((l) => l.text);
    return { text: controller.toProjectText(), id: scenario.id, changes };
}

const { text, id, changes } = project();
const SEEDS = [1, 2, 3];
const runsFor = (scenarioId: string | null, seeds = SEEDS): RunResult[] =>
    seeds.map((seed) =>
        runSimulation({
            projectText: text,
            scenarioId,
            seed,
            warmupSeconds: 120,
            durationSeconds: 600,
        })
    );
const base: ScenarioRuns = { id: null, name: 'Base map', runs: runsFor(null) };
const proposal: ScenarioRuns = { id, name: 'Short green', runs: runsFor(id) };
const comparison: Comparison = compareRuns({ baseline: base, proposals: [proposal] });
const single = must(base.runs[0]);

describe('export file names and facts', () => {
    it('makes a safe slug, a day and an ISO time', () => {
        expect(slug('Murray Rd, "north"')).toBe('murray-rd-north');
        expect(slug('   ')).toBe('map');
        expect(isoTime(meta.exportedAt)).toBe('2026-12-11T09:30:15Z');
        expect(fileName(meta, 'comparison-summary')).toBe(
            'traffic-sim-murray-rd-north-comparison-summary-2026-12-11.csv'
        );
        expect(mapNameOf('  ')).toBe('Untitled map');
        expect(mapNameOf(' Kenilworth   Murray ')).toBe('Kenilworth Murray');
    });

    it('names the Export Map file after the map name, or keeps traffic_map.json (BUG-25)', () => {
        expect(mapFileName('Corridor')).toBe('traffic-sim-corridor.json');
        expect(mapFileName(' Murray Rd, "north" ')).toBe('traffic-sim-murray-rd-north.json');
        expect(mapFileName('')).toBe('traffic_map.json');
        expect(mapFileName('   ')).toBe('traffic_map.json');
        expect(mapFileName(null)).toBe('traffic_map.json');
    });

    it('writes the date in words', () => {
        expect(dateInWords(new Date(2026, 11, 11))).toBe('11 December 2026');
    });
});

describe('Fast run CSV on the two-junction map', () => {
    it('has a BOM, comment lines naming map, version and run, and a header row', () => {
        const csv = runFiguresCsv(single, 'Base map', meta);
        expect(csv.startsWith(CSV_BOM + '# Traffic Simulator results\r\n')).toBe(true);
        expect(csv).toContain('# App version: 0.5.0 (commit abc1234)\r\n');
        expect(csv).toContain('# Exported: 2026-12-11T09:30:15Z\r\n');
        expect(csv).toContain('# Map: Murray Rd, "north" (2 junctions and 6 road sections)\r\n');
        expect(csv).toContain('# Run numbers: 1\r\n');
        expect(csv).toContain('# Warm-up: 120 s');
        expect(csv).toContain('# Measured length: 600 s\r\n');
        expect(csv).toContain('\r\nscenario,run,metric,approach_or_exit,value\r\n');
    });

    it('has one row per approach and exit with the unit in the metric name', () => {
        const rows = runFigureRows(single, 'Base map');
        const metrics = new Set(rows.map((r) => r[2]));
        for (const name of ['mean_delay_s', 'throughput_veh_per_h', 'stops_per_car'])
            expect(metrics.has(name)).toBe(true);
        const approachRows = rows.filter((r) => r[2] === 'mean_delay_s' && r[3] !== null);
        expect(approachRows.length).toBe(single.metrics.approaches.length);
        expect(single.metrics.approaches.length).toBeGreaterThan(2);
        for (const r of rows) expect(r).toHaveLength(5);
        const delay = rows.find((r) => r[2] === 'mean_delay_s' && r[3] === null);
        expect(delay?.[4]).toBe(single.metrics.window.meanDelay);
    });

    it('adds rows by vehicle type only when the map has more than cars (ADV-04)', () => {
        // An all-cars run is exactly what it was.
        expect(
            runFigureRows(single, 'Base map').some((r) => String(r[2]).endsWith('_by_type_s'))
        ).toBe(false);
        const graph = new Graph();
        graph.fromJSON(fixture);
        graph.setDemand([
            {
                from: 'node_0',
                to: 'node_3',
                vehPerHour: 400,
                mix: { car: 0.5, taxi: 0.3, heavyTruck: 0.2 },
            },
        ]);
        const mixed = runSimulation({
            projectText: graph.toJSON(),
            scenarioId: null,
            seed: 1,
            warmupSeconds: 60,
            durationSeconds: 600,
        });
        const rows = runFigureRows(mixed, 'Base map');
        const types = rows.filter((r) => r[2] === 'finished_by_type_cars');
        expect(types.map((r) => r[3])).toEqual(['Car', 'Minibus taxi', 'Heavy truck']);
        for (const r of types) expect(r[4] as number).toBeGreaterThan(0);
        for (const name of ['made_by_type_cars', 'mean_journey_by_type_s', 'mean_delay_by_type_s'])
            expect(rows.filter((r) => r[2] === name)).toHaveLength(3);
        // Every old row is still there with the same five columns.
        for (const r of rows) expect(r).toHaveLength(5);
        const plain = runFigureRows(single, 'Base map').map((r) => r[2]);
        const names = new Set(rows.map((r) => r[2]));
        for (const name of plain) expect(names.has(name)).toBe(true);
        // The same breakdown reaches the results list.
        const labels = resultRows(mixed.metrics).map((r) => r[0]);
        expect(labels).toEqual(expect.arrayContaining(['Car', 'Minibus taxi', 'Heavy truck']));
        expect(resultRows(single.metrics).map((r) => r[0])).not.toContain('Car');
    });

    it('has the minute-by-minute series in simulated seconds', () => {
        const rows = runSeriesRows(single, 'Base map');
        expect(rows.length).toBeGreaterThan(0);
        const names = new Set(rows.map((r) => r[3]));
        expect([...names].sort()).toEqual([
            'cars_on_map',
            'cars_waiting_to_enter',
            'mean_delay_s',
            'queue_cars',
        ]);
        const times = rows.filter((r) => r[3] === 'cars_on_map').map((r) => r[2]);
        expect(times[0]).toBe(60);
        expect(times[times.length - 1]).toBe(720);
    });
});

describe('comparison CSV on the two-junction map', () => {
    it('writes a summary with one baseline and one proposal row per measure', () => {
        const rows = comparisonSummaryRows(comparison);
        expect(rows.length).toBe(comparison.rows.length * 2);
        for (const r of rows) expect(r).toHaveLength(SUMMARY_HEADER.length);
        const delayBase = must(
            rows.find((r) => r[0] === 'mean_delay_s' && r[4] === 'baseline' && r[2] === null)
        );
        const delayProp = must(
            rows.find((r) => r[0] === 'mean_delay_s' && r[4] === 'proposal' && r[2] === null)
        );
        const row = must(comparison.rows.find((r) => r.key === 'delay'));
        expect(delayBase[7]).toBe(row.baseline.summary?.mean);
        expect(delayProp[13]).toBe(row.proposals[0]?.diff.summary?.mean);
        expect(delayProp[17]).toBe(row.proposals[0]?.verdict);
        expect(delayBase[17]).toBeNull();
    });

    it('writes one run row per scenario, run and measure with the right values', () => {
        const rows = comparisonRunRows(comparison);
        expect(rows.length).toBe(comparison.rows.length * 2 * SEEDS.length);
        for (const r of rows) expect(r).toHaveLength(RUNS_HEADER.length);
        const first = must(
            rows.find(
                (r) => r[0] === 'Base map' && r[1] === 2 && r[2] === 'mean_delay_s' && r[3] === null
            )
        );
        expect(first[4]).toBe(must(base.runs[1]).metrics.window.meanDelay);
        expect(first[5]).toBe(0);
    });

    it('leaves out the value of a run that was left out and marks it', () => {
        const gridlocked = {
            ...comparison,
            excluded: [{ scenario: 'Short green', seed: 2, problem: 'gridlock' as const }],
        };
        const rows = comparisonRunRows(gridlocked).filter(
            (r) => r[0] === 'Short green' && r[1] === 2
        );
        expect(rows.length).toBeGreaterThan(0);
        for (const r of rows) {
            expect(r[4]).toBeNull();
            expect(r[5]).toBe(1);
        }
    });

    it('produces files that start with the comment block and the header', () => {
        for (const [csv, header] of [
            [comparisonSummaryCsv(comparison, meta), SUMMARY_HEADER.join(',')],
            [comparisonRunsCsv(comparison, meta), RUNS_HEADER.join(',')],
        ] as const) {
            expect(csv.startsWith(CSV_BOM + '# Traffic Simulator results')).toBe(true);
            expect(csv).toContain('# Scenarios: Base map; Short green\r\n');
            expect(csv).toContain('# Run numbers: 1 to 3\r\n');
            expect(csv).toContain(`\r\n${header}\r\n`);
            const data = csv
                .split('\r\n')
                .filter((l) => l !== '' && !l.startsWith('#') && !l.startsWith(CSV_BOM));
            expect(data.length).toBeGreaterThan(10);
        }
    });
});

describe('report data', () => {
    const ctx = { meta, scenarios: [{ name: 'Short green', lines: changes }] };

    it('describes a comparison with a table per group and the limits of the numbers', () => {
        const r = comparisonReport(comparison, ctx);
        expect(r.facts).toContainEqual(['Scenarios', 'Base map, Short green']);
        expect(r.facts).toContainEqual(['Runs of each', '3 (run numbers 1 to 3)']);
        const proposal = must(r.sections.find((s) => s.heading === 'Short green against Base map'));
        expect(proposal.tables.map((t) => t.caption.split(':')[0])).toEqual([
            'Whole map',
            'Each approach to a junction',
            'Each exit',
        ]);
        expect(proposal.tables[0]?.head).toEqual([
            'Measure',
            'Base map',
            'Short green',
            'Difference',
            'Verdict',
        ]);
        expect(r.sections.some((s) => s.heading === 'What the scenarios change')).toBe(true);
        expect(changes.length).toBeGreaterThan(0);
        expect(r.warnings.join(' ')).toContain('Only 3 runs');
        expect(r.notes.join(' ')).toContain('simulated results, not measurements');
        expect(JSON.stringify(r)).not.toContain('\u2014');
    });

    it('describes a run with its figures and charts', () => {
        const r = runReport(single, 'Base map', { meta, scenarios: [] });
        expect(r.facts).toContainEqual(['Run number', '1']);
        expect(r.sections[0]?.tables[0]?.rows[0]?.[0]).toBe('Mean delay at junctions');
        expect(r.charts.length).toBe(3);
    });
});
