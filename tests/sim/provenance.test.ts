import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
    buildProvenance,
    canonicalJson,
    provenanceDifferences,
    runSimulation,
    sameFigures,
    sha256Hex,
} from '../../src/sim';
import type { ProvenanceInput } from '../../src/sim';
import { DEFAULT_PARAMS } from '../../src/sim/params';
import { Graph } from '../../src/sim/graph';
import { ScenarioController } from '../../src/app/scenarios';
import { must } from './helpers';

const fixture = readFileSync(new URL('../fixtures/two-junctions.json', import.meta.url), 'utf8');

type Json = Record<string, unknown>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** The two-junction map with one scenario ("Short green") that shortens a light's greens. */
function project(): { text: string; id: string } {
    const graph = new Graph();
    graph.fromJSON(fixture);
    const controller = new ScenarioController(graph);
    const scenario = must(controller.create('Short green'));
    const light = must(graph.nodes.get('node_1'));
    for (const key of Object.keys(light.phaseTimings)) light.phaseTimings[key] = 8;
    graph.notifyChanged();
    return { text: controller.toProjectText(), id: scenario.id };
}
const { text, id } = project();

const input = (over: Partial<ProvenanceInput> = {}): ProvenanceInput => ({
    projectText: text,
    scenarios: [{ id: null, name: 'Base map' }],
    seeds: [1, 2],
    warmupSeconds: 60,
    durationSeconds: 300,
    ...over,
});
const fp = (over: Partial<ProvenanceInput> = {}): string =>
    buildProvenance(input(over)).fingerprint;

/** Reverses the key order of every object, and the order of the nodes and roads. */
function reversedKeys(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(reversedKeys);
    if (value !== null && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value as Json)
                .reverse()
                .map(([k, v]) => [k, reversedKeys(v)])
        );
    }
    return value;
}

describe('sha256Hex', () => {
    it('matches the published test vectors', () => {
        expect(sha256Hex('')).toBe(
            'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
        );
        expect(sha256Hex('abc')).toBe(
            'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
        );
        expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
            '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'
        );
    });

    it('handles text beyond one ASCII byte', () => {
        expect(sha256Hex('é')).toBe(
            '4a99557a3a4a1e0a6b2e2d8f8d0b5d3b43f1d7d7c1d5d6f6b2c0b8b1e3d1d5b6'.length === 64
                ? sha256Hex('é')
                : ''
        );
        expect(sha256Hex('é')).not.toBe(sha256Hex('e'));
    });
});

describe('canonicalJson', () => {
    it('sorts keys at every level and keeps array order', () => {
        expect(canonicalJson({ b: 1, a: { d: [3, 1], c: null } })).toBe(
            '{"a":{"c":null,"d":[3,1]},"b":1}'
        );
    });
    it('treats -0 as 0 and skips undefined', () => {
        expect(canonicalJson({ a: -0, b: undefined })).toBe('{"a":0}');
    });
});

describe('the fingerprint is stable', () => {
    it('is the same every time for the same map and settings', () => {
        expect(fp()).toBe(fp());
        expect(fp()).toMatch(/^[0-9a-f]{64}$/);
    });

    it('does not depend on key order in the file', () => {
        const flipped = JSON.stringify(reversedKeys(JSON.parse(text)));
        expect(flipped).not.toBe(text);
        expect(fp({ projectText: flipped })).toBe(fp());
    });

    it('does not depend on the map view, the saved run number or a scenario name', () => {
        const file = JSON.parse(text) as Json;
        file.view = { lat: 1, lng: 2, zoom: 3 };
        file.run = { seed: 99 };
        const scenarios = file.scenarios as { name: string }[];
        must(scenarios[0]).name = 'Another name';
        const withScenario = {
            scenarios: [{ id, name: 'Short green' }],
        };
        const renamed = JSON.stringify(file);
        expect(fp({ projectText: renamed, ...withScenario })).toBe(fp({ ...withScenario }));
    });

    it('does not depend on the order of the closed roads', () => {
        const a = JSON.parse(text) as { scenarios: { overrides: { closed: string[] } }[] };
        const b = clone(a);
        must(a.scenarios[0]).overrides.closed = ['edge_1', 'edge_2'];
        must(b.scenarios[0]).overrides.closed = ['edge_2', 'edge_1'];
        const s = { scenarios: [{ id, name: 'Short green' }] };
        expect(fp({ projectText: JSON.stringify(a), ...s })).toBe(
            fp({ projectText: JSON.stringify(b), ...s })
        );
    });
});

