import { Graph } from './graph';
import { DEFAULT_PARAMS } from './params';
import { VEHICLE_TYPES } from './vehicleTypes';
import { DEFAULT_STEPS_PER_SECOND } from './clock';
import { parseScenarios } from './scenario';
import type { Behaviour } from './behaviour';
import type { GraphJSON } from './types';

/*
 * Provenance (EXP-08): what a result needs to say about itself so it can be checked later or by
 * someone else. A fingerprint is a SHA-256 over a canonical (sorted-key) text of everything that
 * can change the simulation: the map, the scenarios' changes, the physics values, the time step,
 * the warm-up and length, and the run numbers. It never includes a time, the map view, the file's
 * key order, or the app version (the version and commit are recorded next to it, not inside it).
 * Pure and synchronous (no DOM, no crypto API), so it runs in Node, the page and a worker.
 */

// --- SHA-256 --------------------------------------------------------------------------------

const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** UTF-8 bytes of a string (written out so no TextEncoder is needed). */
export function utf8Bytes(text: string): number[] {
    const out: number[] = [];
    for (const ch of text) {
        const c = ch.codePointAt(0) as number;
        if (c < 0x80) out.push(c);
        else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
        else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        else
            out.push(
                0xf0 | (c >> 18),
                0x80 | ((c >> 12) & 63),
                0x80 | ((c >> 6) & 63),
                0x80 | (c & 63)
            );
    }
    return out;
}

/** SHA-256 of a string as 64 lower-case hex digits. */
export function sha256Hex(text: string): string {
    const bytes = utf8Bytes(text);
    const bitLength = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    const high = Math.floor(bitLength / 4294967296);
    const low = bitLength >>> 0;
    for (const word of [high, low]) {
        bytes.push((word >>> 24) & 255, (word >>> 16) & 255, (word >>> 8) & 255, word & 255);
    }
    const h = new Uint32Array([
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ]);
    const w = new Uint32Array(64);
    const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));
    for (let block = 0; block < bytes.length; block += 64) {
        for (let i = 0; i < 16; i++) {
            const j = block + i * 4;
            w[i] =
                ((bytes[j] as number) << 24) |
                ((bytes[j + 1] as number) << 16) |
                ((bytes[j + 2] as number) << 8) |
                (bytes[j + 3] as number);
        }
        for (let i = 16; i < 64; i++) {
            const a = w[i - 15] as number;
            const b = w[i - 2] as number;
            const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
            const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
            w[i] = ((w[i - 16] as number) + s0 + (w[i - 7] as number) + s1) | 0;
        }
        let [a, b, c, d, e, f, g, hh] = h as unknown as number[] as [
            number,
            number,
            number,
            number,
            number,
            number,
            number,
            number,
        ];
        for (let i = 0; i < 64; i++) {
            const t1 =
                (hh +
                    (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) +
                    ((e & f) ^ (~e & g)) +
                    (K[i] as number) +
                    (w[i] as number)) |
                0;
            const t2 =
                ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
            hh = g;
            g = f;
            f = e;
            e = (d + t1) | 0;
            d = c;
            c = b;
            b = a;
            a = (t1 + t2) | 0;
        }
        const add = [a, b, c, d, e, f, g, hh];
        for (let i = 0; i < 8; i++) h[i] = ((h[i] as number) + (add[i] as number)) | 0;
    }
    return Array.from(h, (x) => x.toString(16).padStart(8, '0')).join('');
}

// --- Canonical text -------------------------------------------------------------------------

/**
 * JSON with object keys sorted at every level, no spaces, "-0" written as 0 and undefined left
 * out. The same data gives the same text however its keys were ordered.
 */
export function canonicalJson(value: unknown): string {
    if (value === null || typeof value !== 'object') {
        if (typeof value === 'number') return Object.is(value, -0) ? '0' : JSON.stringify(value);
        return value === undefined ? 'null' : JSON.stringify(value);
    }
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
    const record = value as Record<string, unknown>;
    const parts: string[] = [];
    for (const key of Object.keys(record).sort()) {
        if (record[key] === undefined) continue;
        parts.push(`${JSON.stringify(key)}:${canonicalJson(record[key])}`);
    }
    return `{${parts.join(',')}}`;
}

export const hashOf = (value: unknown): string => sha256Hex(canonicalJson(value));

// --- The record -----------------------------------------------------------------------------

/** One scenario in a record. The Base map has a null id and no overrides hash. */
export interface ProvenanceScenario {
    id: string | null;
    name: string;
    /** Hash of the scenario's changes, or null for the Base map. */
    overridesHash: string | null;
}

/** Everything needed to say what a result came from, and to run it again. Plain data. */
export interface Provenance {
    /** Layout of this record, for later changes. */
    format: 1;
    appVersion: string;
    commit: string;
    /** SHA-256 over the map, the changes, the physics, the time step, the warm-up, the length and the run numbers. */
    fingerprint: string;
    /** SHA-256 of the base map alone (no scenarios, view or run number). */
    mapHash: string;
    /** SHA-256 of the physics values. */
    physicsHash: string;
    /** The Base map first, then each scenario in the result. */
    scenarios: ProvenanceScenario[];
    seeds: number[];
    warmupSeconds: number;
    durationSeconds: number;
    /** Simulation steps in one simulated second (the time step is 1 divided by this). */
    stepsPerSecond: number;
    /** The physics values the run used. */
    params: unknown;
    /**
     * The Base map's calibrated driver behaviour (ADV-07), or null for the defaults. It is part of
     * the map hash (and a scenario's override of it part of that scenario's hash), so the
     * fingerprint already covers it; it is repeated here to be read. Absent in older records.
     */
    behaviour?: Behaviour | null;
}

