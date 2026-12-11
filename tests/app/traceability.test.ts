import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, runSimulation, sameFigures } from '../../src/sim';
import type { Comparison, RunResult } from '../../src/sim';
import { ScenarioController } from '../../src/app/scenarios';
import { runComparison } from '../../src/app/compareRun';
import type { ComparisonRequest, RunSeedsFn } from '../../src/app/compareRun';
import {
    comparisonRequestFromRecord,
    mapFileOfRecord,
    provenanceOfComparison,
    provenanceOfRun,
    recordIsIntact,
    runRequestFromRecord,
    stampOfProjectText,
} from '../../src/app/export/traceability';
import type { RunRecord } from '../../src/app/export/traceability';
import {
    matchNote,
    provenanceLines,
    provenanceRows,
    reproduceSteps,
} from '../../src/app/export/provenanceText';
import { runFiguresCsv } from '../../src/app/export/runExport';
import { comparisonRunsCsv, comparisonSummaryCsv } from '../../src/app/export/comparisonExport';
import { comparisonReport, runReport } from '../../src/app/export/reportData';
import type { ExportMeta } from '../../src/app/export/meta';
import { must } from '../sim/helpers';

const fixture = readFileSync(new URL('../fixtures/two-junctions.json', import.meta.url), 'utf8');

const meta: ExportMeta = {
    appVersion: '0.5.0',
    commit: 'abc1234',
    exportedAt: new Date('2026-12-11T09:30:15Z'),
    mapName: 'Test map',
    mapSize: '2 junctions and 6 road sections',
};

function setup(): { graph: Graph; controller: ScenarioController; id: string } {
    const graph = new Graph();
    graph.fromJSON(fixture);
    const controller = new ScenarioController(graph);
    const scenario = must(controller.create('Short green'));
    const light = must(graph.nodes.get('node_1'));
    for (const key of Object.keys(light.phaseTimings)) light.phaseTimings[key] = 8;
    graph.notifyChanged();
    return { graph, controller, id: scenario.id };
}

/** A synchronous stand-in for the worker pool: the same runSimulation, in this thread. */
const inline: RunSeedsFn = (base, seeds) => ({
    promise: Promise.resolve(seeds.map((seed) => runSimulation({ ...base, seed }))),
    cancel: () => {},
});

const comparisonRequest = (text: string, id: string): ComparisonRequest => ({
    projectText: text,
    baseline: { id: null, name: 'Base map' },
    proposals: [{ id, name: 'Short green' }],
    seeds: [1, 2, 3],
    warmupSeconds: 60,
    durationSeconds: 300,
});

describe('a Fast run can be repeated from its record', () => {
    it('gives identical figures, series and warm-up readings', () => {
        const { controller, id } = setup();
        const request = {
            projectText: controller.toProjectText(),
            scenarioId: id,
            seed: 4,
            warmupSeconds: 90,
            durationSeconds: 400,
        };
        const first = runSimulation(request);
        const record: RunRecord = {
            projectText: request.projectText,
            provenance: provenanceOfRun(request, 'Short green'),
        };
        expect(recordIsIntact(record)).toBe(true);
        const rebuilt = runRequestFromRecord(record);
        expect(rebuilt).toEqual(request);
        const again = runSimulation(rebuilt);
        expect(again).toEqual(first);
        expect(sameFigures(again.metrics, first.metrics)).toBe(true);
    });

    it('still uses the old settings after the base map is edited', () => {
        const { graph, controller } = setup();
        const request = {
            projectText: controller.toProjectText(),
            scenarioId: null,
            seed: 2,
            warmupSeconds: 60,
            durationSeconds: 300,
        };
        const record: RunRecord = {
            projectText: request.projectText,
            provenance: provenanceOfRun(request, 'Base map'),
        };
        const first = runSimulation(request);
        // The user changes a green time in the base map afterwards.
        controller.select(null);
        const light = must(graph.nodes.get('node_1'));
        for (const key of Object.keys(light.phaseTimings)) light.phaseTimings[key] = 31;
        graph.notifyChanged();
        const edited = runSimulation({ ...request, projectText: controller.toProjectText() });
        expect(edited.metrics).not.toEqual(first.metrics);
        expect(
            provenanceOfRun({ ...request, projectText: controller.toProjectText() }, 'Base map')
        ).not.toEqual(record.provenance);
        // Re-run from the record: the old map, the old figures.
        expect(runSimulation(runRequestFromRecord(record))).toEqual(first);
    });

    it('is detected when the stored map no longer matches its record', () => {
        const { controller } = setup();
        const request = {
            projectText: controller.toProjectText(),
            scenarioId: null,
            seed: 1,
            warmupSeconds: 0,
            durationSeconds: 60,
        };
        const record: RunRecord = {
            projectText: request.projectText,
            provenance: provenanceOfRun(request, 'Base map'),
        };
        const file = JSON.parse(record.projectText) as { edges: { speedLimit: number }[] };
        must(file.edges[0]).speedLimit += 5;
        expect(recordIsIntact({ ...record, projectText: JSON.stringify(file) })).toBe(false);
    });
});

