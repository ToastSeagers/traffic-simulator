import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Graph, parseScenarios, runSimulation } from '../../src/sim';
import type { GraphJSON } from '../../src/sim';

/*
 * ADV-08: the Hospital Bend study map (illustrative, see docs/case-studies/hospital-bend.md) loads
 * and runs, with its two merges marked (ADV-09). This checks the file, not the traffic: the case
 * study has the traffic results.
 */
const text = readFileSync(new URL('../../examples/hospital-bend.json', import.meta.url), 'utf8');

describe('examples/hospital-bend.json', () => {
    it('loads without warnings and keeps its credit', () => {
        const graph = new Graph();
        const { warnings } = graph.fromJSON(text);
        expect(warnings).toEqual([]);
        expect(graph.edges.size).toBe(12);
        const merges = [...graph.nodes.values()].filter((n) => n.merge).map((n) => n.id);
        expect(merges.sort()).toEqual(['node_24', 'node_34']);
        const file = JSON.parse(text) as { attribution?: string; demand: { vehPerHour: number }[] };
        expect(file.attribution).toContain('OpenStreetMap');
        expect(file.demand.reduce((s, d) => s + d.vehPerHour, 0)).toBeGreaterThan(6900);
    });

    it('keeps both scenarios whole (nothing dropped on load)', () => {
        const file = JSON.parse(text) as GraphJSON;
        const { scenarios, warnings } = parseScenarios(file.scenarios, null, file);
        expect(warnings).toEqual([]);
        expect(scenarios.map((s) => s.name)).toEqual([
            '10% less demand',
            'One inbound lane closed',
        ]);
        expect(scenarios[1]?.overrides.lanes).toEqual({ edge_39: 3, edge_49: 4, edge_53: 4 });
    });

    it('runs the base map and both scenarios for a few simulated seconds', () => {
        const ids = [
            null,
            ...(JSON.parse(text) as { scenarios: { id: string }[] }).scenarios.map((s) => s.id),
        ];
        expect(ids).toHaveLength(3);
        for (const scenarioId of ids) {
            const result = runSimulation({
                projectText: text,
                scenarioId,
                seed: 1,
                warmupSeconds: 10,
                durationSeconds: 30,
            });
            expect(result.demandProblems).toEqual([]);
            expect(result.metrics.totals.generated).toBeGreaterThan(0);
            expect(result.metrics.totals.entered).toBeGreaterThan(0);
        }
    });

    // ADV-14: a car waiting to move over followed every car that passed it in a faster lane, slowed
    // to a crawl and jammed its own lane. This run carried about 3,750 then and about 4,500 now.
    it('the N2 alone, over capacity: cars waiting to move over do not jam the lane they are in', () => {
        const file = JSON.parse(text) as { demand: { from: string; vehPerHour: number }[] };
        const n2 = file.demand.filter((d) => d.from === 'node_66');
        const total = n2.reduce((s, d) => s + d.vehPerHour, 0);
        for (const d of n2) d.vehPerHour = (d.vehPerHour / total) * 6000;
        const result = runSimulation({
            projectText: JSON.stringify({ ...file, demand: n2 }),
            scenarioId: null,
            seed: 1,
            warmupSeconds: 300,
            durationSeconds: 900,
        });
        expect(result.metrics.gridlocked).toBe(false);
        expect(result.metrics.window.throughputPerHour).toBeGreaterThan(4200);
    });
});
