import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, MapFileError, parseScenarios } from '../../src/sim';

/**
 * DOC-03: the example project in docs/user/08-reference-file-format.md must load. The test reads
 * the first json code block out of the page itself, so the page cannot drift from the loader.
 */
const page = readFileSync(
    new URL('../../docs/user/08-reference-file-format.md', import.meta.url),
    'utf8'
);
const block = /```json\n([\s\S]*?)\n```/.exec(page)?.[1] ?? '';

describe('the example project in the file format page', () => {
    it('has an example', () => {
        expect(block.length).toBeGreaterThan(100);
    });

    it('loads with no warnings', () => {
        const graph = new Graph();
        const { warnings } = graph.fromJSON(block);
        expect(warnings).toEqual([]);
        expect(graph.nodes.size).toBe(3);
        expect(graph.edges.size).toBe(2);
        expect(graph.demand).toHaveLength(1);
        expect(graph.run.seed).toBe(7);
        expect(graph.nodes.get('node_2')?.type).toBe('traffic_light');
        expect(graph.edges.get('edge_1')?.laneCount).toBe(2);
    });

    it('has a scenario that parses with no warnings', () => {
        const graph = new Graph();
        graph.fromJSON(block);
        const base = JSON.parse(graph.toJSON());
        const raw = JSON.parse(block) as { scenarios: unknown; activeScenario: unknown };
        const parsed = parseScenarios(raw.scenarios, raw.activeScenario, base);
        expect(parsed.warnings).toEqual([]);
        expect(parsed.scenarios).toHaveLength(1);
        expect(parsed.scenarios[0].overrides.speeds).toEqual({ edge_1: 40 });
    });

    it('writes version 15 back out', () => {
        const graph = new Graph();
        graph.fromJSON(block);
        expect(JSON.parse(graph.toJSON()).version).toBe(15);
    });

    it('behaves as the page says for bad files', () => {
        const parsed = JSON.parse(block) as Record<string, unknown>;
        const newer = JSON.stringify({ ...parsed, version: 16 });
        expect(() => new Graph().fromJSON(newer)).toThrow(MapFileError);
        expect(() => new Graph().fromJSON('not json')).toThrow(MapFileError);

        const bad = JSON.parse(block) as { nodes: { lat: number }[]; edges: unknown[] };
        bad.nodes[0].lat = 95;
        const result = new Graph().fromJSON(JSON.stringify(bad));
        expect(result.warnings.length).toBeGreaterThan(0);

        const fast = JSON.parse(block) as { edges: { speedLimit: number }[] };
        fast.edges[0].speedLimit = 500;
        const clamped = new Graph();
        const out = clamped.fromJSON(JSON.stringify(fast));
        expect(out.warnings.length).toBeGreaterThan(0);
        expect(clamped.edges.get('edge_1')?.speedLimit).toBe(120);
    });
});
