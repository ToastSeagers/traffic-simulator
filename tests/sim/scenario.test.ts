import { describe, expect, it } from 'vitest';
import {
    applyScenario,
    applyScenarioJSON,
    countChanges,
    diffAgainstBase,
    emptyOverrides,
    listChanges,
    parseScenarios,
    sanitiseOverrides,
} from '../../src/sim/scenario';
import type { GraphJSON, ScenarioOverrides } from '../../src/sim/types';
import { Graph } from '../../src/sim/graph';
import { junctionGraph, must } from './helpers';

const baseJson = (graph: Graph): GraphJSON => JSON.parse(graph.toJSON()) as GraphJSON;
const overrides = (patch: Partial<ScenarioOverrides>): ScenarioOverrides => ({
    ...emptyOverrides(),
    ...patch,
});

describe('applying a scenario', () => {
    it('changes a light time, a speed and a trip in the copy and leaves the base alone', () => {
        const graph = junctionGraph();
        const before = graph.toJSON();
        const result = applyScenario(graph, {
            overrides: overrides({
                lights: { node_1: { edge_0: 30 } },
                speeds: { edge_2: 40 },
                demand: [{ from: 'node_0', to: 'node_2', vehPerHour: 900 }],
            }),
        });
        expect(graph.toJSON()).toBe(before);
        expect(must(result.nodes.get('node_1')).phaseTimings.edge_0).toBe(30);
        expect(must(result.nodes.get('node_1')).phaseTimings.edge_3).toBe(15);
        expect(must(result.edges.get('edge_2')).speedLimit).toBe(40);
        expect(result.demand[0]).toEqual({ from: 'node_0', to: 'node_2', vehPerHour: 900 });
        expect(result).not.toBe(graph);
    });

    it('does not change the base file object it is given', () => {
        const base = baseJson(junctionGraph());
        const copy = JSON.parse(JSON.stringify(base)) as GraphJSON;
        applyScenarioJSON(base, { overrides: overrides({ closed: ['edge_0'] }) });
        expect(base).toEqual(copy);
    });

    it('closing a road removes it, frees its partner and drops its green time', () => {
        const out = applyScenarioJSON(baseJson(junctionGraph()), {
            overrides: overrides({ closed: ['edge_0'] }),
        });
        expect(out.edges.map((e) => e.id)).not.toContain('edge_0');
        expect(must(out.edges.find((e) => e.id === 'edge_1')).pairedEdgeId).toBeNull();
        expect(must(out.nodes.find((n) => n.id === 'node_1')).phaseTimings).not.toHaveProperty(
            'edge_0'
        );
        // It is a plain map that loads like any other.
        expect(() => new Graph().fromJSON(JSON.stringify(out))).not.toThrow();
    });

    it('a trip of 0 takes the base trip out, and a new trip is added', () => {
        const out = applyScenarioJSON(baseJson(junctionGraph()), {
            overrides: overrides({
                demand: [
                    { from: 'node_3', to: 'node_2', vehPerHour: 0 },
                    { from: 'node_2', to: 'node_0', vehPerHour: 120 },
                ],
            }),
        });
        expect(out.demand).toEqual([
            { from: 'node_0', to: 'node_2', vehPerHour: 600 },
            { from: 'node_2', to: 'node_0', vehPerHour: 120 },
        ]);
    });
});

