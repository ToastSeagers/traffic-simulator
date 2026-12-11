import { behaviourText, shortHash } from '../../sim';
import type { Provenance } from '../../sim';
import { formatDuration } from '../ui/metricsText';

/*
 * The wording of a result's provenance block (EXP-08), for the screen, the CSV comments and the
 * printed report. Pure, tested.
 */

/** "1 to 10", "3", or "1, 2, 5" for run numbers. */
export function runNumbersText(seeds: readonly number[]): string {
    if (seeds.length === 0) return 'none';
    if (seeds.length === 1) return String(seeds[0]);
    const first = seeds[0] as number;
    const consecutive = seeds.every((s, i) => s === first + i);
    return consecutive ? `${first} to ${seeds[seeds.length - 1]}` : seeds.join(', ');
}

// --- Words ----------------------------------------------------------------------------------

export function timeStepText(stepsPerSecond: number): string {
    return `${+(1 / stepsPerSecond).toFixed(4)} s (${stepsPerSecond} steps a second)`;
}

/** The physics values on one line (compact JSON). */
export function paramsText(p: Provenance): string {
    return JSON.stringify(p.params);
}

/** The Base map's driver behaviour (ADV-07) in words: "Default" or the calibrated values. */
export function behaviourRowText(p: Provenance): string {
    return p.behaviour ? `Calibrated: ${behaviourText(p.behaviour)}` : 'Default';
}

/** The lines for the Details list and the report: label and value. */
export function provenanceRows(p: Provenance): [string, string][] {
    const scenarioWords = p.scenarios.map((s) => s.name).join('; ');
    return [
        ['Fingerprint', p.fingerprint],
        ['Scenarios', scenarioWords],
        ['Run numbers', runNumbersText(p.seeds)],
        [
            'Warm-up',
            p.warmupSeconds > 0
                ? `${formatDuration(p.warmupSeconds)} (${p.warmupSeconds} s)`
                : 'None',
        ],
        ['Measured length', `${formatDuration(p.durationSeconds)} (${p.durationSeconds} s)`],
        ['Time step', timeStepText(p.stepsPerSecond)],
        ['Base map hash', p.mapHash],
        ...p.scenarios.flatMap((s): [string, string][] =>
            s.overridesHash === null ? [] : [[`Changes hash, ${s.name}`, s.overridesHash]]
        ),
        ['Physics values hash', p.physicsHash],
        ['Physics values', paramsText(p)],
        ['Driver behaviour (Base map)', behaviourRowText(p)],
        ['Simulator version', `${p.appVersion} (commit ${p.commit})`],
    ];
}

/** How to repeat a result, in words (the same text goes on screen, in the CSV and in the report). */
export function reproduceSteps(p: Provenance): string {
    const many = p.seeds.length > 1;
    return (
        `To repeat this, open the same map (the downloaded map file, or the map and scenarios as they were), ` +
        `use ${many ? 'run numbers' : 'run number'} ${runNumbersText(p.seeds)}, a warm-up of ${p.warmupSeconds} s and a measured length of ${p.durationSeconds} s, ` +
        `and run it with the same simulator version. The fingerprint ${shortHash(p.fingerprint)} must match, and then the figures match exactly.`
    );
}

/** The comment lines a CSV file gets (without "# "). */
export function provenanceLines(p: Provenance): string[] {
    return [
        `Fingerprint: ${p.fingerprint}`,
        `Base map hash: ${p.mapHash}`,
        ...p.scenarios.map((s) =>
            s.overridesHash === null
                ? `Changes hash, ${s.name}: none (the Base map)`
                : `Changes hash, ${s.name}: ${s.overridesHash}`
        ),
        `Time step: ${timeStepText(p.stepsPerSecond)}`,
        `Physics values hash: ${p.physicsHash}`,
        `Physics values: ${paramsText(p)}`,
        `Driver behaviour (Base map): ${behaviourRowText(p)}`,
        reproduceSteps(p),
    ];
}

/** What the open map says about a stored result: still the same, or changed since. */
export function matchNote(changedSince: boolean): string {
    return changedSince
        ? 'The map or its scenarios have changed since this result. The figures are for the map as it was, and Re-run this uses that old map, not the open one.'
        : 'The open map and scenarios are the same as when this result was made.';
}
