import { buildProvenance } from '../../sim';
import type { Provenance, RunRequest } from '../../sim';
import type { ComparisonRequest } from '../compareRun';
import { appBuild } from './meta';

/*
 * Making a result traceable and repeatable (EXP-08): the provenance block of a run or a
 * comparison, its wording for the screen, the CSV and the report, and the way back from a stored
 * record to the request that makes the same figures again. Pure, tested. A result is kept together
 * with the project text it ran on (`RunRecord`), so a later edit to the open map does not change
 * what "Re-run this" does.
 */

/** A finished result's way back: the exact map text and the provenance block. */
export interface RunRecord {
    projectText: string;
    provenance: Provenance;
}

export function provenanceOfRun(request: RunRequest, scenarioName: string): Provenance {
    return buildProvenance({
        ...appBuild(),
        projectText: request.projectText,
        scenarios: [{ id: request.scenarioId, name: scenarioName }],
        seeds: [request.seed],
        warmupSeconds: request.warmupSeconds,
        durationSeconds: request.durationSeconds,
    });
}

export function provenanceOfComparison(request: ComparisonRequest): Provenance {
    return buildProvenance({
        ...appBuild(),
        projectText: request.projectText,
        scenarios: [request.baseline, ...request.proposals],
        seeds: request.seeds,
        warmupSeconds: request.warmupSeconds,
        durationSeconds: request.durationSeconds,
    });
}

/** The request for one run, read only from the record. */
export function runRequestFromRecord(record: RunRecord): RunRequest {
    const p = record.provenance;
    const scenario = p.scenarios[0];
    return {
        projectText: record.projectText,
        scenarioId: scenario?.id ?? null,
        seed: p.seeds[0] ?? 1,
        warmupSeconds: p.warmupSeconds,
        durationSeconds: p.durationSeconds,
    };
}

/** The request for a comparison, read only from the record. */
export function comparisonRequestFromRecord(record: RunRecord): ComparisonRequest {
    const p = record.provenance;
    const [baseline, ...proposals] = p.scenarios;
    return {
        projectText: record.projectText,
        baseline: { id: baseline?.id ?? null, name: baseline?.name ?? 'Base map' },
        proposals: proposals.map((s) => ({ id: s.id, name: s.name })),
        seeds: [...p.seeds],
        warmupSeconds: p.warmupSeconds,
        durationSeconds: p.durationSeconds,
    };
}

/** The map file as it was for a result: the same text, with the first run number and the first scenario open. */
export function mapFileOfRecord(record: RunRecord): string {
    const file = JSON.parse(record.projectText) as Record<string, unknown>;
    file.run = { seed: record.provenance.seeds[0] ?? 1 };
    const open = record.provenance.scenarios.find((s) => s.id !== null);
    if (Array.isArray(file.scenarios)) file.activeScenario = open?.id ?? null;
    return JSON.stringify(file, null, 2);
}

/** Whether the stored provenance still matches the stored map text (nothing was altered). */
export function recordIsIntact(record: RunRecord): boolean {
    const p = record.provenance;
    const again = buildProvenance({
        projectText: record.projectText,
        scenarios: p.scenarios.map((s) => ({ id: s.id, name: s.name })),
        seeds: p.seeds,
        warmupSeconds: p.warmupSeconds,
        durationSeconds: p.durationSeconds,
    });
    return again.fingerprint === p.fingerprint;
}

/**
 * A project file's text as `ScenarioController.toProjectText(true)` would write it (run number 1,
 * no view), so a stored result can be checked against the open project with one string compare.
 */
export function stampOfProjectText(projectText: string): string {
    const file = JSON.parse(projectText) as Record<string, unknown>;
    file.run = { seed: 1 };
    delete file.view;
    return JSON.stringify(file, null, 2);
}
