/*
 * What every export says about itself (EXP-05): the app version and commit, when it was made, and
 * which map and runs it covers, so a result can be traced to the code and settings that made it.
 * Pure, tested. The version and commit are put in by Vite at build time (vite.config.ts).
 */

declare const __APP_VERSION__: string | undefined;
declare const __APP_COMMIT__: string | undefined;

import type { Provenance } from '../../sim';
import { provenanceLines, runNumbersText } from './provenanceText';

export { runNumbersText };

export interface ExportMeta {
    appVersion: string;
    commit: string;
    /** When the file was made. */
    exportedAt: Date;
    /** The name the person gave the map, or "Untitled map". */
    mapName: string;
    /** "2 junctions and 6 road sections". */
    mapSize: string;
}

/** The build's version and commit. Falls back to "dev" and "unknown" where Vite did not set them. */
export function appBuild(): { appVersion: string; commit: string } {
    return {
        appVersion: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev',
        commit: typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : 'unknown',
    };
}

export const UNTITLED_MAP = 'Untitled map';

/** The name to use for a map, trimmed, or the untitled name. */
export function mapNameOf(typed: string | null | undefined): string {
    const name = (typed ?? '').replace(/\s+/g, ' ').trim();
    return name === '' ? UNTITLED_MAP : name.slice(0, 80);
}

export function mapSizeText(junctions: number, roads: number): string {
    const j = `${junctions} ${junctions === 1 ? 'junction' : 'junctions'}`;
    const r = `${roads} ${roads === 1 ? 'road section' : 'road sections'}`;
    return `${j} and ${r}`;
}

/** An ISO 8601 time in UTC without milliseconds, "2026-12-11T09:30:00Z". */
export function isoTime(date: Date): string {
    return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
];

/** "11 December 2026", in the date's own (local) calendar day. */
export function dateInWords(date: Date): string {
    return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** The version line, "0.5.0 (commit 80a375e)". */
export function versionText(meta: ExportMeta): string {
    return `${meta.appVersion} (commit ${meta.commit})`;
}

/** What a set of runs covers, shared by the CSV comments and the report. */
export interface RunFacts {
    scenarios: string[];
    runNumbers: string;
    warmupSeconds: number;
    durationSeconds: number;
    /** Where the figures came from, for repeating them (EXP-08). */
    provenance?: Provenance;
}

/** The comment lines at the top of a CSV file (without "# "). `what` says which file it is. */
export function metaLines(
    meta: ExportMeta,
    what: string,
    facts: RunFacts,
    units: string
): string[] {
    return [
        'Traffic Simulator results',
        `File: ${what}`,
        `App version: ${versionText(meta)}`,
        `Exported: ${isoTime(meta.exportedAt)}`,
        `Map: ${meta.mapName} (${meta.mapSize})`,
        `Scenarios: ${facts.scenarios.join('; ')}`,
        `Run numbers: ${facts.runNumbers}`,
        `Warm-up: ${facts.warmupSeconds} s (left out of the figures)`,
        `Measured length: ${facts.durationSeconds} s`,
        `Units: ${units}`,
        ...(facts.provenance ? provenanceLines(facts.provenance) : []),
        'These are simulated results, not measurements. The trips and rates are inputs.',
    ];
}

/** A safe, short file name part from a name: lower case letters, digits and hyphens. */
export function slug(text: string): string {
    const s = text
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);
    return s === '' ? 'map' : s;
}

/** "traffic-sim-kenilworth-comparison-2026-12-11.csv" */
export function fileName(meta: ExportMeta, kind: string, extension = 'csv'): string {
    const day = isoTime(meta.exportedAt).slice(0, 10);
    return `traffic-sim-${slug(meta.mapName)}-${kind}-${day}.${extension}`;
}

/**
 * The file name Export Map saves: "traffic-sim-corridor.json" when the person has typed a map
 * name, and the old "traffic_map.json" when the box is empty.
 */
export function mapFileName(typed: string | null | undefined): string {
    const name = mapNameOf(typed);
    return name === UNTITLED_MAP ? 'traffic_map.json' : `traffic-sim-${slug(name)}.json`;
}