export interface ProvenanceInput {
    /** The project file text the runs used (`ScenarioController.toProjectText()`). */
    projectText: string;
    /** The scenarios that were run, in order (id null for the Base map). */
    scenarios: { id: string | null; name: string }[];
    seeds: readonly number[];
    warmupSeconds: number;
    durationSeconds: number;
    appVersion?: string;
    commit?: string;
}

/**
 * The part of a normalised map file that can change the simulation. Left out: the view, the run
 * number (recorded as the seeds), counters, the scenarios (hashed apart), credits, and the OSM ids.
 * The order of the nodes and roads in the lists is kept: it changes how ties are broken, so a run
 * on a re-ordered file is not guaranteed to match (tested).
 */
function mapCore(file: GraphJSON): unknown {
    return {
        version: file.version,
        nodes: file.nodes.map((n) => ({ ...n, osmIds: undefined })),
        edges: file.edges.map((e) => ({ ...e, osmWayIds: undefined })),
        demand: file.demand ?? [],
        // Calibrated driver behaviour (ADV-07). Absent for the defaults, so older hashes stay.
        behaviour: file.behaviour,
    };
}

export function buildProvenance(input: ProvenanceInput): Provenance {
    const base = new Graph();
    base.fromJSON(input.projectText);
    const baseFile = JSON.parse(base.toJSON()) as GraphJSON;
    const record = JSON.parse(input.projectText) as Record<string, unknown>;
    const parsed = parseScenarios(record.scenarios, record.activeScenario, baseFile).scenarios;
    const mapHash = hashOf(mapCore(baseFile));
    const params = JSON.parse(JSON.stringify(DEFAULT_PARAMS)) as unknown;
    // The vehicle table (ADV-04) is physics too, so it is part of the hash, not of `params`.
    const physicsHash = hashOf({ params, vehicleTypes: VEHICLE_TYPES });
    const stepsPerSecond = DEFAULT_STEPS_PER_SECOND;
    const scenarios: ProvenanceScenario[] = input.scenarios.map((s) => {
        if (s.id === null) return { id: null, name: s.name, overridesHash: null };
        const found = parsed.find((p) => p.id === s.id);
        // `closed` is a set of roads, so its order must not matter.
        const overrides = found
            ? { ...found.overrides, closed: [...found.overrides.closed].sort() }
            : null;
        return { id: s.id, name: s.name, overridesHash: hashOf(overrides) };
    });
    const fingerprint = hashOf({
        map: mapHash,
        scenarios: scenarios.map((s) => s.overridesHash),
        physics: physicsHash,
        stepsPerSecond,
        warmupSeconds: input.warmupSeconds,
        durationSeconds: input.durationSeconds,
        seeds: [...input.seeds],
    });
    return {
        format: 1,
        appVersion: input.appVersion ?? 'dev',
        commit: input.commit ?? 'unknown',
        fingerprint,
        mapHash,
        physicsHash,
        scenarios,
        seeds: [...input.seeds],
        warmupSeconds: input.warmupSeconds,
        durationSeconds: input.durationSeconds,
        stepsPerSecond,
        params,
        behaviour: baseFile.behaviour ?? null,
    };
}

/** The first 12 digits of a hash: enough to compare by eye. */
export const shortHash = (hash: string): string => hash.slice(0, 12);

/** Which parts of two records differ, in words. Empty when the fingerprints are the same. */
export function provenanceDifferences(a: Provenance, b: Provenance): string[] {
    if (a.fingerprint === b.fingerprint) return [];
    const out: string[] = [];
    if (canonicalJson(a.behaviour ?? null) !== canonicalJson(b.behaviour ?? null)) {
        out.push('the driver behaviour of the Base map (calibration)');
    } else if (a.mapHash !== b.mapHash) {
        out.push('the roads, junctions or trips of the Base map');
    }
    const ao = a.scenarios.map((s) => s.overridesHash).join();
    const bo = b.scenarios.map((s) => s.overridesHash).join();
    if (ao !== bo) out.push("a scenario's changes");
    if (a.physicsHash !== b.physicsHash) out.push('the physics values');
    if (a.stepsPerSecond !== b.stepsPerSecond) out.push('the time step');
    if (a.warmupSeconds !== b.warmupSeconds) out.push('the warm-up');
    if (a.durationSeconds !== b.durationSeconds) out.push('the run length');
    if (a.seeds.join() !== b.seeds.join()) out.push('the run numbers');
    return out;
}

/** Whether two sets of figures are identical (used to confirm a re-run). */
export const sameFigures = (a: unknown, b: unknown): boolean =>
    canonicalJson(a) === canonicalJson(b);
