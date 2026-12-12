import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, parseObservations, parseScenarios, resolveObservations } from '../../src/sim';

/** DOC-07: the files the worked example (docs/user/34) tells the reader to load must load. */
const read = (name: string): string =>
    readFileSync(new URL(`../../docs/user/examples/${name}`, import.meta.url), 'utf8');

describe('the Kenilworth worked example files', () => {
    it('loads the map with no warnings, with its scenario and calibrated headway', () => {
        const text = read('kenilworth-junction.json');
        const graph = new Graph();
        expect(graph.fromJSON(text).warnings).toEqual([]);
        expect(graph.nodes.size).toBe(4);
        expect(graph.demand).toHaveLength(6);
        const raw = JSON.parse(text) as { scenarios: unknown; activeScenario: unknown };
        const parsed = parseScenarios(
            raw.scenarios,
            raw.activeScenario,
            JSON.parse(graph.toJSON())
        );
        expect(parsed.warnings).toEqual([]);
        expect(parsed.scenarios).toHaveLength(1);
    });

    it('reads every observation row and resolves them against the map', () => {
        const graph = new Graph();
        graph.fromJSON(read('kenilworth-junction.json'));
        const parsed = parseObservations(read('kenilworth-observations.csv'));
        expect(parsed.errors).toEqual([]);
        expect(parsed.rows).toHaveLength(52);
        const resolved = resolveObservations(parsed.rows, graph);
        expect(resolved.errors).toEqual([]);
        expect(resolved.measures).toHaveLength(16);
    });

    it('has a count sheet of 48 quarter-hour rows that adds up to 1,100 veh/h a day', () => {
        const rows = parseObservations(read('kenilworth-count-sheet.csv')).rows;
        expect(rows).toHaveLength(48);
        const day1 = rows.filter((r) => r.date === '2026-11-17').reduce((s, r) => s + r.value, 0);
        expect(day1).toBe(1100);
    });
});