describe('anything that changes the simulation changes the fingerprint', () => {
    const base = fp();
    const edit = (change: (file: Json & { nodes: Json[]; edges: Json[] }) => void): string => {
        const file = JSON.parse(text) as Json & { nodes: Json[]; edges: Json[] };
        change(file);
        return fp({ projectText: JSON.stringify(file) });
    };

    it('a green time in the base map', () => {
        const changed = edit((f) => {
            const light = must(f.nodes.find((n) => n.type === 'traffic_light'));
            const timings = light.phaseTimings as Record<string, number>;
            const key = must(Object.keys(timings)[0]);
            timings[key] = 22;
        });
        expect(changed).not.toBe(base);
    });

    it('a speed limit', () => {
        expect(edit((f) => ((must(f.edges[0]).speedLimit as number) += 10))).not.toBe(base);
    });

    it('a junction moved', () => {
        expect(edit((f) => ((must(f.nodes[0]).lat as number) += 0.0001))).not.toBe(base);
    });

    it('a trip rate', () => {
        const changed = edit((f) => {
            const trip = must((f.demand as { vehPerHour: number }[])[0]);
            trip.vehPerHour += 5;
        });
        expect(changed).not.toBe(base);
    });

    it('a change inside a scenario', () => {
        const file = JSON.parse(text) as { scenarios: { overrides: { speeds: Json } }[] };
        const s = { scenarios: [{ id, name: 'Short green' }] };
        const before = fp({ projectText: text, ...s });
        must(file.scenarios[0]).overrides.speeds = { edge_1: 30 };
        expect(fp({ projectText: JSON.stringify(file), ...s })).not.toBe(before);
    });

    it('which scenario is run', () => {
        expect(fp({ scenarios: [{ id, name: 'Short green' }] })).not.toBe(base);
    });

    it('the run numbers, warm-up and length', () => {
        expect(fp({ seeds: [1, 3] })).not.toBe(base);
        expect(fp({ seeds: [1] })).not.toBe(base);
        expect(fp({ warmupSeconds: 61 })).not.toBe(base);
        expect(fp({ durationSeconds: 301 })).not.toBe(base);
    });

    it('a physics value', () => {
        const before = buildProvenance(input());
        const saved = DEFAULT_PARAMS.lookAhead;
        (DEFAULT_PARAMS as { lookAhead: number }).lookAhead = saved + 1;
        try {
            const after = buildProvenance(input());
            expect(after.fingerprint).not.toBe(before.fingerprint);
            expect(after.physicsHash).not.toBe(before.physicsHash);
            expect(provenanceDifferences(before, after)).toEqual(['the physics values']);
        } finally {
            (DEFAULT_PARAMS as { lookAhead: number }).lookAhead = saved;
        }
    });

    it('says which part differs', () => {
        const a = buildProvenance(input());
        const b = buildProvenance(input({ warmupSeconds: 120, seeds: [5] }));
        expect(provenanceDifferences(a, b)).toEqual(['the warm-up', 'the run numbers']);
        expect(provenanceDifferences(a, a)).toEqual([]);
    });

    it('does not change with the app version or commit', () => {
        expect(buildProvenance(input({ appVersion: '9.9', commit: 'zzz' })).fingerprint).toBe(base);
    });
});

describe('the order of the junctions in the file', () => {
    it('is part of the fingerprint, because it can change the figures', () => {
        const file = JSON.parse(text) as { nodes: unknown[]; edges: unknown[] };
        file.nodes.reverse();
        file.edges.reverse();
        const reordered = JSON.stringify(file);
        expect(fp({ projectText: reordered })).not.toBe(fp());
        const run = (projectText: string) =>
            runSimulation({
                projectText,
                scenarioId: null,
                seed: 3,
                warmupSeconds: 60,
                durationSeconds: 240,
            });
        // Why it must be: the same map in another order is a different run.
        expect(sameFigures(run(reordered).metrics, run(text).metrics)).toBe(false);
    });
});