describe('a comparison can be repeated from its record', () => {
    it('gives identical rows and the same excluded runs', async () => {
        const { controller, id } = setup();
        const request = comparisonRequest(controller.toProjectText(), id);
        const first: Comparison = await runComparison(request, () => {}, inline).promise;
        const record: RunRecord = {
            projectText: request.projectText,
            provenance: provenanceOfComparison(request),
        };
        const rebuilt = comparisonRequestFromRecord(record);
        expect(rebuilt).toEqual(request);
        const again = await runComparison(rebuilt, () => {}, inline).promise;
        expect(again).toEqual(first);
    });
});

describe('the map file saved for a result', () => {
    it('opens with the same run number and scenario, and reproduces the run', () => {
        const { controller, id } = setup();
        const request = {
            projectText: controller.toProjectText(),
            scenarioId: id,
            seed: 7,
            warmupSeconds: 60,
            durationSeconds: 240,
        };
        const record: RunRecord = {
            projectText: request.projectText,
            provenance: provenanceOfRun(request, 'Short green'),
        };
        const saved = mapFileOfRecord(record);
        const graph = new Graph();
        graph.fromJSON(saved);
        expect(graph.run.seed).toBe(7);
        const loaded = new ScenarioController(graph);
        loaded.loadProjectText(saved);
        expect(loaded.active?.id).toBe(id);
        const first = runSimulation(request);
        const second = runSimulation({ ...request, projectText: loaded.toProjectText() });
        expect(second).toEqual(first);
        expect(
            provenanceOfRun({ ...request, projectText: loaded.toProjectText() }, 'Short green')
                .fingerprint
        ).toBe(record.provenance.fingerprint);
    });
});

describe('stampOfProjectText', () => {
    it('equals what the controller writes for history, with scenarios and a view', () => {
        const { graph, controller } = setup();
        graph.run.seed = 12;
        graph.view = { lat: -34, lng: 18, zoom: 15 };
        expect(stampOfProjectText(controller.toProjectText())).toBe(controller.toProjectText(true));
    });
});

describe('where the provenance is written', () => {
    const { controller, id } = setup();
    const request = {
        projectText: controller.toProjectText(),
        scenarioId: id,
        seed: 3,
        warmupSeconds: 60,
        durationSeconds: 240,
    };
    const result: RunResult = runSimulation(request);
    const p = provenanceOfRun(request, 'Short green');

    it('the run CSV carries the fingerprint, hashes, step, physics and the steps to repeat', () => {
        const csv = runFiguresCsv(result, 'Short green', meta, p);
        expect(csv).toContain(`# Fingerprint: ${p.fingerprint}`);
        expect(csv).toContain(`# Base map hash: ${p.mapHash}`);
        expect(csv).toContain('# Time step: 0.1 s (10 steps a second)');
        expect(csv).toContain('# Physics values: {');
        expect(csv).toContain('# To repeat this');
        expect(csv).not.toContain('# Fingerprint: undefined');
    });

    it('a CSV without provenance is unchanged', () => {
        expect(runFiguresCsv(result, 'Short green', meta)).not.toContain('Fingerprint');
    });

    it('the comparison CSVs and report carry it', async () => {
        const req = comparisonRequest(request.projectText, id);
        const c = await runComparison(req, () => {}, inline).promise;
        const cp = provenanceOfComparison(req);
        expect(comparisonSummaryCsv(c, meta, cp)).toContain(`# Fingerprint: ${cp.fingerprint}`);
        expect(comparisonRunsCsv(c, meta, cp)).toContain(`# Fingerprint: ${cp.fingerprint}`);
        const report = comparisonReport(c, { meta, scenarios: [], provenance: cp });
        expect(report.facts.some(([k]) => k === 'Fingerprint')).toBe(true);
        const section = must(report.sections.find((s) => s.heading.startsWith('How to repeat')));
        expect(must(section.tables[0]).rows.some(([k]) => k === 'Fingerprint')).toBe(true);
    });

    it('the run report carries it, and has none when there is no provenance', () => {
        const withIt = runReport(result, 'Short green', { meta, scenarios: [], provenance: p });
        expect(withIt.sections.some((s) => s.heading.startsWith('How to repeat'))).toBe(true);
        const without = runReport(result, 'Short green', { meta, scenarios: [] });
        expect(without.sections.some((s) => s.heading.startsWith('How to repeat'))).toBe(false);
    });

    it('the words use plain text and no em-dashes', () => {
        const all = [
            ...provenanceLines(p),
            ...provenanceRows(p).map(([a, b]) => `${a} ${b}`),
            reproduceSteps(p),
            matchNote(true),
            matchNote(false),
        ].join('\n');
        expect(all).not.toContain('\u2014');
    });
});