describe('working out what a map changes', () => {
    it('finds the overrides that produced a map', () => {
        const base = baseJson(junctionGraph());
        const wanted = overrides({
            lights: { node_1: { edge_3: 25 } },
            speeds: { edge_2: 30 },
            closed: ['edge_4'],
            demand: [
                { from: 'node_0', to: 'node_2', vehPerHour: 450 },
                { from: 'node_3', to: 'node_2', vehPerHour: 0 },
            ],
        });
        const diff = diffAgainstBase(base, applyScenarioJSON(base, { overrides: wanted }));
        expect(diff).toEqual({ ok: true, overrides: wanted });
    });

    it('finds nothing in a map that equals its base', () => {
        const base = baseJson(junctionGraph());
        expect(diffAgainstBase(base, base)).toEqual({ ok: true, overrides: emptyOverrides() });
    });

    it('refuses a moved junction, a new road, a removed junction and a new junction type', () => {
        const base = baseJson(junctionGraph());
        const moved = JSON.parse(JSON.stringify(base)) as GraphJSON;
        must(moved.nodes[0]).lat += 0.001;
        const retyped = JSON.parse(JSON.stringify(base)) as GraphJSON;
        must(retyped.nodes[3]).type = 'none';
        const added = JSON.parse(JSON.stringify(base)) as GraphJSON;
        added.edges.push({
            id: 'edge_9',
            startNodeId: 'node_0',
            endNodeId: 'node_2',
            speedLimit: 60,
            controlPoints: [],
            pairedEdgeId: null,
        });
        const removed = JSON.parse(JSON.stringify(base)) as GraphJSON;
        removed.nodes.pop();
        for (const file of [moved, retyped, added, removed]) {
            expect(diffAgainstBase(base, file).ok).toBe(false);
        }
    });

    it('describes the changes in words', () => {
        const base = baseJson(junctionGraph());
        const lines = listChanges(
            base,
            overrides({ lights: { node_1: { edge_0: 30 } }, closed: ['edge_0'] })
        );
        expect(lines.map((l) => l.text)).toEqual([
            'Lights at Intersection 1: green 30 s',
            'Road from West to Intersection 1: closed',
        ]);
        expect(lines[1]?.reopenEdgeId).toBe('edge_0');
        expect(
            countChanges(overrides({ lights: { node_1: { edge_0: 30 } }, closed: ['edge_0'] }))
        ).toBe(2);
    });
});

describe('reading scenarios from a file', () => {
    const base = baseJson(junctionGraph());

    it('drops changes that point at something missing or out of range, with one warning', () => {
        const { scenarios, warnings } = parseScenarios(
            [
                {
                    id: 'a',
                    name: 'Proposal',
                    overrides: {
                        lights: { node_1: { edge_0: 30, edge_99: 20 }, node_99: { edge_0: 20 } },
                        speeds: { edge_2: 500 },
                        closed: ['edge_77'],
                    },
                },
            ],
            'a',
            base
        );
        expect(scenarios[0]?.overrides.lights).toEqual({ node_1: { edge_0: 30 } });
        expect(scenarios[0]?.overrides.speeds).toEqual({});
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain('Proposal');
    });

    it('skips a scenario with no id or a repeated id, and ignores an unknown open scenario', () => {
        const result = parseScenarios(
            [{ name: 'No id' }, { id: 'x', name: 'One' }, { id: 'x', name: 'Two' }, 7],
            'gone',
            base
        );
        expect(result.scenarios.map((s) => s.name)).toEqual(['One']);
        expect(result.warnings).toHaveLength(3);
        expect(result.activeId).toBeNull();
    });

    it('fills in notes and run settings', () => {
        const { scenarios } = parseScenarios(
            [{ id: 'a', name: 'A', run: { runs: 99999 } }],
            'a',
            base
        );
        expect(scenarios[0]?.notes).toBe('');
        expect(scenarios[0]?.run).toEqual({
            seed: 1,
            warmupSeconds: 300,
            durationSeconds: 1800,
            runs: 10,
        });
    });

    it('sanitiseOverrides keeps good changes untouched', () => {
        const good = overrides({ speeds: { edge_2: 40 }, closed: ['edge_4'] });
        const result = sanitiseOverrides(
            good,
            new Set(base.nodes.map((n) => n.id)),
            new Set(base.edges.map((e) => e.id))
        );
        expect(result).toEqual({ overrides: good, dropped: 0 });
    });
});
